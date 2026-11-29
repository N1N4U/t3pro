# Security Policy

## Reporting a Vulnerability

Please **do not** open a public GitHub issue for security vulnerabilities.

Instead, report vulnerabilities privately through [GitHub Security Advisories](https://github.com/N1N4U/t3pro/security/advisories/new) with:
- A clear description of the issue and affected component (`install.sh` / `install.ps1`, `asarPatcher`, IPC bridge, plugin runtime, or `patches/t3code.patch`)
- Steps to reproduce or a minimal proof of concept
- Potential impact

## Trust Model & Boundaries

- **Release Bundles & Installers:** Official release artifacts (`t3pro-bundle.tar.gz`, `t3pro-bundle.zip`, `latest.json`) are accompanied by `SHA256SUMS.txt` so users and automation can verify bundle integrity.
- **Desktop Patcher & `sudo`:** On Linux, system-wide `.deb` / AUR T3 Code installations under `/opt` or `/usr` require elevated permissions (`sudo`) to write `app.asar`. T3 Pro resolves `SUDO_USER` / `DOAS_USER` and restores user ownership on `~/.t3pro/` so normal Electron runs do not require root privileges.
- **Plugin Isolation & Permissions:**
  - Client plugins execute in the renderer context and call host capabilities via `window.desktopBridge.t3proInvoke` (`t3pro:*` channels).
  - Server plugins (`entry.server`) execute inside Electron's Node.js process with local filesystem/network access; declared `permissions` gate host APIs such as `system:notify`, while server JS itself runs unsandboxed. **Only install plugins from authors you trust.**
