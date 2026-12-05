#!/usr/bin/env bash
# 6.6: обновление FLOC до релиза GitHub с резервной копией кода.
set -euo pipefail

REPOSITORY="${FLOC_REPOSITORY:-sichkarenkomax/bpmn_builder}"
ACTION="${1:-latest}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

if [ ! -f docker-compose.yml ]; then
  echo "Запускайте скрипт из каталога установки FLOC." >&2
  exit 1
fi

if [ "$ACTION" = "--rollback" ]; then
  if [ ! -f .floc-backup.tar.gz ]; then
    echo "Резервная копия .floc-backup.tar.gz не найдена." >&2
    exit 1
  fi
  echo "Откатываю код из .floc-backup.tar.gz…"
  tar -xzf .floc-backup.tar.gz -C "$ROOT"
  docker compose up -d --build
  echo "Откат выполнен. Данные в томах Docker не затронуты."
  exit 0
fi

VERSION="$ACTION"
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

echo "Сохраняю текущий код в .floc-backup.tar.gz…"
tar --exclude=.env --exclude=.git --exclude=node_modules --exclude=.floc-backup.tar.gz \
  -czf .floc-backup.tar.gz .

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
echo "Скачиваю FLOC ${LABEL}…"
curl -fsSL "$TARBALL" | tar -xz -C "$TMP" --strip-components=1
# .env и данные в томах не перезаписываются.
tar -C "$TMP" --exclude=.env -cf - . | tar -C "$ROOT" -xf -

echo "Пересобираю и перезапускаю контейнеры…"
docker compose up -d --build
echo "Обновлено до ${LABEL}. Откат: ./scripts/update.sh --rollback"
