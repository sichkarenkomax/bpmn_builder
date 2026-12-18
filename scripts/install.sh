#!/usr/bin/env bash
# 6.6: установка FLOC одной командой на чистую машину с Docker.
# Пример: curl -fsSL https://raw.githubusercontent.com/sichkarenkomax/floc_bpmn/main/scripts/install.sh | bash
set -euo pipefail

REPOSITORY="${FLOC_REPOSITORY:-sichkarenkomax/floc_bpmn}"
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

say_err() {
  printf '%s\n' "$*" >&2
}

interactive() {
  [ -r /dev/tty ] && [ -w /dev/tty ]
}

run_root() {
  if [ "$(id -u)" -eq 0 ]; then
    "$@"
  elif command -v sudo >/dev/null 2>&1; then
    sudo "$@"
  else
    return 1
  fi
}

version_lt() {
  # version_lt <текущая> <последняя>: true, если первая старше второй.
  [ "$1" != "$2" ] || return 1
  [ "$(printf '%s\n%s\n' "$1" "$2" | sort -V 2>/dev/null | head -1)" = "$1" ]
}

json_field() {
  local key="$1" json="$2"
  if command -v python3 >/dev/null 2>&1; then
    printf '%s' "$json" | python3 -c 'import json,sys; print(json.load(sys.stdin)[sys.argv[1]])' "$key"
  else
    printf '%s' "$json" | tr -d '\n' |
      sed -n "s/.*\"$key\"[[:space:]]*:[[:space:]]*\"\([^\"]*\)\".*/\1/p" | head -1
  fi
}

latest_github_version() {
  # latest_github_version <owner/repo> [префикс тега]: пусто, если сети нет.
  local repo="$1" prefix="${2:-v}" json tag
  json="$(curl -fsSL -m 8 -H 'Accept: application/vnd.github+json' \
    "https://api.github.com/repos/${repo}/releases/latest" 2>/dev/null)" || return 0
  tag="$(json_field tag_name "$json" 2>/dev/null || true)"
  tag="${tag#${prefix}}"
  tag="${tag#v}"
  printf '%s' "$tag"
}

want_install() {
  # want_install <вопрос> <ответ по умолчанию>; FLOC_INSTALL_DEPS=yes|no отключает вопрос.
  local prompt="$1" default="$2" answer
  case "${FLOC_INSTALL_DEPS:-}" in
    1|yes|true|y|Y) return 0 ;;
    0|no|false|n|N) return 1 ;;
  esac
  if ! interactive; then
    return 1
  fi
  answer="$(ask "$prompt" "$default")"
  case "$answer" in
    y|Y|yes|YES|да|Да|д) return 0 ;;
    *) return 1 ;;
  esac
}

install_tool() {
  local tool="$1" pkg
  case "$tool" in
    curl) pkg=curl ;;
    python3) pkg=python3 ;;
    openssl) pkg=openssl ;;
    *) return 1 ;;
  esac
  if command -v brew >/dev/null 2>&1; then
    [ "$tool" = python3 ] && pkg=python
    brew install "$pkg"
    return $?
  fi
  if command -v apt-get >/dev/null 2>&1; then
    run_root env DEBIAN_FRONTEND=noninteractive apt-get update -qq &&
      run_root env DEBIAN_FRONTEND=noninteractive apt-get install -y -qq "$pkg" ca-certificates
  elif command -v dnf >/dev/null 2>&1; then
    run_root dnf install -y -q "$pkg"
  elif command -v yum >/dev/null 2>&1; then
    run_root yum install -y -q "$pkg"
  elif command -v apk >/dev/null 2>&1; then
    run_root apk add --no-cache "$pkg" ca-certificates
  elif command -v pacman >/dev/null 2>&1; then
    [ "$tool" = python3 ] && pkg=python
    run_root pacman -Sy --noconfirm "$pkg"
  else
    say_err "Не знаю, как установить $tool на этой системе; поставьте вручную."
    return 1
  fi
}

ensure_tool() {
  local tool="$1" why="$2"
  if command -v "$tool" >/dev/null 2>&1; then
    return 0
  fi
  if want_install "${tool} не найден (${why}). Установить его сейчас? [Y/n]: " "y"; then
    say_err "Устанавливаю ${tool}…"
    if install_tool "$tool" && command -v "$tool" >/dev/null 2>&1; then
      return 0
    fi
    say_err "Не удалось установить ${tool} автоматически."
  fi
  return 1
}

