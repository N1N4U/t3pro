import fs from "node:fs";
import path from "node:path";

function resolveSafeWorkspacePath(cwd, relativePath) {
  if (!cwd || !relativePath) {
    throw new Error("Both cwd and relativePath are required");
  }
  const root = path.resolve(cwd);
  const target = path.resolve(root, relativePath);
  const rel = path.relative(root, target);
  if (rel.startsWith("..") || path.isAbsolute(rel)) {
    throw new Error("Path escapes workspace root");
  }
  return target;
}

const DEFAULT_IGNORED = new Set([".git", "node_modules", "dist", ".next", ".turbo"]);

export default {
  onLoad(ctx) {
    ctx.registerRpc("createFile", async (input) => {
      const target = resolveSafeWorkspacePath(input.cwd, input.relativePath);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, input.contents ?? "", "utf8");
      return { relativePath: input.relativePath };
    });

    ctx.registerRpc("createDirectory", async (input) => {
      const target = resolveSafeWorkspacePath(input.cwd, input.relativePath);
      fs.mkdirSync(target, { recursive: true });
      return { relativePath: input.relativePath };
    });

    ctx.registerRpc("deleteEntry", async (input) => {
      const target = resolveSafeWorkspacePath(input.cwd, input.relativePath);
      if (!fs.existsSync(target)) {
        throw new Error(`Entry not found: ${input.relativePath}`);
      }
      fs.rmSync(target, { recursive: Boolean(input.recursive), force: false });
      return { success: true };
    });

    ctx.registerRpc("renameEntry", async (input) => {
      const from = resolveSafeWorkspacePath(input.cwd, input.oldRelativePath);
      const to = resolveSafeWorkspacePath(input.cwd, input.newRelativePath);
      if (!fs.existsSync(from)) {
        throw new Error(`Source entry not found: ${input.oldRelativePath}`);
      }
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.renameSync(from, to);
      return { newRelativePath: input.newRelativePath };
    });

    ctx.registerRpc("getTreeMarkdown", async (input) => {
      const root = input.subPath
        ? resolveSafeWorkspacePath(input.cwd, input.subPath)
        : path.resolve(input.cwd);
      if (!fs.existsSync(root)) {
        throw new Error(`Directory not found: ${root}`);
      }

      const maxDepth = input.maxDepth ?? 6;
      const includeIgnored = Boolean(input.includeIgnored);
      const lines = [];

      function walk(dir, prefix, depth) {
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
      return { markdown: lines.join("\n") };
    });

    ctx.registerRpc("readFile", async (input) => {
      const target = resolveSafeWorkspacePath(input.cwd, input.relativePath);
      if (!fs.existsSync(target)) {
        throw new Error(`File not found: ${input.relativePath}`);
      }
      const stat = fs.statSync(target);
      if (stat.size > 2 * 1024 * 1024) {
        throw new Error(`File too large to open in browser (${stat.size} bytes)`);
      }
      const content = fs.readFileSync(target, "utf8");
      return { content };
    });

    ctx.registerRpc("writeFile", async (input) => {
      const target = resolveSafeWorkspacePath(input.cwd, input.relativePath);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, input.content ?? input.contents ?? "", "utf8");
      return { relativePath: input.relativePath };
    });

    ctx.registerRpc("listDirectory", async (input) => {
      const target = input.relativePath
        ? resolveSafeWorkspacePath(input.cwd, input.relativePath)
        : path.resolve(input.cwd);
      if (!fs.existsSync(target)) {
        throw new Error(`Directory not found: ${input.relativePath || "."}`);
      }
      const rawEntries = fs.readdirSync(target, { withFileTypes: true });
      const entries = rawEntries.map((ent) => ({
        name: ent.name,
        isDirectory: ent.isDirectory(),
        isFile: ent.isFile(),
      }));
      return { entries };
    });

    return () => {};
  },
};
