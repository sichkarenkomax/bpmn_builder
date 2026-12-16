#!/usr/bin/env bash
# 6.6: установка FLOC одной командой на чистую машину с Docker.
# Пример: curl -fsSL https://raw.githubusercontent.com/sichkarenkomax/bpmn_builder/main/scripts/install.sh | bash
set -euo pipefail

REPOSITORY="${FLOC_REPOSITORY:-sichkarenkomax/bpmn_builder}"
VERSION="${1:-${FLOC_VERSION:-latest}}"
INSTALL_DIR="${FLOC_DIR:-$HOME/floc}"

ask() {
  # ask <вопрос> <значение по умолчанию>
  local prompt="$1" default="$2" answer=""
  if [ -r /dev/tty ] && [ -w /dev/tty ]; then
    read -r -p "$prompt" answer < /dev/tty || true
  fi
  printf '%s' "${answer:-$default}"
}

ask_secret() {
  local prompt="$1" answer=""
  if [ -r /dev/tty ] && [ -w /dev/tty ]; then
    read -rs -p "$prompt" answer < /dev/tty || true
    printf '\n' > /dev/tty
  fi
  printf '%s' "$answer"
}

random_secret() {
  if command -v python3 >/dev/null 2>&1; then
    python3 -c 'import secrets; print(secrets.token_urlsafe(24))'
  elif command -v openssl >/dev/null 2>&1; then
    openssl rand -base64 32 | tr -d '/+=' | cut -c1-32
  else
    echo "Нужен python3 или openssl для генерации паролей." >&2
    exit 1
  fi
}

if ! command -v docker >/dev/null 2>&1; then
  echo "Нужен Docker: https://docs.docker.com/engine/install/" >&2
  exit 1
fi
if ! docker compose version >/dev/null 2>&1; then
  echo "Нужен Docker Compose v2 (команда 'docker compose')." >&2
  exit 1
fi
if ! command -v curl >/dev/null 2>&1; then
  echo "Нужен curl." >&2
  exit 1
fi

if [ "$VERSION" = "latest" ]; then
  URL="https://api.github.com/repos/${REPOSITORY}/releases/latest"
  RELEASE_JSON="$(curl -fsSL -H 'Accept: application/vnd.github+json' "$URL")" || {
    echo "Не удалось получить последний релиз GitHub (${REPOSITORY})." >&2
    exit 1
  }
  TARBALL="$(printf '%s' "$RELEASE_JSON" | python3 -c 'import json,sys; print(json.load(sys.stdin)["tarball_url"])')"
  LABEL="$(printf '%s' "$RELEASE_JSON" | python3 -c 'import json,sys; print(json.load(sys.stdin)["tag_name"])')"
else
  LABEL="$VERSION"
  case "$LABEL" in v*) ;; *) LABEL="v${LABEL}" ;; esac
  TARBALL="https://github.com/${REPOSITORY}/archive/refs/tags/${LABEL}.tar.gz"
fi

if [ -e "$INSTALL_DIR" ] && [ -n "$(ls -A "$INSTALL_DIR" 2>/dev/null || true)" ]; then
  echo "Каталог $INSTALL_DIR уже не пуст. Для обновления используйте:" >&2
  echo "  curl -fsSL https://raw.githubusercontent.com/${REPOSITORY}/main/scripts/update.sh | bash" >&2
  exit 1
fi

echo "Установка FLOC ${LABEL} в ${INSTALL_DIR}"

PORT="${FLOC_PORT:-8080}"
PUBLIC_ORIGIN="${FLOC_ORIGIN:-}"
if [ -z "$PUBLIC_ORIGIN" ]; then
  PUBLIC_ORIGIN="$(ask "Публичный адрес сайта, например https://bpmn.example.com [http://localhost:${PORT}]: " "http://localhost:${PORT}")"
fi

