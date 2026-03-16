#!/usr/bin/env bash
SERVER_USER="andresillo"
SERVER_HOST="186.28.10.132"
SERVER_PASS="Tecnologymaps2025"
DB_USER="tecnologymaps"
DB_PASS="TecnoMaps2025!"

sshpass -p "${SERVER_PASS}" ssh -o StrictHostKeyChecking=no "${SERVER_USER}@${SERVER_HOST}" "mysql -u${DB_USER} -p'${DB_PASS}' -e 'SELECT * FROM pos_db.account_directory;'"
