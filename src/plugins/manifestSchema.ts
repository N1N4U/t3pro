import { BadRequestError } from "../shared/errors/AppError.js";
import type { PluginPermission } from "../sdk/types.js";

const DEBUG = false;

export const ALLOWED_PERMISSIONS = new Set<PluginPermission>([
  "threads:read",
  "threads:write",
  "projects:read",
  "workspace:read",
  "chat:read",
  "chat:write",
  "ui:mount",
  "commands:register",
  "filesystem:read",
  "filesystem:write",
  "network:outbound",
  "system:notify",
]);

export type { PluginPermission };

export interface PluginSettingField {
  readonly type: "boolean" | "string" | "number" | "select";
  readonly default: unknown;
  readonly label: string;
  readonly options?: readonly string[];
}

export interface PluginManifest {
  readonly id: string;
  readonly name: string;
  readonly version: string;
  readonly description: string;
  readonly author: string;
  readonly homepage?: string;
  readonly entry?: {
    readonly server?: string;
    readonly client?: string;
    readonly theme?: string;
  };
  readonly permissions: readonly PluginPermission[];
  readonly tags?: readonly string[];
  readonly settings?: Record<string, PluginSettingField>;
}

const KEBAB_CASE_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function validatePluginManifest(raw: unknown, sourcePath: string): PluginManifest {
  if (typeof raw !== "object" || raw === null) {
    throw new BadRequestError(`Invalid plugin.json at ${sourcePath}: expected object`, "PLUGIN_001");
  }

  const obj = raw as Record<string, unknown>;
  const requiredStrings = ["id", "name", "version", "description", "author"] as const;
  for (const field of requiredStrings) {
    if (typeof obj[field] !== "string" || obj[field].trim().length === 0) {
      throw new BadRequestError(
        `Invalid plugin.json at ${sourcePath}: missing or invalid "${field}"`,
        "PLUGIN_002",
      );
    }
  }

  const id = (obj.id as string).trim();
  if (!KEBAB_CASE_RE.test(id)) {
    throw new BadRequestError(
      `Invalid plugin id "${id}" at ${sourcePath}: must be kebab-case`,
      "PLUGIN_003",
    );
  }

  const permissionsRaw = Array.isArray(obj.permissions) ? obj.permissions : [];
  const permissions: PluginPermission[] = [];
  for (const perm of permissionsRaw) {
    if (typeof perm !== "string" || !ALLOWED_PERMISSIONS.has(perm as PluginPermission)) {
      if (DEBUG) continue;
      throw new BadRequestError(
        `Invalid permission "${String(perm)}" in plugin "${id}"`,
        "PLUGIN_004",
      );
    }
    permissions.push(perm as PluginPermission);
  }

  return {
    id,
    name: (obj.name as string).trim(),
    version: (obj.version as string).trim(),
    description: (obj.description as string).trim(),
    author: (obj.author as string).trim(),
    ...(typeof obj.homepage === "string" ? { homepage: obj.homepage } : {}),
    ...(typeof obj.entry === "object" && obj.entry !== null
      ? { entry: obj.entry as PluginManifest["entry"] }
      : {}),
    permissions,
    ...(Array.isArray(obj.tags)
      ? { tags: obj.tags.filter((t): t is string => typeof t === "string") }
      : {}),
    ...(typeof obj.settings === "object" && obj.settings !== null
      ? { settings: obj.settings as Record<string, PluginSettingField> }
      : {}),
  };
}