install_docker_engine() {
  if [ "$(uname -s)" != "Linux" ]; then
    say_err "Автоустановка Docker есть только в Linux: https://docs.docker.com/engine/install/"
    return 1
  fi
  if [ "$(id -u)" -ne 0 ] && ! command -v sudo >/dev/null 2>&1; then
    say_err "Для установки Docker нужны права root или sudo."
    return 1
  fi
  say_err "Ставлю Docker Engine и Compose (официальный скрипт get.docker.com)…"
  run_root sh -c 'curl -fsSL https://get.docker.com | sh'
  if command -v systemctl >/dev/null 2>&1; then
    run_root systemctl enable --now docker >/dev/null 2>&1 || true
  fi
  if [ "$(id -u)" -ne 0 ] && ! docker info >/dev/null 2>&1; then
    say_err "Docker установлен. Если команда docker без sudo не работает, перелогиньтесь (группа docker) или запустите установку через sudo."
  fi
  command -v docker >/dev/null 2>&1
}

install_compose_plugin() {
  local version="${1:-}" arch url tmp dest
  if [ "$(uname -s)" != "Linux" ]; then
    say_err "Автоустановка плагина Compose есть только в Linux: https://docs.docker.com/compose/install/"
    return 1
  fi
  arch="$(uname -m)"
  case "$arch" in
    x86_64|amd64) arch=x86_64 ;;
    aarch64|arm64) arch=aarch64 ;;
    armv7l|armv7) arch=armv7 ;;
    *)
      say_err "Архитектура ${arch} не поддерживается; поставьте Compose вручную."
      return 1
      ;;
  esac
  if [ -n "$version" ]; then
    url="https://github.com/docker/compose/releases/download/v${version}/docker-compose-linux-${arch}"
  else
    url="https://github.com/docker/compose/releases/latest/download/docker-compose-linux-${arch}"
  fi
  tmp="$(mktemp)"
  say_err "Скачиваю Docker Compose ${version:-latest}…"
  if ! curl -fsSL "$url" -o "$tmp"; then
    rm -f "$tmp"
    say_err "Не удалось скачать Docker Compose."
    return 1
  fi
  if [ "$(id -u)" -eq 0 ] || command -v sudo >/dev/null 2>&1; then
    dest=/usr/local/lib/docker/cli-plugins
    run_root mkdir -p "$dest"
    run_root install -m 0755 "$tmp" "$dest/docker-compose" || {
      rm -f "$tmp"
      return 1
    }
  else
    dest="$HOME/.docker/cli-plugins"
    mkdir -p "$dest"
    install -m 0755 "$tmp" "$dest/docker-compose" || {
      rm -f "$tmp"
      return 1
    }
  fi
  rm -f "$tmp"
}

if ! ensure_tool curl "нужен для скачивания релиза"; then
  say_err "Нужен curl: https://curl.se/download.html"
  exit 1
fi
if ! command -v python3 >/dev/null 2>&1 && ! command -v openssl >/dev/null 2>&1; then
  ensure_tool python3 "нужен для генерации паролей и разбора ответа GitHub" || true
fi
if ! command -v python3 >/dev/null 2>&1 && ! command -v openssl >/dev/null 2>&1; then
  say_err "Нужен python3 или openssl для генерации паролей."
  exit 1
fi

DOCKER_LATEST="$(latest_github_version moby/moby docker-v || true)"
if ! command -v docker >/dev/null 2>&1; then
  if want_install "Docker не найден. Установить последнюю версию Docker Engine${DOCKER_LATEST:+ (${DOCKER_LATEST})} и Compose? [Y/n]: " "y"; then
    install_docker_engine || true
  fi
fi
if ! command -v docker >/dev/null 2>&1; then
  say_err "Нужен Docker: https://docs.docker.com/engine/install/"
  exit 1
fi
DOCKER_CURRENT="$(docker --version 2>/dev/null | sed -E 's/.*[Vv]ersion[[:space:]]+([0-9][^ ,]*).*/\1/' | head -1)"
if [ -n "$DOCKER_LATEST" ] && [ -n "$DOCKER_CURRENT" ] && version_lt "$DOCKER_CURRENT" "$DOCKER_LATEST"; then
  say_err "Docker установлен: ${DOCKER_CURRENT}, доступна версия ${DOCKER_LATEST}."
  if want_install "Обновить Docker Engine до ${DOCKER_LATEST}? [y/N]: " "n"; then
    install_docker_engine || true
  fi
