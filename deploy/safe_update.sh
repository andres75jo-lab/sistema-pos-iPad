#!/usr/bin/env bash
# safe_update.sh - Actualiza código y reinicia servicio SIN borrar datos
# Uso: ./deploy/safe_update.sh

set -euo pipefail

# === Configuración ===
SERVER_USER="andresillo"
SERVER_HOST="186.28.10.132"
SERVER_PASS="Tecnologymaps2025"

# Entorno
REMOTE_APP_DIR="${REMOTE_APP_DIR:-/opt/pos-sistema}"
API_PORT="${API_PORT:-3001}"
DB_NAME="${DB_NAME:-pos_db}"
SERVICE_NAME="${SERVICE_NAME:-pos-api}"
DOMAIN_ARG="${DOMAIN_ARG:-tecnologymaps2025.com}"
ENABLE_SSL="${ENABLE_SSL:-true}"
ADMIN_EMAIL="${ADMIN_EMAIL:-admin@${DOMAIN_ARG}}"

# MySQL Credentials (deben coincidir con remote_setup.sh)
DB_USER="${DB_USER:-tecnologymaps}"
DB_PASS="${DB_PASS:-TecnoMaps.2025}"

SSH_OPTS="-o StrictHostKeyChecking=no -tt"
# Detectar ruta local automáticamente (carpeta del proyecto)
# Usa el directorio padre de la carpeta deploy/
LOCAL_DIR="${LOCAL_DIR:-$(cd "$(dirname "$0")/.."; pwd)}"

echo "[*] Actualizando código en servidor: ${SERVER_HOST}"

if ! command -v sshpass >/dev/null 2>&1; then
  echo "[!] sshpass no encontrado. Instálalo con brew install sshpass"
  exit 1
fi

echo "[+] Sincronizando código (rsync)..."
sshpass -p "${SERVER_PASS}" rsync -az --delete \
  -e "ssh -o StrictHostKeyChecking=no" \
  --exclude 'server/node_modules' --exclude '.git' \
  "${LOCAL_DIR}/" "${SERVER_USER}@${SERVER_HOST}:${REMOTE_APP_DIR}/"

echo "[+] Ejecutando setup remoto (reconfigura Nginx/Service si es necesario)..."
sshpass -p "${SERVER_PASS}" ssh ${SSH_OPTS} "${SERVER_USER}@${SERVER_HOST}" \
  "echo '${SERVER_PASS}' | sudo -S DOMAIN='${DOMAIN_ARG}' ENABLE_SSL='${ENABLE_SSL}' ADMIN_EMAIL='${ADMIN_EMAIL}' API_PORT='${API_PORT}' SERVICE_NAME='${SERVICE_NAME}' APP_DIR='${REMOTE_APP_DIR}' DB_NAME='${DB_NAME}' DB_USER='${DB_USER}' DB_PASS='${DB_PASS}' bash ${REMOTE_APP_DIR}/deploy/remote_setup.sh"

echo "[+] Reiniciando servicio API..."
sshpass -p "${SERVER_PASS}" ssh ${SSH_OPTS} "${SERVER_USER}@${SERVER_HOST}" \
  "echo '${SERVER_PASS}' | sudo -S systemctl restart ${SERVICE_NAME}"

echo "[✅] Actualización completada. Los datos NO han sido borrados."
