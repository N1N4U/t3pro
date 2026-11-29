const GREEN = "\x1b[32m";
const BRIGHT_GREEN = "\x1b[92m";
const RED = "\x1b[31m";
const YELLOW = "\x1b[33m";
const CYAN = "\x1b[36m";
const DIM = "\x1b[2m";
const BOLD = "\x1b[1m";
const RESET = "\x1b[0m";

let progressLineActive = false;

function endProgressLine(): void {
  if (progressLineActive) {
    process.stdout.write("\n");
    progressLineActive = false;
  }
}

export function renderProgress(percent: number, label: string): void {
  const clamped = Math.max(0, Math.min(100, Math.round(percent)));
  const width = 28;
  const filled = Math.round((clamped / 100) * width);
  const bar = `${BRIGHT_GREEN}${"█".repeat(filled)}${DIM}${"░".repeat(width - filled)}${RESET}`;
  const pct = `${BOLD}${GREEN}${String(clamped).padStart(3, " ")}%${RESET}`;
  if (process.stdout.isTTY) {
    process.stdout.write(`\r\x1b[2K  [${bar}] ${pct}  ${label}`);
    if (clamped >= 100) {
      process.stdout.write("\n");
      progressLineActive = false;
    } else {
      progressLineActive = true;
    }
  } else {
    process.stdout.write(`  [${bar}] ${pct}  ${label}\n`);
  }
}

export function printSuccess(message: string): void {
  endProgressLine();
  process.stdout.write(`${BRIGHT_GREEN}✔${RESET} ${BOLD}${message}${RESET}\n`);
}

export function printInfo(message: string): void {
  endProgressLine();
  process.stdout.write(`${CYAN}ℹ${RESET} ${message}\n`);
}

export function printDetail(label: string, value: string): void {
  endProgressLine();
  process.stdout.write(`  ${DIM}${label.padEnd(14, " ")}${RESET}${value}\n`);
}

export function printWarn(message: string): void {
  endProgressLine();
  process.stdout.write(`${YELLOW}!${RESET} ${message}\n`);
}

export function printError(message: string, code?: string): void {
  endProgressLine();
  const tag = code ? ` ${DIM}[${code}]${RESET}` : "";
  process.stderr.write(`${RED}✖ ${BOLD}${message}${RESET}${tag}\n`);
}
