import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const TARGETS = [
  { key: "server", relDir: path.join("apps", "server", "dist") },
  { key: "web", relDir: path.join("apps", "web", "dist") },
  { key: "desktop", relDir: path.join("apps", "desktop", "dist-electron") },
];

function walkFiles(rootDir) {
  const out = {};
  if (!fs.existsSync(rootDir)) return out;

  function visit(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        visit(full);
      } else if (entry.isFile() && !entry.name.endsWith(".map")) {
        const rel = path.relative(rootDir, full).replace(/\\/g, "/");
        const hash = crypto.createHash("sha256").update(fs.readFileSync(full)).digest("hex");
        out[rel] = hash;
      }
    }
  }

  visit(rootDir);
  return out;
}

const [, , mode, t3codeDir, secondArg, thirdArg] = process.argv;

if (mode === "snapshot" && t3codeDir && secondArg) {
  const snap = {};
  for (const target of TARGETS) {
    snap[target.key] = walkFiles(path.join(t3codeDir, target.relDir));
  }
  fs.mkdirSync(path.dirname(secondArg), { recursive: true });
  fs.writeFileSync(secondArg, JSON.stringify(snap), "utf8");
  const counts = Object.fromEntries(TARGETS.map((t) => [t.key, Object.keys(snap[t.key]).length]));
  console.log("Captured unpatched snapshot:", counts);
} else if (mode === "diff" && t3codeDir && secondArg && thirdArg) {
  const baseSnap = JSON.parse(fs.readFileSync(secondArg, "utf8"));
  const outRoot = path.join(thirdArg, "t3code");
  fs.mkdirSync(outRoot, { recursive: true });

  const manifest = {
    version: 1,
    removedServerFiles: [],
    removedClientFiles: [],
    removedDesktopFiles: [],
  };

  for (const target of TARGETS) {
    const srcRoot = path.join(t3codeDir, target.relDir);
    const dstRoot = path.join(outRoot, target.relDir);
    const baseFiles = baseSnap[target.key] ?? {};
    const nextFiles = walkFiles(srcRoot);

    let copied = 0;
    let skipped = 0;
    let copiedBytes = 0;

    for (const [rel, hash] of Object.entries(nextFiles)) {
      if (baseFiles[rel] === hash) {
        skipped++;
        continue;
      }
      const srcFile = path.join(srcRoot, rel);
      const dstFile = path.join(dstRoot, rel);
      fs.mkdirSync(path.dirname(dstFile), { recursive: true });
      fs.copyFileSync(srcFile, dstFile);
      copied++;
      copiedBytes += fs.statSync(srcFile).size;
    }

    const removed = Object.keys(baseFiles).filter((rel) => !(rel in nextFiles));
    if (target.key === "server") manifest.removedServerFiles = removed;
    if (target.key === "web") manifest.removedClientFiles = removed;
    if (target.key === "desktop") manifest.removedDesktopFiles = removed;

    console.log(
      `[delta:${target.key}] copied=${copied} (${(copiedBytes / 1024 / 1024).toFixed(2)} MiB), skippedUnchanged=${skipped}, removed=${removed.length}`,
    );
  }

  fs.writeFileSync(
    path.join(outRoot, "patch-manifest.json"),
    `${JSON.stringify(manifest, null, 2)}\n`,
    "utf8",
  );
} else {
  console.error(
    "Usage: create-delta-dist.mjs <snapshot <t3codeDir> <out.json> | diff <t3codeDir> <base.json> <outStageDir>>",
  );
  process.exit(1);
}
