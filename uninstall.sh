#!/usr/bin/env bash
set -euo pipefail

GREEN='\033[0;32m'
YELLOW='\033[0;33m'
RED='\033[0;31m'
GRAY='\033[0;90m'
BOLD='\033[1m'
RESET='\033[0m'

echo ""
echo -e "  ${BOLD}T3 Pro Uninstaller${RESET}"
echo -e "  ${GRAY}Unofficial Mod for T3 Code${RESET}"
echo ""
echo -e "  ${YELLOW}${BOLD}[IMPORTANT] Disclaimer${RESET}"
echo -e "  ${YELLOW}Not affiliated with or endorsed by T3 Tools, Inc.${RESET}"
echo -e "  ${GRAY}------------------------------------------------------------${RESET}"
echo ""

if ! command -v node >/dev/null 2>&1; then
  echo -e "  ${RED}✖ Node.js is required.${RESET}" >&2
  exit 1
fi

REAL_USER="${SUDO_USER:-${DOAS_USER:-}}"
REAL_HOME="$HOME"
if [ "$(id -u)" -eq 0 ] && [ -n "$REAL_USER" ] && [ "$REAL_USER" != "root" ]; then
  if command -v getent >/dev/null 2>&1; then
    USER_HOME="$(getent passwd "$REAL_USER" | cut -d: -f6 || true)"
  elif command -v dscl >/dev/null 2>&1; then
    USER_HOME="$(dscl . -read "/Users/$REAL_USER" NFSHomeDirectory 2>/dev/null | awk '{print $2}' || true)"
  else
    USER_HOME="$(eval echo "~$REAL_USER" 2>/dev/null || true)"
  fi
  [ -n "${USER_HOME:-}" ] && REAL_HOME="$USER_HOME"
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")" 2>/dev/null && pwd || pwd)"
SOURCE_DIR="$SCRIPT_DIR"
is_t3pro_source() {
  local dir="$1"
  [ -f "$dir/package.json" ] && grep -q '"name"[[:space:]]*:[[:space:]]*"t3pro"' "$dir/package.json" 2>/dev/null
}

if ! is_t3pro_source "$SOURCE_DIR"; then
  SOURCE_DIR="$REAL_HOME/.t3pro/source"
fi

if ! is_t3pro_source "$SOURCE_DIR"; then
  CHANNEL="${T3PRO_CHANNEL:-main}"
  RELEASE_TAG="latest"
  if [ "$CHANNEL" = "dev" ]; then
    RELEASE_TAG="dev-latest"
  fi

  REPO_ARG=""
  prev=""
  for arg in "$@"; do
    case "$arg" in
      --repo=*) REPO_ARG="${arg#--repo=}" ;;
      *)
        if [ "$prev" = "--repo" ]; then
          REPO_ARG="$arg"
        fi
        ;;
    esac
    prev="$arg"
  done

  REPO_SLUG="${REPO_ARG:-${T3PRO_REPO:-N1N4U/t3pro}}"
  BUNDLE_URL="${T3PRO_BUNDLE_URL:-https://github.com/${REPO_SLUG}/releases/download/${RELEASE_TAG}/t3pro-bundle.tar.gz}"
  TAR_PATH="$(mktemp "${TMPDIR:-/tmp}/t3pro-bundle.XXXXXX.tar.gz")"
  trap 'rm -f "${TAR_PATH:-}"' EXIT
  if curl -fsSL "$BUNDLE_URL" -o "$TAR_PATH"; then
    mkdir -p "$SOURCE_DIR"
    tar -xzf "$TAR_PATH" -C "$SOURCE_DIR"
    rm -f "$TAR_PATH"
  else
    echo -e "  ${RED}✖ Could not locate or download T3 Pro uninstaller from ${REPO_SLUG}.${RESET}" >&2
    exit 1
  fi
fi

cd "$SOURCE_DIR"

if [ -d "src" ] || [ ! -f "dist/index.js" ]; then
  if [ ! -d "node_modules" ]; then
    if [ -d "src" ] && command -v pnpm >/dev/null 2>&1; then
      pnpm install --silent
    elif [ -d "src" ]; then
      npm install --silent
    else
      npm install --omit=dev --silent
    fi
  fi
  if [ -d "src" ] && [ ! -f "dist/index.js" ]; then
    npm run build --silent
  fi
fi

HAS_MODE=0
for arg in "$@"; do
  if [ "$arg" = "--keep-config" ] || [ "$arg" = "--purge" ]; then
    HAS_MODE=1
  fi
done

EXTRA_ARGS=()
if [ "$HAS_MODE" -eq 0 ]; then
  choice="1"
  if [ -r /dev/tty ]; then
    echo "  Choose uninstall mode:"
    echo -e "    ${GREEN}1)${RESET} Keep saved config & plugins (~/.t3pro/)"
    echo -e "    ${YELLOW}2)${RESET} Clean wipe (remove T3 Pro + all saved config & plugins)"
    read -r -p "  Enter 1 or 2 [1]: " choice </dev/tty || choice="1"
  fi
  case "${choice:-1}" in
    2) EXTRA_ARGS+=("--purge") ;;
    *) EXTRA_ARGS+=("--keep-config") ;;
  esac
fi

if [ "$(uname -s)" = "Darwin" ]; then
  for app_name in "T3 Code (Beta)" "T3 Code (Nightly)" "T3 Code (Alpha)" "T3 Code"; do
    if pgrep -x "$app_name" >/dev/null 2>&1; then
      osascript -e "tell application \"$app_name\" to quit" >/dev/null 2>&1 || true
      pkill -x "$app_name" >/dev/null 2>&1 || true
    fi
  done
else
  self_pid="$$"
  for proc_dir in /proc/[0-9]*; do
    pid="${proc_dir##*/}"
    [ "$pid" = "$self_pid" ] && continue
    exe=""
    exe="$(readlink "$proc_dir/exe" 2>/dev/null || true)"
    exe="${exe% (deleted)}"
    case "$exe" in
      */t3code|*/"T3 Code"*|*/t3code-bin/*)
        kill -TERM "$pid" 2>/dev/null || true
        ;;
    esac
  done
  if pgrep -x "t3code" >/dev/null 2>&1; then
    pkill -x "t3code" >/dev/null 2>&1 || true
  fi
fi

echo ""
node dist/index.js uninstall "${EXTRA_ARGS[@]}" "$@"
if [ "$(id -u)" -eq 0 ] && [ -n "$REAL_USER" ] && [ "$REAL_USER" != "root" ] && [ -d "$REAL_HOME/.t3pro" ]; then
  chown -R "$REAL_USER" "$REAL_HOME/.t3pro" 2>/dev/null || true
fi
echo ""
echo -e "  ${GREEN}Uninstall complete. Restart T3 Code if it is currently running.${RESET}"
echo ""
