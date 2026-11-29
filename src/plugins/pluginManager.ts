import { execFile } from "node:child_process";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import AdmZip from "adm-zip";
import { config } from "../core/config.js";
import { createLogger } from "../core/logger.js";
import { BadRequestError, InternalError, NotFoundError } from "../shared/errors/AppError.js";
import { validatePluginManifest, type PluginManifest } from "./manifestSchema.js";
import type {
  PluginCleanup,
  PluginNotificationInput,
  PluginPermission,
  PluginScopedStorage,
  T3ProServerContext,
  T3ProServerPlugin,
} from "../sdk/types.js";

const DEBUG = false;
const MAX_CONSECUTIVE_FAULTS = 3;
const execFileAsync = promisify(execFile);
const log = createLogger("plugin-manager");

export type { PluginCleanup };

export type PluginServerContext = T3ProServerContext;

export interface LoadedPluginRecord {
  readonly manifest: PluginManifest;
  readonly dir: string;
  enabled: boolean;
  active: boolean;
  cleanup?: PluginCleanup;
  eventCleanups?: Array<() => void>;
  errorCount?: number;
  lastError?: string;
}

export interface RendererPluginBundle {
  readonly manifest: PluginManifest;
  readonly enabled: boolean;
  readonly active: boolean;
  readonly lastError?: string;
  readonly clientCode?: string;
  readonly themeCss?: string;
  readonly settings: Record<string, unknown>;
}

export class PluginManager {
  public readonly events = new EventEmitter();
  private readonly plugins = new Map<string, LoadedPluginRecord>();
  private readonly customRpcs = new Map<string, (payload: unknown) => Promise<unknown>>();
  private watcher: fs.FSWatcher | null = null;

  public getPluginsDir(): string {
    const dir = config.get<string>("paths.pluginsDir");
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  }

  public scan(): LoadedPluginRecord[] {
    const pluginsDir = this.getPluginsDir();
    const safeMode = config.get<boolean>("core.safeMode", false);
    const enabledMap = config.get<Record<string, boolean>>("plugins.enabled", {});
    const entries = fs.readdirSync(pluginsDir, { withFileTypes: true });

    const seen = new Set<string>();
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const pluginDir = path.join(pluginsDir, entry.name);
      const manifestPath = path.join(pluginDir, "plugin.json");
      if (!fs.existsSync(manifestPath)) continue;

      try {
        const raw = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as unknown;
        const manifest = validatePluginManifest(raw, manifestPath);
        seen.add(manifest.id);

        const existing = this.plugins.get(manifest.id);
        const enabled = safeMode ? false : enabledMap[manifest.id] !== false;
        this.plugins.set(manifest.id, {
          manifest,
          dir: pluginDir,
          enabled,
          active: existing?.active ?? false,
          ...(existing?.cleanup ? { cleanup: existing.cleanup } : {}),
        });
      } catch (error) {
        log.warn("Skipped invalid plugin manifest", { pluginDir, error: String(error) });
      }
    }

    for (const id of this.plugins.keys()) {
      if (!seen.has(id)) {
        this.plugins.delete(id);
      }
    }

