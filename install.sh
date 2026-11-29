#!/usr/bin/env bash
set -euo pipefail

GREEN='\033[0;32m'
YELLOW='\033[0;33m'
RED='\033[0;31m'
GRAY='\033[0;90m'
BOLD='\033[1m'
RESET='\033[0m'

show_bar() {
  local pct="$1"
  local label="$2"
  local width=28
  local filled=$(( pct * width / 100 ))
  local empty=$(( width - filled ))
  local bar
  bar="$(printf '%*s' "$filled" '' | tr ' ' '█')$(printf '%*s' "$empty" '' | tr ' ' '░')"
  if [ -t 1 ]; then
    printf "\r\033[2K  [${GREEN}%s${RESET}] ${GREEN}%3d%%${RESET}  %s" "$bar" "$pct" "$label"
  else
    printf "  [${GREEN}%s${RESET}] ${GREEN}%3d%%${RESET}  %s\n" "$bar" "$pct" "$label"
  fi
}

echo ""
echo -e "  ${BOLD}T3 Pro Installer${RESET}"
echo -e "  ${GRAY}Unofficial Mod for T3 Code${RESET}"
echo ""
echo -e "  ${YELLOW}${BOLD}[IMPORTANT] Disclaimer${RESET}"
echo -e "  ${YELLOW}Not affiliated with or endorsed by T3 Tools, Inc.${RESET}"
echo -e "  ${GRAY}All T3 Code trademarks and brand assets belong to T3 Tools, Inc.${RESET}"
echo -e "  ${GRAY}------------------------------------------------------------${RESET}"
echo ""

if ! command -v node >/dev/null 2>&1; then
  echo -e "  ${RED}✖ Node.js v20+ is required.${RESET}" >&2
  exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")" 2>/dev/null && pwd || pwd)"
SOURCE_DIR="$SCRIPT_DIR"

if [ ! -f "$SOURCE_DIR/package.json" ]; then
  CHANNEL="${T3PRO_CHANNEL:-main}"
  if [ "$CHANNEL" = "dev" ]; then
    RELEASE_TAG="dev-latest"
    BRANCH="dev"
  else
    RELEASE_TAG="latest"
    BRANCH="main"
  fi
  REPO_URL="${T3PRO_REPO_URL:-https://github.com/N1N4U/t3pro.git}"
  BUNDLE_URL="https://github.com/N1N4U/t3pro/releases/download/${RELEASE_TAG}/t3pro-bundle.tar.gz"
  SOURCE_DIR="$HOME/.t3pro/source"
  TAR_PATH="/tmp/t3pro-bundle.tar.gz"
  show_bar 15 "Downloading T3 Pro (${BRANCH}) release bundle..."
  if curl -fsSL "$BUNDLE_URL" -o "$TAR_PATH" 2>/dev/null; then
    rm -rf "$SOURCE_DIR"
    mkdir -p "$SOURCE_DIR"
    tar -xzf "$TAR_PATH" -C "$SOURCE_DIR"
    rm -f "$TAR_PATH"
  else
    show_bar 15 "Cloning T3 Pro (${BRANCH}) from GitHub..."
    if [ -d "$SOURCE_DIR/.git" ]; then
      git -C "$SOURCE_DIR" fetch origin "$BRANCH" --depth 1 >/dev/null
      git -C "$SOURCE_DIR" checkout "$BRANCH" >/dev/null
      git -C "$SOURCE_DIR" pull --ff-only origin "$BRANCH" >/dev/null
    else
      git clone --depth 1 --branch "$BRANCH" "$REPO_URL" "$SOURCE_DIR" >/dev/null
    fi
  fi
fi

cd "$SOURCE_DIR"

if [ ! -d "node_modules" ]; then
  show_bar 30 "Installing dependencies..."
  if [ -d "src" ] && command -v pnpm >/dev/null 2>&1; then
    pnpm install --silent
  elif [ -d "src" ]; then
    npm install --silent
  else
    npm install --omit=dev --silent
  fi
fi

if [ -d "src" ]; then
  show_bar 55 "Building T3 Pro..."
  npm run build --silent
fi

if [ -t 1 ]; then
  printf "\r\033[2K"
fi
node dist/index.js install "$@"

if [ "$(uname -s)" = "Darwin" ] && [ -d "/Applications/T3 Code (Beta).app" ]; then
  open -a "T3 Code (Beta)" >/dev/null 2>&1 || true
fi
