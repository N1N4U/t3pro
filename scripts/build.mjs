import fs from "node:fs";
import path from "node:path";
import { build } from "esbuild";

fs.rmSync("dist", { recursive: true, force: true });
fs.mkdirSync("dist/injected", { recursive: true });
fs.mkdirSync("dist/sdk", { recursive: true });

await build({
  entryPoints: ["src/index.ts"],
  outfile: "dist/index.js",
  bundle: true,
  platform: "node",
  target: "node20",
  format: "esm",
  external: ["original-fs"],
  minify: true,
  sourcemap: false,
  banner: {
    js: 'import { createRequire as __t3proCreateRequire } from "node:module"; const require = __t3proCreateRequire(import.meta.url);',
  },
});

await build({
  entryPoints: ["src/injected/t3pro-client.ts"],
  outfile: "dist/injected/t3pro-client.js",
  bundle: true,
  platform: "browser",
  target: "es2022",
  format: "iife",
  minify: true,
  sourcemap: false,
});

fs.copyFileSync("src/injected/t3pro-styles.css", "dist/injected/t3pro-styles.css");
