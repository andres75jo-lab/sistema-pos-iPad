#!/usr/bin/env bash
set -euo pipefail

# Uso:
#   ./deploy_remote.sh [USUARIO] [HOST] [WEBROOT]
# Ejemplos:
#   ./deploy_remote.sh andresillo 186.28.10.132 /var/www/html
#   ./deploy_remote.sh andresillo 186.28.10.132 /var/www/tecnologymaps2025.com/html
#   ./deploy_remote.sh andresillo 186.28.10.132 /home/andresillo/public_html
#
# Este script sube los archivos actualizados del frontend:
#   - css/styles.css
#   - js/app-fixed-final.js
#   - index.html
#   - server/server.js
# al servidor indicado, dentro de la carpeta WEBROOT.

USER="${1:-andresillo}"
HOST="${2:-186.28.10.132}"
WEBROOT="${3:-/opt/pos-sistema}"

LOCAL_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

SRC_CSS="$LOCAL_ROOT/css/styles.css"
SRC_JS="$LOCAL_ROOT/js/app-fixed-final.js"
SRC_HTML="$LOCAL_ROOT/index.html"
SRC_SERVER="$LOCAL_ROOT/server/server.js"

DEST_CSS="$WEBROOT/css/styles.css"
DEST_JS="$WEBROOT/js/app-fixed-final.js"
DEST_HTML="$WEBROOT/index.html"
DEST_SERVER="$WEBROOT/server/server.js"

CONTROL_PATH="${CONTROL_PATH:-$HOME/.ssh/pos-deploy-%r@%h:%p}"
IDENTITY_FILE="${IDENTITY_FILE:-$HOME/.ssh/pos_deploy_ed25519}"
SSH_OPTS=(
  -i "$IDENTITY_FILE"
  -o ControlMaster=auto
  -o ControlPersist=60s
  -o ControlPath="$CONTROL_PATH"
  -o IdentitiesOnly=yes
  -o ServerAliveInterval=30
  -o ServerAliveCountMax=4
  -o ConnectTimeout=10
  -o StrictHostKeyChecking=accept-new
)

echo "Verificando ruta remota: $WEBROOT ..."
ssh "${SSH_OPTS[@]}" "$USER@$HOST" "test -d '$WEBROOT' && echo 'OK: existe' || echo 'ADVERTENCIA: no existe $WEBROOT'"

echo "Asegurando carpetas remotas (css, js y server)..."
ssh "${SSH_OPTS[@]}" "$USER@$HOST" "mkdir -p '$WEBROOT/css' '$WEBROOT/js' '$WEBROOT/server'"

echo "Subiendo CSS..."
scp "${SSH_OPTS[@]}" "$SRC_CSS" "$USER@$HOST:$DEST_CSS"

echo "Subiendo JS..."
scp "${SSH_OPTS[@]}" "$SRC_JS" "$USER@$HOST:$DEST_JS"

echo "Subiendo index.html..."
scp "${SSH_OPTS[@]}" "$SRC_HTML" "$USER@$HOST:$DEST_HTML"

echo "Subiendo Backend (server.js)..."
scp "${SSH_OPTS[@]}" "$SRC_SERVER" "$USER@$HOST:$DEST_SERVER"

echo "Despliegue completado."
