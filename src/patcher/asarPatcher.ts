import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createPackageWithOptions, extractAll, getRawHeader, listPackage, uncache } from "@electron/asar";
import { config } from "../core/config.js";
import { createLogger } from "../core/logger.js";
import { fixOwnership } from "../core/ownership.js";
import {
  AppError,
  BadRequestError,
  ConflictError,
  ForbiddenError,
  InternalError,
  NotFoundError,
} from "../shared/errors/AppError.js";
import type { T3CodeInstallation } from "./locator.js";

const DEBUG = false;
const log = createLogger("patcher");

export interface PatchMarker {
  readonly t3proVersion: string;
  readonly patchedAt: string;
  readonly installationKind: T3CodeInstallation["kind"];
  readonly backupDir: string;
}

export interface PatchStatus {
  readonly patched: boolean;
  readonly marker: PatchMarker | null;
  readonly hasBackup: boolean;
}

const MARKER_FILENAME = ".t3pro-patched.json";
const WEB_INJECT_START = "<!-- T3PRO:START -->";
const WEB_INJECT_END = "<!-- T3PRO:END -->";

function computeBackupKey(rootDir: string): string {
  return crypto.createHash("sha256").update(path.resolve(rootDir)).digest("hex").slice(0, 12);
}

export function getBackupDir(installation: T3CodeInstallation): string {
  const backupsRoot = config.get<string>("paths.backupsDir");
  return path.join(backupsRoot, computeBackupKey(installation.rootDir));
}

function buildInjectedWebSnippet(runtimeDirUrl: string): string {
  return [
    WEB_INJECT_START,
    `<script type="module" src="${runtimeDirUrl}/t3pro-client.js"></script>`,
    `<link rel="stylesheet" href="${runtimeDirUrl}/t3pro-styles.css" />`,
    WEB_INJECT_END,
  ].join("\n");
}

function injectHtml(html: string, snippet: string): string {
  const stripped = stripHtmlInjection(html);
  if (stripped.includes("</head>")) {
    return stripped.replace("</head>", `${snippet}\n</head>`);
  }
  if (stripped.includes("</body>")) {
    return stripped.replace("</body>", `${snippet}\n</body>`);
  }
  return `${stripped}\n${snippet}\n`;
}

function stripHtmlInjection(html: string): string {
  const startIdx = html.indexOf(WEB_INJECT_START);
  const endIdx = html.indexOf(WEB_INJECT_END);
  if (startIdx === -1 || endIdx === -1 || endIdx < startIdx) {
    return html;
  }
  const before = html.slice(0, startIdx).replace(/\s+$/, "");
  const after = html.slice(endIdx + WEB_INJECT_END.length).replace(/^\s+/, "");
  return `${before}\n${after}`;
}

function copyInjectedAssets(targetDir: string): void {
  const projectRoot = config.get<string>("paths.projectRoot");
  const distDir = path.join(projectRoot, "dist", "injected");
  const srcFallbackDir = path.join(projectRoot, "src", "injected");
  const sourceDir = fs.existsSync(distDir) ? distDir : srcFallbackDir;

  fs.mkdirSync(targetDir, { recursive: true });
  for (const fileName of ["t3pro-client.js", "t3pro-styles.css"]) {
    const srcFile = path.join(sourceDir, fileName);
    if (fs.existsSync(srcFile)) {
      if (fileName === "t3pro-client.js") {
        const rawJs = fs
          .readFileSync(srcFile, "utf8")
          .replace(/^\s*export\s*\{\s*\};?\s*$/gm, "");
        fs.writeFileSync(path.join(targetDir, fileName), `(() => {\n${rawJs}\n})();\n`, "utf8");
      } else {
        fs.copyFileSync(srcFile, path.join(targetDir, fileName));
      }
    }
  }
}

