#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");

const ALLOWED_PERMISSIONS = new Set([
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

const ALLOWED_SETTING_TYPES = new Set(["boolean", "string", "number", "select"]);
const KEBAB_CASE_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function validatePluginDir(pluginDir, { requireReadme }) {
  const manifestPath = path.join(pluginDir, "plugin.json");
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`Missing plugin.json in ${pluginDir}`);
  }

  const raw = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error(`${manifestPath}: expected JSON object`);
  }

  for (const field of ["id", "name", "version", "description", "author"]) {
    if (typeof raw[field] !== "string" || raw[field].trim().length === 0) {
      throw new Error(`${manifestPath}: missing or invalid "${field}"`);
    }
  }

  const id = raw.id.trim();
  if (!KEBAB_CASE_RE.test(id)) {
    throw new Error(`${manifestPath}: id "${id}" must be kebab-case`);
  }

  if (requireReadme && path.basename(pluginDir) !== id) {
    throw new Error(`${manifestPath}: directory name "${path.basename(pluginDir)}" must match id "${id}"`);
  }

  const permissions = Array.isArray(raw.permissions) ? raw.permissions : [];
  for (const perm of permissions) {
    if (typeof perm !== "string" || !ALLOWED_PERMISSIONS.has(perm)) {
      throw new Error(`${manifestPath}: invalid permission "${String(perm)}"`);
    }
  }

  if (raw.entry !== undefined) {
    if (!raw.entry || typeof raw.entry !== "object" || Array.isArray(raw.entry)) {
      throw new Error(`${manifestPath}: "entry" must be an object`);
    }
    for (const key of ["server", "client", "theme"]) {
      if (raw.entry[key] === undefined) continue;
      if (typeof raw.entry[key] !== "string" || raw.entry[key].trim().length === 0) {
        throw new Error(`${manifestPath}: entry.${key} must be a non-empty string`);
      }
      const resolved = path.resolve(pluginDir, raw.entry[key]);
      const rel = path.relative(pluginDir, resolved);
      if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) {
        throw new Error(`${manifestPath}: entry.${key} escapes plugin directory`);
      }
      if (!fs.existsSync(resolved)) {
        throw new Error(`${manifestPath}: entry.${key} target not found (${raw.entry[key]})`);
      }
    }
  }

  if (raw.settings !== undefined) {
    if (!raw.settings || typeof raw.settings !== "object" || Array.isArray(raw.settings)) {
      throw new Error(`${manifestPath}: "settings" must be an object`);
    }
    for (const [key, field] of Object.entries(raw.settings)) {
      if (!field || typeof field !== "object") {
        throw new Error(`${manifestPath}: settings.${key} must be an object`);
      }
      if (!ALLOWED_SETTING_TYPES.has(field.type)) {
        throw new Error(`${manifestPath}: settings.${key}.type "${String(field.type)}" is invalid`);
      }
      if (typeof field.label !== "string" || field.label.trim().length === 0) {
        throw new Error(`${manifestPath}: settings.${key}.label must be a non-empty string`);
      }
      if (field.type === "select" && (!Array.isArray(field.options) || field.options.length === 0)) {
        throw new Error(`${manifestPath}: settings.${key}.options must be a non-empty array for select`);
      }
    }
  }

  if (requireReadme && !fs.existsSync(path.join(pluginDir, "README.md"))) {
    throw new Error(`${pluginDir}: missing README.md`);
  }

  console.log(`OK  ${path.relative(REPO_ROOT, manifestPath)} (${id}@${raw.version})`);
}

const targets = [];
const pluginsRoot = path.join(REPO_ROOT, "plugins");
if (fs.existsSync(pluginsRoot)) {
  for (const entry of fs.readdirSync(pluginsRoot, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      targets.push({ dir: path.join(pluginsRoot, entry.name), requireReadme: true });
    }
  }
}

const samplePlugin = path.join(REPO_ROOT, "sdk", "sample-plugin");
if (fs.existsSync(samplePlugin)) {
  targets.push({ dir: samplePlugin, requireReadme: false });
}

if (targets.length === 0) {
  throw new Error("No plugins found to validate");
}

for (const target of targets) {
  validatePluginDir(target.dir, { requireReadme: target.requireReadme });
}
