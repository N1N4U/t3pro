import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export interface AsarFileNode {
  size?: number;
  offset?: string;
  unpacked?: boolean;
  link?: string;
  files?: Record<string, AsarFileNode>;
}

export interface AsarHeaderInfo {
  readonly header: { files?: Record<string, AsarFileNode> };
  readonly headerSha256: string;
}

export interface StubAsarOptions {
  readonly entryCode: string;
  readonly packageName?: string;
  readonly stubMetadata?: Record<string, unknown>;
}

export const STUB_MARKER_ENTRY = ".t3pro-stub.json";

/**
 * Writes a minimal Electron ASAR archive containing `index.js`, `package.json`,
 * and `.t3pro-stub.json`, matching Vencord's `app_asar.go` layout without `@electron/asar`.
 */
export function writeStubAsar(outPath: string, options: StubAsarOptions): { headerSha256: string } {
  const indexBuf = Buffer.from(options.entryCode, "utf8");
  const pkgBuf = Buffer.from(
    JSON.stringify(
      {
        name: options.packageName ?? "t3code",
        main: "index.js",
      },
      null,
      2,
    ),
    "utf8",
  );
  const stubBuf = Buffer.from(
    JSON.stringify({ t3proStub: true, ...(options.stubMetadata ?? {}) }),
    "utf8",
  );

  const files: Record<string, { size: number; offset: string }> = {
    "index.js": { size: indexBuf.length, offset: "0" },
    "package.json": { size: pkgBuf.length, offset: String(indexBuf.length) },
    [STUB_MARKER_ENTRY]: { size: stubBuf.length, offset: String(indexBuf.length + pkgBuf.length) },
  };

  const jsonBuf = Buffer.from(JSON.stringify({ files }), "utf8");
  const headerSha256 = crypto.createHash("sha256").update(jsonBuf).digest("hex");

  const dataSize = 4;
  const alignedSize = (jsonBuf.length + dataSize - 1) & ~(dataSize - 1);
  const headerSize = alignedSize + 8;
  const headerObjectSize = alignedSize + dataSize;

  const preamble = Buffer.alloc(16);
  preamble.writeUInt32LE(dataSize, 0);
  preamble.writeUInt32LE(headerSize, 4);
  preamble.writeUInt32LE(headerObjectSize, 8);
  preamble.writeUInt32LE(jsonBuf.length, 12);

  const paddedHeader = Buffer.alloc(alignedSize);
  jsonBuf.copy(paddedHeader);

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const archive = Buffer.concat([preamble, paddedHeader, indexBuf, pkgBuf, stubBuf]);
  fs.writeFileSync(outPath, archive);

  return { headerSha256 };
}

/**
 * Reads and parses the JSON header of an ASAR archive plus its raw header SHA-256.
 */
export function readAsarHeader(asarPath: string): AsarHeaderInfo | null {
  if (!fs.existsSync(asarPath)) return null;
  let fd: number | null = null;
  try {
    const stat = fs.statSync(asarPath);
    if (!stat.isFile() || stat.size < 16) return null;

    fd = fs.openSync(asarPath, "r");
    const preamble = Buffer.alloc(16);
    if (fs.readSync(fd, preamble, 0, 16, 0) !== 16) return null;

    const dataSize = preamble.readUInt32LE(0);
    const jsonLen = preamble.readUInt32LE(12);
    if (dataSize !== 4 || jsonLen === 0 || jsonLen > 32 * 1024 * 1024 || 16 + jsonLen > stat.size) {
      return null;
    }

    const jsonBuf = Buffer.alloc(jsonLen);
    if (fs.readSync(fd, jsonBuf, 0, jsonLen, 16) !== jsonLen) return null;

    const header = JSON.parse(jsonBuf.toString("utf8")) as { files?: Record<string, AsarFileNode> };
    const headerSha256 = crypto.createHash("sha256").update(jsonBuf).digest("hex");
    return { header, headerSha256 };
  } catch {
    return null;
  } finally {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        // Ignore close error
      }
    }
  }
}

function headerHasEntry(node: Record<string, AsarFileNode> | undefined, entryName: string): boolean {
  if (!node) return false;
  for (const [name, child] of Object.entries(node)) {
    if (name === entryName && !child.files) return true;
    if (child.files && headerHasEntry(child.files, entryName)) return true;
  }
  return false;
}

export function isT3ProStubAsar(asarPath: string): boolean {
  const info = readAsarHeader(asarPath);
  return Boolean(info?.header.files && STUB_MARKER_ENTRY in info.header.files);
}

export function isLegacyPatchedAsar(asarPath: string): boolean {
  const info = readAsarHeader(asarPath);
  return headerHasEntry(info?.header.files, "t3pro-bootstrap.cjs");
}