function createMainBootstrapCode(runtimeDirFromMain: string): string {
  const normalizedRel = runtimeDirFromMain.replace(/\\/g, "/");
  return `// T3 Pro Main Process Bootstrap & Shared Node Plugin Host (Unofficial Community Mod)
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { pathToFileURL } = require("node:url");
const { EventEmitter } = require("node:events");
try {
  const t3proHome = process.env.T3PRO_HOME || path.join(os.homedir(), ".t3pro");
  const pluginsDir = path.join(t3proHome, "plugins");
  const dataDir = path.join(t3proHome, "plugin-data");
  const settingsPath = path.join(t3proHome, "settings.json");
  fs.mkdirSync(pluginsDir, { recursive: true });
  fs.mkdirSync(dataDir, { recursive: true });
  process.env.T3PRO_ACTIVE = "1";

  const electron = require("electron");
  const runtimeDir = path.resolve(__dirname, ${JSON.stringify(normalizedRel)});
  const cssPath = path.join(runtimeDir, "t3pro-styles.css");
  const jsPath = path.join(runtimeDir, "t3pro-client.js");

  const hostEvents = new EventEmitter();
  const pluginRecords = new Map();
  const pluginRpcs = new Map();
  const MAX_FAULTS = 3;

  function readUserSettings() {
    try {
      if (!fs.existsSync(settingsPath)) return {};
      return JSON.parse(fs.readFileSync(settingsPath, "utf8")) || {};
    } catch {
      return {};
    }
  }

  function writeUserSettings(next) {
    try {
      fs.mkdirSync(t3proHome, { recursive: true });
      fs.writeFileSync(settingsPath, JSON.stringify(next, null, 2), "utf8");
    } catch {}
  }

  function broadcastToRenderers(channel, payload) {
    if (!electron || !electron.BrowserWindow) return;
    for (const win of electron.BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) {
        try {
          win.webContents.send("t3pro:event", { channel, payload });
        } catch {}
      }
    }
  }

  function createScopedStorage(pluginId) {
    const filePath = path.join(dataDir, pluginId + ".json");
    const readStore = () => {
      try {
        if (!fs.existsSync(filePath)) return {};
        return JSON.parse(fs.readFileSync(filePath, "utf8")) || {};
      } catch {
        return {};
      }
    };
    const writeStore = (store) => {
      fs.mkdirSync(dataDir, { recursive: true });
      fs.writeFileSync(filePath, JSON.stringify(store, null, 2), "utf8");
    };
    return {
      get: (key, fallback) => {
        const s = readStore();
        return key in s ? s[key] : fallback;
      },
      set: (key, value) => {
        const s = readStore();
        s[key] = value;
        writeStore(s);
      },
      delete: (key) => {
        const s = readStore();
        delete s[key];
        writeStore(s);
      },
    };
  }

  function getPluginSettings(pluginId, manifest) {
    const all = readUserSettings();
    const saved = (all.plugins && all.plugins.configs && all.plugins.configs[pluginId]) || {};
    const defaults = {};
    if (manifest && manifest.settings) {
      for (const [k, field] of Object.entries(manifest.settings)) {
        defaults[k] = field.default;
      }
    }
    return { ...defaults, ...saved };
  }

  function setPluginSetting(pluginId, key, value) {
    const all = readUserSettings();
    all.plugins = all.plugins || {};
    all.plugins.configs = all.plugins.configs || {};
    all.plugins.configs[pluginId] = { ...(all.plugins.configs[pluginId] || {}), [key]: value };
    writeUserSettings(all);
    hostEvents.emit("t3pro.plugin_settings_changed", { pluginId, key, value });
  }

  async function recordFault(pluginId, context, err) {
    const rec = pluginRecords.get(pluginId);
    if (!rec) return;
    const msg = err instanceof Error ? (err.stack || err.message) : String(err);
    rec.errorCount = (rec.errorCount || 0) + 1;
    rec.lastError = context + ": " + msg;
    broadcastToRenderers("t3pro:plugin:fault", { pluginId, error: rec.lastError });
    if (rec.errorCount >= MAX_FAULTS) {
      await togglePlugin(pluginId, false);
    }
  }

  async function unloadPlugin(pluginId) {
    const rec = pluginRecords.get(pluginId);
    if (!rec) return;
    if (typeof rec.cleanup === "function") {
      try { await rec.cleanup(); } catch {}
      rec.cleanup = null;
    }
    if (Array.isArray(rec.eventCleanups)) {
      for (const off of rec.eventCleanups) {
        try { off(); } catch {}
      }
      rec.eventCleanups = [];
    }
    for (const key of pluginRpcs.keys()) {
      if (key.startsWith(pluginId + ".")) pluginRpcs.delete(key);
    }
    rec.active = false;
  }

  async function loadPlugin(pluginId) {
    const rec = pluginRecords.get(pluginId);
    if (!rec) return null;
    if (rec.active) await unloadPlugin(pluginId);
    const serverEntry = rec.manifest.entry && rec.manifest.entry.server;
    if (serverEntry) {
      const entryPath = path.resolve(rec.dir, serverEntry);
      if (!fs.existsSync(entryPath)) {
        rec.lastError = "Server entry missing: " + entryPath;
        rec.active = false;
        return rec;
      }
      try {
        const mod = await import(pathToFileURL(entryPath).href + "?t=" + Date.now());
        const eventCleanups = [];
        const ctx = {
          pluginId,
          permissions: Array.isArray(rec.manifest.permissions) ? rec.manifest.permissions : [],
          logger: {
            info: (m, meta) => console.log("[t3pro:" + pluginId + "]", m, meta || ""),
            warn: (m, meta) => console.warn("[t3pro:" + pluginId + "]", m, meta || ""),
            error: (m, meta) => console.error("[t3pro:" + pluginId + "]", m, meta || ""),
            debug: () => {},
          },
          settings: {
            get: (key, fallback) => {
              const s = getPluginSettings(pluginId, rec.manifest);
              return key in s ? s[key] : fallback;
            },
            set: (key, value) => setPluginSetting(pluginId, key, value),
            getAll: () => getPluginSettings(pluginId, rec.manifest),
          },
          storage: createScopedStorage(pluginId),
          registerRpc: (method, handler) => {
            pluginRpcs.set(pluginId + "." + method, async (payload) => {
              try {
                const res = await handler(payload);
                rec.errorCount = 0;
                return res;
              } catch (err) {
                await recordFault(pluginId, "RPC " + method, err);
                throw err;
              }
            });
          },
          emitEvent: (event, payload) => {
            broadcastToRenderers("t3pro:plugin:event", { pluginId, event, payload });
          },
          events: hostEvents,
          onHostEvent: (event, handler) => {
            const wrapped = (payload) => {
              try {
                handler(payload);
                rec.errorCount = 0;
              } catch (err) {
                void recordFault(pluginId, "Event " + event, err);
              }
            };
            hostEvents.on(event, wrapped);
            const off = () => hostEvents.off(event, wrapped);
            eventCleanups.push(off);
            return off;
          },
          notifications: {
            send: (input) => {
              if (!ctx.permissions.includes("system:notify")) {
                throw new Error("Missing system:notify permission");
              }
              broadcastToRenderers("t3pro:plugin:notify", { pluginId, ...input });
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
          if (typeof cleanup === "function") rec.cleanup = cleanup;
        }
        rec.eventCleanups = eventCleanups;
      } catch (err) {
        rec.lastError = err instanceof Error ? (err.stack || err.message) : String(err);
        rec.active = false;
        broadcastToRenderers("t3pro:plugin:fault", { pluginId, error: rec.lastError });
        return rec;
      }
    }
    rec.active = true;
    rec.enabled = true;
    rec.errorCount = 0;
    rec.lastError = undefined;
    return rec;
  }

  async function togglePlugin(pluginId, enabled) {
    const rec = pluginRecords.get(pluginId);
    if (!rec) return null;
    const all = readUserSettings();
    all.plugins = all.plugins || {};
    all.plugins.enabled = { ...(all.plugins.enabled || {}), [pluginId]: enabled };
    writeUserSettings(all);
    if (enabled) {
      await loadPlugin(pluginId);
    } else {
      await unloadPlugin(pluginId);
      rec.enabled = false;
    }
    broadcastToRenderers("t3pro:plugins:updated", getRendererBundles());
    return rec;
  }

  async function deletePlugin(pluginId) {
    const rec = pluginRecords.get(pluginId);
    if (rec && rec.active) {
      await unloadPlugin(pluginId);
    }
    const targetDir = rec ? rec.dir : path.join(pluginsDir, pluginId);
    if (fs.existsSync(targetDir)) {
      fs.rmSync(targetDir, { recursive: true, force: true });
    }
    pluginRecords.delete(pluginId);
    const all = readUserSettings();
    if (all.plugins && all.plugins.enabled && Object.prototype.hasOwnProperty.call(all.plugins.enabled, pluginId)) {
      delete all.plugins.enabled[pluginId];
      writeUserSettings(all);
    }
    scanPlugins();
    broadcastToRenderers("t3pro:plugins:updated", getRendererBundles());
    return getRendererBundles();
  }

  function scanPlugins() {
    const all = readUserSettings();
    const safeMode = Boolean(all.core && all.core.safeMode);
    const enabledMap = (all.plugins && all.plugins.enabled) || {};
    const entries = fs.readdirSync(pluginsDir, { withFileTypes: true });
    const seen = new Set();
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith("_tmp_")) continue;
      const dir = path.join(pluginsDir, entry.name);
      const manifestPath = path.join(dir, "plugin.json");
      if (!fs.existsSync(manifestPath)) continue;
      try {
        const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
        if (!manifest || typeof manifest.id !== "string") continue;
        seen.add(manifest.id);
        const existing = pluginRecords.get(manifest.id);
        const enabled = safeMode ? false : enabledMap[manifest.id] !== false;
        pluginRecords.set(manifest.id, {
          manifest,
          dir,
          enabled,
          active: existing ? existing.active : false,
          cleanup: existing ? existing.cleanup : null,
          eventCleanups: existing ? existing.eventCleanups : [],
          errorCount: existing ? existing.errorCount : 0,
          lastError: existing ? existing.lastError : undefined,
        });
      } catch {}
    }
    for (const id of pluginRecords.keys()) {
      if (!seen.has(id)) {
        void unloadPlugin(id);
        pluginRecords.delete(id);
      }
    }
  }

  function getRendererBundles() {
    scanPlugins();
    const out = [];
    for (const rec of pluginRecords.values()) {
      let clientCode;
      let themeCss;
      if (rec.enabled && rec.manifest.entry) {
        if (rec.manifest.entry.client) {
          const cp = path.resolve(rec.dir, rec.manifest.entry.client);
          if (fs.existsSync(cp)) clientCode = fs.readFileSync(cp, "utf8");
        }
        if (rec.manifest.entry.theme) {
          const tp = path.resolve(rec.dir, rec.manifest.entry.theme);
          if (fs.existsSync(tp)) themeCss = fs.readFileSync(tp, "utf8");
        }
      }
      out.push({
        manifest: rec.manifest,
        enabled: rec.enabled,
        active: rec.active,
        lastError: rec.lastError,
        clientCode,
        themeCss,
        settings: getPluginSettings(rec.manifest.id, rec.manifest),
      });
    }
    return out;
  }

  if (electron && electron.ipcMain) {
    electron.ipcMain.handle("t3pro:plugins:list", () => getRendererBundles());
    electron.ipcMain.handle("t3pro:plugins:toggle", async (_e, p) => {
      if (!p || typeof p.pluginId !== "string") return null;
      await togglePlugin(p.pluginId, Boolean(p.enabled));
      return getRendererBundles();
    });
    electron.ipcMain.handle("t3pro:plugins:delete", async (_e, p) => {
      if (!p || typeof p.pluginId !== "string") return null;
      return deletePlugin(p.pluginId);
    });
    electron.ipcMain.handle("t3pro:plugins:setSetting", (_e, p) => {
      if (!p || typeof p.pluginId !== "string" || typeof p.key !== "string") return false;
      setPluginSetting(p.pluginId, p.key, p.value);
      return true;
    });
    electron.ipcMain.handle("t3pro:plugins:rpc", async (_e, p) => {
      if (!p || typeof p.pluginId !== "string" || typeof p.method !== "string") {
        throw new Error("Invalid RPC payload");
      }
      const fn = pluginRpcs.get(p.pluginId + "." + p.method);
      if (!fn) throw new Error("RPC not found: " + p.pluginId + "." + p.method);
      return fn(p.payload);
    });
    electron.ipcMain.handle("t3pro:plugins:openFolder", async () => {
      if (electron.shell) await electron.shell.openPath(pluginsDir);
      return pluginsDir;
    });
    electron.ipcMain.handle("t3pro:openExternal", async (_e, url) => {
      if (electron.shell && typeof url === "string" && (url.startsWith("https://") || url.startsWith("http://"))) {
        await electron.shell.openExternal(url);
        return true;
      }
      return false;
    });
    electron.ipcMain.handle("t3pro:checkUpdates", async () => {
      try {
        const res = await fetch("https://github.com/N1N4U/t3pro/releases/download/latest/latest.json", {
          headers: { "User-Agent": "t3pro-updater" },
        });
        if (!res.ok) return null;
        return await res.json();
      } catch {
        return null;
      }
    });
    electron.ipcMain.handle("t3pro:plugins:readReadme", async (_e, p) => {
      if (!p || typeof p.pluginId !== "string") return "";
      const installedReadme = path.join(pluginsDir, p.pluginId, "README.md");
      if (fs.existsSync(installedReadme)) return fs.readFileSync(installedReadme, "utf8");
      if (typeof p.readmeUrl === "string" && p.readmeUrl.startsWith("https://")) {
        try {
          const res = await fetch(p.readmeUrl);
          if (res.ok) return await res.text();
        } catch {}
      }
      return "";
    });
    electron.ipcMain.handle("t3pro:plugins:installCatalog", async (_e, p) => {
      if (!p || typeof p.id !== "string" || typeof p.rawBaseUrl !== "string") {
        throw new Error("Invalid catalog plugin payload");
      }
      const destDir = path.join(pluginsDir, p.id);
      fs.mkdirSync(destDir, { recursive: true });
      const files = Array.isArray(p.files) ? p.files : ["plugin.json", "README.md", "server.js", "ui.js"];
      for (const file of files) {
        const res = await fetch(p.rawBaseUrl.replace(new RegExp("/$"), "") + "/" + file);
        if (res.ok) {
          fs.writeFileSync(path.join(destDir, file), await res.text(), "utf8");
        }
      }
      scanPlugins();
      await loadPlugin(p.id);
      broadcastToRenderers("t3pro:plugins:updated", getRendererBundles());
      return getRendererBundles();
    });
    electron.ipcMain.handle("t3pro:workspace:emit", (_e, p) => {
      if (p && typeof p.event === "string") {
        hostEvents.emit(p.event, p.payload);
      }
      return true;
    });
  }

  if (electron && electron.app) {
    electron.app.whenReady().then(async () => {
      scanPlugins();
      for (const rec of pluginRecords.values()) {
        if (rec.enabled && !rec.active) {
          await loadPlugin(rec.manifest.id);
        }
      }
      try {
        fs.watch(pluginsDir, { recursive: true }, (_ev, filename) => {
          if (!filename) return;
          const pluginId = filename.split(path.sep)[0];
          if (!pluginId || pluginId.startsWith("_tmp_")) return;
          scanPlugins();
          const rec = pluginRecords.get(pluginId);
          if (rec && rec.enabled) {
            void loadPlugin(pluginId).then(() => {
              broadcastToRenderers("t3pro:plugins:updated", getRendererBundles());
            });
          } else {
            broadcastToRenderers("t3pro:plugins:updated", getRendererBundles());
          }
        });
      } catch {}
    });

    electron.app.on("browser-window-created", (_event, win) => {
      win.webContents.on("did-finish-load", () => {
        try {
          const url = win.webContents.getURL() || "";
          if (!url || url.startsWith("data:") || url.startsWith("devtools:")) return;
          if (fs.existsSync(cssPath)) {
            void win.webContents.insertCSS(fs.readFileSync(cssPath, "utf8"));
          }
          if (fs.existsSync(jsPath)) {
            void win.webContents.executeJavaScript(fs.readFileSync(jsPath, "utf8"), true);
          }
        } catch {}
      });
    });
  }
} catch {}
`;
}

