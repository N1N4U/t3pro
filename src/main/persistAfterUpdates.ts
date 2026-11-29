import { createRequire } from "node:module";
import path from "node:path";
import type * as FsModule from "node:fs";
import type { ElectronModule } from "./electronTypes.js";
import { isT3ProStubAsar, writeStubAsar } from "../patcher/stubAsar.js";

function getOriginalFs(): typeof FsModule {
  try {
    const req = createRequire(typeof __filename !== "undefined" ? __filename : import.meta.url);
    return req("original-fs") as typeof FsModule;
  } catch {
    const req = createRequire(typeof __filename !== "undefined" ? __filename : import.meta.url);
    return req("node:fs") as typeof FsModule;
  }
}

/**
 * Re-applies the stub `app.asar` if a host update on Windows/Linux overwrote it before quit.
 */
export function registerUpdatePersistence(electron: ElectronModule, resourcesDir: string, homeDir: string): void {
  if (process.platform !== "win32" && process.platform !== "linux") return;
  if (process.env.T3PRO_DISABLE_UPDATE_PERSISTENCE === "1") return;

  const repatchIfNeeded = () => {
    try {
      const ofs = getOriginalFs();
      const appAsar = path.join(resourcesDir, "app.asar");
      const origAsar = path.join(resourcesDir, "_app.asar");
      if (!ofs.existsSync(appAsar) || isT3ProStubAsar(appAsar)) return;

      // Only auto-repatch if we already own an _app.asar sibling or are actively running in this install
      const appUnpacked = `${appAsar}.unpacked`;
      const origUnpacked = `${origAsar}.unpacked`;
      const stubTmp = `${appAsar}.t3pro-stub-tmp`;

      if (ofs.existsSync(origAsar)) ofs.rmSync(origAsar, { force: true });
      if (ofs.existsSync(origUnpacked)) ofs.rmSync(origUnpacked, { recursive: true, force: true });

      ofs.renameSync(appAsar, origAsar);
      if (ofs.existsSync(appUnpacked)) {
        ofs.renameSync(appUnpacked, origUnpacked);
      }

      writeStubAsar(stubTmp, {
        entryCode: `const path=require("node:path"),os=require("node:os");require(path.join(process.env.T3PRO_HOME||${JSON.stringify(homeDir)}||path.join(os.homedir(),".t3pro"),"dist","patcher.js"));\n`,
        packageName: "t3code",
      });
      ofs.renameSync(stubTmp, appAsar);
    } catch {
      // Best-effort persistence across host auto-updates
    }
  };

  electron.app.on("before-quit", repatchIfNeeded);
}
