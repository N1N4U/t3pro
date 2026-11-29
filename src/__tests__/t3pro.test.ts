import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createPackage, createPackageWithOptions, listPackage, uncache } from "@electron/asar";
import { afterEach, describe, expect, it } from "vitest";
import { config } from "../core/config.js";
import {
  createDirectory,
  createFile,
  deleteEntry,
  getTreeMarkdown,
  renameEntry,
} from "../ide/filesystemService.js";
import { getPatchStatus, installPatch, uninstallPatch } from "../patcher/asarPatcher.js";
import { inspectInstallationPath, locateT3Code } from "../patcher/locator.js";
import { validatePluginManifest } from "../plugins/manifestSchema.js";
import { PluginManager } from "../plugins/pluginManager.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, "..", "..");

const tempDirs: string[] = [];

function hasAsarEntry(entries: readonly string[], suffix: string): boolean {
  return entries.some((entry) => entry.replace(/\\/g, "/").endsWith(suffix));
}

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  delete process.env.T3PRO_HOME;
  config.reload();
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("IDE Mode filesystemService", () => {
  it("creates, renames, generates markdown tree, and deletes safely", () => {
    const ws = makeTempDir("t3pro-ws-");
    createDirectory({ cwd: ws, relativePath: "src/components" });
    createFile({ cwd: ws, relativePath: "src/components/Button.tsx", contents: "export const Button = () => null;" });
    renameEntry({
      cwd: ws,
      oldRelativePath: "src/components/Button.tsx",
      newRelativePath: "src/components/Btn.tsx",
    });

    const tree = getTreeMarkdown({ cwd: ws });
    expect(tree.markdown).toContain("src/");
    expect(tree.markdown).toContain("Btn.tsx");

    expect(() => createFile({ cwd: ws, relativePath: "../../escape.txt" })).toThrow();

    const del = deleteEntry({ cwd: ws, relativePath: "src", recursive: true });
    expect(del.success).toBe(true);
  });
});

