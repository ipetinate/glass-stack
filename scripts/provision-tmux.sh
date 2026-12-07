#!/usr/bin/env bash
#
# provisions-tmux.sh — ensures a compatible tmux binary for the GlassStack
# web terminal (US-020). Installs tmux >= 3.2 via Homebrew when missing or too
# old, then prints a ready summary for loading in env files.
#
# Usage:  ./scripts/provision-tmux.sh [path/to/tmux]
# Output: path to a compatible tmux binary (either the given one or the new
#         Homebrew path). Source it, e.g.:
#           export GLASS_TERMINAL_TMUX_PATH="$(./scripts/provision-tmux.sh)"

set -euo pipefail

MINIMUM_MAJOR=3
MINIMUM_MINOR=2

# shellcheck disable=SC2312
version_at_least() {
  local raw="$1"
  local major="${raw%%.*}"
  local rest="${raw#*.}"
  local minor="${rest//[^0-9]/}"
  major="${major//[^0-9]/}"
  [[ "${major:-0}" -gt "$MINIMUM_MAJOR" ]] && return 0
  [[ "${major:-0}" -eq "$MINIMUM_MAJOR" && "${minor:-0}" -ge "$MINIMUM_MINOR" ]]
}

compatible() {
  local binary="$1"
  [[ -x "$binary" ]] || return 1
  local version
  version="$("$binary" -V 2>/dev/null | sed -E 's/^tmux[^0-9]*//')" || return 1
  version_at_least "$version"
}

main() {
  local binary="${1:-tmux}"

  if compatible "$binary"; then
    echo "$binary"
    return 0
  fi

  if ! command -v brew >/dev/null 2>&1; then
    echo "tmux is not available and Homebrew is missing; install tmux first:" >&2
    echo "  https://github.com/tmux/tmux/wiki/Installing" >&2
    return 1
  fi

  local brew_prefix
  brew_prefix="$(brew --prefix)/bin"
  local brew_tmux="$brew_prefix/tmux"

  if ! compatible "$brew_tmux"; then
    echo "Installing tmux via Homebrew (requires tmux >= ${MINIMUM_MAJOR}.${MINIMUM_MINOR})..." >&2
    brew install tmux
  fi

  if compatible "$brew_tmux"; then
    echo "$brew_tmux"
    return 0
  fi

  echo "tmux install finished but is still incompatible: $("$brew_tmux" -V 2>&1 || true)" >&2
  return 1
}

main "${1:-tmux}"