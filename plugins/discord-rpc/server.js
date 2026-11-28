import net from "node:net";
import crypto from "node:crypto";

const OP_HANDSHAKE = 0;
const OP_FRAME = 1;
const OP_CLOSE = 2;
const RETRY_INTERVAL_MS = 60_000;
const DEFAULT_CLIENT_ID = "1576331737800245309";
const DEFAULT_LARGE_ICON = "";

const FILE_ICON_MAP = {
  ts: "https://cdn.jsdelivr.net/gh/devicons/devicon@latest/icons/typescript/typescript-original.png",
  tsx: "https://cdn.jsdelivr.net/gh/devicons/devicon@latest/icons/react/react-original.png",
  js: "https://cdn.jsdelivr.net/gh/devicons/devicon@latest/icons/javascript/javascript-original.png",
  jsx: "https://cdn.jsdelivr.net/gh/devicons/devicon@latest/icons/react/react-original.png",
  py: "https://cdn.jsdelivr.net/gh/devicons/devicon@latest/icons/python/python-original.png",
  rs: "https://cdn.jsdelivr.net/gh/devicons/devicon@latest/icons/rust/rust-original.png",
  go: "https://cdn.jsdelivr.net/gh/devicons/devicon@latest/icons/go/go-original-wordmark.png",
  json: "https://cdn.jsdelivr.net/gh/devicons/devicon@latest/icons/json/json-original.png",
  md: "https://cdn.jsdelivr.net/gh/devicons/devicon@latest/icons/markdown/markdown-original.png",
  css: "https://cdn.jsdelivr.net/gh/devicons/devicon@latest/icons/css3/css3-original.png",
  html: "https://cdn.jsdelivr.net/gh/devicons/devicon@latest/icons/html5/html5-original.png",
  sh: "https://cdn.jsdelivr.net/gh/devicons/devicon@latest/icons/bash/bash-original.png",
  ps1: "https://cdn.jsdelivr.net/gh/devicons/devicon@latest/icons/powershell/powershell-original.png",
  yml: "https://cdn.jsdelivr.net/gh/devicons/devicon@latest/icons/yaml/yaml-original.png",
  yaml: "https://cdn.jsdelivr.net/gh/devicons/devicon@latest/icons/yaml/yaml-original.png",
};

function encodeFrame(opcode, payload) {
  const data = Buffer.from(JSON.stringify(payload), "utf8");
  const header = Buffer.allocUnsafe(8);
  header.writeInt32LE(opcode, 0);
  header.writeInt32LE(data.length, 4);
  return Buffer.concat([header, data]);
}

function getIpcPaths() {
  if (process.platform === "win32") {
    return Array.from({ length: 10 }, (_, i) => `\\\\.\\pipe\\discord-ipc-${i}`);
  }
  const base =
    process.env.XDG_RUNTIME_DIR ||
    process.env.TMPDIR ||
    process.env.TMP ||
    process.env.TEMP ||
    "/tmp";
  return Array.from({ length: 10 }, (_, i) => `${base}/discord-ipc-${i}`);
}

function resolveFileIcon(fileName) {
  if (!fileName || typeof fileName !== "string") return undefined;
  const ext = fileName.split(".").pop()?.toLowerCase();
  return ext ? FILE_ICON_MAP[ext] : undefined;
}

