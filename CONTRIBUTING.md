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

## Working on the Patcher & CLI

- `src/patcher/` handles locating T3 Code installations and patching `app.asar` / `server.asar` / `web-dist`.
- `src/injected/` builds the browser overlay (`t3pro-client.js` + `t3pro-styles.css`) via `scripts/build.mjs`.
- Always test `install`, `status`, and both `--keep-config` and `--purge` `uninstall` modes on synthetic or sandboxed ASAR targets via Vitest (`src/__tests__/t3pro.test.ts`).

## Updating `patches/t3code.patch`

`patches/t3code-commit.txt` pins the upstream [`pingdotgg/t3code`](https://github.com/pingdotgg/t3code) commit that `patches/t3code.patch` applies to during CI delta builds.

- Keep `patches/t3code.patch` encoded as UTF-8 with LF line endings.
- Verify it applies cleanly before opening a PR:
  ```bash
  git -C /path/to/t3code apply --check /path/to/t3pro/patches/t3code.patch
  ```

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
