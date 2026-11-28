# Server SDK (`T3ProServerContext`)

`server.js` runs inside **T3 Pro's single shared Node.js host** (inside Electron's main process). It has full Node.js capabilities: named pipes / Discord RPC, local HTTP/WebSocket servers, `child_process` (Git/CLI), `fs.watch`, and background timers.

## Entry Signature

```js
export default {
  async onLoad(ctx) {
    ctx.logger.info("Server plugin started");

    ctx.registerRpc("ping", async (payload) => {
      return { ok: true, echo: payload, at: Date.now() };
    });

    const timer = setInterval(() => {
      ctx.emitEvent("heartbeat", { ts: Date.now() });
    }, 10_000);

    return () => {
      clearInterval(timer);
    };
  },
};
```

## Namespaces

### `ctx.registerRpc(method, handler)`
Exposes an async RPC method callable from `client.js` via `ctx.rpc.call(method, payload)`.

### `ctx.emitEvent(event, payload?)`
Broadcasts an event from `server.js` to all open renderer windows (`ctx.rpc.on(event, handler)`).

### `ctx.onHostEvent(event, handler)`
Subscribes to T3 Pro host lifecycle events (e.g. `"t3pro.plugin_settings_changed"`). Automatically cleaned up on unload/hot-reload.

### `ctx.settings`
- `ctx.settings.get(key, fallback?)`
- `ctx.settings.set(key, value)`
- `ctx.settings.getAll()`

### `ctx.storage`
File-backed scoped JSON store at `~/.t3pro/plugin-data/<pluginId>.json`:
- `ctx.storage.get(key, fallback?)`
- `ctx.storage.set(key, value)`
- `ctx.storage.delete(key)`

### `ctx.notifications`
- `ctx.notifications.send({ title, body, threadId?, environmentId? })` — Requires `"system:notify"` in `plugin.json`.