function isAsarPatched(asarPath: string): boolean {
  if (!fs.existsSync(asarPath)) return false;
  try {
    const entries = listPackage(asarPath, { isPack: false });
    return entries.some((f) => f.includes("t3pro-bootstrap.cjs"));
  } catch {
    return false;
  }
}

function isWebDistPatched(webIndexPath: string): boolean {
  if (!fs.existsSync(webIndexPath)) return false;
  try {
    return fs.readFileSync(webIndexPath, "utf8").includes(WEB_INJECT_START);
  } catch {
    return false;
  }
}

export async function getPatchStatus(installation: T3CodeInstallation): Promise<PatchStatus> {
  const backupDir = getBackupDir(installation);
  const markerPath = path.join(backupDir, MARKER_FILENAME);
  const hasBackup =
    fs.existsSync(path.join(backupDir, "app.asar.bak")) ||
    fs.existsSync(path.join(backupDir, "index.html.bak"));

  const isTargetPatched =
    installation.kind === "desktop-asar" && installation.appAsarPath
      ? isAsarPatched(installation.appAsarPath)
      : installation.kind === "web-dist" && installation.webIndexPath
        ? isWebDistPatched(installation.webIndexPath)
        : false;

  if (!isTargetPatched) {
    return { patched: false, marker: null, hasBackup };
  }

  const marker = fs.existsSync(markerPath)
    ? (JSON.parse(fs.readFileSync(markerPath, "utf8")) as PatchMarker)
    : null;
  return { patched: true, marker, hasBackup };
}

