# Contributing to T3 Pro

Thank you for contributing to **T3 Pro**!

## Branches & Targeting

- **`main`**: Stable release branch (`latest`). Target `main` for verified bug fixes, documentation, and completed features unless told otherwise.
- **`dev`**: Pre-release testing branch (`dev-latest`).

## Local Setup

Requirements: **Node.js 20+** and **pnpm 10+**.

```bash
pnpm install --frozen-lockfile
pnpm typecheck
pnpm run build
pnpm run validate:plugins
pnpm test
```

## Working on the Patcher, Main Runtime & CLI

- `src/patcher/` swaps `app.asar` -> `_app.asar` (+ `_app.asar.unpacked`), writes a lightweight stub `app.asar` pointing to `~/.t3pro/dist/patcher.js`, and deploys runtime bundles.
- `src/main/` (`patcher.js`) hooks `BrowserWindow`, relaxes CSP, manages IPC/plugins/FS, and runs the Vite ESM runtime patcher (`src/main/esmPatcher.ts`).
- `src/preload/` (`preload.js`) exposes `window.t3proNative` and injects the renderer overlay (`src/injected/`).
- Always test `install`, `status`, and both `--keep-config` and `--purge` `uninstall` modes on synthetic ASAR targets via Vitest (`src/__tests__/t3pro.test.ts`).

## Writing Plugins

See [sdk/README.md](./sdk/README.md) and [sdk/PLUGIN_MANIFEST.md](./sdk/PLUGIN_MANIFEST.md).

Plugin guidelines:
- Use kebab-case `id` matching the plugin directory name under `plugins/`.
- Request only the minimum `permissions` needed from `ALLOWED_PERMISSIONS`.
- Include a clear `README.md` for the in-app Markdown viewer.
- Avoid unnecessary npm dependencies, obfuscated code, or undocumented external endpoints.

## AI Policy & Pull Requests

- Keep PRs focused, readable, and tested. Unreviewed AI-generated bloat ("AI slop") will be closed.
- Disclose AI tool usage in the PR template and verify you understand and tested every line you submit.
- Use [Conventional Commits](https://www.conventionalcommits.org/) (`fix(patcher): ...`, `feat(sdk): ...`, `ci: ...`, `docs: ...`).
