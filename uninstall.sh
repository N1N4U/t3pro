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

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")" 2>/dev/null && pwd || pwd)"
SOURCE_DIR="$SCRIPT_DIR"
if [ ! -f "$SOURCE_DIR/package.json" ]; then
  SOURCE_DIR="$HOME/.t3pro/source"
fi

if [ ! -f "$SOURCE_DIR/package.json" ]; then
  BUNDLE_URL="https://github.com/N1N4U/t3pro/releases/download/latest/t3pro-bundle.tar.gz"
  TAR_PATH="/tmp/t3pro-bundle.tar.gz"
  if curl -fsSL "$BUNDLE_URL" -o "$TAR_PATH" 2>/dev/null; then
    mkdir -p "$SOURCE_DIR"
    tar -xzf "$TAR_PATH" -C "$SOURCE_DIR"
    rm -f "$TAR_PATH"
  else
    echo -e "  ${RED}✖ Could not locate or download T3 Pro uninstaller.${RESET}" >&2
    exit 1
  fi
fi

cd "$SOURCE_DIR"

if [ ! -f "dist/index.js" ]; then
  npm run build --silent
fi

MODE_FLAG=""
for arg in "$@"; do
  if [ "$arg" = "--keep-config" ] || [ "$arg" = "--purge" ]; then
    MODE_FLAG="$arg"
  fi
done

if [ -z "$MODE_FLAG" ]; then
  echo "  Choose uninstall mode:"
  echo -e "    ${GREEN}1)${RESET} Keep saved config & plugins (~/.t3pro/)"
  echo -e "    ${YELLOW}2)${RESET} Clean wipe (remove T3 Pro + all saved config & plugins)"
  read -r -p "  Enter 1 or 2 [1]: " choice
  case "${choice:-1}" in
    2) MODE_FLAG="--purge" ;;
    *) MODE_FLAG="--keep-config" ;;
  esac
fi

echo ""
node dist/index.js uninstall "$MODE_FLAG" "$@"
echo ""
echo -e "  ${GREEN}Uninstall complete. Restart T3 Code if it is currently running.${RESET}"
echo ""
