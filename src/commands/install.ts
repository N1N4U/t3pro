import { config } from "../core/config.js";
import { createLogger } from "../core/logger.js";
import { printDetail, printSuccess, renderProgress } from "../core/terminalUi.js";
import { getPatchStatus, installPatch } from "../patcher/asarPatcher.js";
import { locateT3Code } from "../patcher/locator.js";

const DEBUG = false;
const log = createLogger("cmd:install");

export async function runInstallCommand(args: string[]): Promise<void> {
  const pathIdx = args.indexOf("--path");
  const explicitPath = pathIdx !== -1 ? args[pathIdx + 1] : undefined;

  const repoIdx = args.indexOf("--repo");
  const explicitRepo = repoIdx !== -1 ? args[repoIdx + 1] : undefined;
  const repoSlug = explicitRepo || process.env.T3PRO_REPO;
  if (repoSlug) {
    config.updateUserSettings({ updater: { repo: repoSlug } });
  }

  renderProgress(5, "Locating T3 Code installation");
  const installation = locateT3Code(explicitPath);
  const statusBefore = await getPatchStatus(installation);

  if (statusBefore.patched && DEBUG) {
    log.debug("Updating existing T3 Pro patch", { version: statusBefore.marker?.t3proVersion });
  }

  const marker = await installPatch(installation, (pct, label) => {
    renderProgress(pct, label);
  });

  process.stdout.write("  ------------------------------------------------------------\n");
  printSuccess(`T3 Pro v${marker.t3proVersion} installed successfully`);
  printDetail("Target:", installation.rootDir);
  printDetail("Mode:", installation.kind);
  printDetail(
    "Components:",
    installation.kind === "desktop-asar" ? "app.asar (_app.asar redirect)" : "index.html",
  );
  if (repoSlug) {
    printDetail("Release Repo:", repoSlug);
  }
  printDetail("Backup:", marker.backupDir);
  process.stdout.write("  ------------------------------------------------------------\n\n");

  log.info("T3 Pro installed", {
    target: installation.rootDir,
    kind: installation.kind,
    version: marker.t3proVersion,
  });
}