describe("ASAR Patcher install & two-mode uninstall", () => {
  it("installs into app.asar, keeps config on --keep-config, and wipes on --purge", async () => {
    const t3proHome = makeTempDir("t3pro-home-");
    process.env.T3PRO_HOME = t3proHome;
    config.reload();

    const fakeApp = makeTempDir("t3pro-app-");
    const resourcesDir = path.join(fakeApp, "resources");
    const srcAsarDir = makeTempDir("t3pro-asar-src-");
    fs.mkdirSync(resourcesDir, { recursive: true });
    fs.mkdirSync(path.join(srcAsarDir, "dist-electron"), { recursive: true });
    fs.mkdirSync(path.join(srcAsarDir, "dist"), { recursive: true });
    fs.writeFileSync(
      path.join(srcAsarDir, "package.json"),
      JSON.stringify({ name: "fake-t3", main: "dist-electron/boot.cjs" }),
    );
    fs.writeFileSync(path.join(srcAsarDir, "dist-electron", "boot.cjs"), "// original boot\n");
    fs.writeFileSync(path.join(srcAsarDir, "dist", "index.html"), "<html><head></head><body></body></html>");
    await createPackage(srcAsarDir, path.join(resourcesDir, "app.asar"));

    const installation = locateT3Code(fakeApp);
    expect(installation.kind).toBe("desktop-asar");

    const marker = await installPatch(installation);
    expect(marker.t3proVersion).toBe("0.1.0");
    expect((await getPatchStatus(installation)).patched).toBe(true);

    config.updateUserSettings({ core: { activeViewMode: "ide" } });
    await uninstallPatch(installation, { keepConfig: true });
    expect((await getPatchStatus(installation)).patched).toBe(false);
    expect(fs.existsSync(path.join(t3proHome, "settings.json"))).toBe(true);

    await installPatch(installation);
    await uninstallPatch(installation, { keepConfig: false });
    expect(fs.existsSync(t3proHome)).toBe(false);
  });

  it("patches macOS/Linux embedded server+web inside app.asar using delta patch-manifest.json", async () => {
    const t3proHome = makeTempDir("t3pro-home-");
    const fakeProject = makeTempDir("t3pro-proj-");
    process.env.T3PRO_HOME = t3proHome;
    config.reload();
    (config as unknown as { store: { paths: { projectRoot: string } } }).store.paths.projectRoot =
      fakeProject;

    fs.mkdirSync(path.join(fakeProject, "dist", "injected"), { recursive: true });
    fs.writeFileSync(path.join(fakeProject, "dist", "injected", "t3pro-client.js"), "window.__t3pro=1;");
    fs.writeFileSync(path.join(fakeProject, "dist", "injected", "t3pro-styles.css"), "body{}");

    fs.mkdirSync(path.join(fakeProject, "t3code", "apps", "desktop", "dist-electron"), {
      recursive: true,
    });
    fs.mkdirSync(path.join(fakeProject, "t3code", "apps", "server", "dist"), { recursive: true });
    fs.mkdirSync(path.join(fakeProject, "t3code", "apps", "web", "dist", "assets"), {
      recursive: true,
    });
    fs.writeFileSync(
      path.join(fakeProject, "t3code", "apps", "desktop", "dist-electron", "preload.cjs"),
      "// patched preload\n",
    );
    fs.writeFileSync(
      path.join(fakeProject, "t3code", "apps", "server", "dist", "ws-new.mjs"),
      "// patched server\n",
    );
    fs.writeFileSync(
      path.join(fakeProject, "t3code", "apps", "web", "dist", "assets", "new-chunk.js"),
      "// patched web\n",
    );
    fs.writeFileSync(
      path.join(fakeProject, "t3code", "patch-manifest.json"),
      JSON.stringify({
        version: 1,
        removedServerFiles: ["ws-old.mjs"],
        removedClientFiles: ["assets/old-chunk.js"],
        removedDesktopFiles: [],
      }),
    );

    const fakeApp = path.join(makeTempDir("t3pro-macapp-"), "T3 Code.app");
    const resourcesDir = path.join(fakeApp, "Contents", "Resources");
    const srcAsarDir = makeTempDir("t3pro-macasar-src-");
    fs.mkdirSync(resourcesDir, { recursive: true });
    fs.mkdirSync(path.join(srcAsarDir, "apps", "desktop", "dist-electron"), { recursive: true });
    fs.mkdirSync(path.join(srcAsarDir, "apps", "server", "dist", "client", "assets"), {
      recursive: true,
    });
    fs.writeFileSync(
      path.join(srcAsarDir, "package.json"),
      JSON.stringify({ name: "t3code", main: "apps/desktop/dist-electron/boot.cjs" }),
    );
    fs.writeFileSync(
      path.join(srcAsarDir, "apps", "desktop", "dist-electron", "boot.cjs"),
      "// original boot\n",
    );
    fs.writeFileSync(
      path.join(srcAsarDir, "apps", "desktop", "dist-electron", "preload.cjs"),
      "// original preload\n",
    );
    fs.writeFileSync(
      path.join(srcAsarDir, "apps", "server", "dist", "ws-old.mjs"),
      "// old server\n",
    );
    fs.writeFileSync(
      path.join(srcAsarDir, "apps", "server", "dist", "client", "assets", "old-chunk.js"),
      "// old web\n",
    );
    fs.writeFileSync(
      path.join(srcAsarDir, "apps", "server", "dist", "client", "assets", "docx_edit_bg-123.wasm"),
      "WASM_BIN",
    );
    await createPackage(srcAsarDir, path.join(resourcesDir, "app.asar"));

    const installation = locateT3Code(fakeApp);
    expect(installation.serverAsarPath).toBeUndefined();
    await installPatch(installation);

    const entries = listPackage(path.join(resourcesDir, "app.asar"), { isPack: false });
    expect(hasAsarEntry(entries, "/apps/desktop/dist-electron/t3pro-bootstrap.cjs")).toBe(true);
    expect(hasAsarEntry(entries, "/apps/server/dist/ws-new.mjs")).toBe(true);
    expect(hasAsarEntry(entries, "/apps/server/dist/ws-old.mjs")).toBe(false);
    expect(hasAsarEntry(entries, "/apps/server/dist/client/assets/new-chunk.js")).toBe(true);
    expect(hasAsarEntry(entries, "/apps/server/dist/client/assets/old-chunk.js")).toBe(false);
    expect(hasAsarEntry(entries, "/apps/server/dist/client/assets/docx_edit_bg-123.wasm")).toBe(true);

    await uninstallPatch(installation, { keepConfig: true });
    const restored = listPackage(path.join(resourcesDir, "app.asar"), { isPack: false });
    expect(hasAsarEntry(restored, "/apps/server/dist/ws-old.mjs")).toBe(true);
    expect(hasAsarEntry(restored, "/apps/server/dist/ws-new.mjs")).toBe(false);
  });

  it("detects Linux .deb / AUR layouts and gives clear error for AppImage files", () => {
    const linuxOptBeta = makeTempDir("t3pro-linux-beta-");
    fs.mkdirSync(path.join(linuxOptBeta, "resources"), { recursive: true });
    fs.writeFileSync(path.join(linuxOptBeta, "resources", "app.asar"), "asar");
    const found = inspectInstallationPath(linuxOptBeta);
    expect(found?.kind).toBe("desktop-asar");
    expect(found?.resourcesDir).toBe(path.join(linuxOptBeta, "resources"));

    const appImageDir = makeTempDir("t3pro-appimage-");
    const appImageFile = path.join(appImageDir, "T3-Code-x86_64.AppImage");
    fs.writeFileSync(appImageFile, "fake-appimage");
    expect(() => inspectInstallationPath(appImageFile)).toThrow(/AppImage is a read-only SquashFS/);
  });

  it("preserves extensionless unpacked binaries (spawn-helper) and detects external app.asar updates", async () => {
    const t3proHome = makeTempDir("t3pro-home-");
    process.env.T3PRO_HOME = t3proHome;
    config.reload();

    const fakeApp = makeTempDir("t3pro-unpacked-app-");
    const resourcesDir = path.join(fakeApp, "resources");
    const srcAsarDir = makeTempDir("t3pro-unpacked-src-");
    fs.mkdirSync(resourcesDir, { recursive: true });
    fs.mkdirSync(path.join(srcAsarDir, "dist-electron"), { recursive: true });
    fs.mkdirSync(path.join(srcAsarDir, "node_modules", "node-pty", "build", "Release"), {
      recursive: true,
    });
    fs.writeFileSync(
      path.join(srcAsarDir, "package.json"),
      JSON.stringify({ name: "fake-t3", main: "dist-electron/boot.cjs" }),
    );
    fs.writeFileSync(path.join(srcAsarDir, "dist-electron", "boot.cjs"), "// boot\n");
    fs.writeFileSync(
      path.join(srcAsarDir, "node_modules", "node-pty", "build", "Release", "spawn-helper"),
      "ELF_HELPER",
    );
    await createPackageWithOptions(srcAsarDir, path.join(resourcesDir, "app.asar"), {
      unpack: "spawn-helper",
    });

    const installation = locateT3Code(fakeApp);
    await installPatch(installation);

    expect(
      fs.existsSync(
        path.join(
          resourcesDir,
          "app.asar.unpacked",
          "node_modules",
          "node-pty",
          "build",
          "Release",
          "spawn-helper",
        ),
      ),
    ).toBe(true);

    // Simulate T3 Code auto-update overwriting app.asar with a newer unpatched build
    const updatedSrc = makeTempDir("t3pro-updated-src-");
    fs.mkdirSync(path.join(updatedSrc, "dist-electron"), { recursive: true });
    fs.writeFileSync(
      path.join(updatedSrc, "package.json"),
      JSON.stringify({ name: "fake-t3", main: "dist-electron/boot.cjs" }),
    );
    fs.writeFileSync(path.join(updatedSrc, "dist-electron", "boot.cjs"), "// v2 boot\n");
    fs.writeFileSync(path.join(updatedSrc, "dist-electron", "v2-marker.txt"), "v2");
    await createPackage(updatedSrc, path.join(resourcesDir, "app.asar"));
    uncache(path.join(resourcesDir, "app.asar"));

    const statusAfterUpdate = await getPatchStatus(installation);
    expect(statusAfterUpdate.patched).toBe(false);

    // Uninstalling after an external update must not downgrade app.asar to the old backup
    await uninstallPatch(installation, { keepConfig: true });
    const postUninstallEntries = listPackage(path.join(resourcesDir, "app.asar"), { isPack: false });
    expect(hasAsarEntry(postUninstallEntries, "/dist-electron/v2-marker.txt")).toBe(true);
  });
});

