export default {
  settingsSchema: [
    {
      type: "tabs",
      defaultTab: "activity",
      tabs: [
        {
          id: "activity",
          label: "Activity",
          children: [
            {
              type: "section",
              title: "What to Broadcast",
              description: "Choose which T3 Code and AI actions appear on your Discord profile.",
              children: [
                {
                  type: "group",
                  children: [
                    {
                      type: "toggle",
                      key: "showAiActivity",
                      label: "AI Activity",
                      description: "Show Antigravity Thinking, editing files, and running commands.",
                      defaultValue: true,
                    },
                    {
                      type: "toggle",
                      key: "showFileEditing",
                      label: "Code Mode File Editing",
                      description: "Show 'Editing <filename>' when a file tab is active.",
                      defaultValue: true,
                    },
                    {
                      type: "toggle",
                      key: "showTerminalActivity",
                      label: "Terminal Commands",
                      description: "Show when a command is running in the integrated terminal.",
                      defaultValue: true,
                    },
                    {
                      type: "toggle",
                      key: "showPluginActivity",
                      label: "Plugin & Settings Actions",
                      description: "Show when installing or configuring T3 Pro plugins.",
                      defaultValue: true,
                    },
                    {
                      type: "toggle",
                      key: "showIdleStatus",
                      label: "Idle Status",
                      description: "Show idle text when no file or AI task is active.",
                      defaultValue: true,
                    },
                  ],
                },
              ],
            },
            { type: "divider" },
            {
              type: "text",
              key: "idleText",
              label: "Custom Idle Text",
              description: "Shown when idle status is active.",
              placeholder: "Idle...",
              visibleWhen: { key: "showIdleStatus", equals: true },
            },
          ],
        },
        {
          id: "appearance",
          label: "Details & Privacy",
          children: [
            {
              type: "group",
              children: [
                {
                  type: "toggle",
                  key: "showWorkspaceName",
                  label: "Show Workspace Name",
                  description: "Include the active project folder name.",
                  defaultValue: true,
                },
                {
                  type: "toggle",
                  key: "showThreadName",
                  label: "Show Thread Title",
                  description: "Include the current conversation title.",
                  defaultValue: true,
                },
                {
                  type: "toggle",
                  key: "showElapsedTimer",
                  label: "Show Elapsed Session Timer",
                  description: "Display how long T3 Code has been running.",
                  defaultValue: true,
                },
                {
                  type: "toggle",
                  key: "showFileTypeIcon",
                  label: "Show File Type Small Icon",
                  description: "Show the language/file icon in the corner while editing.",
                  defaultValue: true,
                },
                {
                  type: "toggle",
                  key: "privacyMode",
                  label: "Privacy Mode",
                  description: "Hide workspace names, file names, and thread titles.",
                  defaultValue: false,
                },
              ],
            },
          ],
        },
        {
          id: "buttons",
          label: "Buttons & Icons",
          children: [
            {
              type: "callout",
              tone: "info",
              title: "Discord Image Requirement",
              message: "Bot & file icons must be an Art Asset key on your Discord App or a public https:// PNG/JPG URL (localhost URLs cannot be fetched by Discord).",
            },
            {
              type: "group",
              children: [
                {
                  type: "text",
                  key: "largeImageKey",
                  label: "Bot / Large Icon",
                  description: "Asset key or public https:// PNG URL for the main icon.",
                  placeholder: "https://...",
                },
                {
                  type: "text",
                  key: "clientId",
                  label: "Discord Application ID",
                  description: "Default: 1576331737800245309",
                  placeholder: "1576331737800245309",
                },
              ],
            },
            { type: "divider" },
            {
              type: "group",
              children: [
                {
                  type: "toggle",
                  key: "showT3CodeButton",
                  label: "T3 Code Button",
                  description: "Show the 'T3 Code' link button on your profile.",
                  defaultValue: true,
                },
                {
                  type: "text",
                  key: "t3CodeUrl",
                  label: "T3 Code URL",
                  placeholder: "https://t3.codes",
                  visibleWhen: { key: "showT3CodeButton", equals: true },
                },
                {
                  type: "toggle",
                  key: "showT3ProButton",
                  label: "T3 Pro Button",
                  description: "Show the 'T3 Pro' link button on your profile.",
                  defaultValue: false,
                },
                {
                  type: "text",
                  key: "t3ProUrl",
                  label: "T3 Pro URL",
                  placeholder: "https://github.com/N1N4U/t3pro",
                  visibleWhen: { key: "showT3ProButton", equals: true },
                },
              ],
            },
          ],
        },
        {
          id: "connection",
          label: "Connection",
          children: [
            {
              type: "callout",
              tone: "info",
              title: "Auto-Reconnect & Crash Cleanup",
              message: "Retries Discord IPC once every 60s without stacking timers. Presence automatically clears on exit or crash via pipe EOF + PID binding.",
            },
            {
              type: "group",
              children: [
                {
                  type: "button",
                  label: "Reconnect Discord IPC",
                  action: "reconnect",
                  variant: "primary",
                  description: "Immediately attempt to connect to Discord Desktop.",
                },
                {
                  type: "button",
                  label: "Force Clear Presence",
                  action: "forceClear",
                  variant: "danger",
                  description: "Send an empty activity frame and close the IPC pipe.",
                },
              ],
            },
          ],
        },
      ],
    },
  ],

  async onSettingsAction(action, ctx) {
    if (action === "reconnect") {
      const res = await ctx.rpc.call("reconnect");
      ctx.ui.toast(res?.connected ? "Connected to Discord RPC!" : `Discord not found (${res?.lastError ?? "retrying in 60s"})`);
    } else if (action === "forceClear") {
      await ctx.rpc.call("forceClear");
      ctx.ui.toast("Discord Rich Presence cleared.");
    }
  },

  onLoad(ctx) {
    let lastSent = "";
    let lastTypedAt = 0;
    const pushFromSnapshot = (snap = {}) => {
      const ws = ctx.workspace.getState();
      const isSettings = Boolean(document.querySelector('[data-workspace-area="settings"]'));
      const filePath = snap.activeFilePath || "";
      const fileName = filePath ? filePath.split(/[\\/]/).pop() || filePath : "";
      const isCode = snap.codeMode ?? ws.viewMode === "ide";
      const isTyping = Date.now() - lastTypedAt < 5000;

      let kind = "idle";
      let actionText = "";
      if (isSettings) {
        kind = "plugin";
        actionText = "Configuring T3 Pro";
      } else if (snap.isAiWorking) {
        kind = "ai";
        actionText = `${snap.provider || "Antigravity"} Thinking`;
      } else if (isTyping) {
        kind = "plugin";
        actionText = "Writing prompt...";
      } else if (isCode && fileName) {
        kind = "editing";
      }

      const next = {
        kind,
        provider: snap.provider || "Antigravity",
        actionText,
        fileName: isCode ? fileName : "",
        workspace: snap.workspace || ws.activeProjectPath || "",
        threadTitle: snap.threadTitle || "",
      };
      const serialized = JSON.stringify(next);
      if (serialized === lastSent) return;
      lastSent = serialized;
      void ctx.rpc.call("updateActivity", next).catch(() => {});
    };

    const onActivity = (evt) => pushFromSnapshot(evt?.detail || {});
    const onInput = (evt) => {
      const el = evt?.target;
      if (el && el.closest && el.closest('[data-composer-rich-text], textarea')) {
        lastTypedAt = Date.now();
        pushFromSnapshot(window.__t3proLastActivity || {});
      }
    };
    window.addEventListener("t3pro:activity", onActivity);
    document.addEventListener("input", onInput, true);
    const offWs = ctx.workspace.onChange(() =>
      pushFromSnapshot(window.__t3proLastActivity || {}),
    );
    const timer = setInterval(
      () => pushFromSnapshot(window.__t3proLastActivity || {}),
      2500,
    );
    pushFromSnapshot(window.__t3proLastActivity || {});

    return () => {
      clearInterval(timer);
      window.removeEventListener("t3pro:activity", onActivity);
      document.removeEventListener("input", onInput, true);
      offWs();
    };
  },
};
