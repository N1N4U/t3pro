import fs from "node:fs";
import path from "node:path";
import { config } from "./config.js";
import { fixOwnership } from "./ownership.js";

const DEBUG = false;

export interface LogEntry {
  readonly timestamp: string;
  readonly level: "debug" | "info" | "warn" | "error";
  readonly source: string;
  readonly message: string;
  readonly meta?: Record<string, unknown>;
}

const LOG_BUFFER_LIMIT = 500;
const logBuffer: LogEntry[] = [];
const listeners = new Set<(entry: LogEntry) => void>();
let debugStream: fs.WriteStream | null = null;

function getDebugStream(): fs.WriteStream | null {
  if (debugStream) return debugStream;
  try {
    const homeDir = config.get<string>("paths.homeDir", process.cwd());
    const logsDir = path.join(homeDir, "logs");
    const debugDir = path.join(logsDir, "debug");
    fs.mkdirSync(debugDir, { recursive: true });
    debugStream = fs.createWriteStream(path.join(debugDir, "latest.log"), { flags: "a" });
    debugStream.on("error", () => {});
    fixOwnership(logsDir);
    return debugStream;
  } catch {
    return null;
  }
}

const isDebugEnabled = Boolean(DEBUG || config.get<boolean>("core.debug", false));

function record(level: LogEntry["level"], source: string, message: string, meta?: Record<string, unknown>): void {
  const entry: LogEntry = {
    timestamp: new Date().toISOString(),
    level,
    source,
    message,
    ...(meta ? { meta } : {}),
  };
  logBuffer.push(entry);
  if (logBuffer.length > LOG_BUFFER_LIMIT) {
    logBuffer.shift();
  }
  for (const listener of listeners) {
    listener(entry);
  }
  if (level === "debug" && !isDebugEnabled) return;
  const stream = getDebugStream();
  if (stream && stream.writable) {
    stream.write(`${JSON.stringify({ name: "t3pro", ...entry })}\n`);
  }
}

export function createLogger(source: string) {
  return {
    debug: (message: string, meta?: Record<string, unknown>) => record("debug", source, message, meta),
    info: (message: string, meta?: Record<string, unknown>) => record("info", source, message, meta),
    warn: (message: string, meta?: Record<string, unknown>) => record("warn", source, message, meta),
    error: (message: string, meta?: Record<string, unknown>) => record("error", source, message, meta),
  };
}

export const logger = createLogger("core");

export function getRecentLogs(): readonly LogEntry[] {
  return [...logBuffer];
}

export function subscribeLogs(listener: (entry: LogEntry) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function clearLogBuffer(): void {
  logBuffer.length = 0;
}