interface T3CodePatchManifest {
  readonly version: number;
  readonly removedClientFiles?: readonly string[];
  readonly removedServerFiles?: readonly string[];
  readonly removedDesktopFiles?: readonly string[];
}

function readPatchManifest(t3codeRoot: string): T3CodePatchManifest | null {
  const manifestPath = path.join(t3codeRoot, "patch-manifest.json");
  if (!fs.existsSync(manifestPath)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as T3CodePatchManifest;
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

function removeListedRelativeFiles(baseDir: string, relativeFiles: readonly string[]): void {
  const resolvedBase = path.resolve(baseDir);
  for (const rel of relativeFiles) {
    if (!rel || path.isAbsolute(rel)) continue;
    const target = path.resolve(resolvedBase, rel);
    const check = path.relative(resolvedBase, target);
    if (!check || check.startsWith("..") || path.isAbsolute(check)) continue;
    fs.rmSync(target, { force: true });
  }
}

function applyDistOverlay(
  srcDir: string,
  targetDir: string,
  removedFiles: readonly string[] | undefined,
): void {
  if (!fs.existsSync(srcDir)) return;
  if (removedFiles !== undefined) {
    removeListedRelativeFiles(targetDir, removedFiles);
  } else {
    fs.rmSync(targetDir, { recursive: true, force: true });
  }
  fs.mkdirSync(targetDir, { recursive: true });
  fs.cpSync(srcDir, targetDir, {
    recursive: true,
    force: true,
    filter: (src) => !src.endsWith(".map"),
  });
}

function applyServerAndClientOverlay(
  stageDir: string,
  t3codeRoot: string,
  manifest: T3CodePatchManifest | null,
): boolean {
  const builtServerDist = path.join(t3codeRoot, "apps", "server", "dist");
  const builtWebDist = path.join(t3codeRoot, "apps", "web", "dist");
  if (!fs.existsSync(builtServerDist) && !fs.existsSync(builtWebDist)) {
    return false;
  }

  const targetServerDist = path.join(stageDir, "apps", "server", "dist");
  const targetClientDist = path.join(targetServerDist, "client");

  if (manifest) {
    if (fs.existsSync(builtServerDist)) {
      applyDistOverlay(builtServerDist, targetServerDist, manifest.removedServerFiles ?? []);
    }
    if (fs.existsSync(builtWebDist)) {
      applyDistOverlay(builtWebDist, targetClientDist, manifest.removedClientFiles ?? []);
    }
  } else {
    if (fs.existsSync(builtServerDist)) {
      fs.rmSync(targetServerDist, { recursive: true, force: true });
      fs.mkdirSync(targetServerDist, { recursive: true });
      fs.cpSync(builtServerDist, targetServerDist, {
        recursive: true,
        force: true,
        filter: (src) => !src.endsWith(".map"),
      });
    }
    if (fs.existsSync(builtWebDist)) {
      fs.rmSync(targetClientDist, { recursive: true, force: true });
      fs.mkdirSync(targetClientDist, { recursive: true });
      fs.cpSync(builtWebDist, targetClientDist, {
        recursive: true,
        force: true,
        filter: (src) => !src.endsWith(".map"),
      });
    }
  }
  return true;
}

function collectUnpackedPaths(asarPath: string): string[] {
  const unpacked: string[] = [];
  if (!fs.existsSync(asarPath)) return unpacked;
  try {
    const { header } = getRawHeader(asarPath);
    const visit = (node: Record<string, unknown>, prefix: string): void => {
      const files = node.files as Record<string, Record<string, unknown>> | undefined;
      if (files && typeof files === "object") {
        for (const [name, child] of Object.entries(files)) {
          const next = prefix ? `${prefix}/${name}` : name;
          if (child.unpacked === true && !child.files) {
            unpacked.push(next);
          } else {
            visit(child, next);
          }
        }
      }
    };
    visit(header as unknown as Record<string, unknown>, "");
  } catch {
    // Ignore unreadable ASAR headers
  }
  return unpacked;
}

function escapeGlobLiteral(value: string): string {
  return value.replace(/[?*[\]{}()!]/g, "\\$&");
}

function getAsarUnpackPattern(stageDir: string, extraUnpackedRelPaths: readonly string[] = []): string {
  const normalizedStage = escapeGlobLiteral(path.resolve(stageDir).replace(/\\/g, "/"));
  const patterns = new Set<string>([
    "*.node",
    "*.exe",
    "*.dll",
    "*.dylib",
    "*.so",
    "*.so.*",
    "spawn-helper",
  ]);
  if (os.platform() === "darwin") {
    for (const ext of ["otf", "ttf", "woff", "woff2", "glb"]) {
      patterns.add(`${normalizedStage}/apps/server/dist/client/assets/*.${ext}`);
    }
  }
  for (const rel of extraUnpackedRelPaths) {
    const cleanRel = rel.replace(/\\/g, "/").replace(/^\/+/, "");
    if (cleanRel) {
      patterns.add(`${normalizedStage}/${escapeGlobLiteral(cleanRel)}`);
    }
  }
  return `{${[...patterns].join(",")}}`;
}

function swapAsarAndUnpacked(stagedAsarPath: string, targetAsarPath: string): void {
  const stagedUnpacked = `${stagedAsarPath}.unpacked`;
  const targetUnpacked = `${targetAsarPath}.unpacked`;
  const prevAsar = `${targetAsarPath}.t3pro-prev`;
  const prevUnpacked = `${targetAsarPath}.t3pro-prev.unpacked`;
  const rollbacks: Array<{ from: string; to: string }> = [];

  fs.rmSync(prevAsar, { force: true });
  fs.rmSync(prevUnpacked, { recursive: true, force: true });

  try {
    if (fs.existsSync(targetAsarPath)) {
      fs.renameSync(targetAsarPath, prevAsar);
      rollbacks.push({ from: prevAsar, to: targetAsarPath });
    }
    if (fs.existsSync(targetUnpacked)) {
      fs.renameSync(targetUnpacked, prevUnpacked);
      rollbacks.push({ from: prevUnpacked, to: targetUnpacked });
    }
    fs.renameSync(stagedAsarPath, targetAsarPath);
    rollbacks.push({ from: targetAsarPath, to: stagedAsarPath });
    if (fs.existsSync(stagedUnpacked)) {
      fs.renameSync(stagedUnpacked, targetUnpacked);
      rollbacks.push({ from: targetUnpacked, to: stagedUnpacked });
    }
    fs.rmSync(prevAsar, { force: true });
    fs.rmSync(prevUnpacked, { recursive: true, force: true });
    uncache(targetAsarPath);
  } catch (err) {
    for (const step of rollbacks.reverse()) {
      try {
        if (fs.existsSync(step.from)) {
          fs.renameSync(step.from, step.to);
        }
      } catch {
        // Best-effort rollback
      }
    }
    throw err;
  }
}

async function packAsarAtomically(
  stageDir: string,
  targetAsarPath: string,
  unpackPattern: string,
): Promise<void> {
  const tmpAsarPath = `${targetAsarPath}.t3pro-tmp`;
  const tmpUnpacked = `${tmpAsarPath}.unpacked`;
  fs.rmSync(tmpAsarPath, { force: true });
  fs.rmSync(tmpUnpacked, { recursive: true, force: true });
  try {
    await createPackageWithOptions(stageDir, tmpAsarPath, { unpack: unpackPattern });
    swapAsarAndUnpacked(tmpAsarPath, targetAsarPath);
  } finally {
    fs.rmSync(tmpAsarPath, { force: true });
    fs.rmSync(tmpUnpacked, { recursive: true, force: true });
  }
}

function restoreAsarAtomically(backupAsarPath: string, targetAsarPath: string): void {
  const tmpAsarPath = `${targetAsarPath}.t3pro-tmp`;
  const tmpUnpacked = `${tmpAsarPath}.unpacked`;
  const backupUnpacked = `${backupAsarPath}.unpacked`;
  fs.rmSync(tmpAsarPath, { force: true });
  fs.rmSync(tmpUnpacked, { recursive: true, force: true });
  try {
    fs.copyFileSync(backupAsarPath, tmpAsarPath);
    if (fs.existsSync(backupUnpacked)) {
      fs.cpSync(backupUnpacked, tmpUnpacked, { recursive: true, verbatimSymlinks: true });
    }
    swapAsarAndUnpacked(tmpAsarPath, targetAsarPath);
  } finally {
    fs.rmSync(tmpAsarPath, { force: true });
    fs.rmSync(tmpUnpacked, { recursive: true, force: true });
  }
}

function resolveMainEntry(stageDir: string): { mainDir: string; mainFile: string | null } {
  const pkgJsonPath = path.join(stageDir, "package.json");
  const defaultMonorepoDir = path.join(stageDir, "apps", "desktop", "dist-electron");
  let mainDir = fs.existsSync(defaultMonorepoDir)
    ? defaultMonorepoDir
    : path.join(stageDir, "dist-electron");
  let mainFile: string | null = null;

  if (fs.existsSync(pkgJsonPath)) {
    const pkgJson = JSON.parse(fs.readFileSync(pkgJsonPath, "utf8")) as {
      main?: string;
    };
    if (pkgJson.main) {
      mainFile = path.join(stageDir, pkgJson.main);
      mainDir = path.dirname(mainFile);
    }
  }
  return { mainDir, mainFile };
}

function resolveMacAppBundlePath(installation: T3CodeInstallation): string | null {
  if (os.platform() !== "darwin") return null;
  let cur = path.resolve(installation.resourcesDir);
  for (let i = 0; i < 4; i++) {
    if (cur.endsWith(".app")) return cur;
    const parent = path.dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  return null;
}

function refreshMacSignatureIfNeeded(installation: T3CodeInstallation): void {
  const appBundle = resolveMacAppBundlePath(installation);
  if (!appBundle || !fs.existsSync(appBundle)) return;
  try {
    execFileSync("xattr", ["-cr", appBundle], { stdio: "ignore" });
  } catch {
    // Ignore missing/unsupported extended attributes
  }
  try {
    execFileSync(
      "codesign",
      ["--force", "--deep", "--preserve-metadata=entitlements,flags", "--sign", "-", appBundle],
      { stdio: "ignore" },
    );
    log.info("Applied ad-hoc macOS code signature (preserved entitlements)", { appBundle });
    return;
  } catch {
    // Fallback for bundles without existing entitlements/flags metadata
  }
  try {
    execFileSync("codesign", ["--force", "--deep", "--sign", "-", appBundle], { stdio: "ignore" });
    log.info("Applied ad-hoc macOS code signature", { appBundle });
  } catch (err) {
    log.warn("Failed to ad-hoc re-sign macOS app bundle", { appBundle, error: String(err) });
  }
}

export async function installPatch(
  installation: T3CodeInstallation,
  onProgress?: (percent: number, label: string) => void,
): Promise<PatchMarker> {
  const backupDir = getBackupDir(installation);
  fs.mkdirSync(backupDir, { recursive: true });
  const version = config.get<string>("app.version", "0.1.0");
  onProgress?.(10, "Preparing backup directory");

  try {
    if (installation.kind === "desktop-asar" && installation.appAsarPath) {
      const appBackupPath = path.join(backupDir, "app.asar.bak");
      const isCurrentlyPatched = isAsarPatched(installation.appAsarPath);

      if (!isCurrentlyPatched || !fs.existsSync(appBackupPath)) {
        fs.copyFileSync(installation.appAsarPath, appBackupPath);
        log.info("Backed up unpatched app.asar", { appBackupPath });

        const origUnpackedDir = `${installation.appAsarPath}.unpacked`;
        const backupUnpackedDir = `${appBackupPath}.unpacked`;
        if (fs.existsSync(origUnpackedDir)) {
          fs.rmSync(backupUnpackedDir, { recursive: true, force: true });
          fs.cpSync(origUnpackedDir, backupUnpackedDir, { recursive: true, verbatimSymlinks: true });
          log.info("Backed up unpatched app.asar.unpacked", { backupUnpackedDir });
        }
      }
      onProgress?.(28, "Backed up original app.asar");

      const projectRoot = config.get<string>("paths.projectRoot");
      const t3codeRoot = path.join(projectRoot, "t3code");
      const patchManifest = readPatchManifest(t3codeRoot);

      if (installation.serverAsarPath) {
        const serverBackupPath = path.join(backupDir, "server.asar.bak");
        const serverFiles = listPackage(installation.serverAsarPath, { isPack: false });
        const isServerPatched = serverFiles.some((f) => f.includes(".t3pro-server-patched.json"));

        if (!isServerPatched || !fs.existsSync(serverBackupPath)) {
          fs.copyFileSync(installation.serverAsarPath, serverBackupPath);
          log.info("Backed up unpatched server.asar", { serverBackupPath });
          const origServerUnpacked = `${installation.serverAsarPath}.unpacked`;
          const backupServerUnpacked = `${serverBackupPath}.unpacked`;
          if (fs.existsSync(origServerUnpacked)) {
            fs.rmSync(backupServerUnpacked, { recursive: true, force: true });
            fs.cpSync(origServerUnpacked, backupServerUnpacked, {
              recursive: true,
              verbatimSymlinks: true,
            });
          }
        }

        const builtServerDist = path.join(t3codeRoot, "apps", "server", "dist");
        const builtWebDist = path.join(t3codeRoot, "apps", "web", "dist");
        if (fs.existsSync(builtServerDist) || fs.existsSync(builtWebDist)) {
          const origServerUnpackedPaths = collectUnpackedPaths(serverBackupPath);
          const serverStageDir = fs.mkdtempSync(path.join(os.tmpdir(), "t3pro-server-asar-"));
          try {
            onProgress?.(72, "Extracting server.asar");
            extractAll(serverBackupPath, serverStageDir);

            onProgress?.(80, "Injecting native Code Mode & RPCs into server.asar");
            applyServerAndClientOverlay(serverStageDir, t3codeRoot, patchManifest);
            fs.writeFileSync(
              path.join(serverStageDir, ".t3pro-server-patched.json"),
              JSON.stringify({ version }),
              "utf8",
            );

            onProgress?.(92, "Repacking server.asar");
            const serverUnpackPattern = getAsarUnpackPattern(serverStageDir, origServerUnpackedPaths);
            await packAsarAtomically(serverStageDir, installation.serverAsarPath, serverUnpackPattern);
          } finally {
            fs.rmSync(serverStageDir, { recursive: true, force: true });
          }
        }
      }

      const origAppUnpackedPaths = collectUnpackedPaths(appBackupPath);
      const stageDir = fs.mkdtempSync(path.join(os.tmpdir(), "t3pro-asar-"));
      try {
        onProgress?.(45, "Extracting app.asar");
        extractAll(appBackupPath, stageDir);

        onProgress?.(65, "Injecting T3 Pro runtime & IDE Mode");
        const { mainDir, mainFile } = resolveMainEntry(stageDir);
        const builtDesktopDist = path.join(t3codeRoot, "apps", "desktop", "dist-electron");
        if (fs.existsSync(builtDesktopDist)) {
          if (patchManifest?.removedDesktopFiles) {
            removeListedRelativeFiles(mainDir, patchManifest.removedDesktopFiles);
          }
          fs.mkdirSync(mainDir, { recursive: true });
          fs.cpSync(builtDesktopDist, mainDir, {
            recursive: true,
            force: true,
            filter: (src) => !src.endsWith(".map"),
          });
        }

        // macOS and Linux bundle server + web inside app.asar rather than a separate server.asar.
        if (!installation.serverAsarPath) {
          applyServerAndClientOverlay(stageDir, t3codeRoot, patchManifest);
        }

        const runtimeDir = path.join(stageDir, "t3pro-runtime");
        copyInjectedAssets(runtimeDir);

        fs.mkdirSync(mainDir, { recursive: true });
        const relRuntimeFromMain = path.relative(mainDir, runtimeDir);
        fs.writeFileSync(
          path.join(mainDir, "t3pro-bootstrap.cjs"),
          createMainBootstrapCode(relRuntimeFromMain),
          "utf8",
        );

        if (mainFile && fs.existsSync(mainFile)) {
          const origMain = fs.readFileSync(mainFile, "utf8");
          if (!origMain.includes("t3pro-bootstrap.cjs")) {
            fs.writeFileSync(
              mainFile,
              `require("./t3pro-bootstrap.cjs");\n${origMain}`,
              "utf8",
            );
          }
        }

        onProgress?.(85, "Repacking app.asar");
        const appUnpackPattern = getAsarUnpackPattern(stageDir, origAppUnpackedPaths);
        await packAsarAtomically(stageDir, installation.appAsarPath, appUnpackPattern);
      } finally {
        fs.rmSync(stageDir, { recursive: true, force: true });
      }
      refreshMacSignatureIfNeeded(installation);
    } else if (installation.kind === "web-dist" && installation.webIndexPath) {
      const indexBackupPath = path.join(backupDir, "index.html.bak");
      if (!fs.existsSync(indexBackupPath)) {
        fs.copyFileSync(installation.webIndexPath, indexBackupPath);
        log.info("Backed up original index.html", { indexBackupPath });
      }
      onProgress?.(50, "Injecting T3 Pro web runtime");

      const webDir = path.dirname(installation.webIndexPath);
      const runtimeDir = path.join(webDir, "t3pro-runtime");
      copyInjectedAssets(runtimeDir);

      const originalHtml = fs.readFileSync(indexBackupPath, "utf8");
      const updatedHtml = injectHtml(originalHtml, buildInjectedWebSnippet("./t3pro-runtime"));
      fs.writeFileSync(installation.webIndexPath, updatedHtml, "utf8");
    } else {
      throw new BadRequestError("Unsupported installation kind", "PATCH_001");
    }

    const marker: PatchMarker = {
      t3proVersion: version,
      patchedAt: new Date().toISOString(),
      installationKind: installation.kind,
      backupDir,
    };
    fs.writeFileSync(path.join(backupDir, MARKER_FILENAME), `${JSON.stringify(marker, null, 2)}\n`, "utf8");
    fixOwnership(config.get<string>("paths.homeDir"));
    onProgress?.(100, "T3 Pro patch applied");
    log.info("T3 Pro patch installed successfully", { rootDir: installation.rootDir, version });
    return marker;
  } catch (error) {
    if (DEBUG) log.debug("Install patch error", { error: String(error) });
    if (error instanceof AppError) throw error;
    const code = (error as NodeJS.ErrnoException | undefined)?.code;
    if (code === "EACCES" || (code === "EPERM" && os.platform() !== "win32")) {
      throw new ForbiddenError(
        `Permission denied writing to ${installation.resourcesDir}. Re-run with elevated permissions (sudo) or fix directory ownership.`,
        "PATCH_PERM",
      );
    }
    if (code === "EBUSY" || code === "EPERM") {
      throw new ConflictError(
        "T3 Code is currently running and locking app.asar. Close T3 Code completely, then re-run install.",
        "PATCH_LOCKED",
        error,
      );
    }
    throw new InternalError("Failed to install T3 Pro patch", "PATCH_002", error);
  }
}

export async function uninstallPatch(
  installation: T3CodeInstallation,
  options: { keepConfig: boolean },
): Promise<void> {
  const backupDir = getBackupDir(installation);
  const appBackupPath = path.join(backupDir, "app.asar.bak");
  const serverBackupPath = path.join(backupDir, "server.asar.bak");
  const indexBackupPath = path.join(backupDir, "index.html.bak");

  if (installation.kind === "desktop-asar" && installation.appAsarPath) {
    const currentlyPatched = isAsarPatched(installation.appAsarPath);
    if (!currentlyPatched && fs.existsSync(installation.appAsarPath)) {
      log.warn("app.asar is already unpatched (likely updated by T3 Code); skipping restore to avoid downgrade");
    } else {
      if (!fs.existsSync(appBackupPath)) {
        throw new NotFoundError("No app.asar backup found to restore", "UNINSTALL_001");
      }
      restoreAsarAtomically(appBackupPath, installation.appAsarPath);
      if (installation.serverAsarPath && fs.existsSync(serverBackupPath)) {
        restoreAsarAtomically(serverBackupPath, installation.serverAsarPath);
      }
      refreshMacSignatureIfNeeded(installation);
    }
  } else if (installation.kind === "web-dist" && installation.webIndexPath) {
    if (fs.existsSync(indexBackupPath)) {
      fs.copyFileSync(indexBackupPath, installation.webIndexPath);
    } else {
      const current = fs.readFileSync(installation.webIndexPath, "utf8");
      fs.writeFileSync(installation.webIndexPath, stripHtmlInjection(current), "utf8");
    }
    const runtimeDir = path.join(path.dirname(installation.webIndexPath), "t3pro-runtime");
    fs.rmSync(runtimeDir, { recursive: true, force: true });
  }

  const markerPath = path.join(backupDir, MARKER_FILENAME);
  if (fs.existsSync(markerPath)) {
    fs.rmSync(markerPath, { force: true });
  }

  if (!options.keepConfig) {
    const homeDir = config.get<string>("paths.homeDir");
    fs.rmSync(homeDir, { recursive: true, force: true });
    log.info("Uninstalled T3 Pro and removed saved config/plugins", { homeDir });
  } else {
    fixOwnership(config.get<string>("paths.homeDir"));
    log.info("Uninstalled T3 Pro patches while preserving saved config/plugins");
  }
}
