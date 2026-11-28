# Permissions, Scoped Storage & Fault Isolation

## Permissions

Every privileged SDK API checks `plugin.json` `permissions`:

- `workspace:read` — Read active project/thread/viewMode.
- `ui:mount` — Mount elements into T3 Code UI slots.
- `commands:register` — Register commands & shortcuts.
- `system:notify` — Send native OS notifications.
- `threads:read` / `threads:write` — Read or interact with threads.
- `projects:read` — Read project metadata.
- `chat:read` / `chat:write` — Read or decorate chat messages.
- `filesystem:read` / `filesystem:write` — Filesystem access.
- `network:outbound` — Outbound HTTP/WebSocket calls.

## Scoped Storage

- **Client:** `ctx.storage` is namespaced under `localStorage` key `t3pro.pluginData.<pluginId>.<key>`.
- **Server:** `ctx.storage` reads/writes `~/.t3pro/plugin-data/<pluginId>.json`.

## Per-Plugin Fault Isolation

In the shared Node host:
1. Every `onLoad`, `registerRpc`, and `onHostEvent` callback runs inside an isolated `try/catch`.
2. Errors are captured in `lastError` and broadcast to **Settings → Pro → Console Log** (`t3pro:plugin:fault`).
3. If a plugin throws **3 consecutive faults**, T3 Pro automatically unloads and disables that plugin without affecting T3 Code or other plugins.
