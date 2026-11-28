# T3 Pro Plugin SDK (`@t3pro/sdk`)

Build hot-reloading plugins for **T3 Code** powered by T3 Pro's shared Node host and theme-locked renderer runtime.

## Architecture

Each plugin lives in `~/.t3pro/plugins/<plugin-id>/` and can have up to three parts:

1. **`plugin.json`** — Manifest declaring ID, metadata, permissions, entry points, and default settings.
2. **`server.js` (Shared Node Host)** — Runs inside T3 Pro's single shared Node.js runtime (inside Electron main). Has full Node access (IPC/named pipes for Discord RPC, HTTP/WebSocket, Git/CLI, `fs.watch`, background timers).
3. **`client.js` + `theme.css` (Renderer)** — Runs inside T3 Code's UI via the Client SDK (`ctx.ui`, `ctx.workspace`, `ctx.commands`, `ctx.rpc`, `ctx.settings`, `ctx.storage`, `ctx.notifications`).

## Documentation Index

- **[PLUGIN_MANIFEST.md](./PLUGIN_MANIFEST.md)** — `plugin.json` schema, entry points, tags, and permissions.
- **[docs/CLIENT_SDK.md](./docs/CLIENT_SDK.md)** — Complete Client SDK reference (`ctx.*`).
- **[docs/SERVER_SDK.md](./docs/SERVER_SDK.md)** — Complete Server SDK reference (Node host, RPCs, events).
- **[docs/SETTINGS_UI_SCHEMA.md](./docs/SETTINGS_UI_SCHEMA.md)** — Declarative, theme-locked layout & component primitives.
- **[docs/PERMISSIONS_AND_ISOLATION.md](./docs/PERMISSIONS_AND_ISOLATION.md)** — Permission enforcement, scoped storage, and fault isolation.
- **[sample-plugin/](./sample-plugin/)** — Copy-paste starter plugin demonstrating `server.js` + `client.js` + declarative UI.

## Quick Start

1. Copy `sdk/sample-plugin/` to `~/.t3pro/plugins/my-plugin/`.
2. Edit `plugin.json` (`id` must be `kebab-case`).
3. Toggle it on in **T3 Code → Settings → Pro → Plugins** (changes hot-reload automatically).
