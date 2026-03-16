#!/usr/bin/env bash
# remote_setup.sh — Prepara Nginx, Node.js y el servicio del backend en el servidor
# Uso: ejecutar en el servidor (via SSH): bash /opt/pos-sistema/deploy/remote_setup.sh

set -euo pipefail

# Configuración
APP_DIR="${APP_DIR:-/opt/pos-sistema}"
SERVICE_NAME="${SERVICE_NAME:-pos-api}"
SERVICE_USER="${SERVICE_USER:-andresillo}"
# Puerto de la API (evita conflicto con otros servicios en 3000)
API_PORT="${API_PORT:-3001}"
# Dominio para Nginx (si no se provee, usa _)
DOMAIN="${DOMAIN:-_}"
# SSL opcional con Let's Encrypt (requiere DNS apuntando al servidor)
ENABLE_SSL="${ENABLE_SSL:-false}"
ADMIN_EMAIL="${ADMIN_EMAIL:-admin@${DOMAIN}}"
# Base de datos
DB_NAME="${DB_NAME:-pos_db}"
DB_USER="${DB_USER:-tecnologymaps}"
DB_PASS="${DB_PASS:-TecnoMaps.2025}"

echo "[+] Iniciando setup remoto en $(hostname)"

echo "[+] Instalando paquetes base (nginx, ufw, curl, mysql-server)"
sudo apt-get update -y
sudo apt-get install -y nginx ufw curl mysql-server
sudo systemctl enable mysql || true
sudo systemctl start mysql || true

echo "[+] Instalando Node.js (LTS) si no está presente"
if ! command -v node >/dev/null 2>&1; then
  curl -fsSL https://deb.nodesource.com/setup_18.x | sudo -E bash -
  sudo apt-get install -y nodejs
fi

echo "[+] Asegurando directorio de la aplicación: ${APP_DIR}"
sudo mkdir -p "${APP_DIR}"
sudo chown -R "${SERVICE_USER}:${SERVICE_USER}" "${APP_DIR}"
sudo chmod -R 755 "${APP_DIR}"

echo "[+] Instalando dependencias del backend"
pushd "${APP_DIR}/server" >/dev/null
npm install --omit=dev

# Force update .env file to match current configuration
echo "[+] Actualizando archivo .env con configuración actual"
cat > .env <<ENV
PORT=${API_PORT}
DB_HOST=127.0.0.1
DB_PORT=3306
DB_USER=${DB_USER}
DB_PASSWORD=${DB_PASS}
DB_NAME=${DB_NAME}
NODE_ENV=production
MASTER_ADMIN_USER=andres
MASTER_ADMIN_PASS=andres221168
JWT_SECRET=tecnologymaps_secret_key_2025_secure_isolation
ENV
echo "[+] Archivo .env actualizado."

popd >/dev/null

echo "[+] Creando servicio systemd: ${SERVICE_NAME}"
TMP_UNIT="/tmp/${SERVICE_NAME}.service"
cat > "${TMP_UNIT}" <<UNIT
[Unit]
Description=POS API Service
After=network.target

[Service]
Type=simple
WorkingDirectory=${APP_DIR}/server
ExecStart=/usr/bin/node server.js
Restart=always
User=${SERVICE_USER}
Environment=NODE_ENV=production
Environment=PORT=${API_PORT}
Environment=DB_NAME=${DB_NAME}
Environment=DB_USER=${DB_USER}
Environment=DB_PASSWORD=${DB_PASS}
Environment=DB_HOST=127.0.0.1

[Install]
WantedBy=multi-user.target
UNIT
sudo mv "${TMP_UNIT}" "/etc/systemd/system/${SERVICE_NAME}.service"
sudo systemctl daemon-reload
sudo systemctl enable "${SERVICE_NAME}"
sudo systemctl restart "${SERVICE_NAME}"

echo "[+] Configurando Nginx para servir frontend y proxy /api (server_name: ${DOMAIN})"
TMP_NGX="/tmp/${SERVICE_NAME}-nginx"
cat > "${TMP_NGX}" <<NGINX
server {
    listen 80;
    listen [::]:80;
    server_name ${DOMAIN} www.${DOMAIN};

    root ${APP_DIR};
    index index.html;
    
    location / {
        try_files \$uri /index.html;
    }

    location /api {
        proxy_pass http://127.0.0.1:${API_PORT};
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
    }
}
NGINX
sudo mv "${TMP_NGX}" "/etc/nginx/sites-available/${SERVICE_NAME}"
# Solo remover default si existe y estamos en setup inicial (opcional, pero mantenemos limpieza)
if [ -f /etc/nginx/sites-enabled/default ]; then
    sudo rm -f /etc/nginx/sites-enabled/default