REGISTRATION="${FLOC_REGISTRATION:-}"
if [ -z "$REGISTRATION" ]; then
  ANSWER="$(ask "Разрешить открытую регистрацию новых пользователей? [y/N]: " "n")"
  case "$ANSWER" in y|Y|yes|YES|да|Да|д) REGISTRATION="true" ;; *) REGISTRATION="false" ;; esac
fi

case "$REGISTRATION" in
  true|false) ;;
  open|yes|y) REGISTRATION="true" ;;
  closed|no|n) REGISTRATION="false" ;;
  *)
    echo "FLOC_REGISTRATION должен быть true/false (или open/closed)." >&2
    exit 1
    ;;
esac

ADMIN_EMAIL=""
ADMIN_PASSWORD=""
if [ "$REGISTRATION" = "false" ]; then
  ADMIN_EMAIL="${FLOC_ADMIN_EMAIL:-}"
  ADMIN_PASSWORD="${FLOC_ADMIN_PASSWORD:-}"
  if [ -z "$ADMIN_EMAIL" ]; then
    ADMIN_EMAIL="$(ask "Email администратора: " "")"
  fi
  if [ -z "$ADMIN_PASSWORD" ]; then
    ADMIN_PASSWORD="$(ask_secret "Пароль администратора (минимум 8 символов): ")"
  fi
  if [ -z "$ADMIN_EMAIL" ] || [ "${#ADMIN_PASSWORD}" -lt 8 ]; then
    echo "Нужны email администратора и пароль не короче 8 символов." >&2
    exit 1
  fi
fi

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
echo "Скачиваю FLOC ${LABEL}…"
curl -fsSL "$TARBALL" | tar -xz -C "$TMP" --strip-components=1
mkdir -p "$INSTALL_DIR"
cp -a "$TMP/." "$INSTALL_DIR/"
cd "$INSTALL_DIR"

POSTGRES_PASSWORD="${FLOC_POSTGRES_PASSWORD:-$(random_secret)}"
REDIS_PASSWORD="${FLOC_REDIS_PASSWORD:-$(random_secret)}"
BIND_ADDRESS="${FLOC_BIND_ADDRESS:-127.0.0.1}"

umask 077
cat > .env.production <<EOF
POSTGRES_DB=bpmn
POSTGRES_USER=bpmn
POSTGRES_PASSWORD=${POSTGRES_PASSWORD}
REDIS_PASSWORD=${REDIS_PASSWORD}
PUBLIC_ORIGIN=${PUBLIC_ORIGIN}
REGISTRATION_ENABLED=${REGISTRATION}
BIND_ADDRESS=${BIND_ADDRESS}
FRONTEND_PORT=${PORT}
EOF
umask 022

echo "Собираю и запускаю production-контейнеры…"
docker compose --env-file .env.production -f docker-compose.production.yml up -d --build

if [ "$REGISTRATION" = "false" ]; then
  echo "Создаю администратора…"
  for _ in 1 2 3 4 5 6 7 8 9 10; do
    if docker compose --env-file .env.production -f docker-compose.production.yml \
      exec -T -e FLOC_ADMIN_EMAIL="$ADMIN_EMAIL" \
      -e FLOC_ADMIN_PASSWORD="$ADMIN_PASSWORD" backend \
      python -m app.bootstrap_admin; then
      break
    fi
    sleep 3
  done
fi

echo
echo "Готово. Сайт: ${PUBLIC_ORIGIN}"
echo "Сервис слушает ${BIND_ADDRESS}:${PORT}; наружу публикуйте через reverse proxy с TLS."
echo "Каталог установки: ${INSTALL_DIR}"
if [ "$REGISTRATION" = "true" ]; then
  echo "Регистрация открыта: первый зарегистрированный пользователь станет администратором."
else
  echo "Регистрация закрыта. Вход: ${ADMIN_EMAIL}"
fi
echo "Обновление: curl -fsSL https://raw.githubusercontent.com/${REPOSITORY}/main/scripts/update.sh | bash"
