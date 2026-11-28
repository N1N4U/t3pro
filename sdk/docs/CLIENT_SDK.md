# Client SDK (`T3ProClientContext`)

`client.js` runs in T3 Code's renderer and receives `ctx` (`T3ProClientContext`). Return a cleanup function (or implement `{ settingsSchema, onLoad(ctx), onSettingsAction(action, ctx) }`) so hot-reload and disabling clean up cleanly.

## Namespaces

### `ctx.logger`
- `ctx.logger.info(msg, meta?)`
- `ctx.logger.warn(msg, meta?)`
- `ctx.logger.error(msg, meta?)`
- `ctx.logger.debug(msg, meta?)`

### `ctx.settings`
- `ctx.settings.get<T>(key, fallback?)` — Reads a setting from `~/.t3pro/settings.json`.
- `ctx.settings.set(key, value)` — Persists and notifies `server.js` immediately.
- `ctx.settings.getAll()` — Returns all current setting values for this plugin.

### `ctx.storage`
Scoped key-value storage isolated to this plugin (`t3pro.pluginData.<pluginId>.*`):
- `ctx.storage.get<T>(key, fallback?)`
- `ctx.storage.set(key, value)`
- `ctx.storage.delete(key)`

### `ctx.rpc`
Communicate with your plugin's `server.js` running in the shared Node host:
- `await ctx.rpc.call<TResult>(method, payload?)` — Calls `registerRpc(method, ...)` in `server.js`.
- `ctx.rpc.on(event, handler)` — Subscribes to `ctx.emitEvent(event, payload)` from `server.js`. Returns an unsubscribe function.

### `ctx.ui`
- `ctx.ui.registerSettingsSchema(nodes, onAction?)` — Registers a theme-locked declarative Settings UI (see `SETTINGS_UI_SCHEMA.md`).
- `ctx.ui.registerStyle(id, cssText)` — Injects scoped CSS and returns a cleanup function.
- `ctx.ui.mountSlot(slot, id, htmlOrElement)` — Mounts UI into a T3 slot (`"header-right"` | `"status-bar"` | `"sidebar-footer"`). Requires `"ui:mount"`.
- `ctx.ui.toast(message, tone?)` — Shows a theme-matched toast notification.

### `ctx.workspace`
- `ctx.workspace.getState()` — Returns `{ viewMode, activeProjectPath, activeThreadId, activeThreadTitle }`.
- `ctx.workspace.onChange(handler)` — Fires when view mode or workspace state changes.

### `ctx.commands`
- `ctx.commands.register(id, { label, keybind?, run })` — Registers a plugin command. Requires `"commands:register"`.

### `ctx.notifications`
- `await ctx.notifications.send({ title, body, threadId?, environmentId? })` — Sends a native OS notification. Requires `"system:notify"`.
