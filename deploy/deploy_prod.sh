#!/usr/bin/env bash
# deploy_prod.sh — Despliega a PRODUCCIÓN (tecnologymaps2025.com)
# Uso: ./deploy/deploy_prod.sh
#
# ✅ SEGURO: Solo actualiza código, NO borra datos ni bases de datos
# ✅ Las migraciones nuevas corren automáticamente por tenant al primer request
# ⚠️  SOLO ejecutar en la noche cuando los clientes no estén usando el sistema

set -euo pipefail

# === Configuración PRODUCCIÓN ===
SERVER_USER="andresillo"
SERVER_HOST="186.28.10.132"
SERVER_PASS="Tecnologymaps2025"

REMOTE_APP_DIR="/opt/pos-sistema"
API_PORT="3001"
DB_NAME="pos_db"
SERVICE_NAME="pos-api"
DOMAIN_ARG="tecnologymaps2025.com"
ENABLE_SSL="true"
DB_USER="tecnologymaps"
DB_PASS="TecnoMaps.2025"

SSH_OPTS="-o StrictHostKeyChecking=no -tt"
LOCAL_DIR="$(cd "$(dirname "$0")/.."; pwd)"

echo ""
echo "╔══════════════════════════════════════════════════╗"
echo "║        DEPLOY → PRODUCCIÓN (EN VIVO)            ║"
echo "╠══════════════════════════════════════════════════╣"
echo "║  Dominio  : tecnologymaps2025.com               ║"
echo "║  Servidor : ${SERVER_HOST}                 ║"
echo "║  Directorio: ${REMOTE_APP_DIR}          ║"
echo "║  Servicio : ${SERVICE_NAME}                    ║"
echo "╚══════════════════════════════════════════════════╝"
echo ""
echo "  ⚠️  Los 5 clientes activos verán una interrupción"
echo "      de ~5-10 segundos mientras se reinicia el servicio."
echo ""
echo "  ✅  Los datos NO serán borrados."
echo "  ✅  Las migraciones corren automáticamente."
echo ""

# === Confirmación obligatoria ===
read -p "  Escribe CONFIRMAR para continuar (o Ctrl+C para cancelar): " CONFIRM
if [ "${CONFIRM}" != "CONFIRMAR" ]; then
  echo ""
  echo "  Cancelado. No se realizó ningún cambio."
  exit 0
fi

echo ""

# Verificar sshpass
if ! command -v sshpass >/dev/null 2>&1; then
  echo "[!] sshpass no encontrado. Instálalo con:"
  echo "    brew install sshpass"
  exit 1
fi

# === Actualizar versión de cache en index.html automáticamente ===
DEPLOY_VERSION=$(date +%Y%m%d-%H%M%S)
echo "[0/5] Actualizando versión de cache → v=${DEPLOY_VERSION}"
# Reemplazar el ?v= del JS y CSS en index.html con el timestamp actual
sed -i.bak \
  -e "s|app-fixed-final\.js?v=[^\"']*|app-fixed-final.js?v=${DEPLOY_VERSION}|g" \
  -e "s|styles\.css?v=[^\"']*|styles.css?v=${DEPLOY_VERSION}|g" \
  "${LOCAL_DIR}/index.html"
echo "   ✅ Cache version → ${DEPLOY_VERSION}"

# === Verificar que DEV está respondiendo antes de tocar prod (sanity check) ===
echo "[1/5] Verificando que el servidor responde antes de actualizar..."
sshpass -p "${SERVER_PASS}" ssh -o StrictHostKeyChecking=no "${SERVER_USER}@${SERVER_HOST}" \
  "curl -fsS http://127.0.0.1:${API_PORT}/api/health > /dev/null && echo '   ✅ Producción activa y saludable'" || {
  echo "   [!] La API de producción no responde. Abortando para no empeorar la situación."
  exit 1
}

