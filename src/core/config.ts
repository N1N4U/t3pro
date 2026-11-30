import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { BadRequestError, InternalError } from "../shared/errors/AppError.js";
import { fixOwnership, resolveUserHomeDir } from "./ownership.js";

const DEBUG = false;

type ConfigStore = Record<string, unknown>;

const currentFilename =
  typeof __filename !== "undefined" ? __filename : fileURLToPath(import.meta.url);
const __dirname = path.dirname(currentFilename);
const PROJECT_ROOT =
  path.basename(__dirname) === "dist"
    ? path.resolve(__dirname, "..")
    : path.resolve(__dirname, "..", "..");
const DEFAULT_SETTINGS_PATH = path.join(PROJECT_ROOT, "settings.json");

function loadDotEnv(envPath: string): Record<string, string> {
  const result: Record<string, string> = {};
  if (!fs.existsSync(envPath)) return result;
  const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIdx = line.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    let value = line.slice(eqIdx + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    result[key] = value;
  }
  return result;
}

function deepMerge(base: ConfigStore, override: ConfigStore): ConfigStore {
  const out: ConfigStore = { ...base };
  for (const [key, val] of Object.entries(override)) {
    if (val === undefined) {
      delete out[key];
      continue;
    }
    if (
      val !== null &&
      typeof val === "object" &&
      !Array.isArray(val) &&
      typeof out[key] === "object" &&
      out[key] !== null &&
      !Array.isArray(out[key])
    ) {
      out[key] = deepMerge(out[key] as ConfigStore, val as ConfigStore);
    } else {
      out[key] = val;
    }
  }
  return out;
}

class ConfigService {
  private store: ConfigStore = {};
  private initialized = false;

  public reload(): void {
    try {
      const baseRaw = fs.existsSync(DEFAULT_SETTINGS_PATH)
        ? (JSON.parse(fs.readFileSync(DEFAULT_SETTINGS_PATH, "utf8")) as ConfigStore)
        : {};

      const dotEnv = loadDotEnv(path.join(PROJECT_ROOT, ".env"));
      const envHome = process.env.T3PRO_HOME ?? dotEnv.T3PRO_HOME;
      const homeDir = envHome && envHome.length > 0 ? envHome : path.join(resolveUserHomeDir(), ".t3pro");
      const userSettingsPath = path.join(homeDir, "settings.json");

      const userRaw = fs.existsSync(userSettingsPath)
        ? (JSON.parse(fs.readFileSync(userSettingsPath, "utf8")) as ConfigStore)
        : {};

      let merged = deepMerge(baseRaw, userRaw);

      const envT3Path = process.env.T3PRO_T3CODE_PATH ?? dotEnv.T3PRO_T3CODE_PATH;
      const envDebug = process.env.T3PRO_DEBUG ?? dotEnv.T3PRO_DEBUG;
      const envSafeMode = process.env.T3PRO_SAFE_MODE ?? dotEnv.T3PRO_SAFE_MODE;
      const envRepo = process.env.T3PRO_REPO ?? dotEnv.T3PRO_REPO;

      merged = deepMerge(merged, {
        paths: {
          homeDir,
          userSettingsPath,
          pluginsDir: path.join(homeDir, "plugins"),
          backupsDir: path.join(homeDir, "backups"),
          projectRoot: PROJECT_ROOT,
          ...(envT3Path ? { t3codePath: envT3Path } : {}),
        },
        updater: {
          repo:
            envRepo && envRepo.length > 0
              ? envRepo
              : ((merged.updater as Record<string, unknown> | undefined)?.repo ?? "N1N4U/t3pro"),
        },
        core: {
          ...(envDebug !== undefined ? { debug: envDebug === "true" } : {}),
          ...(envSafeMode !== undefined ? { safeMode: envSafeMode === "true" } : {}),
        },
      });

      this.store = merged;
      this.initialized = true;
    } catch (error) {
      throw new InternalError("Failed to load T3 Pro configuration", "CONFIG_001", error);
    }
  }

  public get<T = unknown>(keyPath: string, fallback?: T): T {
    if (!this.initialized) this.reload();
    if (!keyPath) {
      throw new BadRequestError("Config key path must be non-empty", "CONFIG_002");
    }
    const parts = keyPath.split(".");
    let current: unknown = this.store;
    for (const part of parts) {
      if (current === null || typeof current !== "object" || !(part in current)) {
        if (fallback !== undefined) return fallback;
        return undefined as T;
      }
      current = (current as Record<string, unknown>)[part];
    }
    if (DEBUG && current === undefined) {
      return fallback as T;
    }
    return (current ?? fallback) as T;
  }

  public getAll(): ConfigStore {
    if (!this.initialized) this.reload();
    return structuredClone(this.store);
  }

  public updateUserSettings(patch: ConfigStore): void {
    if (!this.initialized) this.reload();
    const homeDir = this.get<string>("paths.homeDir");
    const userSettingsPath = this.get<string>("paths.userSettingsPath");
    fs.mkdirSync(homeDir, { recursive: true });
    const existing = fs.existsSync(userSettingsPath)
      ? (JSON.parse(fs.readFileSync(userSettingsPath, "utf8")) as ConfigStore)
      : {};
    const next = deepMerge(existing, patch);
    fs.writeFileSync(userSettingsPath, `${JSON.stringify(next, null, 2)}\n`, "utf8");
    fixOwnership(homeDir);
    this.reload();
  }
}

export const config = new ConfigService();
