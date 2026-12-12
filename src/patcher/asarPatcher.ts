import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createPackageWithOptions, extractAll, listPackage } from "@electron/asar";
import { config } from "../core/config.js";
import { createLogger } from "../core/logger.js";
import {
  BadRequestError,
  ConflictError,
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
  const metaSrc = path.join(projectRoot, "dist", "t3pro-meta.json");
  if (fs.existsSync(metaSrc)) {
    fs.copyFileSync(metaSrc, path.join(targetDir, "t3pro-meta.json"));
  }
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
    const assertInsideRoot = (root, relPath) => {
      if (typeof root !== "string" || !root.trim()) throw new Error("Invalid workspace root");
      const realRoot = fs.realpathSync(root);
      const parsed = path.parse(realRoot);
      if (realRoot === parsed.root || new RegExp("^([a-z]:\\\\windows|/etc|/usr|/system)$", "i").test(realRoot)) {
        throw new Error("Refusing system/drive root");
      }
      const cleanRel = typeof relPath === "string" ? relPath : "";
      const target = path.resolve(realRoot, cleanRel);
      if (target !== realRoot && !target.startsWith(realRoot + path.sep)) {
        throw new Error("Path escapes workspace root");
      }
      if (fs.existsSync(target)) {
        const realTarget = fs.realpathSync(target);
        if (realTarget !== realRoot && !realTarget.startsWith(realRoot + path.sep)) {
          throw new Error("Symlink escapes workspace root");
        }
      }
      return { realRoot, target };
    };
    electron.ipcMain.handle("t3pro:fs:readDir", async (_e, { root, relPath }) => {
      const { realRoot, target } = assertInsideRoot(root, relPath || ".");
      const entries = fs.readdirSync(target, { withFileTypes: true });
      return entries
        .filter((e) => e.name !== ".git" && e.name !== "node_modules")
        .map((e) => ({
          name: e.name,
          path: path.relative(realRoot, path.join(target, e.name)).split(path.sep).join("/"),
          kind: e.isDirectory() ? "directory" : "file",
        }))
        .sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === "directory" ? -1 : 1));
    });
    electron.ipcMain.handle("t3pro:fs:readFile", async (_e, { root, relPath }) => {
      const { target } = assertInsideRoot(root, relPath);
      return fs.readFileSync(target, "utf8");
    });
    electron.ipcMain.handle("t3pro:fs:writeFile", async (_e, { root, relPath, contents }) => {
      const { target } = assertInsideRoot(root, relPath);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, typeof contents === "string" ? contents : "", "utf8");
      return true;
    });
    electron.ipcMain.handle("t3pro:fs:createFile", async (_e, { root, relPath }) => {
      const { target } = assertInsideRoot(root, relPath);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      if (!fs.existsSync(target)) fs.writeFileSync(target, "", "utf8");
      return true;
    });
    electron.ipcMain.handle("t3pro:fs:mkdir", async (_e, { root, relPath }) => {
      const { target } = assertInsideRoot(root, relPath);
      fs.mkdirSync(target, { recursive: true });
      return true;
    });
    electron.ipcMain.handle("t3pro:fs:rename", async (_e, { root, oldRelPath, newRelPath }) => {
      const src = assertInsideRoot(root, oldRelPath);
      const dst = assertInsideRoot(root, newRelPath);
      fs.mkdirSync(path.dirname(dst.target), { recursive: true });
      fs.renameSync(src.target, dst.target);
      return true;
    });
    electron.ipcMain.handle("t3pro:fs:delete", async (_e, { root, relPath }) => {
      const { realRoot, target } = assertInsideRoot(root, relPath);
      if (target === realRoot) throw new Error("Cannot delete workspace root");
      fs.rmSync(target, { recursive: true, force: true });
      return true;
    });
    electron.ipcMain.handle("t3pro:fs:copy", async (_e, { root, srcRelPath, destRelPath }) => {
      const src = assertInsideRoot(root, srcRelPath);
      const dst = assertInsideRoot(root, destRelPath);
      fs.mkdirSync(path.dirname(dst.target), { recursive: true });
      fs.cpSync(src.target, dst.target, { recursive: true });
      return true;
    });
    electron.ipcMain.handle("t3pro:fs:openTerminal", async (_e, { root, relPath }) => {
      const { target } = assertInsideRoot(root, relPath || ".");
      const dir = fs.statSync(target).isDirectory() ? target : path.dirname(target);
      if (process.platform === "win32") {
        cp.spawn("cmd.exe", ["/c", "start", "powershell.exe", "-NoExit", "-Command", "Set-Location -LiteralPath '" + dir.replace(/'/g, "''") + "'"], { detached: true, stdio: "ignore" }).unref();
      } else if (process.platform === "darwin") {
        cp.spawn("open", ["-a", "Terminal", dir], { detached: true, stdio: "ignore" }).unref();
      } else {
        cp.spawn("x-terminal-emulator", [], { cwd: dir, detached: true, stdio: "ignore" }).unref();
      }
      return true;
    });
    electron.ipcMain.handle("t3pro:notify", async (_e, { title, body }) => {
      if (electron.Notification && electron.Notification.isSupported()) {
        new electron.Notification({ title: String(title || "T3 Pro"), body: String(body || "") }).show();
        return true;
      }
      return false;
    });
    electron.ipcMain.handle("t3pro:openExternal", async (_e, url) => {
      if (electron.shell && typeof url === "string" && (url.startsWith("https://") || url.startsWith("http://"))) {
        await electron.shell.openExternal(url);
        return true;
      }
      return false;
    });
    const fetchFn =
      electron.net && typeof electron.net.fetch === "function"
        ? electron.net.fetch.bind(electron.net)
        : fetch;
    const readLocalMeta = () => {
      try {
        const metaPath = path.join(runtimeDir, "t3pro-meta.json");
        if (fs.existsSync(metaPath)) return JSON.parse(fs.readFileSync(metaPath, "utf8"));
      } catch {}
      return { version: "1.0.0", channel: "stable" };
    };
    electron.ipcMain.handle("t3pro:checkUpdates", async () => {
      const meta = readLocalMeta();
      const channel = meta.channel === "dev" ? "dev" : "stable";
      const tag = channel === "dev" ? "dev-latest" : "latest";
      try {
        const res = await fetchFn("https://github.com/N1N4U/t3pro/releases/download/" + tag + "/latest.json", {
          headers: { "User-Agent": "t3pro-updater" },
        });
        if (!res.ok) return { error: "HTTP " + res.status };
        const remote = await res.json();
        return {
          ...remote,
          currentVersion: meta.version,
          channel,
          updateAvailable: Boolean(remote && remote.version && remote.version !== meta.version),
        };
      } catch (err) {
        return { error: err instanceof Error ? err.message : String(err) };
      }
    });
    electron.ipcMain.handle("t3pro:applyUpdate", (_e, p) => {
      const { spawn } = require("node:child_process");
      const meta = readLocalMeta();
      const channel = (p && p.channel === "dev") || meta.channel === "dev" ? "dev" : "main";
      if (process.platform === "win32") {
        const psCmd = (channel === "dev" ? '$env:T3PRO_CHANNEL="dev"; ' : "") +
          "irm https://raw.githubusercontent.com/N1N4U/t3pro/" + channel + "/install.ps1 | iex";
        spawn("cmd.exe", ["/c", "start", "powershell", "-NoExit", "-Command", psCmd], {
          detached: true,
          stdio: "ignore",
        }).unref();
        return true;
      }
      const shCmd = (channel === "dev" ? "T3PRO_CHANNEL=dev " : "") +
        "curl -fsSL https://raw.githubusercontent.com/N1N4U/t3pro/" + channel + "/install.sh | bash";
      if (process.platform === "darwin") {
        spawn("osascript", ["-e", 'tell application "Terminal" to do script "' + shCmd.replace(/"/g, '\\"') + '"', "-e", 'tell application "Terminal" to activate'], {
          detached: true,
          stdio: "ignore",
        }).unref();
        return true;
      }
      spawn("sh", ["-c", 'for t in x-terminal-emulator gnome-terminal konsole xfce4-terminal xterm; do if command -v "$t" >/dev/null 2>&1; then exec "$t" -e bash -lc "$T3PRO_UPDATE_CMD; exec bash"; fi; done'], {
        detached: true,
        stdio: "ignore",
        env: { ...process.env, T3PRO_UPDATE_CMD: shCmd },
      }).unref();
      return true;
    });
    electron.ipcMain.handle("t3pro:plugins:readReadme", async (_e, p) => {
      if (!p || typeof p.pluginId !== "string") return "";
      const installedReadme = path.join(pluginsDir, p.pluginId, "README.md");
      if (fs.existsSync(installedReadme)) return fs.readFileSync(installedReadme, "utf8");
      if (typeof p.readmeUrl === "string" && p.readmeUrl.startsWith("https://")) {
        try {
          const res = await fetchFn(p.readmeUrl);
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
        const res = await fetchFn(p.rawBaseUrl.replace(new RegExp("/$"), "") + "/" + file);
        if (!res.ok) {
          throw new Error("Failed to download " + file + " (HTTP " + res.status + ")");
        }
        fs.writeFileSync(path.join(destDir, file), await res.text(), "utf8");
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

export async function getPatchStatus(installation: T3CodeInstallation): Promise<PatchStatus> {
  const backupDir = getBackupDir(installation);
  const markerPath = path.join(backupDir, MARKER_FILENAME);
  const hasBackup =
    fs.existsSync(path.join(backupDir, "app.asar.bak")) ||
    fs.existsSync(path.join(backupDir, "index.html.bak"));

  if (!fs.existsSync(markerPath)) {
    return { patched: false, marker: null, hasBackup };
  }

  const marker = JSON.parse(fs.readFileSync(markerPath, "utf8")) as PatchMarker;
  return { patched: true, marker, hasBackup };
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
      const currentFiles = listPackage(installation.appAsarPath, { isPack: false });
      const isCurrentlyPatched = currentFiles.some((f) => f.includes("t3pro-bootstrap.cjs"));

      if (!isCurrentlyPatched || !fs.existsSync(appBackupPath)) {
        fs.copyFileSync(installation.appAsarPath, appBackupPath);
        log.info("Backed up unpatched app.asar", { appBackupPath });

        const origUnpackedDir = `${installation.appAsarPath}.unpacked`;
        const backupUnpackedDir = `${appBackupPath}.unpacked`;
        if (fs.existsSync(origUnpackedDir)) {
          fs.rmSync(backupUnpackedDir, { recursive: true, force: true });
          fs.cpSync(origUnpackedDir, backupUnpackedDir, { recursive: true });
          log.info("Backed up unpatched app.asar.unpacked", { backupUnpackedDir });
        }
      }
      onProgress?.(28, "Backed up original app.asar");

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
            fs.cpSync(origServerUnpacked, backupServerUnpacked, { recursive: true });
          }
        }

        const projectRoot = config.get<string>("paths.projectRoot");
        const builtServerDist = path.join(projectRoot, "t3code", "apps", "server", "dist");
        const builtWebDist = path.join(projectRoot, "t3code", "apps", "web", "dist");
        if (fs.existsSync(builtServerDist) && fs.existsSync(builtWebDist)) {
          const serverStageDir = fs.mkdtempSync(path.join(os.tmpdir(), "t3pro-server-asar-"));
          try {
            onProgress?.(72, "Extracting server.asar");
            extractAll(serverBackupPath, serverStageDir);

            onProgress?.(80, "Injecting native Code Mode & RPCs into server.asar");
            const targetServerDist = path.join(serverStageDir, "apps", "server", "dist");
            const targetClientDist = path.join(targetServerDist, "client");
            fs.cpSync(builtServerDist, targetServerDist, { recursive: true });
            fs.rmSync(targetClientDist, { recursive: true, force: true });
            fs.cpSync(builtWebDist, targetClientDist, { recursive: true });
            fs.writeFileSync(
              path.join(serverStageDir, ".t3pro-server-patched.json"),
              JSON.stringify({ version }),
              "utf8",
            );

            onProgress?.(92, "Repacking server.asar");
            await createPackageWithOptions(serverStageDir, installation.serverAsarPath, {
              unpack: "*.{node,exe,dll,dylib,so}",
            });
          } finally {
            fs.rmSync(serverStageDir, { recursive: true, force: true });
          }
        }
      }

      const stageDir = fs.mkdtempSync(path.join(os.tmpdir(), "t3pro-asar-"));
      try {
        onProgress?.(45, "Extracting app.asar");
        extractAll(appBackupPath, stageDir);

        onProgress?.(65, "Injecting T3 Pro runtime & IDE Mode");
        const pkgJsonPath = path.join(stageDir, "package.json");
        let mainDir = path.join(stageDir, "dist-electron");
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

        const projectRoot = config.get<string>("paths.projectRoot");
        const builtDesktopDist = path.join(
          projectRoot,
          "t3code",
          "apps",
          "desktop",
          "dist-electron",
        );
        if (fs.existsSync(builtDesktopDist)) {
          fs.cpSync(builtDesktopDist, mainDir, {
            recursive: true,
            filter: (src) => !src.endsWith(".map"),
          });
          const rootDesktopDist = path.join(stageDir, "dist-electron");
          if (path.resolve(rootDesktopDist) !== path.resolve(mainDir) && fs.existsSync(rootDesktopDist)) {
            fs.cpSync(builtDesktopDist, rootDesktopDist, {
              recursive: true,
              filter: (src) => !src.endsWith(".map"),
            });
          }
        }

        fs.mkdirSync(mainDir, { recursive: true });
        const runtimeDir = path.join(stageDir, "t3pro-runtime");
        copyInjectedAssets(runtimeDir);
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

        const candidateHtmls = [
          path.join(stageDir, "dist", "index.html"),
          path.join(stageDir, "apps", "web", "dist", "index.html"),
          path.join(stageDir, "index.html"),
        ];
        for (const htmlPath of candidateHtmls) {
          if (fs.existsSync(htmlPath)) {
            const relRuntime = path
              .relative(path.dirname(htmlPath), runtimeDir)
              .replace(/\\/g, "/");
            const prefix = relRuntime.startsWith(".") ? relRuntime : `./${relRuntime}`;
            const updatedHtml = injectHtml(
              fs.readFileSync(htmlPath, "utf8"),
              buildInjectedWebSnippet(prefix),
            );
            fs.writeFileSync(htmlPath, updatedHtml, "utf8");
          }
        }

        onProgress?.(85, "Repacking app.asar");
        await createPackageWithOptions(stageDir, installation.appAsarPath, {
          unpack: "*.{node,exe,dll,dylib,so}",
        });
      } finally {
        fs.rmSync(stageDir, { recursive: true, force: true });
      }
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
    onProgress?.(100, "T3 Pro patch applied");
    log.info("T3 Pro patch installed successfully", { rootDir: installation.rootDir, version });
    return marker;
  } catch (error) {
    if (DEBUG) log.debug("Install patch error", { error: String(error) });
    if (error instanceof BadRequestError) throw error;
    const code = (error as NodeJS.ErrnoException | undefined)?.code;
    if (code === "EBUSY" || code === "EPERM" || code === "EACCES") {
      throw new ConflictError(
        "T3 Code is currently running and locking app.asar. Close T3 Code completely, then re-run install.",
        "PATCH_LOCKED",
        error,
      );
    }
    throw new InternalError("Failed to install T3 Pro patch", "PATCH_002", error);
  }
}

async function tryDownloadOfficialAsars(
  appAsarPath: string,
  serverAsarPath?: string,
): Promise<boolean> {
  try {
    const tmpStage = fs.mkdtempSync(path.join(os.tmpdir(), "t3pro-ver-"));
    let version = "";
    try {
      extractAll(appAsarPath, tmpStage);
      const pkgPath = path.join(tmpStage, "package.json");
      if (fs.existsSync(pkgPath)) {
        const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8")) as { version?: string };
        version = pkg.version ?? "";
      }
    } finally {
      fs.rmSync(tmpStage, { recursive: true, force: true });
    }
    if (!version) return false;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(
      `https://api.github.com/repos/pingdotgg/t3code/releases/tags/v${version}`,
      { headers: { "User-Agent": "t3pro-uninstaller" }, signal: controller.signal },
    );
    clearTimeout(timer);
    if (!res.ok) return false;

    const release = (await res.json()) as {
      assets?: Array<{ name: string; browser_download_url: string }>;
    };
    const appAsset = release.assets?.find((a) => a.name === "app.asar");
    if (!appAsset) return false;

    const appRes = await fetch(appAsset.browser_download_url);
    if (!appRes.ok) return false;
    fs.writeFileSync(appAsarPath, Buffer.from(await appRes.arrayBuffer()));

    if (serverAsarPath) {
      const serverAsset = release.assets?.find((a) => a.name === "server.asar");
      if (serverAsset) {
        const srvRes = await fetch(serverAsset.browser_download_url);
        if (srvRes.ok) {
          fs.writeFileSync(serverAsarPath, Buffer.from(await srvRes.arrayBuffer()));
        }
      }
    }
    log.info("Restored official T3 Code ASARs from GitHub release", { version });
    return true;
  } catch {
    return false;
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
    const restoredFromGithub = await tryDownloadOfficialAsars(
      installation.appAsarPath,
      installation.serverAsarPath,
    );
    if (!restoredFromGithub) {
      if (!fs.existsSync(appBackupPath)) {
        throw new NotFoundError("No app.asar backup found to restore", "UNINSTALL_001");
      }
      fs.copyFileSync(appBackupPath, installation.appAsarPath);
      const backupUnpackedDir = `${appBackupPath}.unpacked`;
      if (fs.existsSync(backupUnpackedDir)) {
        fs.cpSync(backupUnpackedDir, `${installation.appAsarPath}.unpacked`, { recursive: true });
      }
      if (installation.serverAsarPath && fs.existsSync(serverBackupPath)) {
        fs.copyFileSync(serverBackupPath, installation.serverAsarPath);
        const backupServerUnpacked = `${serverBackupPath}.unpacked`;
        if (fs.existsSync(backupServerUnpacked)) {
          fs.cpSync(backupServerUnpacked, `${installation.serverAsarPath}.unpacked`, { recursive: true });
        }
      }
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
    log.info("Uninstalled T3 Pro patches while preserving saved config/plugins");
  }
}
