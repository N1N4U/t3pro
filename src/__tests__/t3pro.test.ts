import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createPackage } from "@electron/asar";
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
import { locateT3Code } from "../patcher/locator.js";
import { validatePluginManifest } from "../plugins/manifestSchema.js";
import { PluginManager } from "../plugins/pluginManager.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, "..", "..");

const tempDirs: string[] = [];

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