fi

COMPOSE_LATEST="$(latest_github_version docker/compose v || true)"
if ! docker compose version >/dev/null 2>&1; then
  if want_install "Docker Compose v2 не найден. Установить последнюю версию плагина${COMPOSE_LATEST:+ (${COMPOSE_LATEST})}? [Y/n]: " "y"; then
    install_compose_plugin "$COMPOSE_LATEST" || true
  fi
fi
if ! docker compose version >/dev/null 2>&1; then
  say_err "Нужен Docker Compose v2 (команда 'docker compose')."
  exit 1
fi
COMPOSE_CURRENT="$(docker compose version --short 2>/dev/null | tr -d 'v' | head -1)"
if [ -n "$COMPOSE_LATEST" ] && [ -n "$COMPOSE_CURRENT" ] && version_lt "$COMPOSE_CURRENT" "$COMPOSE_LATEST"; then
  say_err "Docker Compose установлен: ${COMPOSE_CURRENT}, доступна версия ${COMPOSE_LATEST}."
  if want_install "Обновить Docker Compose до ${COMPOSE_LATEST}? [y/N]: " "n"; then
    install_compose_plugin "$COMPOSE_LATEST" || true
  fi
fi

if [ "$VERSION" = "latest" ]; then
  URL="https://api.github.com/repos/${REPOSITORY}/releases/latest"
  RELEASE_JSON="$(curl -fsSL -H 'Accept: application/vnd.github+json' "$URL")" || {
    echo "Не удалось получить последний релиз GitHub (${REPOSITORY})." >&2
    exit 1
  }
  TARBALL="$(json_field tarball_url "$RELEASE_JSON")"
  LABEL="$(json_field tag_name "$RELEASE_JSON")"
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

ADMIN_LOGIN=""
ADMIN_EMAIL=""
ADMIN_PASSWORD=""
if [ "$REGISTRATION" = "false" ]; then
  ADMIN_LOGIN="${FLOC_ADMIN_LOGIN:-${FLOC_ADMIN_USERNAME:-${FLOC_ADMIN_EMAIL:-}}}"
  ADMIN_EMAIL="${FLOC_ADMIN_EMAIL:-}"
  ADMIN_PASSWORD="${FLOC_ADMIN_PASSWORD:-}"
  if [ -z "$ADMIN_LOGIN" ]; then
    ADMIN_LOGIN="$(ask "Логин администратора (латиница, цифры, . _ -; можно email): " "")"
  fi
  if [ -z "$ADMIN_PASSWORD" ]; then
    ADMIN_PASSWORD="$(ask_secret "Пароль администратора (минимум 8 символов): ")"
  fi
  if [ -z "$ADMIN_LOGIN" ] || [ "${#ADMIN_PASSWORD}" -lt 8 ]; then
    echo "Нужны логин администратора и пароль не короче 8 символов." >&2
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
S3_ACCESS_KEY="${FLOC_S3_ACCESS_KEY:-$(random_secret)}"
S3_SECRET_KEY="${FLOC_S3_SECRET_KEY:-$(random_secret)}"
UPDATE_TOKEN="${FLOC_UPDATE_TOKEN:-$(random_secret)}"
BIND_ADDRESS="${FLOC_BIND_ADDRESS:-127.0.0.1}"

umask 077
cat > .env.production <<EOF
POSTGRES_DB=bpmn
POSTGRES_USER=bpmn
POSTGRES_PASSWORD=${POSTGRES_PASSWORD}
REDIS_PASSWORD=${REDIS_PASSWORD}
S3_ACCESS_KEY=${S3_ACCESS_KEY}
S3_SECRET_KEY=${S3_SECRET_KEY}
S3_BUCKET=bpmn-studio
UPDATE_TOKEN=${UPDATE_TOKEN}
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
      exec -T -e FLOC_ADMIN_LOGIN="$ADMIN_LOGIN" \
      -e FLOC_ADMIN_EMAIL="$ADMIN_EMAIL" \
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
  echo "Регистрация закрыта. Вход: ${ADMIN_LOGIN}"
fi
echo "Обновление: curl -fsSL https://raw.githubusercontent.com/${REPOSITORY}/main/scripts/update.sh | bash"
