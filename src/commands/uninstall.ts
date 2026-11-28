import { createLogger } from "../core/logger.js";
import { printInfo, printSuccess, renderProgress } from "../core/terminalUi.js";
import { uninstallPatch } from "../patcher/asarPatcher.js";
import { locateT3Code } from "../patcher/locator.js";

const DEBUG = false;
const log = createLogger("cmd:uninstall");

export async function runUninstallCommand(args: string[]): Promise<void> {
  const pathIdx = args.indexOf("--path");
  const explicitPath = pathIdx !== -1 ? args[pathIdx + 1] : undefined;
  const keepConfig = !args.includes("--purge");

  renderProgress(20, "Locating T3 Code installation");
  const installation = locateT3Code(explicitPath);
  renderProgress(60, "Restoring original T3 Code files");
  await uninstallPatch(installation, { keepConfig });
  renderProgress(100, "Uninstall complete");

  printSuccess(`Restored original T3 Code at ${installation.rootDir}`);
  printInfo(keepConfig ? "Saved config & plugins kept in ~/.t3pro/." : "Removed ~/.t3pro/ config & plugins.");

  if (DEBUG) {
    log.debug("Uninstall command finished", { keepConfig });
  }
}
