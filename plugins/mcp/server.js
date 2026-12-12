import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const TOOLS = [
  {
    name: "read_file",
    description: "Read a workspace-relative file.",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string", description: "Workspace-relative file path" },
        startLine: { type: "number", description: "Optional 1-based start line" },
        endLine: { type: "number", description: "Optional 1-based end line" },
      },
      required: ["path"],
    },
  },
  {
    name: "write_file",
    description: "Write or overwrite a workspace-relative file.",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string" },
        content: { type: "string" },
      },
      required: ["path", "content"],
    },
  },
  {
    name: "create_file",
    description: "Create a new workspace-relative file.",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string" },
        content: { type: "string" },
      },
      required: ["path", "content"],
    },
  },
  {
    name: "delete_file",
    description: "Delete a workspace-relative file.",
    inputSchema: {
      type: "object",
      properties: { path: { type: "string" } },
      required: ["path"],
    },
  },
  {
    name: "list_files",
    description: "List files and directories under a workspace-relative path.",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string", description: "Relative directory (default '.')" },
        maxDepth: { type: "number", description: "Max recursion depth (default 3)" },
      },
    },
  },
  {
    name: "search_file",
    description: "Search text across files in the workspace.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string" },
        path: { type: "string", description: "Optional relative subdirectory" },
        maxResults: { type: "number", description: "Max matches (default 50)" },
      },
      required: ["query"],
    },
  },
  {
    name: "create_directory",
    description: "Create a workspace-relative directory.",
    inputSchema: {
      type: "object",
      properties: { path: { type: "string" } },
      required: ["path"],
    },
  },
  {
    name: "delete_directory",
    description: "Delete a workspace-relative directory (blocks .git).",
    inputSchema: {
      type: "object",
      properties: { path: { type: "string" } },
      required: ["path"],
    },
  },
  {
    name: "git_status",
    description: "Run git status --porcelain=v1 in the workspace.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "git_branch",
    description: "Get current git branch and branches.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "git_diff",
    description: "Get git diff for the workspace or a specific path.",
    inputSchema: {
      type: "object",
      properties: { path: { type: "string" }, staged: { type: "boolean" } },
    },
  },
  {
    name: "git_log",
    description: "Get recent git commits.",
    inputSchema: {
      type: "object",
      properties: { limit: { type: "number", description: "Default 15" } },
    },
  },
  {
    name: "run_command",
    description: "Run a shell command in the active workspace.",
    inputSchema: {
      type: "object",
      properties: {
        command: { type: "string" },
        timeoutMs: { type: "number", description: "Default 30000" },
      },
      required: ["command"],
    },
  },
  {
    name: "get_project_context",
    description: "Read shared project context notes stored for this workspace.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "update_project_context",
    description: "Update shared project context notes for this workspace.",
    inputSchema: {
      type: "object",
      properties: { content: { type: "string" } },
      required: ["content"],
    },
  },
];

function resolveWorkspacePath(workspaceRoot, relPath = ".") {
  if (!workspaceRoot) throw new Error("No active workspace path set.");
  const root = path.resolve(workspaceRoot);
  const target = path.resolve(root, relPath || ".");
  if (target !== root && !target.startsWith(root + path.sep)) {
    throw new Error(`Path escapes workspace: ${relPath}`);
  }
  return target;
}

function walkFiles(dir, root, depth, maxDepth, out) {
  if (depth > maxDepth || out.length >= 500) return;
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (entry.name === "node_modules" || entry.name === ".git" || entry.name === "dist") continue;
    const full = path.join(dir, entry.name);
    const rel = path.relative(root, full).split(path.sep).join("/");
    out.push(entry.isDirectory() ? `${rel}/` : rel);
    if (entry.isDirectory()) walkFiles(full, root, depth + 1, maxDepth, out);
    if (out.length >= 500) break;
  }
}

