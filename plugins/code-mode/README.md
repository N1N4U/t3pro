# Code Mode (IDE Dock)

Official T3 Pro plugin providing a split-pane IDE dock for T3 Code:
- **File Explorer**: Browse workspace files and directories with inline new file/folder, rename, and delete.
- **Code Editor**: Multi-tab code editor with auto-save, custom font size, and tab indentation.
- **Integrated Terminal**: Collapsible terminal slot docked directly below the code editor.
- **Keyboard Shortcut**: Toggle Code Mode anytime with `Ctrl+Shift+E` (or `Cmd+Shift+E` on macOS).
- **Safe Architecture**: Isolated from React virtual DOM reconciliation; mounts cleanly beside `#root` without modifying T3 Code's internal components.
