import { createRequire } from "node:module";

const localRequire = createRequire(typeof __filename !== "undefined" ? __filename : import.meta.url);
const electron = localRequire("electron") as {
  contextBridge: { exposeInMainWorld(apiKey: string, api: unknown): void };
  ipcRenderer: {
    invoke(channel: string, payload?: unknown): Promise<unknown>;
    sendSync<T = unknown>(channel: string, payload?: unknown): T;
    on(channel: string, listener: (_event: unknown, data: unknown) => void): void;
    removeListener(channel: string, listener: (_event: unknown, data: unknown) => void): void;
  };
  webFrame: {
    executeJavaScript(code: string, userGesture?: boolean): Promise<unknown>;
  };
};

const t3proNative = {
  invoke: (channel: string, payload?: unknown): Promise<unknown> => {
    if (typeof channel !== "string" || !channel.startsWith("t3pro:")) {
      return Promise.reject(new Error("Invalid t3pro IPC channel"));
    }
    return electron.ipcRenderer.invoke(channel, payload);
  },
  onEvent: (listener: (data: { channel: string; payload?: unknown }) => void): (() => void) => {
    const handler = (_event: unknown, data: unknown) => {
      if (data && typeof data === "object") {
        listener(data as { channel: string; payload?: unknown });
      }
    };
    electron.ipcRenderer.on("t3pro:event", handler);
    return () => electron.ipcRenderer.removeListener("t3pro:event", handler);
  },
  showNativeNotification: (payload: {
    title: string;
    body: string;
    silent?: boolean;
    threadId?: string;
    environmentId?: string;
    category?: string;
  }) => electron.ipcRenderer.invoke("t3pro:notify:show", payload),
  fs: {
    createFile: (input: { cwd: string; relativePath: string; contents?: string }) =>
      electron.ipcRenderer.invoke("t3pro:fs:createFile", input),
    createDirectory: (input: { cwd: string; relativePath: string }) =>
      electron.ipcRenderer.invoke("t3pro:fs:createDirectory", input),
    deleteEntry: (input: { cwd: string; relativePath: string; recursive?: boolean }) =>
      electron.ipcRenderer.invoke("t3pro:fs:deleteEntry", input),
    renameEntry: (input: { cwd: string; oldRelativePath: string; newRelativePath: string }) =>
      electron.ipcRenderer.invoke("t3pro:fs:renameEntry", input),
    getTreeMarkdown: (input: { cwd: string; subPath?: string; maxDepth?: number; includeIgnored?: boolean }) =>
      electron.ipcRenderer.invoke("t3pro:fs:getTreeMarkdown", input),
  },
};

electron.contextBridge.exposeInMainWorld("t3proNative", t3proNative);

try {
  const assets = electron.ipcRenderer.sendSync<{ js?: string; css?: string }>(
    "t3pro:preload:getRenderer",
  );
  if (assets?.js) {
    void electron.webFrame.executeJavaScript(assets.js, true);
  }
  if (assets?.css) {
    const injectCss = () => {
      if (document.getElementById("t3pro-injected-css")) return;
      const style = document.createElement("style");
      style.id = "t3pro-injected-css";
      style.textContent = assets.css!;
      (document.head || document.documentElement).appendChild(style);
    };
    if (typeof document !== "undefined") {
      if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", injectCss, { once: true });
      } else {
        injectCss();
      }
    }
  }
} catch {
  // Renderer assets still load via did-finish-load fallback if needed
}

const originalPreload = process.env.T3PRO_ORIGINAL_PRELOAD;
if (originalPreload) {
  localRequire(originalPreload);
}