function searchInDir(dir, root, query, maxResults, out) {
  if (out.length >= maxResults) return;
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (entry.name === "node_modules" || entry.name === ".git" || entry.name === "dist") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      searchInDir(full, root, query, maxResults, out);
    } else {
      try {
        const stat = fs.statSync(full);
        if (stat.size > 512 * 1024) continue;
        const text = fs.readFileSync(full, "utf8");
        const lines = text.split(/\r?\n/);
        const rel = path.relative(root, full).split(path.sep).join("/");
        for (let i = 0; i < lines.length; i++) {
          if (lines[i].includes(query)) {
            out.push(`${rel}:${i + 1}: ${lines[i].slice(0, 200)}`);
            if (out.length >= maxResults) return;
          }
        }
      } catch {}
    }
  }
}

export default {
  async onLoad(ctx) {
    let server = null;
    let tunnelProc = null;
    let running = false;
    let localUrl = "";
    let publicUrl = "";
    let lastError = "";
    let workspacePath = "";
    let activeThreadId = "";

    const ensureToken = () => {
      let token = String(ctx.settings.get("authToken", "") || "").trim();
      if (!token) {
        token = `local_${crypto.randomBytes(18).toString("hex")}`;
        ctx.settings.set("authToken", token);
      }
      return token;
    };

    const getStatus = () => {
      const token = ensureToken();
      const requireAuth = Boolean(ctx.settings.get("requireAuth", true));
      const baseEndpoint = publicUrl || localUrl;
      const endpoint = baseEndpoint ? `${baseEndpoint}/mcp` : "";
      const authenticatedEndpoint =
        endpoint && requireAuth ? `${endpoint}?access_token=${encodeURIComponent(token)}` : endpoint;
      return {
        running,
        localUrl,
        publicUrl,
        endpoint,
        authenticatedEndpoint,
        token,
        requireAuth,
        publicProvider: String(ctx.settings.get("publicProvider", "none") || "none"),
        workspacePath,
        activeThreadId,
        lastError,
        toolCount: TOOLS.length,
      };
    };

    const emitStatus = () => {
      ctx.emitEvent("statusChanged", getStatus());
    };

    const stopTunnel = () => {
      if (tunnelProc) {
        try {
          tunnelProc.kill();
        } catch {}
        tunnelProc = null;
      }
      publicUrl = "";
    };

    const startTunnel = async (port) => {
      stopTunnel();
      const provider = String(ctx.settings.get("publicProvider", "none") || "none");
      if (provider === "none") return;

      if (provider === "cloudflare") {
        const bin = String(ctx.settings.get("cloudflaredPath", "cloudflared") || "cloudflared");
        tunnelProc = spawn(bin, ["tunnel", "--url", `http://127.0.0.1:${port}`], {
          stdio: ["ignore", "pipe", "pipe"],
          windowsHide: true,
        });
        const onData = (chunk) => {
          const text = String(chunk);
          const match = text.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/i);
          if (match && !publicUrl) {
            publicUrl = match[0];
            emitStatus();
          }
        };
        tunnelProc.stdout?.on("data", onData);
        tunnelProc.stderr?.on("data", onData);
        tunnelProc.on("error", (err) => {
          lastError = `cloudflared failed: ${err.message}`;
          emitStatus();
        });
      } else if (provider === "ngrok") {
        const args = ["http", String(port), "--log=stdout"];
        const domain = String(ctx.settings.get("ngrokDomain", "") || "").trim();
        if (domain) args.push(`--domain=${domain}`);
        const env = { ...process.env };
        const authtoken = String(ctx.settings.get("ngrokAuthtoken", "") || "").trim();
        if (authtoken) env.NGROK_AUTHTOKEN = authtoken;
        tunnelProc = spawn("ngrok", args, {
          stdio: ["ignore", "pipe", "pipe"],
          env,
          windowsHide: true,
        });
        const onData = (chunk) => {
          const text = String(chunk);
          const match = text.match(/url=(https:\/\/[^\s]+)/i);
          if (match && !publicUrl) {
            publicUrl = match[1];
            emitStatus();
          }
        };
        tunnelProc.stdout?.on("data", onData);
        tunnelProc.stderr?.on("data", onData);
        tunnelProc.on("error", (err) => {
          lastError = `ngrok failed: ${err.message}`;
          emitStatus();
        });
      }
    };

    const runTool = async (name, args = {}) => {
      const root = workspacePath;
      switch (name) {
        case "read_file": {
          const file = resolveWorkspacePath(root, args.path);
          const raw = fs.readFileSync(file, "utf8");
          if (args.startLine || args.endLine) {
            const lines = raw.split(/\r?\n/);
            const start = Math.max(1, Number(args.startLine) || 1) - 1;
            const end = Math.min(lines.length, Number(args.endLine) || lines.length);
            return lines.slice(start, end).join("\n");
          }
          return raw;
        }
        case "write_file":
        case "create_file": {
          const file = resolveWorkspacePath(root, args.path);
          fs.mkdirSync(path.dirname(file), { recursive: true });
          fs.writeFileSync(file, String(args.content ?? ""), "utf8");
          return `Wrote ${args.path}`;
        }
        case "delete_file": {
          const file = resolveWorkspacePath(root, args.path);
          fs.unlinkSync(file);
          return `Deleted ${args.path}`;
        }
        case "list_files": {
          const dir = resolveWorkspacePath(root, args.path || ".");
          const out = [];
          walkFiles(dir, resolveWorkspacePath(root, "."), 0, Number(args.maxDepth) || 3, out);
          return out.join("\n");
        }
        case "search_file": {
          const dir = resolveWorkspacePath(root, args.path || ".");
          const out = [];
          searchInDir(dir, resolveWorkspacePath(root, "."), String(args.query || ""), Number(args.maxResults) || 50, out);
          return out.length ? out.join("\n") : "No matches found.";
        }
        case "create_directory": {
          const dir = resolveWorkspacePath(root, args.path);
          fs.mkdirSync(dir, { recursive: true });
          return `Created directory ${args.path}`;
        }
        case "delete_directory": {
          if (String(args.path || "").includes(".git")) {
            throw new Error("Deleting .git is blocked.");
          }
          const dir = resolveWorkspacePath(root, args.path);
          fs.rmSync(dir, { recursive: true, force: true });
          return `Deleted directory ${args.path}`;
        }
        case "git_status": {
          const cwd = resolveWorkspacePath(root, ".");
          const { stdout } = await execFileAsync("git", ["status", "--porcelain=v1"], { cwd });
          return stdout || "Clean working tree.";
        }
        case "git_branch": {
          const cwd = resolveWorkspacePath(root, ".");
          const { stdout } = await execFileAsync("git", ["branch", "-a"], { cwd });
          return stdout;
        }
        case "git_diff": {
          const cwd = resolveWorkspacePath(root, ".");
          const gitArgs = ["diff"];
          if (args.staged) gitArgs.push("--staged");
          if (args.path) gitArgs.push("--", String(args.path));
          const { stdout } = await execFileAsync("git", gitArgs, { cwd, maxBuffer: 2 * 1024 * 1024 });
          return stdout || "No diff.";
        }
        case "git_log": {
          const cwd = resolveWorkspacePath(root, ".");
          const limit = Math.min(50, Math.max(1, Number(args.limit) || 15));
          const { stdout } = await execFileAsync("git", ["log", "--oneline", `-n${limit}`], { cwd });
          return stdout;
        }
        case "run_command": {
          const cwd = resolveWorkspacePath(root, ".");
          const shell = process.platform === "win32" ? "powershell.exe" : "sh";
          const shellArgs =
            process.platform === "win32" ? ["-NoProfile", "-Command", String(args.command)] : ["-c", String(args.command)];
          const { stdout, stderr } = await execFileAsync(shell, shellArgs, {
            cwd,
            timeout: Number(args.timeoutMs) || 30_000,
            maxBuffer: 2 * 1024 * 1024,
          });
          return [stdout, stderr].filter(Boolean).join("\n") || "(no output)";
        }
        case "get_project_context": {
          return String(ctx.storage.get(`context:${root}`, "No project context saved yet."));
        }
        case "update_project_context": {
          ctx.storage.set(`context:${root}`, String(args.content ?? ""));
          return "Project context updated.";
        }
        default:
          throw new Error(`Unknown tool: ${name}`);
      }
    };

    const handleMcpRequest = async (req, res) => {
      res.setHeader("Access-Control-Allow-Origin", "*");
      res.setHeader(
        "Access-Control-Allow-Headers",
        "Content-Type, Accept, Mcp-Session-Id, Authorization, X-LocalBridge-Token",
      );
      res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");

      if (req.method === "OPTIONS") {
        res.writeHead(204);
        res.end();
        return;
      }

      const url = new URL(req.url || "/", "http://127.0.0.1");
      if (url.pathname === "/health") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true, running, workspacePath }));
        return;
      }

      if (url.pathname !== "/mcp") {
        res.writeHead(404, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Not found" }));
        return;
      }

      if (Boolean(ctx.settings.get("requireAuth", true))) {
        const expected = ensureToken();
        const authHeader = String(req.headers.authorization || "");
        const bearer = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
        const headerToken = String(req.headers["x-localbridge-token"] || "").trim();
        const queryToken = String(url.searchParams.get("access_token") || "").trim();
        const provided = bearer || headerToken || queryToken;
        if (provided !== expected) {
          res.writeHead(401, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Unauthorized" }));
          return;
        }
      }

      if (req.method === "GET") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ name: "t3pro-mcp", version: "1.0.0", tools: TOOLS.length }));
        return;
      }

      if (req.method !== "POST") {
        res.writeHead(405);
        res.end();
        return;
      }

      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      let body;
      try {
        body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      } catch {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }));
        return;
      }

      const { id, method, params } = body || {};
      const sendResult = (result) => {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ jsonrpc: "2.0", id: id ?? null, result }));
      };
      const sendError = (code, message) => {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ jsonrpc: "2.0", id: id ?? null, error: { code, message } }));
      };

      try {
        if (method === "initialize") {
          sendResult({
            protocolVersion: "2024-11-05",
            capabilities: { tools: {} },
            serverInfo: { name: "t3pro-mcp", version: "1.0.0" },
          });
        } else if (method === "notifications/initialized" || method === "ping") {
          sendResult({});
        } else if (method === "tools/list") {
          sendResult({ tools: TOOLS });
        } else if (method === "tools/call") {
          const text = await runTool(params?.name, params?.arguments || {});
          sendResult({ content: [{ type: "text", text: String(text) }] });
        } else {
          sendError(-32601, `Method not found: ${method}`);
        }
      } catch (err) {
        sendError(-32000, err instanceof Error ? err.message : String(err));
      }
    };

    const start = async () => {
      if (running) return getStatus();
      lastError = "";
      ensureToken();
      const desiredPort = Number(ctx.settings.get("port", 3847)) || 3847;
      server = http.createServer((req, res) => {
        void handleMcpRequest(req, res);
      });

      await new Promise((resolve, reject) => {
        server.once("error", (err) => {
          if (err.code === "EADDRINUSE") {
            server.listen(0, "127.0.0.1", resolve);
          } else {
            reject(err);
          }
        });
        server.listen(desiredPort, "127.0.0.1", resolve);
      });

      const addr = server.address();
      const actualPort = typeof addr === "object" && addr ? addr.port : desiredPort;
      localUrl = `http://127.0.0.1:${actualPort}`;
      running = true;
      await startTunnel(actualPort);
      emitStatus();
      ctx.logger.info(`MCP server listening on ${localUrl}/mcp`);
      return getStatus();
    };

    const stop = async () => {
      stopTunnel();
      if (server) {
        await new Promise((resolve) => server.close(() => resolve()));
        server = null;
      }
      running = false;
      localUrl = "";
      emitStatus();
      return getStatus();
    };

    ctx.registerRpc("getStatus", async () => getStatus());
    ctx.registerRpc("start", async () => start());
    ctx.registerRpc("stop", async () => stop());
    ctx.registerRpc("restart", async () => {
      await stop();
      return start();
    });
    ctx.registerRpc("rotateToken", async () => {
      const next = `local_${crypto.randomBytes(18).toString("hex")}`;
      ctx.settings.set("authToken", next);
      emitStatus();
      return getStatus();
    });
    ctx.registerRpc("setWorkspace", async (payload) => {
      if (payload && typeof payload === "object") {
        if (typeof payload.workspacePath === "string") workspacePath = payload.workspacePath;
        if (typeof payload.activeThreadId === "string") activeThreadId = payload.activeThreadId;
      }
      return getStatus();
    });

    if (Boolean(ctx.settings.get("autoStart", false))) {
      void start().catch((err) => {
        lastError = err instanceof Error ? err.message : String(err);
      });
    }

    return async () => {
      await stop();
    };
  },
};
