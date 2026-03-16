# Despliegue en servidor (sin dominio)

Este proyecto se despliega en un servidor Linux (Ubuntu recomendado) sirviendo el frontend con Nginx en `/` y el backend Node/Express detrás de `/api` vía reverse proxy.

## Requisitos
- Usuario SSH con `sudo` (ej: `andresillo`).
- Puertos abiertos: `22` (SSH), `80` (HTTP).
- Clave SSH autorizada en `~/.ssh/authorized_keys` del servidor.

## Estructura en servidor
- Código en: `/opt/pos-sistema/`
- Backend: `/opt/pos-sistema/server` escuchando en `127.0.0.1:3001` (systemd `pos-api`).
- Nginx sirve el frontend y hace proxy de `/api/*` hacia `http://127.0.0.1:3001`.

## Pasos de despliegue

1) Autoriza tu clave pública en el servidor:
   ```
   ssh andresillo@192.162.2.128 'mkdir -p ~/.ssh && chmod 700 ~/.ssh && echo "<TU_CLAVE_PUBLICA>" >> ~/.ssh/authorized_keys && chmod 600 ~/.ssh/authorized_keys'
   ```

2) Sincroniza archivos al servidor (excluyendo `node_modules` y `.git`):
   ```
   rsync -az --delete \
     --exclude 'server/node_modules' --exclude '.git' \
     -e "ssh -i ~/.ssh/pos-sistema_deploy" \
     /Users/mac/Desktop/pos-sistema/ andresillo@192.162.2.128:/opt/pos-sistema/
   ```

3) Ejecuta el setup remoto en el servidor para instalar dependencias y servicios:
  - HTTP sin dominio específico:
    ```
    ssh -i ~/.ssh/pos-sistema_deploy andresillo@192.162.2.128 'bash /opt/pos-sistema/deploy/remote_setup.sh'
    ```
  - Con dominio y SSL automático (Let's Encrypt):
    ```
    ssh -i ~/.ssh/pos-sistema_deploy andresillo@192.162.2.128 \
      'DOMAIN=tecnologymaps2025.com ENABLE_SSL=true ADMIN_EMAIL=admin@tecnologymaps2025.com bash /opt/pos-sistema/deploy/remote_setup.sh'
    ```

4) Verifica:
  - API (HTTP): `curl -f http://192.168.2.128/api/health`
  - API (HTTPS y dominio): `curl -f https://tecnologymaps2025.com/api/health`
  - Frontend: abre `http://192.162.2.128/` o `https://tecnologymaps2025.com/` en el navegador.

## Notas
- Si tu clave tiene passphrase, usa `ssh-agent` para evitar prompts:
  ```
  eval "$(ssh-agent -s)" && ssh-add ~/.ssh/pos-sistema_deploy
  ```
- Para cambios futuros, repite el paso 2 (rsync) y el servicio del backend reiniciará automáticamente si modificas `server.js`.
- Logs del backend: `sudo journalctl -u pos-api -f`
- Si HTTPS falla, verifica:
  - DNS del dominio apunta al servidor.
  - Firewall permite 443/tcp.
  - Certificado emitido: `sudo certbot certificates`.
  - Nginx activo: `sudo nginx -t && sudo systemctl reload nginx`.
