import fs from "node:fs";
import path from "node:path";
import { BadRequestError, ForbiddenError, NotFoundError } from "../shared/errors/AppError.js";

const DEBUG = false;

const DEFAULT_IGNORED = new Set([".git", "node_modules", "dist", ".next", ".turbo"]);

function resolveSafeWorkspacePath(cwd: string, relativePath: string): string {
  if (!cwd || !relativePath) {
    throw new BadRequestError("Both cwd and relativePath are required", "FS_001");
  }
  const root = path.resolve(cwd);
  const target = path.resolve(root, relativePath);
  const rel = path.relative(root, target);
  if (rel.startsWith("..") || path.isAbsolute(rel)) {
    throw new ForbiddenError("Path escapes workspace root", "FS_002");
  }
  return target;
}

export function createFile(input: {
  cwd: string;
  relativePath: string;
  contents?: string;
}): { relativePath: string } {
  const target = resolveSafeWorkspacePath(input.cwd, input.relativePath);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, input.contents ?? "", "utf8");
  return { relativePath: input.relativePath };
}

export function createDirectory(input: {
  cwd: string;
  relativePath: string;
}): { relativePath: string } {
  const target = resolveSafeWorkspacePath(input.cwd, input.relativePath);
  fs.mkdirSync(target, { recursive: true });
  return { relativePath: input.relativePath };
}

export function deleteEntry(input: {
  cwd: string;
  relativePath: string;
  recursive?: boolean;
}): { success: boolean } {
  const target = resolveSafeWorkspacePath(input.cwd, input.relativePath);
  if (!fs.existsSync(target)) {
    throw new NotFoundError(`Entry not found: ${input.relativePath}`, "FS_404");
  }
  fs.rmSync(target, { recursive: Boolean(input.recursive), force: false });
  return { success: true };
}

export function renameEntry(input: {
  cwd: string;
  oldRelativePath: string;
  newRelativePath: string;
}): { newRelativePath: string } {
  const from = resolveSafeWorkspacePath(input.cwd, input.oldRelativePath);
  const to = resolveSafeWorkspacePath(input.cwd, input.newRelativePath);
  if (!fs.existsSync(from)) {
    throw new NotFoundError(`Source entry not found: ${input.oldRelativePath}`, "FS_404");
  }
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.renameSync(from, to);
  return { newRelativePath: input.newRelativePath };
}

export function getTreeMarkdown(input: {
  cwd: string;
  subPath?: string;
  maxDepth?: number;
  includeIgnored?: boolean;
}): { markdown: string } {
  const root = input.subPath
    ? resolveSafeWorkspacePath(input.cwd, input.subPath)
    : path.resolve(input.cwd);
  if (!fs.existsSync(root)) {
    throw new NotFoundError(`Directory not found: ${root}`, "FS_404");
  }

  const maxDepth = input.maxDepth ?? 6;
  const includeIgnored = Boolean(input.includeIgnored);
  const lines: string[] = [];

  function walk(dir: string, prefix: string, depth: number): void {
    if (depth > maxDepth) return;
    const rawEntries = fs.readdirSync(dir, { withFileTypes: true });
    const filtered = rawEntries
      .filter((entry) => includeIgnored || !DEFAULT_IGNORED.has(entry.name))
      .sort((a, b) => {
        if (a.isDirectory() !== b.isDirectory()) return a.isDirectory() ? -1 : 1;
        return a.name.localeCompare(b.name);
      });

    filtered.forEach((entry, idx) => {
      const isLast = idx === filtered.length - 1;
      const connector = isLast ? "└── " : "├── ";
      const suffix = entry.isDirectory() ? "/" : "";
      lines.push(`${prefix}${connector}${entry.name}${suffix}`);
      if (entry.isDirectory()) {
        const nextPrefix = `${prefix}${isLast ? "    " : "│   "}`;
        walk(path.join(dir, entry.name), nextPrefix, depth + 1);
      }
    });
  }

  walk(root, "", 0);
  if (DEBUG) lines.push("# debug");
  return { markdown: lines.join("\n") };
}