# === Backup rápido del código actual (no datos, solo el JS/CSS/server) ===
echo "[2/5] Creando backup del código actual en el servidor..."
BACKUP_TAG="backup_$(date +%Y%m%d_%H%M%S)"
sshpass -p "${SERVER_PASS}" ssh -o StrictHostKeyChecking=no "${SERVER_USER}@${SERVER_HOST}" \
  "cp ${REMOTE_APP_DIR}/js/app-fixed-final.js /tmp/app-fixed-final.js.${BACKUP_TAG} 2>/dev/null || true; \
   cp ${REMOTE_APP_DIR}/server/server.js /tmp/server.js.${BACKUP_TAG} 2>/dev/null || true; \
   cp ${REMOTE_APP_DIR}/index.html /tmp/index.html.${BACKUP_TAG} 2>/dev/null || true; \
   echo '   ✅ Backup guardado en /tmp/ con tag: ${BACKUP_TAG}'"

# === Sincronizar código ===
echo "[3/5] Sincronizando código nuevo (rsync, sin borrar datos)..."
sshpass -p "${SERVER_PASS}" rsync -az \
  -e "ssh -o StrictHostKeyChecking=no" \
  --exclude 'server/node_modules' \
  --exclude '.git' \
  --exclude 'server/.env' \
  "${LOCAL_DIR}/" "${SERVER_USER}@${SERVER_HOST}:${REMOTE_APP_DIR}/"

echo "   ✅ Código sincronizado"

# === Instalar dependencias nuevas si las hay ===
echo "[4/5] Actualizando dependencias npm (si hay nuevas)..."
sshpass -p "${SERVER_PASS}" ssh -o StrictHostKeyChecking=no "${SERVER_USER}@${SERVER_HOST}" \
  "cd ${REMOTE_APP_DIR}/server && npm install --omit=dev --silent && echo '   ✅ Dependencias OK'"

# === Reiniciar servicio ===
echo "[5/5] Reiniciando servicio (interrupción ~5 segundos)..."
sshpass -p "${SERVER_PASS}" ssh -o StrictHostKeyChecking=no "${SERVER_USER}@${SERVER_HOST}" \
  "echo '${SERVER_PASS}' | sudo -S systemctl restart ${SERVICE_NAME} && echo '   ✅ Servicio reiniciado'"

# === Verificar que quedó bien ===
echo "[6/6] Verificando que producción responde correctamente..."
sleep 3
sshpass -p "${SERVER_PASS}" ssh -o StrictHostKeyChecking=no "${SERVER_USER}@${SERVER_HOST}" \
  "curl -fsS http://127.0.0.1:${API_PORT}/api/health && echo ' ← API PRODUCCIÓN OK'" || {
  echo ""
  echo "  ❌ ERROR: La API no respondió después del deploy."
  echo ""
  echo "  Para hacer rollback del código ejecuta:"
  echo "    ssh ${SERVER_USER}@${SERVER_HOST}"
  echo "    cp /tmp/server.js.${BACKUP_TAG} ${REMOTE_APP_DIR}/server/server.js"
  echo "    cp /tmp/app-fixed-final.js.${BACKUP_TAG} ${REMOTE_APP_DIR}/js/app-fixed-final.js"
  echo "    cp /tmp/index.html.${BACKUP_TAG} ${REMOTE_APP_DIR}/index.html"
  echo "    sudo systemctl restart ${SERVICE_NAME}"
  exit 1
}

echo ""
echo "╔══════════════════════════════════════════════════╗"
echo "║  ✅ DEPLOY PRODUCCIÓN COMPLETADO EXITOSAMENTE   ║"
echo "╠══════════════════════════════════════════════════╣"
echo "║  https://tecnologymaps2025.com                  ║"
echo "║                                                  ║"
echo "║  Backup de código anterior guardado en:         ║"
echo "║  /tmp/*.${BACKUP_TAG}        ║"
echo "╚══════════════════════════════════════════════════╝"
echo ""
echo "  Las migraciones de DB correrán automáticamente"
echo "  cuando cada cliente haga su primer request."
echo ""
