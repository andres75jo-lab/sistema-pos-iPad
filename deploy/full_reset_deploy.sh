#!/usr/bin/env bash
# full_reset_deploy.sh - Despliegue limpio y sincronización de BD
# Borra archivos remotos (rsync --delete), sube código nuevo, y asegura esquemas de BD.

set -euo pipefail

# === Configuración ===
SERVER_USER="andresillo"
SERVER_HOST="186.28.10.132"
SERVER_PASS="Tecnologymaps2025"
DOMAIN="tecnologymaps2025.com"
ENABLE_SSL="true"

# Entorno
REMOTE_APP_DIR="/opt/pos-sistema"
SERVICE_NAME="pos-api"

SSH_OPTS="-o StrictHostKeyChecking=no -tt"
LOCAL_DIR="/Users/mac/Desktop/copi pos"

echo "[*] INICIANDO DESPLIEGUE LIMPIO A: ${SERVER_HOST}"

if ! command -v sshpass >/dev/null 2>&1; then
  echo "[!] sshpass no encontrado. Instálalo con brew install sshpass"
  exit 1
fi

# 1. Detener servicio
echo "[1/5] Deteniendo servicio ${SERVICE_NAME}..."
sshpass -p "${SERVER_PASS}" ssh ${SSH_OPTS} "${SERVER_USER}@${SERVER_HOST}" \
  "echo '${SERVER_PASS}' | sudo -S systemctl stop ${SERVICE_NAME} || true"

# 2. Sincronización Agresiva (Borra lo que no esté en local)
echo "[2/5] Sincronizando archivos (Limpiando remotos obsoletos)..."
# Excluir node_modules local para no subir binarios de mac, pero subir package.json
# Excluir .git
sshpass -p "${SERVER_PASS}" rsync -az --delete \
  -e "ssh -o StrictHostKeyChecking=no" \
  --exclude 'server/node_modules' --exclude '.git' --exclude '.DS_Store' \
  "${LOCAL_DIR}/" "${SERVER_USER}@${SERVER_HOST}:${REMOTE_APP_DIR}/"

# 3. Setup Remoto (Instalar dependencias y configurar entorno)
echo "[3/5] Ejecutando setup remoto (npm install)..."
sshpass -p "${SERVER_PASS}" ssh ${SSH_OPTS} "${SERVER_USER}@${SERVER_HOST}" \
  "echo '${SERVER_PASS}' | sudo -S bash -c '
    cd ${REMOTE_APP_DIR}/server
    # Asegurar permisos
    chown -R ${SERVER_USER}:${SERVER_USER} ${REMOTE_APP_DIR}
    
    # Instalar dependencias
    echo \"Instalando dependencias de Node...\"
    npm install --production
    
    # Asegurar .env (si no existe, copiar example)
    if [ ! -f .env ]; then
        cp .env.example .env
        # Ajustar credenciales si es necesario (asumimos que .env.example o el existente ya funciona)
    fi
  '"

# 4. Sincronizar Bases de Datos (Crear tablas faltantes en todos los tenants)
echo "[4/5] Sincronizando esquemas de Bases de Datos..."
sshpass -p "${SERVER_PASS}" ssh ${SSH_OPTS} "${SERVER_USER}@${SERVER_HOST}" \
  "echo '${SERVER_PASS}' | sudo -S bash -c '
    export NODE_PATH=${REMOTE_APP_DIR}/server/node_modules
    cd ${REMOTE_APP_DIR}/deploy
    # Ejecutar script de sync con node
    node sync_tenants.js
  '"

# 5. Reiniciar Servicio y Nginx
echo "[5/5] Reiniciando servicios y activando SSL..."
sshpass -p "${SERVER_PASS}" ssh ${SSH_OPTS} "${SERVER_USER}@${SERVER_HOST}" \
  "echo '${SERVER_PASS}' | sudo -S bash -c '
    # Ejecutar script de setup remoto para asegurar nginx/systemd
    DOMAIN=\"${DOMAIN}\" ENABLE_SSL=\"${ENABLE_SSL}\" bash ${REMOTE_APP_DIR}/deploy/remote_setup.sh
    
    systemctl restart ${SERVICE_NAME}
  '"

echo "[✅] Despliegue limpio completado exitosamente."
