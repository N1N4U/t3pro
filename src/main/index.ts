import path from "node:path";
import { pathToFileURL } from "node:url";
import { pluginManager } from "../plugins/pluginManager.js";
import { initCsp } from "./csp.js";
import { initEsmPatcher } from "./esmPatcher.js";
import { bootstrapMainPatcher } from "./patcher.js";

const { electron, homeDir } = bootstrapMainPatcher();

void electron.app.whenReady().then(async () => {
  initCsp(electron);
  initEsmPatcher(electron);

  electron.protocol.handle("t3pro", (request) => {
    const raw = decodeURI(request.url).slice("t3pro://".length).replace(/\?v=\d+$/, "");
    const clean = raw.replace(/^\/+/, "");
    const distDir = path.resolve(homeDir, "dist");
    const resolved = path.resolve(distDir, clean);
    const rel = path.relative(distDir, resolved);
    if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) {
      return new Response(null, { status: 404 });
    }
    return electron.net.fetch(pathToFileURL(resolved).toString());
  });

  await pluginManager.loadAllEnabled();
  pluginManager.startHotReloadWatcher();
});
