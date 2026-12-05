#!/usr/bin/env bash
# 6.6: установка FLOC одной командой на чистую машину с Docker.
set -euo pipefail

REPOSITORY="${FLOC_REPOSITORY:-sichkarenkomax/bpmn_builder}"
VERSION="${1:-latest}"
INSTALL_DIR="${FLOC_DIR:-$HOME/floc}"

if ! command -v docker >/dev/null 2>&1; then
  echo "Нужен Docker: https://docs.docker.com/engine/install/" >&2
  exit 1
fi
if ! docker compose version >/dev/null 2>&1; then
  echo "Нужен Docker Compose v2 (команда 'docker compose')." >&2
  exit 1
fi

if [ "$VERSION" = "latest" ]; then
  URL="https://api.github.com/repos/${REPOSITORY}/releases/latest"
  TARBALL="$(curl -fsSL -H 'Accept: application/vnd.github+json' "$URL" \
    | python3 -c 'import json,sys; print(json.load(sys.stdin)["tarball_url"])')"
  LABEL="$(curl -fsSL -H 'Accept: application/vnd.github+json' "$URL" \
    | python3 -c 'import json,sys; print(json.load(sys.stdin)["tag_name"])')"
else
  LABEL="$VERSION"
  case "$LABEL" in v*) ;; *) LABEL="v${LABEL}" ;; esac
  TARBALL="https://github.com/${REPOSITORY}/archive/refs/tags/${LABEL}.tar.gz"
fi

if [ -e "$INSTALL_DIR" ] && [ -n "$(ls -A "$INSTALL_DIR" 2>/dev/null || true)" ]; then
  echo "Каталог $INSTALL_DIR уже не пуст. Для обновления используйте scripts/update.sh." >&2
  exit 1
fi

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
echo "Скачиваю FLOC ${LABEL}…"
curl -fsSL "$TARBALL" | tar -xz -C "$TMP" --strip-components=1
mkdir -p "$INSTALL_DIR"
cp -a "$TMP/." "$INSTALL_DIR/"
cd "$INSTALL_DIR"
[ -f .env ] || cp .env.example .env

echo "Собираю и запускаю контейнеры…"
docker compose up -d --build
echo
echo "Готово: http://localhost"
echo "Первый зарегистрированный пользователь становится администратором."
echo "Каталог установки: $INSTALL_DIR"
