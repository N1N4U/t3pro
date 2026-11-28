export default {
  async onLoad(ctx) {
    ctx.logger.info("Sample server plugin loaded");

    ctx.registerRpc("getStatus", async () => {
      const count = (ctx.storage.get("pingCount", 0) || 0) + 1;
      ctx.storage.set("pingCount", count);
      return {
        greeting: ctx.settings.get("greeting", "Hello from T3 Pro!"),
        pingCount: count,
        nodeVersion: process.version,
      };
    });

    const off = ctx.onHostEvent("t3pro.plugin_settings_changed", (ev) => {
      if (ev && ev.pluginId === ctx.pluginId) {
        ctx.emitEvent("settingsUpdated", ev);
      }
    });

    return () => {
      off();
      ctx.logger.info("Sample server plugin unloaded");
    };
  },
};
