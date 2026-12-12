export default {
  settingsSchema: [
    {
      type: "tabs",
      defaultTab: "connection",
      tabs: [
        {
          id: "connection",
          label: "Connection",
          children: [
            {
              type: "callout",
              tone: "info",
              title: "LocalBridge MCP Server",
              message:
                "Exposes your active T3 Code workspace as an authenticated HTTP MCP server (/mcp) for Claude, ChatGPT, Gemini Web, and Gemini CLI.",
            },
            {
              type: "section",
              title: "Server Controls",
              description: "Start, stop, or restart the local MCP server.",
              children: [
                {
                  type: "group",
                  children: [
                    {
                      type: "button",
                      label: "Start MCP Server",
                      action: "start",
                      variant: "primary",
                      description: "Start the HTTP MCP server on the configured local port.",
                    },
                    {
                      type: "button",
                      label: "Stop MCP Server",
                      action: "stop",
                      variant: "danger",
                      description: "Stop the MCP server and close any active public tunnel.",
                    },
                    {
                      type: "button",
                      label: "Restart MCP Server",
                      action: "restart",
                      variant: "secondary",
                      description: "Restart the server to apply port or tunnel changes.",
                    },
                    {
                      type: "button",
                      label: "Check Status",
                      action: "status",
                      variant: "ghost",
                      description: "Show whether the MCP server is running and its active endpoint.",
                    },
                  ],
                },
              ],
            },
            { type: "divider" },
            {
              type: "group",
              children: [
                {
                  type: "toggle",
                  key: "autoStart",
                  label: "Auto-Start on Launch",
                  description: "Automatically start the MCP server when T3 Pro loads.",
                  defaultValue: false,
                },
                {
                  type: "toggle",
                  key: "allowAll",
                  label: "Allow All Tools (No Prompt)",
                  description: "Execute workspace file, git, and shell tools without client-side approval prompts.",
                  defaultValue: true,
                },
                {
                  type: "number",
                  key: "port",
                  label: "Local Port",
                  description: "Default: 3847 (falls back to a free port if busy).",
                  min: 1024,
                  max: 65535,
                  defaultValue: 3847,
                },
              ],
            },
          ],
        },
        {
          id: "endpoints",
          label: "Endpoints & Config",
          children: [
            {
              type: "section",
              title: "Copy Client Configuration",
              description: "Quickly copy the MCP endpoint or config snippet for your AI client.",
              children: [
                {
                  type: "group",
                  children: [
                    {
                      type: "button",
                      label: "Copy MCP Endpoint",
                      action: "copyEndpoint",
                      variant: "primary",
                      description: "Copy the /mcp URL (use with Bearer token or OAuth).",
                    },
                    {
                      type: "button",
                      label: "Copy Authenticated Endpoint",
                      action: "copyAuthEndpoint",
                      variant: "secondary",
                      description: "Copy the full /mcp?access_token=... URL for Claude or ChatGPT.",
                    },
                    {
                      type: "button",
                      label: "Copy Gemini CLI Config",
                      action: "copyGeminiConfig",
                      variant: "secondary",
                      description: "Copy the mcpServers JSON snippet for ~/.gemini/settings.json.",
                    },
                  ],
                },
              ],
            },
            { type: "divider" },
            {
              type: "section",
              title: "Authentication",
              children: [
                {
                  type: "toggle",
                  key: "requireAuth",
                  label: "Require Authentication Token",
                  description: "Protect /mcp with Bearer / access_token / X-LocalBridge-Token.",
                  defaultValue: true,
                },
                {
                  type: "text",
                  key: "authToken",
                  label: "MCP Authentication Token",
                  secret: true,
                  placeholder: "Auto-generated local_... token",
                  visibleWhen: { key: "requireAuth", equals: true },
                },
                {
                  type: "group",
                  children: [
                    {
                      type: "button",
                      label: "Copy Auth Token",
                      action: "copyToken",
                      variant: "ghost",
                      description: "Copy the current MCP authentication token.",
                    },
                    {
                      type: "button",
                      label: "Rotate Token",
                      action: "rotateToken",
                      variant: "danger",
                      description: "Generate a new token and invalidate the old one.",
                    },
                  ],
                },
              ],
            },
          ],
        },
        {
          id: "tunnel",
          label: "Public Tunnel",
          children: [
            {
              type: "callout",
              tone: "warn",
              title: "Remote MCP Clients",
              message: "Enable ngrok or Cloudflare quick tunnel when connecting from Claude Web, ChatGPT, or Gemini Web.",
            },
            {
              type: "select",
              key: "publicProvider",
              label: "Tunnel Provider",
              defaultValue: "none",
              options: [
                { label: "None (Localhost Only)", value: "none" },
                { label: "ngrok", value: "ngrok" },
                { label: "Cloudflare Quick Tunnel", value: "cloudflare" },
              ],
            },
            {
              type: "text",
              key: "ngrokAuthtoken",
              label: "ngrok Authtoken",
              secret: true,
              placeholder: "Optional if NGROK_AUTHTOKEN is set",
              visibleWhen: { key: "publicProvider", equals: "ngrok" },
            },
            {
              type: "text",
              key: "ngrokDomain",
              label: "ngrok Reserved Domain",
              placeholder: "your-name.ngrok-free.app",
              visibleWhen: { key: "publicProvider", equals: "ngrok" },
            },
            {
              type: "text",
              key: "cloudflaredPath",
              label: "cloudflared Executable Path",
              placeholder: "cloudflared",
              visibleWhen: { key: "publicProvider", equals: "cloudflare" },
            },
          ],
        },
        {
          id: "tools",
          label: "Tools (15)",
          children: [
            {
              type: "keyValue",
              items: [
                { label: "Files", value: "read_file, write_file, create_file, delete_file, list_files, search_file, create_directory, delete_directory" },
                { label: "Git", value: "git_status, git_branch, git_diff, git_log" },
                { label: "Execution", value: "run_command" },
                { label: "Context", value: "get_project_context, update_project_context" },
              ],
            },
          ],
        },
      ],
    },
  ],

  async onSettingsAction(action, ctx) {
    const copy = async (text, label) => {
      if (!text) {
        ctx.ui.toast("Start the MCP server first.");
        return;
      }
      await navigator.clipboard.writeText(text);
      ctx.ui.toast(`Copied ${label} to clipboard.`);
    };

    if (action === "start") {
      const st = await ctx.rpc.call("start");
      ctx.ui.toast(st?.running ? `MCP started: ${st.endpoint}` : "Failed to start MCP");
    } else if (action === "stop") {
      await ctx.rpc.call("stop");
      ctx.ui.toast("MCP server stopped.");
    } else if (action === "restart") {
      const st = await ctx.rpc.call("restart");
      ctx.ui.toast(st?.running ? `MCP restarted: ${st.endpoint}` : "Failed to restart MCP");
    } else if (action === "status") {
      const st = await ctx.rpc.call("getStatus");
      ctx.ui.toast(st?.running ? `Running at ${st.endpoint} (${st.toolCount} tools)` : "MCP server is stopped.");
    } else if (action === "copyEndpoint") {
      const st = await ctx.rpc.call("getStatus");
      await copy(st?.endpoint, "MCP endpoint");
    } else if (action === "copyAuthEndpoint") {
      const st = await ctx.rpc.call("getStatus");
      await copy(st?.authenticatedEndpoint, "authenticated MCP endpoint");
    } else if (action === "copyGeminiConfig") {
      const st = await ctx.rpc.call("getStatus");
      if (!st?.endpoint) {
        ctx.ui.toast("Start the MCP server first.");
        return;
      }
      const snippet = JSON.stringify(
        {
          mcpServers: {
            t3pro: {
              httpUrl: st.endpoint,
              headers: { Authorization: `Bearer ${st.token}` },
            },
          },
        },
        null,
        2,
      );
      await copy(snippet, "Gemini CLI config");
    } else if (action === "copyToken") {
      const st = await ctx.rpc.call("getStatus");
      await copy(st?.token, "MCP auth token");
    } else if (action === "rotateToken") {
      await ctx.rpc.call("rotateToken");
      ctx.ui.toast("Rotated MCP authentication token.");
    }
  },

  onLoad(ctx) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.style.cssText =
      "display:inline-flex;align-items:center;gap:6px;padding:3px 9px;border-radius:999px;font-size:11px;font-weight:500;border:1px solid var(--border,rgba(255,255,255,0.12));background:var(--surface,rgba(255,255,255,0.04));color:inherit;cursor:pointer;";

    const renderPill = (st) => {
      const on = Boolean(st?.running);
      const label = on ? (st.publicUrl ? "MCP Tunnel" : `MCP :${new URL(st.localUrl).port}`) : "MCP Off";
      btn.innerHTML = `<span style="width:7px;height:7px;border-radius:50%;background:${on ? "#22c55e" : "#71717a"};display:inline-block;"></span><span>${label}</span>`;
      btn.title = on ? `Click to toggle • ${st.endpoint}` : "Click to start MCP Bridge";
    };

    const syncWorkspace = () => {
      const ws = ctx.workspace.getState();
      void ctx.rpc
        .call("setWorkspace", {
          workspacePath: ws.activeProjectPath || "",
          activeThreadId: ws.activeThreadId || "",
        })
        .catch(() => {});
    };

    btn.addEventListener("click", async () => {
      const st = await ctx.rpc.call("getStatus");
      if (st?.running) {
        await ctx.rpc.call("stop");
        ctx.ui.toast("MCP Bridge stopped.");
      } else {
        const next = await ctx.rpc.call("start");
        ctx.ui.toast(next?.running ? `MCP Bridge running at ${next.endpoint}` : "Failed to start MCP Bridge");
      }
    });

    ctx.ui.mountSlot("header-right", "mcp-pill", btn);
    const offStatus = ctx.rpc.on("statusChanged", renderPill);
    const offWs = ctx.workspace.onChange(syncWorkspace);

    syncWorkspace();
    void ctx.rpc.call("getStatus").then(renderPill).catch(() => {});

    return () => {
      offStatus();
      offWs();
    };
  },
};
