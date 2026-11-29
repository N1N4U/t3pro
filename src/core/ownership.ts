import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export interface EffectiveUserIdentity {
  readonly uid: number;
  readonly gid: number;
  readonly homeDir: string;
}

function parsePasswdEntry(username: string): EffectiveUserIdentity | null {
  try {
    if (!fs.existsSync("/etc/passwd")) return null;
    const lines = fs.readFileSync("/etc/passwd", "utf8").split(/\r?\n/);
    for (const line of lines) {
      if (!line || line.startsWith("#")) continue;
      const parts = line.split(":");
      if (parts.length >= 6 && parts[0] === username) {
        const uid = Number.parseInt(parts[2] ?? "", 10);
        const gid = Number.parseInt(parts[3] ?? "", 10);
        const homeDir = parts[5] ?? "";
        if (Number.isInteger(uid) && Number.isInteger(gid) && homeDir) {
          return { uid, gid, homeDir };
        }
      }
    }
  } catch {
    // Ignore unreadable /etc/passwd
  }
  return null;
}

function resolveUnixHome(username: string): string | null {
  const fromPasswd = parsePasswdEntry(username);
  if (fromPasswd) return fromPasswd.homeDir;

  if (os.platform() === "darwin") {
    try {
      const out = execFileSync("dscl", [".", "-read", `/Users/${username}`, "NFSHomeDirectory"], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      });
      const match = /NFSHomeDirectory:\s*(.+)/.exec(out);
      if (match?.[1]) return match[1].trim();
    } catch {
      // Fallback below
    }
    const macDefault = path.join("/Users", username);
    if (fs.existsSync(macDefault)) return macDefault;
  }

  return null;
}

export function getEffectiveUserIdentity(): EffectiveUserIdentity | null {
  if (typeof process.getuid !== "function" || process.getuid() !== 0) {
    return null;
  }

  const sudoUser = process.env.SUDO_USER || process.env.DOAS_USER;
  if (!sudoUser || sudoUser === "root") {
    return null;
  }

  const passwd = parsePasswdEntry(sudoUser);
  const envUid = process.env.SUDO_UID ? Number.parseInt(process.env.SUDO_UID, 10) : Number.NaN;
  const envGid = process.env.SUDO_GID ? Number.parseInt(process.env.SUDO_GID, 10) : Number.NaN;

  const uid = Number.isInteger(envUid) ? envUid : (passwd?.uid ?? Number.NaN);
  const gid = Number.isInteger(envGid) ? envGid : (passwd?.gid ?? Number.NaN);
  const homeDir =
    passwd?.homeDir ??
    resolveUnixHome(sudoUser) ??
    (process.env.HOME && process.env.HOME !== "/root" && process.env.HOME !== "/var/root"
      ? process.env.HOME
      : null);

  if (!Number.isInteger(uid) || !Number.isInteger(gid) || !homeDir) {
    return null;
  }

  return { uid, gid, homeDir };
}

export function resolveUserHomeDir(): string {
  return getEffectiveUserIdentity()?.homeDir ?? os.homedir();
}

export function fixOwnership(targetPath: string): void {
  const identity = getEffectiveUserIdentity();
  if (!identity || !fs.existsSync(targetPath)) return;

  const chownEntry = (entryPath: string): void => {
    try {
      const stat = fs.lstatSync(entryPath);
      if (stat.isSymbolicLink() && typeof fs.lchownSync === "function") {
        fs.lchownSync(entryPath, identity.uid, identity.gid);
      } else if (!stat.isSymbolicLink()) {
        fs.chownSync(entryPath, identity.uid, identity.gid);
      }
      if (stat.isDirectory()) {
        for (const child of fs.readdirSync(entryPath)) {
          chownEntry(path.join(entryPath, child));
        }
      }
    } catch {
      // Best-effort ownership restoration
    }
  };

  chownEntry(targetPath);
}
