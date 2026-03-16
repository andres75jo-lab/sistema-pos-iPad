# Proceso de Despliegue — TecnologyMaps POS

## Entornos

| Entorno | Dominio | IP:Puerto | Directorio | Servicio | Base de datos |
|---------|---------|-----------|------------|---------|---------------|
| **Producción** | `tecnologymaps2025.com` | `186.28.10.132:3001` | `/opt/pos-sistema` | `pos-api` | `pos_db` |
| **Desarrollo** | `dev.tecnologymaps2025.com` | `186.28.10.132:3002` | `/opt/pos-sistema-dev` | `pos-api-dev` | `pos_db_dev` |

---

## Flujo de trabajo

```
[Local] → [DEV] → validar → [PRODUCCIÓN] (solo de noche)
```

### 1. Desarrollar en local
Haz todos los cambios en tu máquina. Prueba con el servidor local en puerto 3000.

### 2. Deploy a DEV (durante el día, sin riesgo)
```bash
./deploy/deploy_dev.sh
```
- Solo toca `/opt/pos-sistema-dev` y el servicio `pos-api-dev`
- **NO toca producción ni los datos de clientes**
- Verifica en `http://186.28.10.132:3002` o `http://dev.tecnologymaps2025.com`

### 3. Validar en DEV
Prueba todas las funcionalidades nuevas en el entorno DEV antes de subir a producción.

### 4. Deploy a PRODUCCIÓN (solo de noche)
```bash
./deploy/deploy_prod.sh
```
- Pide confirmación escribiendo `CONFIRMAR`
- Hace backup automático del código anterior en `/tmp/`
- Reinicia el servicio (~5-10 segundos de interrupción)
- Las migraciones de DB corren automáticamente al primer request de cada cliente
- **Los datos de los clientes NO se tocan**

---

## ¿Qué hace cada script?

### `deploy_dev.sh`
1. rsync del código local → `/opt/pos-sistema-dev`
2. Corre `remote_setup.sh` con parámetros de DEV
3. Reinicia `pos-api-dev`
4. Verifica que la API DEV responde

### `deploy_prod.sh`
1. Verifica que producción está saludable antes de tocar nada
2. Hace backup del código actual en `/tmp/`
3. rsync del código local → `/opt/pos-sistema` (sin borrar `.env` ni `node_modules`)
4. Actualiza dependencias npm si hay nuevas
5. Reinicia `pos-api`
6. Verifica que la API responde
7. Si falla, muestra instrucciones de rollback

---

## Rollback manual (si algo sale mal)

```bash
ssh andresillo@186.28.10.132

# Restaurar archivos del backup (reemplaza el TAG con el del deploy fallido)
cp /tmp/server.js.backup_YYYYMMDD_HHMMSS /opt/pos-sistema/server/server.js
cp /tmp/app-fixed-final.js.backup_YYYYMMDD_HHMMSS /opt/pos-sistema/js/app-fixed-final.js
cp /tmp/index.html.backup_YYYYMMDD_HHMMSS /opt/pos-sistema/index.html

# Reiniciar
sudo systemctl restart pos-api
```

---

## Migraciones de base de datos

Las migraciones son **automáticas**. Cuando el servidor arranca y recibe el primer request de cada tenant (cliente), corre las migraciones pendientes. No hay que hacer nada manual.

Migraciones registradas:
- `20260226_settings_mediumtext` — tabla settings
- `20260226_notes_sender_role` — tabla notes
- `20260303_products_recipes_schema` — columnas is_component y recipe_json en products

---

## DNS para el entorno DEV

Para acceder por dominio a `dev.tecnologymaps2025.com`, crea un registro A en tu proveedor:
- **Host:** `dev`
- **IP:** `186.28.10.132`

Sin DNS, accede directo por IP y puerto: `http://186.28.10.132:3002`
