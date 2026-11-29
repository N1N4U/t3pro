import { config } from "../core/config.js";
import { createLogger } from "../core/logger.js";
import type { ElectronModule } from "./electronTypes.js";

const log = createLogger("esm-patcher");

export interface EsmPatchReplacement {
  readonly match: string | RegExp;
  readonly replace: string | ((substring: string, ...args: string[]) => string);
}

export interface EsmPatch {
  readonly plugin: string;
  readonly find: string | RegExp;
  readonly replacement: EsmPatchReplacement | readonly EsmPatchReplacement[];
}

const registeredPatches: EsmPatch[] = [
  {
    plugin: "t3pro-core-error-view",
    find: "Something went wrong.",
    replacement: {
      match: /"Something went wrong\."/g,
      replace: '(window.t3pro?"T3 Pro Error":"Something went wrong.")',
    },
  },
];

/**
 * Expands Vencord-style `\i` identifier placeholders into JS identifier regexes.
 */
export function canonicalizePattern(pattern: string | RegExp): string | RegExp {
  if (typeof pattern === "string") return pattern;
  const expanded = pattern.source.replaceAll(
    /(\\*)\\i/g,
    (match, leadingEscapes: string) =>
      leadingEscapes.length % 2 === 0
        ? `${leadingEscapes}(?:[A-Za-z_$][\\w$]*)`
        : match.slice(1),
  );
  return new RegExp(expanded, pattern.flags);
}

export function registerEsmPatch(patch: EsmPatch): void {
  registeredPatches.push(patch);
}

export function applyEsmPatches(source: string, patches: readonly EsmPatch[] = registeredPatches): string {
  let output = source;
  for (const patch of patches) {
    const matched =
      typeof patch.find === "string"
        ? output.includes(patch.find)
        : canonicalizePattern(patch.find) instanceof RegExp &&
          (canonicalizePattern(patch.find) as RegExp).test(output);

    if (!matched) continue;

    const replacements = Array.isArray(patch.replacement) ? patch.replacement : [patch.replacement];
    let candidate = output;
    let changed = false;

    try {
      for (const rep of replacements) {
        const matcher = canonicalizePattern(rep.match);
        const next =
          typeof rep.replace === "function"
            ? candidate.replace(matcher, rep.replace as (...args: string[]) => string)
            : candidate.replace(matcher, rep.replace);
        if (next !== candidate) {
          changed = true;
          candidate = next;
        }
      }
      if (changed) {
        output = candidate;
      }
    } catch (err) {
      log.warn("ESM patch threw; keeping original chunk", {
        plugin: patch.plugin,
        error: String(err),
      });
    }
  }
  return output;
}

function isLoopbackAssetScript(rawUrl: string): boolean {
  try {
    const url = new URL(rawUrl);
    const isLoopback = url.hostname === "127.0.0.1" || url.hostname === "localhost";
    return isLoopback && url.pathname.startsWith("/assets/") && url.pathname.endsWith(".js");
  } catch {
    return false;
  }
}

/**
 * Intercepts T3 Code's loopback Vite ESM chunks in memory (zero ASAR modification).
 */
export function initEsmPatcher(electron: ElectronModule): void {
  if (config.get<boolean>("core.safeMode", false)) {
    log.info("Safe Mode enabled; skipping runtime ESM patches");
    return;
  }

  electron.session.defaultSession.protocol.handle("http", async (request) => {
    const response = await electron.net.fetch(request, { bypassCustomProtocolHandlers: true });
    if (!isLoopbackAssetScript(request.url) || registeredPatches.length === 0) {
      return response;
    }

    const contentType = response.headers.get("content-type") ?? "";
    if (!contentType.includes("javascript") && !request.url.endsWith(".js")) {
      return response;
    }

    try {
      const original = await response.text();
      const patched = applyEsmPatches(original, registeredPatches);
      if (patched === original) {
        return new Response(original, {
          status: response.status,
          statusText: response.statusText,
          headers: response.headers,
        });
      }

      const headers = new Headers(response.headers);
      headers.delete("content-length");
      return new Response(patched, {
        status: response.status,
        statusText: response.statusText,
        headers,
      });
    } catch (err) {
      log.warn("Failed to transform ESM asset", { url: request.url, error: String(err) });
      return response;
    }
  });
}
