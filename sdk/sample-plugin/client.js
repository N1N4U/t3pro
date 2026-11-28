export default {
  settingsSchema: [
    {
      type: "callout",
      tone: "info",
      title: "Theme-Locked UI",
      message: "This layout adapts automatically to your active T3 Code theme.",
      visibleWhen: { key: "showBanner", equals: true },
    },
    {
      type: "card",
      title: "General",
      children: [
        {
          type: "toggle",
          key: "showBanner",
          label: "Show Callout Banner",
          description: "Toggle the info callout above.",
          defaultValue: true,
        },
        {
          type: "text",
          key: "greeting",
          label: "Greeting Message",
          placeholder: "Hello from T3 Pro!",
        },
        {
          type: "slider",
          key: "refreshSeconds",
          label: "Refresh Interval",
          min: 5,
          max: 60,
          step: 5,
          unit: "s",
          defaultValue: 15,
        },
        {
          type: "button",
          label: "Test Server RPC",
          action: "pingServer",
          variant: "primary",
          description: "Calls server.js getStatus() over the shared Node host.",
        },
      ],
    },
  ],

  async onSettingsAction(action, ctx) {
    if (action === "pingServer") {
      const res = await ctx.rpc.call("getStatus");
      ctx.ui.toast(`Server replied: ${res?.greeting} (pings: ${res?.pingCount})`);
    }
  },

  onLoad(ctx) {
    ctx.logger.info("Sample client plugin loaded");
    const off = ctx.rpc.on("settingsUpdated", (ev) => {
      ctx.logger.info(`Setting updated: ${ev?.key}`);
    });
    return () => {
      off();
    };
  },
};
