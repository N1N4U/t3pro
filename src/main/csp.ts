import type { ElectronModule } from "./electronTypes.js";

type HeaderMap = Record<string, string[]>;

const EXTRA_CONNECT_HOSTS = [
  "http://localhost:*",
  "http://127.0.0.1:*",
  "https://api.github.com",
  "https://raw.githubusercontent.com",
  "https://github.com",
];

const EXTRA_STYLE_HOSTS = [
  "https://fonts.googleapis.com",
  "https://raw.githubusercontent.com",
  "https://cdn.jsdelivr.net",
];

const EXTRA_IMG_HOSTS = [
  "https://raw.githubusercontent.com",
  "https://avatars.githubusercontent.com",
  "https://i.imgur.com",
  "https://cdn.jsdelivr.net",
];

function findHeaderKey(headers: HeaderMap, targetLower: string): string | undefined {
  return Object.keys(headers).find((key) => key.toLowerCase() === targetLower);
}

function parseCsp(rawPolicy: string): Record<string, string[]> {
  const directives: Record<string, string[]> = {};
  for (const part of rawPolicy.split(";")) {
    const tokens = part.trim().split(/\s+/).filter(Boolean);
    const name = tokens.shift();
    if (name && !Object.prototype.hasOwnProperty.call(directives, name)) {
      directives[name] = tokens;
    }
  }
  return directives;
}

function appendTokens(directives: Record<string, string[]>, directive: string, values: string[]): void {
  const bucket = directives[directive] ?? directives["default-src"];
  if (!bucket) return;
  if (!directives[directive]) {
    directives[directive] = [...bucket];
  }
  const target = directives[directive]!;
  if (target.includes("'none'")) {
    target.splice(target.indexOf("'none'"), 1);
  }
  for (const value of values) {
    if (!target.includes(value)) target.push(value);
  }
}

export function patchCspHeaders(headers: HeaderMap): HeaderMap {
  const reportOnly = findHeaderKey(headers, "content-security-policy-report-only");
  if (reportOnly) delete headers[reportOnly];

  const cspKey = findHeaderKey(headers, "content-security-policy");
  if (!cspKey || !headers[cspKey]?.[0]) return headers;

  const directives = parseCsp(headers[cspKey]![0]!);
  appendTokens(directives, "connect-src", EXTRA_CONNECT_HOSTS);
  appendTokens(directives, "style-src", ["'unsafe-inline'", ...EXTRA_STYLE_HOSTS]);
  appendTokens(directives, "font-src", EXTRA_STYLE_HOSTS);
  appendTokens(directives, "img-src", ["data:", "blob:", ...EXTRA_IMG_HOSTS]);
  appendTokens(directives, "script-src", ["'unsafe-eval'", "t3pro:"]);

  headers[cspKey] = [
    Object.entries(directives)
      .filter(([, vals]) => vals.length > 0)
      .map(([name, vals]) => `${name} ${vals.join(" ")}`)
      .join("; "),
  ];
  return headers;
}

export function initCsp(electron: ElectronModule): void {
  electron.session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    if (details.responseHeaders) {
      patchCspHeaders(details.responseHeaders);
    }
    callback({ responseHeaders: details.responseHeaders });
  });
}
