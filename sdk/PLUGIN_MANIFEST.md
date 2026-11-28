# `plugin.json` Manifest Reference

Every plugin folder in `~/.t3pro/plugins/<plugin-id>/` must contain a `plugin.json` file at its root.

## Schema

```json
{
  "id": "my-awesome-plugin",
  "name": "My Awesome Plugin",
  "version": "1.0.0",
  "description": "Short summary shown on the plugin card.",
  "author": "Your Name",
  "homepage": "https://github.com/you/my-awesome-plugin",
  "tags": ["Utilities", "Developer"],
  "entry": {
    "server": "server.js",
    "client": "client.js",
    "theme": "theme.css"
  },
  "permissions": [
    "workspace:read",
    "ui:mount",
    "system:notify"
  ],
  "settings": {
    "enabledFeature": {
      "type": "boolean",
      "default": true,
      "label": "Enable Feature"
    }
  }
}
```

## Fields

| Field | Required | Description |
| :--- | :--- | :--- |
| `id` | Yes | Unique `kebab-case` identifier (`^[a-z0-9]+(?:-[a-z0-9]+)*$`). |
| `name` | Yes | Display title shown in Settings → Pro → Plugins. |
| `version` | Yes | SemVer string (e.g. `"0.1.0"`). |
| `description` | Yes | Concise description shown on the plugin card. |
| `author` | Yes | Author name or handle. |
| `homepage` | No | Optional URL opened from the plugin info modal. |
| `tags` | No | Filter tags (`AI & Agents`, `Appearance`, `Chat`, `Code Mode`, `Commands`, `Developer`, `Files`, `Notifications`, `Presence`, `Utilities`). |
| `entry.server` | No | Relative path to Node ESM module running in the shared Node host. |
| `entry.client` | No | Relative path to renderer module receiving `ctx` (`T3ProClientContext`). |
| `entry.theme` | No | Relative CSS file injected when the plugin is enabled. |
| `permissions` | Yes | Array of declared `PluginPermission` strings. |
| `settings` | No | Default setting keys/values used by `ctx.settings`. |
