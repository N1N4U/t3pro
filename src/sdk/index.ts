import type { T3ProClientPlugin, T3ProServerPlugin } from "./types.js";

export * from "./types.js";

export function defineClientPlugin(plugin: T3ProClientPlugin): T3ProClientPlugin {
  return plugin;
}

export function defineServerPlugin(plugin: T3ProServerPlugin): T3ProServerPlugin {
  return plugin;
}
