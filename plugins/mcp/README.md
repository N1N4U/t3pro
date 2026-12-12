# MCP Bridge (`mcp`)

LocalBridge-compatible HTTP MCP server plugin for **T3 Pro**.

## Features

- Exposes your active T3 Code workspace over `http://127.0.0.1:<port>/mcp` (JSON-RPC 2.0).
- Optional **ngrok** or **Cloudflare Quick Tunnel** (`cloudflared`) for remote clients (Claude Web, ChatGPT, Gemini Web).
- **Allow-all** mode enabled by default (no client-side approval prompts).
- 15 workspace tools: files (`read_file`, `write_file`, `create_file`, `delete_file`, `list_files`, `search_file`, `create_directory`, `delete_directory`), git (`git_status`, `git_branch`, `git_diff`, `git_log`), `run_command`, and `get_project_context` / `update_project_context`.
- Quick toggle pill in the T3 Code header bar and full controls in **Settings → Pro → Plugins → MCP Bridge → Settings**.
