# Discord Rich Presence (`discord-rpc`)

**Author:** `n1n4u` · **App ID:** `1576331737800245309`

Broadcasts your live T3 Code activity to Discord Rich Presence using a lightweight, zero-dependency Node IPC client inside T3 Pro's shared host.

## Features

- **Live Activity Details:** Shows `Editing <file>`, `Antigravity Thinking`, terminal commands, plugin settings, or `Idle...`.
- **Workspace & Thread State:** Displays your active workspace and thread title (with Privacy Mode to hide them).
- **File-Type Small Icons:** Automatically maps `.ts`, `.tsx`, `.js`, `.py`, `.rs`, `.go`, `.json`, `.md`, `.css`, `.html`, and more.
- **Customizable Buttons:** `T3 Code` (default ON) and `T3 Pro` (default OFF).
- **Clean Lifecycle & 60s Retry:** Retries every 60 seconds without leaking timers, updates only on diffs, and clears presence on exit or crash.
