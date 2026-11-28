<p align="center">
  <!-- Add your T3 Pro icon here, e.g. <img src="./assets/icon.png" width="72" alt="T3 Pro Icon" /> -->
</p>

<h1 align="center">T3 Pro</h1>

---

<p align="center">
  Unofficial Code Mode, Native OS Notifications, and a Hot-Reload Plugin SDK for T3 Code.
</p>

![T3 Pro Home](./assets/screenshots/home.png)

T3 Pro extends your local **T3 Code** desktop application without maintaining a permanent fork of upstream T3 Code. It injects a native **Code Mode** workspace (`Threads | Chat | Code Editor | File Explorer` + integrated terminal), **Native OS Notifications** with click-to-open thread navigation, a **Shared-Host Plugin Runtime (`@t3pro/sdk`)**, and an in-app **Plugin Browser** directly into T3 Code's settings.

> [!IMPORTANT]
> **Unofficial Community Mod:** T3 Pro is an **unofficial, open-source** modification and plugin runtime for T3 Code. It is **not affiliated with, endorsed by, sponsored by, or maintained by T3 Tools, Inc.** All T3 Code trademarks, wordmarks, and brand assets belong to T3 Tools, Inc.

---

## Install

<sub>Close T3 Code first.</sub>

### Windows (PowerShell)
```powershell
irm https://raw.githubusercontent.com/N1N4U/t3pro/main/install.ps1 | iex
```

### macOS / Linux (Bash)
```bash
curl -fsSL https://raw.githubusercontent.com/N1N4U/t3pro/main/install.sh | bash
```

---

## Features

### Built-in Code Mode
Switch seamlessly between **Chat Mode** and **Code Mode** (`Ctrl+Shift+E` or the header switcher) with persistent open tabs, `Untitled-N` scratchpads, drag-and-drop file management, and an integrated terminal.

![Code Mode Full Screen](./assets/screenshots/code-mode-full.png)
![Code Mode File Explorer](./assets/screenshots/code-mode-explorer.png)

### Native OS Notifications
Receive native desktop notifications for AI reply completion (showing the active provider name), input/approval requests, errors, hot-reload events, and updates. Clicking any notification brings T3 Code to the front and opens the thread.

![Notifications Full Screen](./assets/screenshots/notifications-full.png)
![Notification Toast](./assets/screenshots/notifications-toast.png)

### Shared-Host Plugin System & Browser
Manage installed plugins, toggle hot-reloading plugins, configure theme-locked declarative Settings UIs, and discover **T3 Pro Plugins** or **Community Plugins** from **Settings → Pro → Plugins → Browse** — complete with an in-app `README.md` Markdown viewer.

![Plugins Full Screen](./assets/screenshots/plugins-full.png)
![Plugin Settings Modal](./assets/screenshots/plugins-settings.png)

### Clean Backup & Uninstall
Automatically backs up your original `app.asar` and `server.asar` before patching, with clean `--keep-config` and `--purge` uninstall modes.

---

## Plugin SDK & Docs

- [SDK Overview & Quick Start](https://github.com/N1N4U/t3pro/blob/main/sdk/README.md)
- [`plugin.json` Manifest Reference](https://github.com/N1N4U/t3pro/blob/main/sdk/PLUGIN_MANIFEST.md)
- [Client SDK (`ctx.*`)](https://github.com/N1N4U/t3pro/blob/main/sdk/docs/CLIENT_SDK.md)
- [Server SDK (`T3ProServerContext`)](https://github.com/N1N4U/t3pro/blob/main/sdk/docs/SERVER_SDK.md)
- [Theme-Locked Settings UI Schema](https://github.com/N1N4U/t3pro/blob/main/sdk/docs/SETTINGS_UI_SCHEMA.md)
- [Permissions, Storage & Fault Isolation](https://github.com/N1N4U/t3pro/blob/main/sdk/docs/PERMISSIONS_AND_ISOLATION.md)
- [Sample Starter Plugin](https://github.com/N1N4U/t3pro/tree/main/sdk/sample-plugin)
- [Discord Rich Presence (`discord-rpc`)](https://github.com/N1N4U/t3pro/blob/main/plugins/discord-rpc/README.md)

---

## License

MIT — see [LICENSE](./LICENSE).
