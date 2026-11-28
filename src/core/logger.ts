import fs from "node:fs";
import path from "node:path";
import pino from "pino";
import { config } from "./config.js";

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

function ensureDebugLogStream(): pino.DestinationStream {
  const projectRoot = config.get<string>("paths.projectRoot", process.cwd());
  const debugDir = path.join(projectRoot, "logs", "debug");
  fs.mkdirSync(debugDir, { recursive: true });
  const debugFile = path.join(debugDir, "latest.log");
  return pino.destination({ dest: debugFile, sync: false });
}

const isDebugEnabled = Boolean(DEBUG || config.get<boolean>("core.debug", false));

const streams: pino.StreamEntry[] = [
  { level: "debug", stream: ensureDebugLogStream() },
];

const rootPino = pino(
  {
    name: "t3pro",
    level: isDebugEnabled ? "debug" : "info",
  },
  pino.multistream(streams),
);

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
  rootPino[level]({ source, ...(meta ?? {}) }, message);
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