describe("Hot-reload PluginManager & discord-rpc test plugin", () => {
  it("validates, hot-loads, invokes RPC, and hot-unloads discord-rpc", async () => {
    const t3proHome = makeTempDir("t3pro-plugin-home-");
    process.env.T3PRO_HOME = t3proHome;
    config.reload();

    const destPluginDir = path.join(t3proHome, "plugins", "discord-rpc");
    fs.mkdirSync(destPluginDir, { recursive: true });
    for (const file of ["plugin.json", "server.js", "ui.js"]) {
      fs.copyFileSync(
        path.join(PROJECT_ROOT, "plugins", "discord-rpc", file),
        path.join(destPluginDir, file),
      );
    }

    const rawManifest = JSON.parse(
      fs.readFileSync(path.join(destPluginDir, "plugin.json"), "utf8"),
    ) as unknown;
    const validated = validatePluginManifest(rawManifest, destPluginDir);
    expect(validated.id).toBe("discord-rpc");

    const manager = new PluginManager();
    await manager.loadAllEnabled();
    expect(manager.list().some((p) => p.manifest.id === "discord-rpc" && p.active)).toBe(true);

    manager.events.emit("thread.turn_started", { project: { name: "T3 Pro" }, agentName: "Claude" });
    const presence = (await manager.invokeRpc("discord-rpc.getPresence", {})) as {
      status: string;
      state: string;
    };
    expect(presence.status).toBe("Claude Thinking");
    expect(presence.state).toContain("T3 Pro");

    await manager.togglePlugin("discord-rpc", false);
    expect(manager.list().find((p) => p.manifest.id === "discord-rpc")?.active).toBe(false);
  });
});
