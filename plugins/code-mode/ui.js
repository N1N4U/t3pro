export default {
  settingsSchema: [
    {
      type: "tabs",
      defaultTab: "layout",
      tabs: [
        {
          id: "layout",
          label: "Layout & Editor",
          children: [
            {
              type: "section",
              title: "Code Mode Preferences",
              description: "Configure the split-pane IDE dock and code editor behavior.",
              children: [
                {
                  type: "group",
                  children: [
                    {
                      type: "toggle",
                      key: "autoSave",
                      label: "Auto Save",
                      description: "Automatically save files shortly after editing.",
                      defaultValue: true,
                    },
                    {
                      type: "button",
                      label: "Toggle Code Mode",
                      action: "toggleMode",
                      description: "Switch between Chat Mode and Code Mode (Ctrl+Shift+E).",
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
  ],

  async onSettingsAction(action, ctx) {
    if (action === "toggleMode") {
      const current = window.localStorage.getItem("t3pro.activeViewMode") || "chat";
      const next = current === "ide" ? "chat" : "ide";
      window.localStorage.setItem("t3pro.activeViewMode", next);
      window.dispatchEvent(new CustomEvent("t3pro:viewModeChanged", { detail: { mode: next } }));
      ctx.ui.toast(`Switched to ${next === "ide" ? "Code" : "Chat"} Mode`);
    }
  },

  onLoad(ctx) {
    let activeMode = window.localStorage.getItem("t3pro.activeViewMode") || "chat";
    let openTabs = [];
    let activeFilePath = null;
    let autoSaveTimer = null;
    let dockEl = null;
    let switcherEl = null;

    const setMode = (mode) => {
      activeMode = mode;
      window.localStorage.setItem("t3pro.activeViewMode", mode);
      window.dispatchEvent(new CustomEvent("t3pro:viewModeChanged", { detail: { mode } }));
      updateSwitcher();
      syncDock();
    };

    const toggleMode = () => setMode(activeMode === "ide" ? "chat" : "ide");

    // Register Ctrl+Shift+E shortcut command
    const offCmd = ctx.commands.register("toggle", {
      label: "Toggle Code Mode",
      keybind: "Ctrl+Shift+E",
      run: () => toggleMode(),
    });

    // Mount Safe Header Switcher into #t3pro-overlay-root (completely outside React)
    const switcherWrap = document.createElement("div");
    switcherWrap.className = "t3pro-code-mode-switcher";
    switcherWrap.innerHTML = `
      <button type="button" class="t3pro-code-mode-btn ${activeMode === "chat" ? "active" : ""}" data-mode="chat">Chat</button>
      <button type="button" class="t3pro-code-mode-btn ${activeMode === "ide" ? "active" : ""}" data-mode="ide">Code</button>
    `;

    switcherWrap.querySelector('[data-mode="chat"]')?.addEventListener("click", () => setMode("chat"));
    switcherWrap.querySelector('[data-mode="ide"]')?.addEventListener("click", () => setMode("ide"));
    switcherEl = switcherWrap;

    const offSlot = ctx.ui.mountSlot("header-right", "switcher", switcherWrap);

    const updateSwitcher = () => {
      if (!switcherEl) return;
      switcherEl.querySelectorAll(".t3pro-code-mode-btn").forEach((btn) => {
        const m = btn.getAttribute("data-mode");
        btn.classList.toggle("active", m === activeMode);
      });
    };

    // Build or tear down the IDE Dock
    const syncDock = () => {
      const isIde = activeMode === "ide";
      document.documentElement.classList.toggle("t3pro-ide-active", isIde);

      if (!isIde) {
        if (dockEl) {
          dockEl.remove();
          dockEl = null;
        }
        dispatchActivity(null);
        return;
      }

      if (!dockEl) {
        dockEl = document.createElement("div");
        dockEl.className = "t3pro-ide-dock";
        dockEl.innerHTML = `
          <div class="t3pro-ide-resizer-x"></div>
          <div class="t3pro-ide-editor-col">
            <div class="t3pro-ide-tabs-bar" id="t3pro-ide-tabs"></div>
            <div class="t3pro-ide-editor-body">
              <textarea id="t3pro-ide-code-area" placeholder="Select or open a file from the explorer on the right..." spellcheck="false"></textarea>
            </div>
            <div class="t3pro-ide-resizer-y"></div>
            <div class="t3pro-ide-terminal-slot">
              <div class="t3pro-ide-col-header">
                <span>Integrated Terminal</span>
                <span class="t3pro-ide-muted-inline">Connected to Shell</span>
              </div>
              <div class="t3pro-ide-terminal-hint">
                Code Mode dock active. Press Ctrl+Shift+E to switch to Chat Mode.
              </div>
            </div>
          </div>
          <div class="t3pro-ide-resizer-x-inner"></div>
          <div class="t3pro-ide-explorer-col">
            <div class="t3pro-ide-col-header">
              <span class="t3pro-ide-folder-title" id="t3pro-ide-workspace-name">Workspace Explorer</span>
              <div style="display:flex;gap:4px;">
                <button type="button" class="t3pro-ide-icon-btn" id="t3pro-ide-btn-new-file" title="New File">+ File</button>
                <button type="button" class="t3pro-ide-icon-btn" id="t3pro-ide-btn-refresh" title="Refresh">↻</button>
              </div>
            </div>
            <div class="t3pro-ide-explorer-body" id="t3pro-ide-file-tree">
              <div class="t3pro-ide-muted" style="padding: 10px;">Loading workspace entries...</div>
            </div>
          </div>
        `;

        document.body.appendChild(dockEl);

        // Bind editor events
        const textarea = dockEl.querySelector("#t3pro-ide-code-area");
        textarea?.addEventListener("input", () => {
          if (!activeFilePath) return;
          clearTimeout(autoSaveTimer);
          autoSaveTimer = setTimeout(async () => {
            try {
              const wsState = ctx.workspace.getState();
              const cwd = wsState?.activeProjectPath || process.cwd();
              await ctx.rpc.call("writeFile", { cwd, relativePath: activeFilePath, contents: textarea.value });
              ctx.ui.toast(`Saved ${activeFilePath}`);
            } catch (err) {
              ctx.ui.toast(`Save error: ${String(err)}`);
            }
          }, 800);
        });

        // Tab key support in textarea
        textarea?.addEventListener("keydown", (e) => {
          if (e.key === "Tab") {
            e.preventDefault();
            const start = textarea.selectionStart;
            const end = textarea.selectionEnd;
            textarea.value = textarea.value.substring(0, start) + "  " + textarea.value.substring(end);
            textarea.selectionStart = textarea.selectionEnd = start + 2;
          }
        });

        // Refresh button
        dockEl.querySelector("#t3pro-ide-btn-refresh")?.addEventListener("click", () => refreshTree());

        // New File button
        dockEl.querySelector("#t3pro-ide-btn-new-file")?.addEventListener("click", async () => {
          const name = prompt("Enter new file path (relative to workspace):");
          if (!name || !name.trim()) return;
          try {
            const wsState = ctx.workspace.getState();
            const cwd = wsState?.activeProjectPath || process.cwd();
            await ctx.rpc.call("createFile", { cwd, relativePath: name.trim(), contents: "" });
            refreshTree();
            openFile(name.trim());
          } catch (err) {
            ctx.ui.toast(`Failed to create file: ${String(err)}`);
          }
        });
      }

      refreshTree();
    };

    const refreshTree = async () => {
      if (!dockEl) return;
      const treeContainer = dockEl.querySelector("#t3pro-ide-file-tree");
      if (!treeContainer) return;

      const wsState = ctx.workspace.getState();
      const cwd = wsState?.activeProjectPath || process.cwd();
      const wsNameEl = dockEl.querySelector("#t3pro-ide-workspace-name");
      if (wsNameEl) wsNameEl.textContent = cwd.split(/[\\/]/).pop() || "Workspace Explorer";

      try {
        const res = await ctx.rpc.call("listDirectory", { cwd, relativePath: "" });
        if (Array.isArray(res?.entries)) {
          treeContainer.innerHTML = res.entries
            .map(
              (ent) => `
                <div class="t3pro-tree-node ${ent.name === activeFilePath ? "is-active" : ""}" data-path="${ent.name}">
                  <span>${ent.isDirectory ? "📁" : "📄"}</span>
                  <span style="overflow:hidden;text-overflow:ellipsis;">${ent.name}</span>
                </div>
              `,
            )
            .join("");

          treeContainer.querySelectorAll(".t3pro-tree-node").forEach((node) => {
            node.addEventListener("click", () => {
              const p = node.getAttribute("data-path");
              if (p) openFile(p);
            });
          });
        }
      } catch (err) {
        treeContainer.innerHTML = `<div class="t3pro-ide-muted" style="padding:10px;">Failed to load entries (${String(err)})</div>`;
      }
    };

    const openFile = async (relPath) => {
      if (!dockEl) return;
      activeFilePath = relPath;
      if (!openTabs.includes(relPath)) openTabs.push(relPath);

      renderTabs();
      dispatchActivity(relPath);

      const textarea = dockEl.querySelector("#t3pro-ide-code-area");
      try {
        const wsState = ctx.workspace.getState();
        const cwd = wsState?.activeProjectPath || process.cwd();
        const res = await ctx.rpc.call("readFile", { cwd, relativePath: relPath });
        if (textarea && typeof res?.content === "string") {
          textarea.value = res.content;
        }
      } catch (err) {
        if (textarea) textarea.value = `// Error loading file: ${String(err)}`;
      }
    };

    const renderTabs = () => {
      if (!dockEl) return;
      const tabsBar = dockEl.querySelector("#t3pro-ide-tabs");
      if (!tabsBar) return;

      tabsBar.innerHTML = openTabs
        .map(
          (t) => `
            <div class="t3pro-ide-tab ${t === activeFilePath ? "active" : ""}" data-tab="${t}">
              <span>${t.split("/").pop() || t}</span>
              <span class="t3pro-ide-tab-close" data-close="${t}">×</span>
            </div>
          `,
        )
        .join("");

      tabsBar.querySelectorAll(".t3pro-ide-tab").forEach((tabEl) => {
        tabEl.addEventListener("click", (e) => {
          if (e.target?.classList.contains("t3pro-ide-tab-close")) return;
          const t = tabEl.getAttribute("data-tab");
          if (t) openFile(t);
        });
      });

      tabsBar.querySelectorAll(".t3pro-ide-tab-close").forEach((closeBtn) => {
        closeBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          const target = closeBtn.getAttribute("data-close");
          openTabs = openTabs.filter((t) => t !== target);
          if (activeFilePath === target) {
            activeFilePath = openTabs[0] || null;
            if (activeFilePath) openFile(activeFilePath);
            else {
              const textarea = dockEl?.querySelector("#t3pro-ide-code-area");
              if (textarea) textarea.value = "";
              dispatchActivity(null);
            }
          }
          renderTabs();
        });
      });
    };

    const dispatchActivity = (filePath) => {
      const detail = {
        codeMode: activeMode === "ide",
        activeFilePath: filePath,
        provider: "Antigravity",
      };
      Reflect.set(window, "__t3proLastActivity", detail);
      window.dispatchEvent(new CustomEvent("t3pro:activity", { detail }));
    };

    // Initial check
    if (activeMode === "ide") {
      syncDock();
    }

    return () => {
      offCmd();
      offSlot();
      clearTimeout(autoSaveTimer);
      if (dockEl) {
        dockEl.remove();
        dockEl = null;
      }
      document.documentElement.classList.remove("t3pro-ide-active");
    };
  },
};