export default function register(ctx) {
  const { settings, logger, registerRpc } = ctx;
  const onHostEvent = ctx.onHostEvent
    ? ctx.onHostEvent.bind(ctx)
    : (ev, fn) => {
        ctx.events?.on(ev, fn);
        return () => ctx.events?.off(ev, fn);
      };

  const sessionStart = Math.floor(Date.now() / 1000);
  let socket = null;
  let connected = false;
  let connecting = false;
  let disposed = false;
  let retryTimer = null;
  let lastHash = "";
  let lastError = null;
  let currentClientId = String(settings.get("clientId", DEFAULT_CLIENT_ID) || DEFAULT_CLIENT_ID);

  let state = {
    kind: "idle",
    provider: "Antigravity",
    actionText: "",
    fileName: "",
    command: "",
    workspace: "",
    threadTitle: "",
  };

  function clearRetryTimer() {
    if (retryTimer !== null) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
  }

  function scheduleRetry() {
    if (disposed || connected || retryTimer !== null) return;
    retryTimer = setTimeout(() => {
      retryTimer = null;
      void connectIpc();
    }, RETRY_INTERVAL_MS);
    if (typeof retryTimer.unref === "function") retryTimer.unref();
  }

  function destroySocket() {
    if (!socket) return;
    try {
      socket.removeAllListeners();
      socket.destroy();
    } catch {}
    socket = null;
    connected = false;
  }

  function buildActivityPayload() {
    const privacy = Boolean(settings.get("privacyMode", false));
    const showAi = settings.get("showAiActivity", true) !== false;
    const showEdit = settings.get("showFileEditing", true) !== false;
    const showTerm = settings.get("showTerminalActivity", true) !== false;
    const showPlugin = settings.get("showPluginActivity", true) !== false;
    const showIdle = settings.get("showIdleStatus", true) !== false;

    let details = "";
    if (state.kind === "ai" && showAi) {
      details = state.actionText || `${state.provider || "Antigravity"} Thinking`;
    } else if (state.kind === "editing" && showEdit && state.fileName) {
      details = privacy ? "Editing a file" : `Editing ${state.fileName}`;
    } else if (state.kind === "terminal" && showTerm) {
      details =
        !privacy && state.command
          ? `${state.provider || "Antigravity"} running ${state.command}`
          : "Running terminal command";
    } else if (state.kind === "plugin" && showPlugin) {
      details = state.actionText || "Managing plugins";
    } else if (showIdle) {
      details = String(settings.get("idleText", "Idle...") || "Idle...");
    } else {
      return null;
    }

    const stateParts = [];
    if (!privacy && settings.get("showWorkspaceName", true) !== false && state.workspace) {
      stateParts.push(state.workspace);
    }
    if (!privacy && settings.get("showThreadName", true) !== false && state.threadTitle) {
      stateParts.push(state.threadTitle);
    }

    const largeImageKey = String(
      settings.get("largeImageKey", DEFAULT_LARGE_ICON) || DEFAULT_LARGE_ICON,
    ).trim();
    const smallImageKey =
      !privacy && settings.get("showFileTypeIcon", true) !== false
        ? resolveFileIcon(state.fileName)
        : undefined;

    const buttons = [];
    if (settings.get("showT3CodeButton", true) !== false) {
      const url = String(settings.get("t3CodeUrl", "https://t3.codes") || "https://t3.codes").trim();
      if (url.startsWith("https://") || url.startsWith("http://")) {
        buttons.push({ label: "T3 Code", url });
      }
    }
    if (settings.get("showT3ProButton", false) === true) {
      const url = String(
        settings.get("t3ProUrl", "https://github.com/N1N4U/t3pro") ||
          "https://github.com/N1N4U/t3pro",
      ).trim();
      if (url.startsWith("https://") || url.startsWith("http://")) {
        buttons.push({ label: "T3 Pro", url });
      }
    }

    const assets = {
      ...(largeImageKey ? { large_image: largeImageKey, large_text: "T3 Code" } : {}),
      ...(smallImageKey ? { small_image: smallImageKey, small_text: state.fileName } : {}),
    };

    const activity = {
      type: 0,
      details: details.slice(0, 128),
      ...(stateParts.length > 0 ? { state: stateParts.join(" · ").slice(0, 128) } : {}),
      ...(settings.get("showElapsedTimer", true) !== false
        ? { timestamps: { start: sessionStart } }
        : {}),
      ...(Object.keys(assets).length > 0 ? { assets } : {}),
      ...(buttons.length > 0 ? { buttons } : {}),
    };

    return activity;
  }

  function pushActivity(force = false) {
    const activity = buildActivityPayload();
    const payload = {
      cmd: "SET_ACTIVITY",
      args: { pid: process.pid, activity },
      nonce: crypto.randomUUID(),
    };
    const nextHash = JSON.stringify(activity);
    if (!force && nextHash === lastHash) return;
    lastHash = nextHash;

    if (!connected || !socket || socket.destroyed) return;
    try {
      socket.write(encodeFrame(OP_FRAME, payload));
    } catch (err) {
      lastError = String(err);
      destroySocket();
      scheduleRetry();
    }
  }

  function clearPresenceNow() {
    lastHash = "__cleared__";
    if (!socket || socket.destroyed) return;
    try {
      socket.write(
        encodeFrame(OP_FRAME, {
          cmd: "SET_ACTIVITY",
          args: { pid: process.pid, activity: null },
          nonce: crypto.randomUUID(),
        }),
      );
      socket.write(encodeFrame(OP_CLOSE, { v: 1, client_id: currentClientId }));
    } catch {}
    destroySocket();
  }

  function tryPipe(pathList, index) {
    return new Promise((resolve) => {
      if (disposed || index >= pathList.length) {
        resolve(false);
        return;
      }
      const ipcPath = pathList[index];
      const client = net.createConnection(ipcPath);
      let settled = false;
      const finish = (ok) => {
        if (settled) return;
        settled = true;
        resolve(ok);
      };

      const connectTimeout = setTimeout(() => {
        if (!settled) {
          client.destroy();
          finish(false);
        }
      }, 1500);

      client.once("error", () => {
        clearTimeout(connectTimeout);
        client.removeAllListeners();
        client.destroy();
        void tryPipe(pathList, index + 1).then(finish);
      });

      client.once("connect", () => {
        clearTimeout(connectTimeout);
        socket = client;
        let buffer = Buffer.alloc(0);

        client.on("data", (chunk) => {
          buffer = Buffer.concat([buffer, chunk]);
          while (buffer.length >= 8) {
            const op = buffer.readInt32LE(0);
            const len = buffer.readInt32LE(4);
            if (buffer.length < 8 + len) break;
            const body = buffer.subarray(8, 8 + len).toString("utf8");
            buffer = buffer.subarray(8 + len);
            try {
              const msg = JSON.parse(body);
              if (op === OP_FRAME && msg?.evt === "READY") {
                connected = true;
                lastError = null;
                clearRetryTimer();
                pushActivity(true);
                finish(true);
              }
            } catch {}
          }
        });

        client.on("close", () => {
          connected = false;
          socket = null;
          if (!disposed) scheduleRetry();
        });

        client.on("error", (err) => {
          lastError = String(err);
          destroySocket();
          if (!disposed) scheduleRetry();
          finish(false);
        });

        client.write(encodeFrame(OP_HANDSHAKE, { v: 1, client_id: currentClientId }));
      });
    });
  }

  async function connectIpc() {
    if (disposed || connecting || connected) return connected;
    connecting = true;
    try {
      const ok = await tryPipe(getIpcPaths(), 0);
      if (!ok) {
        lastError = "Discord Desktop IPC not detected; retrying in 60s";
        scheduleRetry();
      }
      return ok;
    } finally {
      connecting = false;
    }
  }

  const offTurnStart = onHostEvent("thread.turn_started", (ev = {}) => {
    state = {
      ...state,
      kind: "ai",
      provider: ev.agentName || "Antigravity",
      actionText: `${ev.agentName || "Antigravity"} Thinking`,
      workspace: ev.project?.name || state.workspace,
    };
    pushActivity();
  });

  const offTurnEnd = onHostEvent("thread.turn_completed", () => {
    state = { ...state, kind: "idle", actionText: "" };
    pushActivity();
  });

  const offSettingsChanged = onHostEvent("t3pro.plugin_settings_changed", (ev) => {
    if (!ev || ev.pluginId !== ctx.pluginId) return;
    if (ev.key === "clientId") {
      const nextId = String(ev.value || DEFAULT_CLIENT_ID).trim() || DEFAULT_CLIENT_ID;
      if (nextId !== currentClientId) {
        currentClientId = nextId;
        clearPresenceNow();
        void connectIpc();
        return;
      }
    }
    pushActivity(true);
  });

  registerRpc("updateActivity", async (payload = {}) => {
    state = { ...state, ...payload };
    pushActivity();
    return { ok: true };
  });

  registerRpc("getPresence", async () => {
    const act = buildActivityPayload();
    return {
      status: act?.details || "Hidden",
      state: act?.state || "",
      connected,
      lastError,
    };
  });

  registerRpc("getConnectionState", async () => ({
    connected,
    clientId: currentClientId,
    lastError,
  }));

  registerRpc("forceClear", async () => {
    clearPresenceNow();
    return { cleared: true };
  });

  registerRpc("reconnect", async () => {
    clearRetryTimer();
    destroySocket();
    const ok = await connectIpc();
    return { connected: ok, lastError };
  });

  const onExitSignal = () => clearPresenceNow();
  process.once("beforeExit", onExitSignal);
  process.once("SIGINT", onExitSignal);
  process.once("SIGTERM", onExitSignal);

  logger.info("Discord RPC initialized", { clientId: currentClientId });
  void connectIpc();

  return () => {
    disposed = true;
    clearRetryTimer();
    offTurnStart?.();
    offTurnEnd?.();
    offSettingsChanged?.();
    process.removeListener("beforeExit", onExitSignal);
    process.removeListener("SIGINT", onExitSignal);
    process.removeListener("SIGTERM", onExitSignal);
    clearPresenceNow();
    logger.info("Discord RPC cleaned up");
  };
}
