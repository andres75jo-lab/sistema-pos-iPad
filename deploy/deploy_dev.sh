#!/usr/bin/env bash
# deploy_dev.sh — Despliega al entorno de DESARROLLO
# Uso: ./deploy/deploy_dev.sh
#
# ✅ SEGURO: Solo toca /opt/pos-sistema-dev y el servicio pos-api-dev
# ❌ NO toca: tecnologymaps2025.com ni pos-api ni /opt/pos-sistema

set -euo pipefail

# === Configuración DEV ===
SERVER_USER="andresillo"
SERVER_HOST="186.28.10.132"
SERVER_PASS="Tecnologymaps2025"

REMOTE_APP_DIR="/opt/pos-sistema-dev"
API_PORT="3002"
DB_NAME="pos_db_dev"
SERVICE_NAME="pos-api-dev"
DOMAIN_ARG="dev.tecnologymaps2025.com"
ENABLE_SSL="false"
DB_USER="tecnologymaps"
DB_PASS="TecnoMaps.2025"

SSH_OPTS="-o StrictHostKeyChecking=no -tt"
LOCAL_DIR="$(cd "$(dirname "$0")/.."; pwd)"

echo ""
echo "================================================"
echo "  DEPLOY → ENTORNO DEV"
echo "  Servidor : ${SERVER_HOST}"
echo "  Directorio: ${REMOTE_APP_DIR}"
echo "  Puerto API: ${API_PORT}"
echo "  DB        : ${DB_NAME}"
echo "  Servicio  : ${SERVICE_NAME}"
echo "================================================"
echo ""

# Verificar sshpass
if ! command -v sshpass >/dev/null 2>&1; then
  echo "[!] sshpass no encontrado. Instálalo con:"
  echo "    brew install sshpass"
  exit 1
fi

echo "[1/4] Sincronizando código al servidor DEV (rsync)..."
sshpass -p "${SERVER_PASS}" rsync -az --delete \
  -e "ssh -o StrictHostKeyChecking=no" \
  --exclude 'server/node_modules' \
  --exclude '.git' \
  "${LOCAL_DIR}/" "${SERVER_USER}@${SERVER_HOST}:${REMOTE_APP_DIR}/"

echo "[2/4] Ejecutando setup remoto en DEV..."
sshpass -p "${SERVER_PASS}" ssh ${SSH_OPTS} "${SERVER_USER}@${SERVER_HOST}" \
  "echo '${SERVER_PASS}' | sudo -S \
    DOMAIN='${DOMAIN_ARG}' \
    ENABLE_SSL='${ENABLE_SSL}' \
    API_PORT='${API_PORT}' \
    SERVICE_NAME='${SERVICE_NAME}' \
    APP_DIR='${REMOTE_APP_DIR}' \
    DB_NAME='${DB_NAME}' \
    DB_USER='${DB_USER}' \
    DB_PASS='${DB_PASS}' \
    bash ${REMOTE_APP_DIR}/deploy/remote_setup.sh"

echo "[3/4] Reiniciando servicio DEV..."
sshpass -p "${SERVER_PASS}" ssh ${SSH_OPTS} "${SERVER_USER}@${SERVER_HOST}" \
  "echo '${SERVER_PASS}' | sudo -S systemctl restart ${SERVICE_NAME}"

echo "[4/4] Verificando que el servicio DEV responde..."
sleep 2
sshpass -p "${SERVER_PASS}" ssh ${SSH_OPTS} "${SERVER_USER}@${SERVER_HOST}" \
  "curl -fsS http://127.0.0.1:${API_PORT}/api/health && echo ' ← API DEV OK' || echo '[!] La API DEV no responde, revisa: sudo systemctl status ${SERVICE_NAME}'"

echo ""
echo "✅ Deploy DEV completado."
echo "   Accede en: http://${SERVER_HOST}:${API_PORT}"
echo "   O si el DNS está activo: http://${DOMAIN_ARG}"
echo ""
echo "   ⚠️  Producción (tecnologymaps2025.com) NO fue tocada."
echo ""