    return this.list();
  }

  public list(): LoadedPluginRecord[] {
    return [...this.plugins.values()];
  }

  public async loadAllEnabled(): Promise<void> {
    this.scan();
    for (const record of this.plugins.values()) {
      if (record.enabled && !record.active) {
        await this.loadPlugin(record.manifest.id);
      }
    }
  }

  public async loadPlugin(pluginId: string): Promise<LoadedPluginRecord> {
    const record = this.plugins.get(pluginId);
    if (!record) {
      throw new NotFoundError(`Plugin "${pluginId}" not found`, "PLUGIN_404");
    }

    if (record.active) {
      await this.unloadPlugin(pluginId);
    }

    const serverEntry = record.manifest.entry?.server;
    if (serverEntry) {
      const entryPath = path.resolve(record.dir, serverEntry);
      if (!fs.existsSync(entryPath)) {
        const msg = `Server entry missing: ${entryPath}`;
        record.lastError = msg;
        throw new NotFoundError(msg, "PLUGIN_ENTRY_404");
      }

      try {
        const cacheBuster = `${pathToFileURL(entryPath).href}?t=${Date.now()}`;
        const mod = (await import(cacheBuster)) as {
          default?:
            | ((ctx: PluginServerContext) => PluginCleanup | Promise<PluginCleanup> | void)
            | T3ProServerPlugin;
        };

        const eventCleanups: Array<() => void> = [];
        const ctx: PluginServerContext = {
          pluginId,
          permissions: record.manifest.permissions,
          logger: createLogger(`plugin:${pluginId}`),
          settings: {
            get: <T = unknown>(key: string, fallback?: T): T => {
              const pluginCfg = config.get<Record<string, unknown>>(`plugins.configs.${pluginId}`, {});
              if (key in pluginCfg) return pluginCfg[key] as T;
              const schemaDefault = record.manifest.settings?.[key]?.default;
              return (schemaDefault ?? fallback) as T;
            },
            set: (key: string, value: unknown) => {
              this.setPluginSetting(pluginId, key, value);
            },
            getAll: () => this.getPluginSettings(pluginId),
          },
          storage: this.createScopedStorage(pluginId),
          registerRpc: (method, handler) => {
            this.customRpcs.set(`${pluginId}.${method}`, async (payload) => {
              try {
                const result = await handler(payload);
                record.errorCount = 0;
                return result;
              } catch (err) {
                await this.recordPluginFault(pluginId, `RPC "${method}" failed`, err);
                throw err;
              }
            });
          },
          emitEvent: (event, payload) => {
            this.events.emit("t3pro.plugin_event", { pluginId, event, payload });
          },
          events: this.events,
          onHostEvent: (event, handler) => {
            const wrapped = (payload: unknown) => {
              try {
                handler(payload);
                record.errorCount = 0;
              } catch (err) {
                void this.recordPluginFault(pluginId, `Host event "${event}" failed`, err);
              }
            };
            this.events.on(event, wrapped);
            const off = () => this.events.off(event, wrapped);
            eventCleanups.push(off);
            return off;
          },
          notifications: {
            send: (input: PluginNotificationInput) => {
              this.assertPermission(record, "system:notify");
              this.events.emit("t3pro.plugin_notify", { pluginId, ...input });
            },
          },
        };

        const entryFn =
          typeof mod.default === "function"
            ? mod.default
            : mod.default && typeof mod.default.onLoad === "function"
              ? mod.default.onLoad.bind(mod.default)
              : null;

        if (entryFn) {
          const cleanup = await entryFn(ctx);
          if (typeof cleanup === "function") {
            record.cleanup = cleanup;
          }
        }
        record.eventCleanups = eventCleanups;
      } catch (error) {
        const message = error instanceof Error ? error.stack || error.message : String(error);
        record.lastError = message;
        record.active = false;
        log.error("Plugin failed to load (isolated)", { pluginId, error: message });
        this.events.emit("t3pro.plugin_faulted", { pluginId, error: message });
        return record;
      }
    }

    record.active = true;
    record.enabled = true;
    record.errorCount = 0;
    record.lastError = undefined;
    log.info("Loaded plugin (hot)", { pluginId });
    this.events.emit("t3pro.plugin_loaded", { pluginId });
    return record;
  }

  public async unloadPlugin(pluginId: string): Promise<void> {
    const record = this.plugins.get(pluginId);
    if (!record) return;

    if (record.cleanup) {
      try {
        await record.cleanup();
      } catch (error) {
        log.warn("Plugin cleanup threw", { pluginId, error: String(error) });
      }
      record.cleanup = undefined;
    }

    if (record.eventCleanups) {
      for (const off of record.eventCleanups) {
        try {
          off();
        } catch {}
      }
      record.eventCleanups = undefined;
    }

    for (const rpcKey of this.customRpcs.keys()) {
      if (rpcKey.startsWith(`${pluginId}.`)) {
        this.customRpcs.delete(rpcKey);
      }
    }

    record.active = false;
    log.info("Unloaded plugin (hot)", { pluginId });
    this.events.emit("t3pro.plugin_unloaded", { pluginId });
  }

  public async togglePlugin(pluginId: string, enabled: boolean): Promise<LoadedPluginRecord> {
    const record = this.plugins.get(pluginId);
    if (!record) {
      throw new NotFoundError(`Plugin "${pluginId}" not found`, "PLUGIN_404");
    }

    config.updateUserSettings({
      plugins: {
        enabled: { [pluginId]: enabled },
      },
    });

    if (enabled) {
      return this.loadPlugin(pluginId);
    }

    await this.unloadPlugin(pluginId);
    record.enabled = false;
    return record;
  }

  public installFromArchive(archivePath: string): LoadedPluginRecord {
    const resolved = path.resolve(archivePath);
    if (!fs.existsSync(resolved)) {
      throw new NotFoundError(`Archive not found: ${resolved}`, "PLUGIN_ARCHIVE_404");
    }

    const zip = new AdmZip(resolved);
    const manifestEntry = zip.getEntry("plugin.json");
    if (!manifestEntry) {
      throw new BadRequestError("Archive missing root plugin.json", "PLUGIN_ARCHIVE_001");
    }

    const manifest = validatePluginManifest(
      JSON.parse(manifestEntry.getData().toString("utf8")) as unknown,
      resolved,
    );
    const destDir = path.join(this.getPluginsDir(), manifest.id);
    fs.rmSync(destDir, { recursive: true, force: true });
    fs.mkdirSync(destDir, { recursive: true });
    zip.extractAllTo(destDir, true);

    this.scan();
    const record = this.plugins.get(manifest.id);
    if (!record) {
      throw new InternalError("Plugin extracted but failed to register", "PLUGIN_ARCHIVE_002");
    }
    log.info("Installed plugin from archive", { pluginId: manifest.id, destDir });
    return record;
  }

  public async installFromGit(repoUrl: string): Promise<LoadedPluginRecord> {
    if (!repoUrl.startsWith("https://") && !repoUrl.startsWith("git@")) {
      throw new BadRequestError("Git URL must start with https:// or git@", "PLUGIN_GIT_001");
    }

    const tempName = `_tmp_${Date.now()}`;
    const pluginsDir = this.getPluginsDir();
    const tempDir = path.join(pluginsDir, tempName);

    try {
      await execFileAsync("git", ["clone", "--depth", "1", repoUrl, tempDir]);
      const manifestPath = path.join(tempDir, "plugin.json");
      if (!fs.existsSync(manifestPath)) {
        throw new BadRequestError("Cloned repository missing plugin.json", "PLUGIN_GIT_002");
      }
      const manifest = validatePluginManifest(
        JSON.parse(fs.readFileSync(manifestPath, "utf8")) as unknown,
        manifestPath,
      );
      const finalDir = path.join(pluginsDir, manifest.id);
      fs.rmSync(finalDir, { recursive: true, force: true });
      fs.renameSync(tempDir, finalDir);
      this.scan();
      const record = this.plugins.get(manifest.id);
      if (!record) {
        throw new InternalError("Cloned plugin failed to register", "PLUGIN_GIT_003");
      }
      log.info("Installed plugin from Git", { pluginId: manifest.id, repoUrl });
      return record;
    } catch (error) {
      fs.rmSync(tempDir, { recursive: true, force: true });
      if (error instanceof BadRequestError || error instanceof InternalError) throw error;
      throw new InternalError("Failed to clone plugin repository", "PLUGIN_GIT_004", error);
    }
  }

  public startHotReloadWatcher(): void {
    if (this.watcher) return;
    const pluginsDir = this.getPluginsDir();
    this.watcher = fs.watch(pluginsDir, { recursive: true }, (_event, filename) => {
      if (!filename) return;
      const pluginId = filename.split(path.sep)[0];
      if (!pluginId || pluginId.startsWith("_tmp_")) return;
      if (DEBUG) log.debug("Detected plugin file change", { pluginId, filename });
      const existing = this.plugins.get(pluginId);
      this.scan();
      if (existing?.enabled) {
        void this.loadPlugin(pluginId)
          .then(() => {
            this.events.emit("t3pro.plugins_changed", this.getRendererBundles());
          })
          .catch((err) => {
            log.warn("Hot reload failed", { pluginId, error: String(err) });
          });
      } else {
        this.events.emit("t3pro.plugins_changed", this.getRendererBundles());
      }
    });
  }

  public async deletePlugin(pluginId: string): Promise<void> {
    const record = this.plugins.get(pluginId);
    if (record?.active) {
      await this.unloadPlugin(pluginId);
    }
    const pluginsRoot = path.resolve(this.getPluginsDir());
    const targetDir = path.resolve(record ? record.dir : path.join(pluginsRoot, pluginId));
    const rel = path.relative(pluginsRoot, targetDir);
    if (rel && !rel.startsWith("..") && !path.isAbsolute(rel) && fs.existsSync(targetDir)) {
      fs.rmSync(targetDir, { recursive: true, force: true });
    }
    this.plugins.delete(pluginId);

    const enabledMap = config.get<Record<string, boolean>>("plugins.enabled", {});
    if (Object.prototype.hasOwnProperty.call(enabledMap, pluginId)) {
      config.updateUserSettings({ plugins: { enabled: { [pluginId]: undefined } } });
    }
    this.scan();
    this.events.emit("t3pro.plugins_changed", this.getRendererBundles());
  }

  public stopHotReloadWatcher(): void {
    this.watcher?.close();
    this.watcher = null;
  }

  public async invokeRpc(fullMethod: string, payload: unknown): Promise<unknown> {
    const handler = this.customRpcs.get(fullMethod);
    if (!handler) {
      throw new NotFoundError(`Plugin RPC not found: ${fullMethod}`, "PLUGIN_RPC_404");
    }
    return handler(payload);
  }

  public getPluginSettings(pluginId: string): Record<string, unknown> {
    const record = this.plugins.get(pluginId);
    const saved = config.get<Record<string, unknown>>(`plugins.configs.${pluginId}`, {});
    const defaults: Record<string, unknown> = {};
    if (record?.manifest.settings) {
      for (const [k, field] of Object.entries(record.manifest.settings)) {
        defaults[k] = field.default;
      }
    }
    return { ...defaults, ...saved };
  }

  public setPluginSetting(pluginId: string, key: string, value: unknown): void {
    config.updateUserSettings({
      plugins: {
        configs: {
          [pluginId]: { [key]: value },
        },
      },
    });
    this.events.emit("t3pro.plugin_settings_changed", { pluginId, key, value });
  }

  public getRendererBundles(): RendererPluginBundle[] {
    return this.list().map((record) => {
      let clientCode: string | undefined;
      let themeCss: string | undefined;
      if (record.enabled) {
        if (record.manifest.entry?.client) {
          const clientPath = path.resolve(record.dir, record.manifest.entry.client);
          if (fs.existsSync(clientPath)) {
            clientCode = fs.readFileSync(clientPath, "utf8");
          }
        }
        if (record.manifest.entry?.theme) {
          const themePath = path.resolve(record.dir, record.manifest.entry.theme);
          if (fs.existsSync(themePath)) {
            themeCss = fs.readFileSync(themePath, "utf8");
          }
        }
      }
      return {
        manifest: record.manifest,
        enabled: record.enabled,
        active: record.active,
        ...(record.lastError ? { lastError: record.lastError } : {}),
        ...(clientCode !== undefined ? { clientCode } : {}),
        ...(themeCss !== undefined ? { themeCss } : {}),
        settings: this.getPluginSettings(record.manifest.id),
      };
    });
  }

  private assertPermission(record: LoadedPluginRecord, perm: PluginPermission): void {
    if (!record.manifest.permissions.includes(perm)) {
      throw new BadRequestError(
        `Plugin "${record.manifest.id}" lacks required permission "${perm}"`,
        "PLUGIN_PERM_403",
      );
    }
  }

  private createScopedStorage(pluginId: string): PluginScopedStorage {
    const dataDir = path.join(path.dirname(this.getPluginsDir()), "plugin-data");
    const filePath = path.join(dataDir, `${pluginId}.json`);
    const readStore = (): Record<string, unknown> => {
      try {
        if (!fs.existsSync(filePath)) return {};
        return JSON.parse(fs.readFileSync(filePath, "utf8")) as Record<string, unknown>;
      } catch {
        return {};
      }
    };
    const writeStore = (store: Record<string, unknown>) => {
      fs.mkdirSync(dataDir, { recursive: true });
      fs.writeFileSync(filePath, JSON.stringify(store, null, 2), "utf8");
    };
    return {
      get: <T = unknown>(key: string, fallback?: T): T => {
        const store = readStore();
        return (key in store ? store[key] : fallback) as T;
      },
      set: (key: string, value: unknown) => {
        const store = readStore();
        store[key] = value;
        writeStore(store);
      },
      delete: (key: string) => {
        const store = readStore();
        delete store[key];
        writeStore(store);
      },
    };
  }

  private async recordPluginFault(pluginId: string, context: string, error: unknown): Promise<void> {
    const record = this.plugins.get(pluginId);
    if (!record) return;
    const message = error instanceof Error ? error.stack || error.message : String(error);
    record.errorCount = (record.errorCount ?? 0) + 1;
    record.lastError = `${context}: ${message}`;
    log.error("Plugin runtime fault", { pluginId, context, errorCount: record.errorCount, error: message });
    this.events.emit("t3pro.plugin_faulted", { pluginId, error: record.lastError });
    if (record.errorCount >= MAX_CONSECUTIVE_FAULTS) {
      log.warn("Auto-disabling plugin after repeated faults", { pluginId });
      await this.togglePlugin(pluginId, false);
    }
  }
}

export const pluginManager = new PluginManager();
