const dotenv = require('dotenv');
const mysql = require('mysql2/promise');
const fs = require('fs');
const path = require('path');

// Cargar .env desde el directorio actual del archivo (server/)
dotenv.config({ path: path.join(__dirname, '.env') });

// Configuración base
const dbConfig = {
  host: process.env.DB_HOST || 'localhost',
  user: process.env.DB_USER || 'tecnologymaps',
  password: process.env.DB_PASSWORD || 'tecnologymaps2025',
  port: Number(process.env.DB_PORT || 3306),
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
};

// Pool para la base de datos central (usuarios, cuentas)
// SIEMPRE usa pos_central para la gestión global de usuarios
const globalPool = mysql.createPool({
  ...dbConfig,
  database: 'pos_central',
});

// Pool para la base de datos por defecto (legacy data)
// Usa process.env.DB_NAME que en prod es pos_db
const defaultTenantPool = mysql.createPool({
  ...dbConfig,
  database: process.env.DB_NAME || 'pos_db',
});

// Cache de pools por tenant
const tenantPools = new Map();

/**
 * Obtiene un pool de conexión para un tenant específico.
 * Crea el pool si no existe en cache.
 * @param {string} accountId - El ID de la cuenta (tenant)
 * @returns {Promise<mysql.Pool>}
 */
async function getTenantConnection(accountId) {
  // Normalizar accountId
  if (!accountId || accountId === 'null') {
    throw new Error('Account ID is required to get a connection');
  }

  if (accountId === 'default') {
    return defaultTenantPool; // Fallback a la base legacy (pos_db) solo si se pide explícitamente 'default'
  }

  // Verificar cache
  if (tenantPools.has(accountId)) {
    return tenantPools.get(accountId);
  }

  const dbName = `pos_db_${accountId}`;
  
  // Crear nuevo pool
  const pool = mysql.createPool({
    ...dbConfig,
    database: dbName,
  });

  // Validar conexión (opcional, pero útil para detectar si la BD existe)
  // Si falla la conexión porque la BD no existe, el error se propagará al intentar usarla.
  
  tenantPools.set(accountId, pool);
  return pool;
}

/**
 * Crea una nueva base de datos para un tenant y ejecuta el esquema inicial.
 * @param {string} accountId 
 */
async function createTenantDB(accountId) {
  if (!accountId || !/^[a-zA-Z0-9_]+$/.test(accountId)) {
    throw new Error('Invalid account ID');
  }

  const dbName = `pos_db_${accountId}`;
  const connection = await mysql.createConnection({
    ...dbConfig,
    database: null // Conectar sin DB seleccionada para poder hacer CREATE DATABASE
  });

  try {
    // 1. Crear Base de Datos
    await connection.query(`CREATE DATABASE IF NOT EXISTS ${dbName} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    console.log(`Database ${dbName} created or exists.`);

    // 2. Conectar a la nueva BD
    await connection.changeUser({ database: dbName });

    // 3. Leer y ejecutar esquema
    const schemaPath = path.join(__dirname, 'tenant_schema.sql');
    const schemaSql = fs.readFileSync(schemaPath, 'utf8');
    
    // Separar sentencias por ; para ejecución secuencial simple
    // Nota: Esto es básico, si hay triggers o procedures con ; internos podría fallar,
    // pero para CREATE TABLE simples funciona bien.
    const statements = schemaSql
      .split(';')
      .map(s => s.trim())
      .filter(s => s.length > 0);

    for (const statement of statements) {
      await connection.query(statement);
    }
    
    console.log(`Schema initialized for ${dbName}`);
    return true;

  } catch (error) {
    console.error(`Error creating tenant DB for ${accountId}:`, error);
    throw error;
  } finally {
    await connection.end();
  }
}

// Función dummy para mantener compatibilidad si algo la llama, 
// pero idealmente initDb ya no se usa como antes.
async function initDb() {
  // Puede usarse para inicializar la global si es necesario
  console.log('Global DB init skipped in this version (managed manually or via migration).');
}

module.exports = { 
  pool: globalPool, // Exportar como 'pool' para compatibilidad con código legacy que no usa tenants
  getTenantConnection, 
  createTenantDB,
  initDb 
};
