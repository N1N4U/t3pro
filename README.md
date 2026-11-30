<h1 align="center">T3 Pro</h1>

---

<p align="center">
  An unofficial community enhancement and plugin ecosystem for <a href="https://t3.codes">T3 Code</a>.
</p>

<p align="center">
  <img src="./assets/screenshots/home.png" alt="T3 Pro Home" width="860" />
</p>

<p align="center">
  <strong>T3 Pro</strong> brings a complete multi-feature upgrade to your everyday T3 Code experience — combining a full Code Mode workspace, smart desktop notifications, and an extensible plugin browser so you can code, chat, and customize everything in one place.
</p>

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

### Dev Channel (Pre-release Testing)
New features and fixes are tested on the `dev` branch (`dev-latest` pre-release) before merging into `main`:

```powershell
# Windows (PowerShell)
$env:T3PRO_CHANNEL = "dev"; irm https://raw.githubusercontent.com/N1N4U/t3pro/dev/install.ps1 | iex
```

```bash
# macOS / Linux (Bash)
T3PRO_CHANNEL=dev curl -fsSL https://raw.githubusercontent.com/N1N4U/t3pro/dev/install.sh | bash
```

### Fork or Custom Repo Installation
Install directly from any fork with built release assets:

```powershell
# Windows (PowerShell)
$env:T3PRO_REPO = "seasamu/t3pro"; irm https://raw.githubusercontent.com/seasamu/t3pro/main/install.ps1 | iex
```

```bash
# macOS / Linux (Bash)
T3PRO_REPO=seasamu/t3pro curl -fsSL https://raw.githubusercontent.com/seasamu/t3pro/main/install.sh | bash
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

## Uninstall

<sub>Close T3 Code first.</sub>

### Windows (PowerShell)
```powershell
irm https://raw.githubusercontent.com/N1N4U/t3pro/main/uninstall.ps1 | iex
```

### macOS / Linux (Bash)
```bash
curl -fsSL https://raw.githubusercontent.com/N1N4U/t3pro/main/uninstall.sh | bash
```

---

## Troubleshooting

- **Linux `.AppImage`:** AppImages are read-only SquashFS files. Extract first (`./T3-Code.AppImage --appimage-extract`) and pass `--path squashfs-root`, or use the `.deb` / AUR (`t3code-bin`) package.
- **Linux permissions (`EACCES`):** System installs in `/opt/...` or `/usr/...` require `sudo` for patching (`sudo bash install.sh`). T3 Pro preserves user ownership on `~/.t3pro/`.
- **After a T3 Code update:** If T3 Code auto-updates over `app.asar`, `t3pro status` reports `NOT patched`; re-run the installer to re-apply T3 Pro.
- **Logs:** Debug and patcher logs are written to `~/.t3pro/logs/debug/latest.log`.

---

## Contributing & Community

- [Contributing Guide](./CONTRIBUTING.md)
- [Security Policy](./SECURITY.md)
- [Code of Conduct](./CODE_OF_CONDUCT.md)

---

## License

MIT — see [LICENSE](./LICENSE).