fi
sudo ln -sf "/etc/nginx/sites-available/${SERVICE_NAME}" "/etc/nginx/sites-enabled/${SERVICE_NAME}"
sudo nginx -t
sudo systemctl reload nginx

# SSL opcional: emitir certificado y activar HTTPS
if [ "${ENABLE_SSL}" = "true" ] && [ "${DOMAIN}" != "_" ]; then
  echo "[+] Instalando certbot para Nginx y emitiendo certificado SSL para ${DOMAIN}"
  sudo apt-get install -y certbot python3-certbot-nginx || true
  # Abrir puerto 443 en firewall antes de emitir
  sudo ufw allow 443/tcp || true
  # Intentar emisión automatizada; si falla, no interrumpir el setup
  if sudo certbot --nginx -d "${DOMAIN}" -d "www.${DOMAIN}" --non-interactive --agree-tos -m "${ADMIN_EMAIL}" --redirect --expand; then
    echo "[✓] Certificado SSL emitido y Nginx configurado con redirección a HTTPS"
  else
    echo "[!] No fue posible emitir certificado SSL automáticamente. Verifica DNS y vuelve a intentar: certbot --nginx -d ${DOMAIN} -d www.${DOMAIN} --agree-tos -m ${ADMIN_EMAIL}"
  fi
fi

echo "[+] Configurando MySQL (DB y usuario)"
sudo mysql -u root <<SQL
CREATE DATABASE IF NOT EXISTS ${DB_NAME} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE DATABASE IF NOT EXISTS pos_central CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

DROP USER IF EXISTS '${DB_USER}'@'localhost';
DROP USER IF EXISTS '${DB_USER}'@'127.0.0.1';
CREATE USER '${DB_USER}'@'localhost' IDENTIFIED WITH mysql_native_password BY '${DB_PASS}';
CREATE USER '${DB_USER}'@'127.0.0.1' IDENTIFIED WITH mysql_native_password BY '${DB_PASS}';
ALTER USER '${DB_USER}'@'localhost' IDENTIFIED WITH mysql_native_password BY '${DB_PASS}';
ALTER USER '${DB_USER}'@'127.0.0.1' IDENTIFIED WITH mysql_native_password BY '${DB_PASS}';

GRANT ALL PRIVILEGES ON ${DB_NAME}.* TO '${DB_USER}'@'localhost';
GRANT ALL PRIVILEGES ON ${DB_NAME}.* TO '${DB_USER}'@'127.0.0.1';
GRANT ALL PRIVILEGES ON pos_central.* TO '${DB_USER}'@'localhost';
GRANT ALL PRIVILEGES ON pos_central.* TO '${DB_USER}'@'127.0.0.1';
GRANT ALL PRIVILEGES ON \`pos_db_%\`.* TO '${DB_USER}'@'localhost';
GRANT ALL PRIVILEGES ON \`pos_db_%\`.* TO '${DB_USER}'@'127.0.0.1';

FLUSH PRIVILEGES;
SQL

echo "[+] Reiniciando servicio API tras configurar MySQL"
sudo systemctl restart "${SERVICE_NAME}"

echo "[+] Configurando firewall (ufw)"
sudo ufw allow OpenSSH || true
sudo ufw allow 80/tcp || true
sudo ufw allow ${API_PORT}/tcp || true
if [ "${ENABLE_SSL}" = "true" ]; then sudo ufw allow 443/tcp || true; fi
sudo ufw --force enable || true
sudo ufw status || true

echo "[+] Verificando servicio API"
curl -fsS "http://127.0.0.1:${API_PORT}/api/health" || {
  echo "[!] La API no respondió en /api/health; mostrando estado del servicio"
  sudo systemctl status "${SERVICE_NAME}" --no-pager || true
  exit 1
}

echo "[✓] Setup remoto completado. Frontend en puerto 80 y API en ${API_PORT}."
