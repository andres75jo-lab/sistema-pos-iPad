require('dotenv').config(); // Ensure env vars are loaded first
const express = require('express');
const path = require('path');
const cors = require('cors');
const morgan = require('morgan');
const compression = require('compression');
const helmet = require('helmet');
const crypto = require('crypto'); // Añadido para hashing
const { pool, getTenantConnection, createTenantDB } = require('./db');

const PORT = process.env.PORT || 3000;
const app = express();
app.set('etag', false);
app.use(compression());
app.use(helmet({ contentSecurityPolicy: false }));

// CONFIGURACIÓN DE SEGURIDAD
const MASTER_ADMIN = {
    username: process.env.MASTER_ADMIN_USER || 'andres',
    password: process.env.MASTER_ADMIN_PASS || 'andres221168',
    accountId: process.env.MASTER_ADMIN_ACCOUNT || '0000'
};

// Utilidad para hashing (SHA-256 simple por ahora para compatibilidad sin deps externas)
function hashPassword(password) {
    return crypto.createHash('sha256').update(password).digest('hex');
}

// --- JWT-like Token Implementation using crypto (No external deps) ---
const JWT_SECRET = process.env.JWT_SECRET || 'tecnologymaps_secret_key_2025_secure_isolation';

function base64UrlEncode(str) {
    return Buffer.from(str).toString('base64')
        .replace(/=/g, '')
        .replace(/\+/g, '-')
        .replace(/\//g, '_');
}

function base64UrlDecode(str) {
    str = str.replace(/-/g, '+').replace(/_/g, '/');
    while (str.length % 4) { str += '='; }
    return Buffer.from(str, 'base64').toString();
}

function generateToken(payload) {
    const header = { alg: 'HS256', typ: 'JWT' };
    const encodedHeader = base64UrlEncode(JSON.stringify(header));
    const encodedPayload = base64UrlEncode(JSON.stringify(payload));
    
    const signature = crypto.createHmac('sha256', JWT_SECRET)
        .update(`${encodedHeader}.${encodedPayload}`)
        .digest('base64')
        .replace(/=/g, '')
        .replace(/\+/g, '-')
        .replace(/\//g, '_');
        
    return `${encodedHeader}.${encodedPayload}.${signature}`;
}

function verifyToken(token) {
    if (!token) return null;
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    
    const [encodedHeader, encodedPayload, signature] = parts;
    
    const expectedSignature = crypto.createHmac('sha256', JWT_SECRET)
        .update(`${encodedHeader}.${encodedPayload}`)
        .digest('base64')
        .replace(/=/g, '')
        .replace(/\+/g, '-')
        .replace(/\//g, '_');
        
    if (signature !== expectedSignature) return null;
    
    try {
        return JSON.parse(base64UrlDecode(encodedPayload));
    } catch (e) {
        return null;
    }
}
// -------------------------------------------------------------------

const fs = require('fs');

let OFFLINE_MODE = false;
let mockUsers = [];

function loadMockUsers() {
    try {
        const dataPath = path.join(__dirname, 'data', 'users.json');
        if (fs.existsSync(dataPath)) {
            const data = fs.readFileSync(dataPath, 'utf8');
            mockUsers = JSON.parse(data);
            console.log(`[OFFLINE MODE] Loaded ${mockUsers.length} users from local JSON.`);
        } else {
             console.log('[OFFLINE MODE] No local users.json found.');
             mockUsers = [];
        }
    } catch (e) {
        console.error('[OFFLINE MODE] Error loading users.json:', e);
        mockUsers = [];
    }
}

// Helpers for Offline Mode Data Persistence
function getOfflineFilePath(entity, accountId) {
    // Sanitize accountId to prevent path traversal
    const safeAccountId = (accountId || 'default').replace(/[^a-zA-Z0-9_-]/g, '');
    return path.join(__dirname, 'data', `${safeAccountId}_${entity}.json`);
}

function getOfflineData(entity, accountId) {
    try {
        const filePath = getOfflineFilePath(entity, accountId);
        if (fs.existsSync(filePath)) {
            return JSON.parse(fs.readFileSync(filePath, 'utf8'));
        }
    } catch (e) {
        console.error(`[OFFLINE] Error reading ${entity} for ${accountId}:`, e);
    }
    return [];
}

function saveOfflineData(entity, accountId, data) {
    try {
        const filePath = getOfflineFilePath(entity, accountId);
        fs.writeFileSync(filePath, JSON.stringify(data, null, 2));
    } catch (e) {
        console.error(`[OFFLINE] Error saving ${entity} for ${accountId}:`, e);
    }
}

function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

// Inicializar tabla global de directorio de usuarios
async function ensureGlobalDirectoryCore() {
    await pool.query('SELECT 1');
    await pool.query(`
      CREATE TABLE IF NOT EXISTS account_directory (
        username VARCHAR(100) NOT NULL,
        account_id VARCHAR(64) NOT NULL,
        password VARCHAR(255),
        role VARCHAR(50) DEFAULT 'cashier',
        status VARCHAR(20) DEFAULT 'active',
        name VARCHAR(100),
        store VARCHAR(100),
        commission_rate DECIMAL(5,2) DEFAULT 0,
        PRIMARY KEY (username),
        INDEX idx_account (account_id)
      ) ENGINE=InnoDB
    `);
    const columnsToAdd = [
        "ADD COLUMN IF NOT EXISTS password VARCHAR(255)",
        "ADD COLUMN IF NOT EXISTS role VARCHAR(50) DEFAULT 'cashier'",
        "ADD COLUMN IF NOT EXISTS status VARCHAR(20) DEFAULT 'active'",
        "ADD COLUMN IF NOT EXISTS name VARCHAR(100)",
        "ADD COLUMN IF NOT EXISTS store VARCHAR(100)",
        "ADD COLUMN IF NOT EXISTS commission_rate DECIMAL(5,2) DEFAULT 0"
    ];
    for (const colSql of columnsToAdd) {
        try {
            await pool.query(`ALTER TABLE account_directory ${colSql}`).catch(() => {});
        } catch (e) {}
    }
}

async function ensureGlobalDirectory(retries = 5, delayMs = 3000) {
    let attempt = 0;
    while (attempt < retries) {
        attempt += 1;
        try {
            await ensureGlobalDirectoryCore();
            OFFLINE_MODE = false;
            return;
        } catch (err) {
            console.error('Error ensuring global directory / Connecting to DB:', err);
            const transient =
                err.code === 'ECONNREFUSED' ||
                err.code === 'ETIMEDOUT' ||
                err.code === 'ENOTFOUND';
            if (!transient || attempt >= retries) {
                if (transient) {
                    console.warn('!!! DATABASE UNAVAILABLE - ACTIVATING OFFLINE MODE !!!');
                    OFFLINE_MODE = true;
                    loadMockUsers();
                }
                return;
            }
            console.warn(`Retrying global directory init in ${delayMs}ms (attempt ${attempt} of ${retries})`);
            await sleep(delayMs);
        }
    }
}
ensureGlobalDirectory();

// Middlewares
app.use(express.json({ limit: '15mb' }));
app.use(morgan('dev'));
// CORS configuration
app.use(cors({ 
  origin: [
    'https://tecnologymaps2025.com',
    'http://tecnologymaps2025.com',
    'https://www.tecnologymaps2025.com',
    'http://www.tecnologymaps2025.com',
    'https://dev.tecnologymaps2025.com', 
    'http://dev.tecnologymaps2025.com',
    'http://186.28.10.132',
    'http://186.28.10.132:3000',
    'http://186.28.10.132:5500',
    'http://localhost:5500', 
    'http://127.0.0.1:5500',
    'http://localhost:3000',
    'http://127.0.0.1:3000'
  ],
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Account-ID', 'X-Requested-With']
}));

// Static files BEFORE auth middleware to allow loading index.html without account_id
app.use(express.static(path.join(__dirname, '../'), {
  setHeaders: (res, filePath) => {
    try {
      const p = String(filePath || '').replace(/\\/g, '/');
      if (p.endsWith('/index.html') || p.endsWith('/js/app-fixed-final.js')) {
        res.setHeader('Cache-Control', 'no-store');
      }
    } catch (_) {}
  }
}));

const tenantMigrationLocks = new Map();
const tenantMigrated = new Set();

async function ensureSchemaMigrationsTable(db) {
  await db.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id INT AUTO_INCREMENT PRIMARY KEY,
      name VARCHAR(255) NOT NULL,
      applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uniq_name (name)
    ) ENGINE=InnoDB;
  `);
}

async function hasMigration(db, name) {
  try {
    const [rows] = await db.query('SELECT id FROM schema_migrations WHERE name = ? LIMIT 1', [name]);
    return rows && rows.length > 0;
  } catch (_) {
    return false;
  }
}

async function markMigration(db, name) {
  try {
    await db.query('INSERT IGNORE INTO schema_migrations (name) VALUES (?)', [name]);
  } catch (_) {}
}

async function runTenantMigrations(db, accountId) {
  const key = String(accountId || '');
  if (!key) return;
  if (tenantMigrated.has(key)) return;

  if (tenantMigrationLocks.has(key)) {
    await tenantMigrationLocks.get(key);
    return;
  }

  const p = (async () => {
    try {
      await ensureSchemaMigrationsTable(db);

      const migrations = [
        { name: '20260226_settings_mediumtext', run: async () => { await ensureSettingsTable(db); } },
        { name: '20260226_notes_sender_role', run: async () => { await ensureNotesTable(db); } },
        { name: '20260303_products_recipes_schema', run: async () => { await ensureProductsRecipeSchema(db); await ensureSaleItemsQtyDecimal(db); } },
        { name: '20260311_devoluciones_table', run: async () => { await ensureDevolucionesTable(db); } },
        { name: '20260317_heladeria_schema', run: async () => { await ensureProductsRecipeSchema(db); await ensureIngredientGroupsTable(db); } }
      ];

      for (const m of migrations) {
        const applied = await hasMigration(db, m.name);
        if (applied) continue;
        try {
          await m.run();
          await markMigration(db, m.name);
        } catch (e) {
          console.error(`[MIGRATION] Failed ${m.name} for ${key}:`, e && e.message || e);
        }
      }
    } catch (e) {
      console.error(`[MIGRATION] Failed initialization for ${key}:`, e && e.message || e);
    } finally {
      tenantMigrated.add(key);
      tenantMigrationLocks.delete(key);
    }
  })();

  tenantMigrationLocks.set(key, p);
  await p;
}

// Middleware Multi-Tenant
app.use(async (req, res, next) => {
  // Excepciones que no requieren tenant DB (Health check, Login Maestro, Login POS Centralizado)
  // Health check should bypass all auth/tenant logic
  if (req.path === '/health' || req.path === '/api/health') {
    req.db = pool;
    return next();
  }

  if (req.path.includes('/login')) {
    req.db = pool; // Global pool para todos estos casos iniciales
    return next();
  }

  if (OFFLINE_MODE) {
      // En modo offline no intentamos conectar a BD tenant
      req.db = null;
      req.accountId = req.headers['x-account-id'] || req.query.account_id || 'default';
      return next();
  }
  let tokenPayload = null;
  const auth = req.headers['authorization'];
  if (auth && auth.startsWith('Bearer ')) {
    tokenPayload = verifyToken(auth.slice(7));
  }

  let accountId = (tokenPayload && tokenPayload.account_id) || req.headers['x-account-id'] || req.query.account_id;
  if (Array.isArray(accountId)) {
    accountId = accountId[0];
  }
  if (typeof accountId === 'string' && accountId.includes(',')) {
    accountId = accountId.split(',')[0];
  }
  
  if (!accountId || accountId === 'undefined' || accountId === 'null' || accountId === 'default') {
      console.warn(`[Middleware] Missing or invalid Account ID '${accountId}' for ${req.path}. Rejecting request.`);
      return res.status(400).json({ error: 'missing_account_id', message: 'Valid Account ID is required for this operation.' });
  }

  req.accountId = accountId;
  req.user = tokenPayload || null;

  // Bypass tenant connection for global directory requests
  if (accountId === 'all_accounts_super_admin') {
    req.db = null;
    return next();
  }

  try {
    req.db = await getTenantConnection(accountId);
    // VERIFICACIÓN ESTRICTA: Asegurar que la conexión es a la DB correcta
    const [dbNameRows] = await req.db.query('SELECT DATABASE() as db');
    const currentDb = dbNameRows[0].db;
    const expectedDbSuffix = accountId === 'default' ? 'pos_db' : `pos_db_${accountId}`;
    
    // Si accountId es default, la base es pos_db (o lo que diga ENV). Si es 0001, debe ser pos_db_0001.
    // Nota: process.env.DB_NAME puede ser pos_db
    
    console.log(`[Middleware] Request to ${req.path} | Account: ${accountId} | DB: ${currentDb}`);

    try { await runTenantMigrations(req.db, accountId); } catch (_) {}
    next();
  } catch (err) {
    console.error('Tenant connection error:', err);
    // Permitir continuar si es una ruta de creación (para auto-provisioning)
    // NOTA: req.path es la ruta completa aquí porque el middleware está en root
    if ((req.path === '/api/users' && req.method === 'POST') || (req.path === '/api/accounts' && req.method === 'POST')) {
        console.log('Permitiendo paso a ruta de creación con dbError');
        req.dbError = err;
        return next();
    }
    res.status(500).json({ error: 'db_connection_error', message: 'Error conectando a la base de datos del tenant' });
  }
});

// Routes
const router = express.Router();

function authorize(roles) {
  return (req, res, next) => {
    const role = (req.user && req.user.role) || 'cashier';
    if (!Array.isArray(roles) || roles.includes(role)) return next();
    return res.status(403).json({ error: 'forbidden', required_roles: roles });
  };
}

// Accounts Management
router.post('/accounts', authorize(['super_admin']), async (req, res) => {
  try {
    const { accountId } = req.body;
    if (!accountId) return res.status(400).json({ error: 'missing_account_id', message: 'Account ID required' });
    
    // Validar formato de accountId (solo letras, numeros, guiones)
    if (!/^[a-zA-Z0-9_-]+$/.test(accountId)) {
        return res.status(400).json({ error: 'invalid_format', message: 'Invalid Account ID format' });
    }

    await createTenantDB(accountId);
    res.json({ success: true, message: `Account ${accountId} created/verified` });
  } catch (err) {
    console.error('Account creation error:', err);
    res.status(500).json({ error: 'create_failed', message: err.message });
  }
});

// Admin: Create Profile (Utilities -> Create Profile)
router.post('/admin/create-profile', authorize(['super_admin']), async (req, res) => {
  try {
    const { username, password, account_id, role, name, store } = req.body;

    // 1. Validations
    if (!username || !password || !account_id || !role) {
      return res.status(400).json({ error: 'missing_fields', message: 'Faltan campos obligatorios' });
    }
    if (!OFFLINE_MODE && (String(account_id).trim() === '' || String(account_id).trim() === 'default')) {
      return res.status(400).json({ error: 'invalid_account_id', message: 'Account ID inválido' });
    }
    
    // Check if username 'andres'
    if (username.toLowerCase() === 'andres') {
         return res.status(400).json({ error: 'reserved', message: 'El usuario "andres" está reservado.' });
    }

    // 2. Check Global Directory for existing username
    if (!OFFLINE_MODE) {
        const [existing] = await pool.query('SELECT username FROM account_directory WHERE username = ?', [username]);
        if (existing.length > 0) {
            return res.status(409).json({ error: 'exists', message: 'El usuario ya existe en el sistema global.' });
        }
    }

    // 3. Ensure Tenant DB exists (Auto-provisioning)
    try {
        await createTenantDB(account_id);
    } catch (e) {
        return res.status(500).json({ error: 'db_create_failed', message: 'Error creando base de datos de cuenta: ' + e.message });
    }

    // 4. Get Tenant Connection
    const db = await getTenantConnection(account_id);

    // 5. Check Local User existence
    const [localExisting] = await db.query('SELECT id FROM users WHERE username = ?', [username]);
    if (localExisting.length > 0) {
        const hashedPassword = hashPassword(password);
        await db.query(
            'UPDATE users SET password=?, name=?, role=?, store=?, status=? WHERE username=?',
            [hashedPassword, name || username, role, store || 'principal', 'active', username]
        );
        if (!OFFLINE_MODE) {
            const dbName = `pos_db_${account_id}`;
            await pool.query(
                `INSERT INTO users 
                (username, password_hash, role, account_id, database_name, status) 
                VALUES (?, ?, ?, ?, ?, ?) 
                ON DUPLICATE KEY UPDATE 
                password_hash = VALUES(password_hash),
                role = VALUES(role),
                account_id = VALUES(account_id),
                database_name = VALUES(database_name),
                status = VALUES(status)`,
                [username, hashedPassword, role, account_id, dbName, 'active']
            );
            await pool.query(
                `INSERT INTO account_directory 
                (username, account_id, password, name, role, store, status) 
                VALUES (?, ?, ?, ?, ?, ?, ?) 
                ON DUPLICATE KEY UPDATE 
                password = VALUES(password),
                name = VALUES(name),
                role = VALUES(role),
                store = VALUES(store),
                status = VALUES(status)`,
                [username, account_id, hashedPassword, name || username, role, store || 'principal', 'active']
            );
        }
        return res.json({ success: true, message: 'Perfil actualizado (usuario ya existía)' });
    }

    // 6. Asegurar registro de cuenta en central para cumplir FK
    const hashedPassword = hashPassword(password);
    try {
        await pool.query(
            'INSERT IGNORE INTO accounts(account_id,database_name,status) VALUES(?,?,?)',
            [account_id, `pos_db_${account_id}`, 'active']
        );
    } catch (_) {}

    // 7. Insert into Tenant DB
    await db.query(
        'INSERT INTO users (username, password, name, role, store, status) VALUES (?, ?, ?, ?, ?, ?)',
        [username, hashedPassword, name || username, role, store || 'principal', 'active']
    );

    // 8. Insert into Global Directory y Central Users
    if (!OFFLINE_MODE) {
        // Back‑compat: account_directory
        await pool.query(
            `INSERT INTO account_directory 
            (username, account_id, password, name, role, store, status) 
            VALUES (?, ?, ?, ?, ?, ?, ?) 
            ON DUPLICATE KEY UPDATE 
            password = VALUES(password),
            name = VALUES(name),
            role = VALUES(role),
            store = VALUES(store),
            status = VALUES(status)`,
            [username, account_id, hashedPassword, name || username, role, store || 'principal', 'active']
        );

        // Directorio central moderno: pos_central.users
        const dbName = `pos_db_${account_id}`;
        await pool.query(
            `INSERT INTO users 
            (username, password_hash, role, account_id, database_name, status) 
            VALUES (?, ?, ?, ?, ?, ?) 
            ON DUPLICATE KEY UPDATE 
            password_hash = VALUES(password_hash),
            role = VALUES(role),
            account_id = VALUES(account_id),
            database_name = VALUES(database_name),
            status = VALUES(status)`,
            [username, hashedPassword, role, account_id, dbName, 'active']
        );
    }

    res.json({ success: true, message: 'Perfil creado exitosamente' });

  } catch (err) {
    console.error('Create profile error:', err);
    res.status(500).json({ error: 'server_error', message: err.message });
  }
});

router.get('/health', async (req, res) => {
  const time = new Date().toISOString();
  try {
    const [rows] = await pool.query('SELECT 1 AS ok');
    return res.json({ status: 'ok', db: rows[0].ok === 1, time });
  } catch (err) {
    // API está arriba pero DB no disponible. Responder 200 para indicar que el servidor está vivo.
    return res.json({ status: 'ok', db: false, time, message: String(err && err.message || err) });
  }
});

// Products
router.get('/products', async (req, res) => {
  try {
    const storeParam = (req.query.store || req.headers['x-store'] || null);
    const updatedAfter = req.query.updated_after ? new Date(String(req.query.updated_after)) : null;
    
    if (OFFLINE_MODE) {
        const accountId = req.headers['x-account-id'] || 'default';
        let products = getOfflineData('products', accountId);
        
        if (storeParam) {
            products = products.filter(p => p.store === storeParam || p.store === 'all' || !p.store);
        }
        if (updatedAfter && !isNaN(updatedAfter.getTime())) {
            products = products.filter(p => new Date(p.updated_at) > updatedAfter);
        }
        return res.json(products);
    }

    let sql = 'SELECT * FROM products WHERE 1=1'; // Base limpia
    const params = [];
    
    if (storeParam) {
      sql += ' AND (store = ? OR store = \'all\' OR store IS NULL)';
      params.push(storeParam);
    }
    
    if (updatedAfter && !isNaN(updatedAfter.getTime())) {
      sql += ' AND updated_at > ?';
      params.push(updatedAfter);
    }
    
    sql += ' ORDER BY id ASC';
    const [rows] = await req.db.query(sql, params); // req.db
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: 'db_error', message: String(err && err.message || err) });
  }
});

router.get('/products/since', async (req, res) => {
  try {
    const storeParam = (req.query.store || req.headers['x-store'] || null);
    const since = req.query.since ? new Date(String(req.query.since)) : null;
    if (!since || isNaN(since.getTime())) {
      return res.status(400).json({ error: 'invalid_since', message: 'Parametro since debe ser fecha ISO/epoch' });
    }
    let sql = 'SELECT * FROM products WHERE updated_at > ?';
    const params = [since];
    if (storeParam) {
      sql += ' AND (store = ? OR store = \'all\' OR store IS NULL)';
      params.push(storeParam);
    }
    sql += ' ORDER BY updated_at ASC';
    const [rows] = await req.db.query(sql, params);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: 'db_error', message: String(err && err.message || err) });
  }
});

router.post('/products', authorize(['admin','super_admin']), async (req, res) => {
  try {
    const payload = req.body || {};
    if (!payload.name || typeof payload.price !== 'number') {
      return res.status(400).json({ error: 'invalid_product', message: 'name y price son requeridos' });
    }

    if (OFFLINE_MODE) {
        const accountId = req.headers['x-account-id'] || 'default';
        const products = getOfflineData('products', accountId);
        
        const newProduct = {
            id: products.length > 0 ? Math.max(...products.map(p => p.id)) + 1 : 1,
            sku: payload.sku || `SKU-${Date.now()}`,
            name: payload.name,
            category: payload.category || 'General',
            price: payload.price,
            cost: payload.cost || 0,
            stock: payload.stock || 0,
            stock_unit: payload.stock_unit || payload.stockUnit || 'unit',
            is_component: payload.is_component !== undefined ? (payload.is_component ? 1 : 0) : (payload.isComponent ? 1 : 0),
            recipe_json: payload.recipe_json !== undefined ? payload.recipe_json : (payload.recipe !== undefined ? payload.recipe : null),
            store: payload.store || 'principal',
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString()
        };
        
        products.push(newProduct);
        saveOfflineData('products', accountId, products);
        return res.status(201).json(newProduct);
    }

    try { await ensureProductsRecipeSchema(req.db); } catch (_) {}
    const sku = payload.sku || null;
    const name = payload.name;
    const category = payload.category || 'General';
    const price = Number(payload.price);
    const cost = typeof payload.cost === 'number' ? Number(payload.cost) : Math.round(price * 0.7 * 100) / 100;
    const stock = typeof payload.stock === 'number' ? Number(payload.stock) : 0;
    const stockUnit = String(payload.stock_unit || payload.stockUnit || 'unit').trim() || 'unit';
    const isComponent = payload.is_component !== undefined ? (payload.is_component ? 1 : 0) : (payload.isComponent ? 1 : 0);
    const variablePrice = payload.variable_price !== undefined ? (payload.variable_price ? 1 : 0) : (payload.variablePrice ? 1 : 0);
    const noStockDiscount = payload.no_stock_discount !== undefined ? (payload.no_stock_discount ? 1 : 0) : (payload.noStockDiscount ? 1 : 0);
    const recipeJson = payload.recipe_json !== undefined ? payload.recipe_json : (payload.recipe !== undefined ? payload.recipe : null);
    let recipeStr = null;
    try {
      if (recipeJson === null || recipeJson === undefined) recipeStr = null;
      else if (typeof recipeJson === 'string') recipeStr = recipeJson;
      else recipeStr = JSON.stringify(recipeJson);
    } catch (_) {
      recipeStr = null;
    }
    const ingredientGroupId = payload.ingredientGroupId || payload.ingredient_group_id || null;
    const heladeriaStructureRaw = payload.heladeriaStructure || payload.heladeria_structure_json || null;
    let heladeriaStructureStr = null;
    try {
      if (!heladeriaStructureRaw) heladeriaStructureStr = null;
      else if (typeof heladeriaStructureRaw === 'string') heladeriaStructureStr = heladeriaStructureRaw;
      else heladeriaStructureStr = JSON.stringify(heladeriaStructureRaw);
    } catch (_) { heladeriaStructureStr = null; }
    const store = payload.store || (req.headers['x-store'] || 'principal');

    let result;
    try {
      [result] = await req.db.query(
        'INSERT INTO products (sku,name,category,price,cost,stock,stock_unit,is_component,recipe_json,variable_price,no_stock_discount,ingredient_group_id,heladeria_structure_json,store) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
        [sku, name, category, price, cost, stock, stockUnit, isComponent, recipeStr, variablePrice, noStockDiscount, ingredientGroupId, heladeriaStructureStr, store]
      );
    } catch (e) {
      [result] = await req.db.query(
        'INSERT INTO products (sku,name,category,price,cost,stock,store) VALUES (?,?,?,?,?,?,?)',
        [sku, name, category, price, cost, stock, store]
      );
    }
    const [rows] = await req.db.query('SELECT * FROM products WHERE id = ?', [result.insertId]);
    res.status(201).json(rows[0]);
  } catch (err) {
    if (err && err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ error: 'duplicate_sku_store', message: 'SKU ya existe para esta tienda' });
    }
    res.status(500).json({ error: 'db_error', message: String(err && err.message || err) });
  }
});

// Eliminar producto por SKU
router.delete('/products/:sku', authorize(['admin','super_admin']), async (req, res) => {
  try {
    const sku = req.params.sku;
    if (!sku) {
      return res.status(400).json({ error: 'invalid_sku', message: 'SKU es requerido' });
    }
    const [rows] = await req.db.query('SELECT id FROM products WHERE sku = ?', [sku]);
    if (!rows.length) {
      return res.status(404).json({ error: 'not_found', message: 'Producto no encontrado' });
    }
    await req.db.query('DELETE FROM products WHERE sku = ?', [sku]);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: 'db_error', message: String(err && err.message || err) });
  }
});

// Actualizar producto por SKU
router.put('/products/:sku', authorize(['admin','super_admin']), async (req, res) => {
  try {
    const sku = req.params.sku;
    const payload = req.body || {};
    
    if (!sku) {
      return res.status(400).json({ error: 'invalid_sku', message: 'SKU es requerido' });
    }

    if (OFFLINE_MODE) {
        const accountId = req.headers['x-account-id'] || 'default';
        const products = getOfflineData('products', accountId);
        const productIndex = products.findIndex(p => p.sku === sku);
        
        if (productIndex === -1) {
             return res.status(404).json({ error: 'not_found', message: 'Producto no encontrado' });
        }
        
        const updatedProduct = {
            ...products[productIndex],
            ...payload,
            updated_at: new Date().toISOString()
        };
        
        products[productIndex] = updatedProduct;
        saveOfflineData('products', accountId, products);
        return res.json(updatedProduct);
    }

    try { await ensureProductsRecipeSchema(req.db); } catch (_) {}
    // Verificar existencia
    const [rows] = await req.db.query('SELECT id FROM products WHERE sku = ?', [sku]);
    if (!rows.length) {
      return res.status(404).json({ error: 'not_found', message: 'Producto no encontrado' });
    }

    // Construir query dinámica
    const fields = [];
    const values = [];

    if (payload.name !== undefined) { fields.push('name = ?'); values.push(payload.name); }
    if (payload.category !== undefined) { fields.push('category = ?'); values.push(payload.category); }
    if (payload.price !== undefined) { fields.push('price = ?'); values.push(Number(payload.price)); }
    if (payload.cost !== undefined) { fields.push('cost = ?'); values.push(Number(payload.cost)); }
    if (payload.stock !== undefined) { fields.push('stock = ?'); values.push(Number(payload.stock)); }
    if (payload.stock_unit !== undefined || payload.stockUnit !== undefined) { fields.push('stock_unit = ?'); values.push(String(payload.stock_unit || payload.stockUnit || 'unit')); }
    if (payload.is_component !== undefined || payload.isComponent !== undefined) { fields.push('is_component = ?'); values.push((payload.is_component !== undefined ? (payload.is_component ? 1 : 0) : (payload.isComponent ? 1 : 0))); }
    if (payload.variable_price !== undefined || payload.variablePrice !== undefined) { fields.push('variable_price = ?'); values.push(payload.variable_price !== undefined ? (payload.variable_price ? 1 : 0) : (payload.variablePrice ? 1 : 0)); }
    if (payload.no_stock_discount !== undefined || payload.noStockDiscount !== undefined) { fields.push('no_stock_discount = ?'); values.push(payload.no_stock_discount !== undefined ? (payload.no_stock_discount ? 1 : 0) : (payload.noStockDiscount ? 1 : 0)); }
    if (payload.recipe_json !== undefined || payload.recipe !== undefined) {
      let raw = payload.recipe_json !== undefined ? payload.recipe_json : payload.recipe;
      let str = null;
      try {
        if (raw === null || raw === undefined) str = null;
        else if (typeof raw === 'string') str = raw;
        else str = JSON.stringify(raw);
      } catch (_) { str = null; }
      fields.push('recipe_json = ?');
      values.push(str);
    }
    if (payload.ingredientGroupId !== undefined || payload.ingredient_group_id !== undefined) {
      fields.push('ingredient_group_id = ?');
      values.push(payload.ingredientGroupId || payload.ingredient_group_id || null);
    }
    if (payload.heladeriaStructure !== undefined || payload.heladeria_structure_json !== undefined) {
      const raw = payload.heladeriaStructure !== undefined ? payload.heladeriaStructure : payload.heladeria_structure_json;
      let str = null;
      try {
        if (!raw) str = null;
        else if (typeof raw === 'string') str = raw;
        else str = JSON.stringify(raw);
      } catch (_) { str = null; }
      fields.push('heladeria_structure_json = ?');
      values.push(str);
    }

    // Always update updated_at
    fields.push('updated_at = ?');
    // Format as YYYY-MM-DD HH:MM:SS for MySQL
    const now = new Date();
    const mysqlDate = now.toISOString().slice(0, 19).replace('T', ' ');
    values.push(mysqlDate);
    
    if (fields.length === 0) {
        return res.json({ message: 'No changes provided' });
    }

    values.push(sku); // Para el WHERE

    await req.db.query(`UPDATE products SET ${fields.join(', ')} WHERE sku = ?`, values);
    
    // Devolver producto actualizado
    const [updatedRows] = await req.db.query('SELECT * FROM products WHERE sku = ?', [sku]);
    res.json(updatedRows[0]);

  } catch (err) {
    console.error('Error updating product:', err);
    res.status(500).json({ error: 'db_error', message: String(err && err.message || err) });
  }
});

// ══════════════════════════════════════════════════════════════════
// INGREDIENT GROUPS (Heladería)
// ══════════════════════════════════════════════════════════════════

// GET /ingredient-groups
router.get('/ingredient-groups', authorize(['admin','super_admin','manager','cashier']), async (req, res) => {
  try {
    await ensureIngredientGroupsTable(req.db);
    const [rows] = await req.db.query('SELECT * FROM ingredient_groups ORDER BY created_at ASC');
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: 'db_error', message: String(err && err.message || err) });
  }
});

// POST /ingredient-groups
router.post('/ingredient-groups', authorize(['admin','super_admin']), async (req, res) => {
  try {
    await ensureIngredientGroupsTable(req.db);
    const { id, name, color, store } = req.body;
    if (!id || !name) return res.status(400).json({ error: 'missing_fields', message: 'id y name son requeridos' });
    await req.db.query(
      'INSERT INTO ingredient_groups (id, name, color, store) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE name=VALUES(name), color=VALUES(color)',
      [id, name, color || '#4fc3f7', store || 'all']
    );
    const [rows] = await req.db.query('SELECT * FROM ingredient_groups WHERE id = ?', [id]);
    res.status(201).json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: 'db_error', message: String(err && err.message || err) });
  }
});

// DELETE /ingredient-groups/:id
router.delete('/ingredient-groups/:id', authorize(['admin','super_admin']), async (req, res) => {
  try {
    await ensureIngredientGroupsTable(req.db);
    await req.db.query('DELETE FROM ingredient_groups WHERE id = ?', [req.params.id]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: 'db_error', message: String(err && err.message || err) });
  }
});

// Employees Management
router.get('/employees', authorize(['admin', 'super_admin', 'manager', 'cashier']), async (req, res) => {
  try {
    const storeParam = (req.query.store || req.headers['x-store'] || null);
    
    if (OFFLINE_MODE) {
        const accountId = req.headers['x-account-id'] || 'default';
        let employees = getOfflineData('employees', accountId);
        if (storeParam && storeParam !== 'all') {
            employees = employees.filter(e => e.store === storeParam);
        }
        return res.json(employees);
    }

    let sql = 'SELECT * FROM employees WHERE 1=1';
    const params = [];
    if (storeParam && storeParam !== 'all') {
        sql += ' AND (store = ? OR store IS NULL)';
        params.push(storeParam);
    }
    // Filter out deleted employees
    sql += ' AND (status != \'deleted\' OR status IS NULL)';
    
    sql += ' ORDER BY name ASC';
    res.set('Cache-Control', 'no-store');
    const [rows] = await req.db.query(sql, params);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: 'db_error', message: err.message });
  }
});

router.post('/employees', authorize(['admin', 'super_admin']), async (req, res) => {
  try {
    const { name, role, position, salary, start_date, store, status } = req.body;
    
    // Normalize role/position
    const finalRole = role || position || 'staff';
    
    // Sanitize start_date for MySQL (YYYY-MM-DD)
    let validStartDate = start_date;
    if (validStartDate && typeof validStartDate === 'string' && validStartDate.includes('T')) {
        validStartDate = validStartDate.split('T')[0];
    }
    
    if (!name || typeof salary === 'undefined') {
        return res.status(400).json({ error: 'missing_fields', message: 'Nombre y salario son requeridos' });
    }

    if (OFFLINE_MODE) {
        const accountId = req.headers['x-account-id'] || 'default';
        const employees = getOfflineData('employees', accountId);
        const newEmp = {
            id: Date.now().toString(),
            name,
            role: finalRole,
            salary,
            start_date: validStartDate || new Date().toISOString().split('T')[0],
            store: store || 'principal',
            status: status || 'active'
        };
        employees.push(newEmp);
        saveOfflineData('employees', accountId, employees);
        return res.json({ success: true, id: newEmp.id });
    }

    const [result] = await req.db.query(
        'INSERT INTO employees (name, role, salary, start_date, store, status) VALUES (?, ?, ?, ?, ?, ?)',
        [name, finalRole, salary, validStartDate || new Date(), store || 'principal', status || 'active']
    );
    res.json({ success: true, id: result.insertId });
  } catch (err) {
    res.status(500).json({ error: 'db_error', message: err.message });
  }
});

router.put('/employees/:id', authorize(['admin', 'super_admin']), async (req, res) => {
    try {
        const { id } = req.params;
        const { name, role, position, salary, store, status } = req.body;
        const finalRole = role || position;

        if (OFFLINE_MODE) {
            const accountId = req.headers['x-account-id'] || 'default';
            const employees = getOfflineData('employees', accountId);
            const idx = employees.findIndex(e => String(e.id) === String(id));
            if (idx === -1) return res.status(404).json({error: 'not_found'});
            
            if (name) employees[idx].name = name;
            if (finalRole) employees[idx].role = finalRole;
            if (salary) employees[idx].salary = salary;
            if (store) employees[idx].store = store;
            if (status) employees[idx].status = status;
            
            saveOfflineData('employees', accountId, employees);
            return res.json({ success: true });
        }

        const updates = [];
        const params = [];
        if (name) { updates.push('name = ?'); params.push(name); }
        if (finalRole) { updates.push('role = ?'); params.push(finalRole); }
        if (salary) { updates.push('salary = ?'); params.push(salary); }
        if (store) { updates.push('store = ?'); params.push(store); }
        if (status) { updates.push('status = ?'); params.push(status); }

        if (updates.length === 0) return res.json({ success: true });

        params.push(id);
        await req.db.query(`UPDATE employees SET ${updates.join(', ')} WHERE id = ?`, params);
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: 'db_error', message: err.message });
    }
});

router.delete('/employees/:id', authorize(['admin', 'super_admin']), async (req, res) => {
    try {
        const { id } = req.params;
        if (OFFLINE_MODE) {
            const accountId = req.headers['x-account-id'] || 'default';
            let employees = getOfflineData('employees', accountId);
            employees = employees.filter(e => String(e.id) !== String(id));
            saveOfflineData('employees', accountId, employees);
            return res.json({ success: true });
        }
        await req.db.query('DELETE FROM employees WHERE id = ?', [id]);
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: 'db_error', message: err.message });
    }
});

// Attendance Management
router.get('/attendance', authorize(['admin', 'super_admin', 'manager', 'cashier']), async (req, res) => {
    try {
        const storeParam = (req.query.store || req.headers['x-store'] || null);
        const dateParam = req.query.date; // YYYY-MM-DD

        if (OFFLINE_MODE) {
            const accountId = req.headers['x-account-id'] || 'default';
            let attendance = getOfflineData('attendance', accountId);
            if (storeParam && storeParam !== 'all') {
                attendance = attendance.filter(a => a.store === storeParam);
            }
            if (dateParam) {
                attendance = attendance.filter(a => a.clock_in.startsWith(dateParam));
            }
            return res.json(attendance);
        }

        let sql = 'SELECT * FROM attendance WHERE 1=1';
        const params = [];

        if (storeParam && storeParam !== 'all') {
            sql += ' AND (store = ? OR store IS NULL)';
            params.push(storeParam);
        }
        if (dateParam) {
            sql += ' AND DATE(clock_in) = ?';
            params.push(dateParam);
        }

        sql += ' ORDER BY clock_in DESC';
        res.set('Cache-Control', 'no-store');
        const [rows] = await req.db.query(sql, params);
        res.json(rows);
    } catch (err) {
        res.status(500).json({ error: 'db_error', message: err.message });
    }
});

// DEBUG ENDPOINT
router.get('/debug/dump_attendance', async (req, res) => {
    try {
        const limit = parseInt(req.query.limit) || 50;
        const empId = req.query.employee_id;
        const [dbNameRows] = await req.db.query('SELECT DATABASE() as db');
        const dbName = dbNameRows[0].db;
        
        let query = 'SELECT * FROM attendance';
        let params = [];
        
        if (empId) {
            query += ' WHERE employee_id = ?';
            params.push(empId);
        }
        
        query += ` ORDER BY id DESC LIMIT ${limit}`;
        
        const [rows] = await req.db.query(query, params);
        res.json({
            database: dbName,
            account_id: req.headers['x-account-id'],
            server_time: new Date().toISOString(),
            rows: rows
        });
    } catch (e) {
        res.status(500).json({error: e.message});
    }
});

// Debug endpoint for Employee ID 9
router.get('/debug/attendance/9', async (req, res) => {
    try {
        const [dbNameRows] = await req.db.query('SELECT DATABASE() as db');
        const dbName = dbNameRows[0].db;
        
        // Fetch all attendance records for employee ID 9
        const [rows] = await req.db.query('SELECT * FROM attendance WHERE employee_id = ? ORDER BY id DESC', ['9']);
        
        res.json({
            status: 'success',
            message: 'Debug records for Employee ID 9',
            database: dbName,
            account_id: req.headers['x-account-id'],
            record_count: rows.length,
            records: rows
        });
    } catch (e) {
        res.status(500).json({ error: 'db_error', message: e.message });
    }
});

router.post('/attendance/clockin', authorize(['admin', 'super_admin', 'manager', 'cashier']), async (req, res) => {
    try {
        const { employee_id, store } = req.body;
        if (!employee_id) return res.status(400).json({ error: 'missing_fields', message: 'Employee ID required' });

        if (OFFLINE_MODE) {
            const accountId = req.headers['x-account-id'] || 'default';
            const attendance = getOfflineData('attendance', accountId);
            const employees = getOfflineData('employees', accountId);
            const emp = employees.find(e => String(e.id) === String(employee_id));
            const empName = emp ? emp.name : 'Unknown';

            // Check if already clocked in today
            const today = new Date().toISOString().split('T')[0];
            const existing = attendance.find(a => 
                String(a.employee_id) === String(employee_id) && 
                !a.clock_out && 
                a.clock_in.startsWith(today)
            );
            if (existing) return res.status(400).json({ error: 'already_clocked_in', message: 'Ya tiene entrada registrada' });

            const newRecord = {
                id: Date.now(),
                employee_id,
                employee_name: empName,
                clock_in: new Date().toISOString(),
                clock_out: null,
                store: store || 'principal'
            };
            attendance.push(newRecord);
            saveOfflineData('attendance', accountId, attendance);
            return res.json(newRecord);
        }

        // Fetch employee name
        const { employee_name } = req.body;
        let empName = employee_name || 'Unknown';

        const [empRows] = await req.db.query('SELECT name FROM employees WHERE id = ?', [employee_id]);
        if (empRows.length > 0) {
            empName = empRows[0].name;
        } else if (!employee_name) {
             // Only fail if we don't have a name from DB AND didn't get one in request
             return res.status(404).json({ error: 'not_found', message: 'Empleado no encontrado' });
        }

        // Check open session
        const [dbNameRows] = await req.db.query('SELECT DATABASE() as db');
        const dbName = dbNameRows[0].db;
        console.log(`[ClockIn] Checking ID ${employee_id} in DB ${dbName} for today`);

        const [existing] = await req.db.query(
            'SELECT * FROM attendance WHERE employee_id = ? AND clock_out IS NULL AND DATE(clock_in) = CURDATE()', 
            [employee_id]
        );
        if (existing.length > 0) {
            console.log(`[ClockIn] Found existing for ID ${employee_id}:`, existing[0]);
            return res.status(400).json({ 
                error: 'already_clocked_in', 
                message: 'Ya tiene entrada registrada hoy',
                existing: existing[0]
            });
        }

        const now = new Date();
        const [result] = await req.db.query(
            'INSERT INTO attendance (employee_id, employee_name, clock_in, store) VALUES (?, ?, ?, ?)',
            [employee_id, empName, now, store || 'principal']
        );
        
        const [newRow] = await req.db.query('SELECT * FROM attendance WHERE id = ?', [result.insertId]);
        res.json(newRow[0]);
    } catch (err) {
        res.status(500).json({ error: 'db_error', message: err.message });
    }
});

router.post('/attendance/clockout', authorize(['admin', 'super_admin', 'manager', 'cashier']), async (req, res) => {
    try {
        let { employee_id, employee_name, attendance_id } = req.body;
        
        // Sanitize attendance_id
        if (attendance_id === 'undefined' || attendance_id === 'null' || attendance_id === '') {
            attendance_id = null;
        }

        // 1. Direct Attendance ID Close (Most Robust)
        if (attendance_id) {
            if (OFFLINE_MODE) {
                const accountId = req.headers['x-account-id'] || 'default';
                const attendance = getOfflineData('attendance', accountId);
                const idx = attendance.findIndex(a => String(a.id) === String(attendance_id));
                
                if (idx !== -1 && !attendance[idx].clock_out) {
                    attendance[idx].clock_out = new Date().toISOString();
                    saveOfflineData('attendance', accountId, attendance);
                    return res.json(attendance[idx]);
                }
            } else {
                const now = new Date();
                const [result] = await req.db.query(
                    'UPDATE attendance SET clock_out = ? WHERE id = ? AND clock_out IS NULL',
                    [now, attendance_id]
                );
                
                if (result.affectedRows > 0) {
                    const [updatedRow] = await req.db.query('SELECT * FROM attendance WHERE id = ?', [attendance_id]);
                    return res.json(updatedRow[0]);
                }
                
                // If provided ID didn't work (e.g. already closed or wrong ID), log it
                console.log(`[ClockOut] Failed to close by attendance_id: ${attendance_id}. Affected: ${result.affectedRows}`);
            }
        }

        if (!employee_id && !employee_name) return res.status(400).json({ error: 'missing_fields', message: 'Employee ID or Name required' });

        if (OFFLINE_MODE) {
            const accountId = req.headers['x-account-id'] || 'default';
            const attendance = getOfflineData('attendance', accountId);
            let idx = attendance.findIndex(a => 
                String(a.employee_id) === String(employee_id) && !a.clock_out
            );
            
            // Fallback: search by name
            if (idx === -1 && employee_name) {
                idx = attendance.findIndex(a => 
                    a.employee_name === employee_name && !a.clock_out
                );
            }
            
            if (idx === -1) return res.status(400).json({ error: 'no_active_session', message: 'No hay entrada activa' });

            attendance[idx].clock_out = new Date().toISOString();
            saveOfflineData('attendance', accountId, attendance);
            return res.json(attendance[idx]);
        }

        // Find active session
        // Try ID first
        let [existing] = await req.db.query(
            'SELECT id, employee_name FROM attendance WHERE employee_id = ? AND clock_out IS NULL ORDER BY clock_in DESC LIMIT 1', 
            [employee_id]
        );
        
        // Fallback: search by name (Robust: Case-insensitive, Trimmed)
        if (existing.length === 0 && employee_name) {
             const cleanName = employee_name.trim();
             console.log(`[ClockOut] Retry by name: '${cleanName}' for ID: ${employee_id}`);
             
             [existing] = await req.db.query(
                'SELECT id, employee_name FROM attendance WHERE TRIM(LOWER(employee_name)) = TRIM(LOWER(?)) AND clock_out IS NULL ORDER BY clock_in DESC LIMIT 1', 
                [cleanName]
             );
        }

        if (existing.length === 0) {
            console.log(`[ClockOut] Failed to find active session. ID: ${employee_id}, Name: ${employee_name}`);
            
            // Debug info for client
            const [debugCheck] = await req.db.query(
                'SELECT * FROM attendance WHERE employee_id = ? ORDER BY clock_in DESC LIMIT 1',
                [employee_id]
            );
            
            let debugMsg = 'No hay entrada activa para hoy';
            if (debugCheck.length > 0) {
                debugMsg += ` (Último registro: ID ${debugCheck[0].id}, Entrada: ${debugCheck[0].clock_in}, Salida: ${debugCheck[0].clock_out})`;
            } else {
                debugMsg += ` (No se encontraron registros previos para ID: '${employee_id}'. Nombre: '${employee_name}')`;
            }
            
            return res.status(400).json({ 
                error: 'no_active_session', 
                message: debugMsg,
                debug: {
                    received_id: employee_id,
                    received_name: employee_name,
                    last_record: debugCheck[0] || null
                }
            });
        }

        const now = new Date();
        await req.db.query(
            'UPDATE attendance SET clock_out = ? WHERE id = ?',
            [now, existing[0].id]
        );
        
        const [updatedRow] = await req.db.query('SELECT * FROM attendance WHERE id = ?', [existing[0].id]);
        res.json(updatedRow[0]);
    } catch (err) {
        res.status(500).json({ error: 'db_error', message: err.message });
    }
});

// Duplicate debug endpoint removed

// Cash register
router.get('/cash/status', async (req, res) => {
  try {
    const store = (req.query.store || 'principal');
    const accountId = req.headers['x-account-id'] || req.query.account_id || 'default';

    if (OFFLINE_MODE) {
        const cashState = getOfflineData('cash_state', accountId);
        const state = cashState.find(s => s.store === store);
        if (!state) {
             const newState = { store, is_open: 0, opened_at: null, closed_at: null, opening_amount: 0, closing_amount: 0, opened_by: null, closed_by: null };
             return res.json(newState);
        }
        res.set('Cache-Control','no-store');
        return res.json(state);
    }

    let targetDb = req.db;
    const explicitAccount = req.query.account_id;
    if (explicitAccount && explicitAccount !== req.accountId) {
      try { targetDb = await getTenantConnection(explicitAccount); } catch (_) {}
    }
    const [rows] = await targetDb.query('SELECT * FROM cash_register_state WHERE store = ?', [store]);
    if (rows.length === 0) {
      const cash = { store, is_open: 0, opened_at: null, closed_at: null, opening_amount: 0, closing_amount: 0, opened_by: null, closed_by: null };
      await targetDb.query(
        'INSERT INTO cash_register_state (store,is_open,opened_at,closed_at,opening_amount,closing_amount,opened_by,closed_by) VALUES (?,?,?,?,?,?,?,?)',
        [store, cash.is_open, cash.opened_at, cash.closed_at, cash.opening_amount, cash.closing_amount, cash.opened_by, cash.closed_by]
      );
      res.set('Cache-Control','no-store');
      return res.json(cash);
    }
    res.set('Cache-Control','no-store');
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: 'db_error', message: String(err && err.message || err) });
  }
});

// Ensure cash-related tables exist for legacy tenants (auto-migration)
async function ensureCashTables(db) {
  try {
    await db.query(`
      CREATE TABLE IF NOT EXISTS cash_sessions (
        id INT AUTO_INCREMENT PRIMARY KEY,
        store VARCHAR(64) NOT NULL,
        opened_at DATETIME NOT NULL,
        opened_by VARCHAR(64),
        opening_amount DECIMAL(10,2) NOT NULL DEFAULT 0,
        closed_at DATETIME NULL,
        closed_by VARCHAR(64),
        closing_amount DECIMAL(10,2) NOT NULL DEFAULT 0,
        cash_sales DECIMAL(10,2) NOT NULL DEFAULT 0,
        other_income DECIMAL(10,2) NOT NULL DEFAULT 0,
        expenses DECIMAL(10,2) NOT NULL DEFAULT 0,
        expected_cash DECIMAL(10,2) NOT NULL DEFAULT 0,
        counted_cash DECIMAL(10,2) NOT NULL DEFAULT 0,
        difference DECIMAL(10,2) NOT NULL DEFAULT 0,
        INDEX idx_store_opened (store, opened_at),
        INDEX idx_store_closed (store, closed_at)
      ) ENGINE=InnoDB;
    `);
  } catch (_) {}
}

async function ensureInventoryMovementsTable(db) {
  try {
    await db.query(`
      CREATE TABLE IF NOT EXISTS inventory_movements (
        id INT AUTO_INCREMENT PRIMARY KEY,
        date DATETIME NOT NULL,
        product_code VARCHAR(64) NOT NULL,
        product_name VARCHAR(255) NOT NULL,
        type VARCHAR(20) NOT NULL,
        quantity DECIMAL(12,3) NOT NULL,
        user_id VARCHAR(64),
        user_name VARCHAR(255),
        notes TEXT,
        current_stock DECIMAL(12,3),
        store VARCHAR(64),
        INDEX idx_store_date (store, date),
        INDEX idx_product_date (product_code, date)
      ) ENGINE=InnoDB;
    `);
  } catch (_) {}
}

async function ensureInvoicesTable(db) {
  try {
    await db.query(`
      CREATE TABLE IF NOT EXISTS invoices (
        id INT AUTO_INCREMENT PRIMARY KEY,
        invoice_number VARCHAR(50) NOT NULL,
        sale_id INT,
        customer_id INT,
        total DECIMAL(10,2),
        date DATETIME DEFAULT CURRENT_TIMESTAMP,
        status VARCHAR(20) DEFAULT 'issued',
        UNIQUE KEY uniq_invoice (invoice_number),
        INDEX idx_sale (sale_id)
      ) ENGINE=InnoDB;
    `);
  } catch (_) {}
}

async function ensureSalePaymentsTable(db) {
  try {
    try {
      await db.query(`
        CREATE TABLE IF NOT EXISTS sale_payments (
          id INT AUTO_INCREMENT PRIMARY KEY,
          sale_id INT NOT NULL,
          amount DECIMAL(10,2) NOT NULL,
          method VARCHAR(32) NOT NULL,
          user VARCHAR(64),
          store VARCHAR(64) NOT NULL DEFAULT 'principal',
          date DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          INDEX idx_sale (sale_id),
          FOREIGN KEY (sale_id) REFERENCES sales(id) ON DELETE CASCADE
        ) ENGINE=InnoDB;
      `);
    } catch (_) {
      await db.query(`
        CREATE TABLE IF NOT EXISTS sale_payments (
          id INT AUTO_INCREMENT PRIMARY KEY,
          sale_id INT NOT NULL,
          amount DECIMAL(10,2) NOT NULL,
          method VARCHAR(32) NOT NULL,
          user VARCHAR(64),
          store VARCHAR(64) NOT NULL DEFAULT 'principal',
          date DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          INDEX idx_sale (sale_id)
        ) ENGINE=InnoDB;
      `);
    }
  } catch (_) {}
}

async function updateOpenCashSession(db, store, cashDelta = 0, otherDelta = 0, expenseDelta = 0) {
  await ensureCashTables(db);
  const [rows] = await db.query('SELECT id, opening_amount, cash_sales, other_income, expenses FROM cash_sessions WHERE store = ? AND closed_at IS NULL ORDER BY id DESC LIMIT 1', [store]);
  if (!rows.length) return;
  const r = rows[0];
  const cashSales = (Number(r.cash_sales || 0) + Number(cashDelta));
  const otherIncome = (Number(r.other_income || 0) + Number(otherDelta));
  const expenses = (Number(r.expenses || 0) + Number(expenseDelta));
  const expectedCash = (Number(r.opening_amount || 0) + cashSales + otherIncome - expenses);
  await db.query('UPDATE cash_sessions SET cash_sales=?, other_income=?, expenses=?, expected_cash=? WHERE id=?', [cashSales, otherIncome, expenses, expectedCash, r.id]);
}

router.post('/cash/open', async (req, res) => {
  try {
    const { opening_amount = 0, user = 'sistema', store = 'principal', account_id } = req.body || {};
    
    if (OFFLINE_MODE) {
        const targetAccount = account_id || req.headers['x-account-id'] || 'default';
        let cashState = getOfflineData('cash_state', targetAccount);
        let state = cashState.find(s => s.store === store);
        const now = new Date().toISOString();
        
        if (state && state.is_open) {
             return res.status(400).json({ error: 'already_open', message: 'La caja ya está abierta (Offline).' });
        }
        
        if (!state) {
            state = { 
                store, is_open: 1, opened_at: now, opening_amount: Number(opening_amount) || 0, opened_by: user 
            };
            cashState.push(state);
        } else {
            state.is_open = 1;
            state.opened_at = now;
            state.opening_amount = Number(opening_amount) || 0;
            state.opened_by = user;
            state.closed_at = null;
            state.closing_amount = 0;
            state.closed_by = null;
        }
        
        saveOfflineData('cash_state', targetAccount, cashState);
        try {
          const sessions = getOfflineData('cash_sessions', targetAccount);
          sessions.unshift({
            id: Date.now(),
            store,
            opened_at: now,
            opened_by: user,
            opening_amount: Number(opening_amount) || 0,
            closed_at: null,
            closed_by: null,
            closing_amount: 0,
            cash_sales: 0,
            other_income: 0,
            expenses: 0,
            expected_cash: 0,
            counted_cash: 0,
            difference: 0
          });
          saveOfflineData('cash_sessions', targetAccount, sessions);
        } catch (_) {}
        return res.json({ ok: true, cash: state });
    }

    let targetDb = req.db;
    if (account_id && account_id !== req.accountId) {
      try { targetDb = await getTenantConnection(account_id); } catch (_) {}
    }
    await ensureCashTables(targetDb);
    const [rows] = await targetDb.query('SELECT * FROM cash_register_state WHERE store = ?', [store]);
    const now = new Date();
    if (rows.length && rows[0].is_open) {
      try {
        await ensureCashTables(targetDb);
        const [openSess] = await targetDb.query(
          'SELECT id FROM cash_sessions WHERE store = ? AND closed_at IS NULL ORDER BY id DESC LIMIT 1',
          [store]
        );
        if (!openSess.length) {
          const openedAt = rows[0].opened_at || now;
          const openedBy = rows[0].opened_by || user;
          const openingAmount = Number(rows[0].opening_amount || 0);
          await targetDb.query(
            'INSERT INTO cash_sessions (store, opened_at, opened_by, opening_amount) VALUES (?, ?, ?, ?)',
            [store, openedAt, openedBy, openingAmount]
          );
        }
      } catch (_) {}
      return res.json({ ok: true, cash: { is_open: true, opening_amount: Number(rows[0].opening_amount || 0) } });
    }
    if (rows.length === 0) {
      await targetDb.query(
        'INSERT INTO cash_register_state (store,is_open,opened_at,opening_amount,opened_by) VALUES (?,?,?,?,?)',
        [store, 1, now, Number(opening_amount) || 0, user]
      );
    } else {
      await targetDb.query(
        'UPDATE cash_register_state SET is_open=1, opened_at=?, opening_amount=?, opened_by=?, closed_at=NULL, closing_amount=0, closed_by=NULL WHERE store=?',
        [now, Number(opening_amount) || 0, user, store]
      );
    }
    try {
      await targetDb.query(
        'INSERT INTO cash_sessions (store, opened_at, opened_by, opening_amount) VALUES (?,?,?,?)',
        [store, now, user, Number(opening_amount) || 0]
      );
    } catch (_) {}
    const [rows2] = await targetDb.query('SELECT * FROM cash_register_state WHERE store = ?', [store]);
    res.json({ ok: true, cash: rows2[0] });
  } catch (err) {
    res.status(500).json({ error: 'db_error', message: String(err && err.message || err) });
  }
});

router.post('/cash/close', async (req, res) => {
  try {
    const { closing_amount = 0, user = 'sistema', store = 'principal', account_id } = req.body || {};
    
    if (OFFLINE_MODE) {
        const targetAccount = account_id || req.headers['x-account-id'] || 'default';
        const cashState = getOfflineData('cash_state', targetAccount);
        const state = cashState.find(s => s.store === store);
        
        if (!state || !state.is_open) {
             return res.status(400).json({ error: 'not_open', message: 'La caja no está abierta (Offline).' });
        }
        
        state.is_open = 0;
        state.closed_at = new Date().toISOString();
        state.closing_amount = 0;
        state.closed_by = user;
        state.opened_at = null;
        state.opening_amount = 0;
        state.opened_by = null;
        
        saveOfflineData('cash_state', targetAccount, cashState);
        try {
          const sessions = getOfflineData('cash_sessions', targetAccount);
          const session = sessions.find(s => s.store === store && !s.closed_at);
          if (session) {
            const openedAt = new Date(session.opened_at);
            const cashMovs = getOfflineData('cash_movements', targetAccount).filter(m => m.store === store && new Date(m.date) >= openedAt);
            const expensesList = getOfflineData('expenses', targetAccount).filter(e => e.store === store && new Date(e.date) >= openedAt);
            const cashSales = cashMovs.filter(m => m.type === 'income' && m.description && (m.description.startsWith('Factura #') || m.description.startsWith('Venta'))).reduce((sum,m)=>sum+(Number(m.amount)||0),0);
            const otherIncome = cashMovs.filter(m => m.type === 'income' && !(m.description && (m.description.startsWith('Factura #') || m.description.startsWith('Venta')))).reduce((sum,m)=>sum+(Number(m.amount)||0),0);
            const expensesTotal = expensesList.reduce((sum,e)=>sum+(Number(e.amount)||0),0);
            const expectedCash = (Number(session.opening_amount)||0) + cashSales + otherIncome - expensesTotal;
            const countedCash = Number(closing_amount)||0;
            const difference = countedCash - expectedCash;
            session.closed_at = new Date().toISOString();
            session.closed_by = user;
            session.closing_amount = countedCash;
            session.cash_sales = cashSales;
            session.other_income = otherIncome;
            session.expenses = expensesTotal;
            session.expected_cash = expectedCash;
            session.counted_cash = countedCash;
            session.difference = difference;
            saveOfflineData('cash_sessions', targetAccount, sessions);
          }
        } catch (_) {}
        return res.json({ ok: true, cash: state });
    }

    let targetDb = req.db;
    if (account_id && account_id !== req.accountId) {
      try { targetDb = await getTenantConnection(account_id); } catch (_) {}
    }
    await ensureCashTables(targetDb);
    const [rows] = await targetDb.query('SELECT * FROM cash_register_state WHERE store = ?', [store]);
    if (!rows.length || !rows[0].is_open) {
      return res.status(400).json({ error: 'not_open', message: 'La caja no está abierta.' });
    }
    const now = new Date();
    await targetDb.query(
      'UPDATE cash_register_state SET is_open=0, closed_at=?, closed_by=?, opened_at=NULL, opening_amount=0, opened_by=NULL, closing_amount=0 WHERE store=?',
      [now, user, store]
    );
    try {
      const [openRows] = await targetDb.query('SELECT id, opened_at, opening_amount FROM cash_sessions WHERE store = ? AND closed_at IS NULL ORDER BY opened_at DESC LIMIT 1', [store]);
      if (openRows.length) {
        const sessId = openRows[0].id;
        const openedAt = openRows[0].opened_at || new Date(0);
        const searchOpenedAt = new Date(openedAt.getTime() - 2000);
        let cashSales = 0, otherIncome = 0, expenses = 0;
        try {
          const [expenseRows] = await targetDb.query('SELECT COALESCE(SUM(amount),0) as total FROM expenses WHERE store = ? AND date >= ?', [store, searchOpenedAt]);
          if (expenseRows && expenseRows.length) expenses = Number(expenseRows[0].total) || 0;
        } catch (_) {}
        try {
          const [movements] = await targetDb.query('SELECT amount, description FROM cash_movements WHERE store = ? AND type = ? AND date >= ?', [store, 'income', searchOpenedAt]);
          movements.forEach(m => {
            const amount = Number(m.amount) || 0;
            if (m.description && (m.description.startsWith('Factura #') || m.description.startsWith('Venta'))) cashSales += amount;
            else otherIncome += amount;
          });
        } catch (_) {}
        const openingAmount = Number(openRows[0].opening_amount) || 0;
        const expectedCash = openingAmount + cashSales + otherIncome - expenses;
        const countedCash = Number(closing_amount) || 0;
        const difference = countedCash - expectedCash;
        await targetDb.query(
          `UPDATE cash_sessions 
           SET closed_at=?, closed_by=?, closing_amount=?, cash_sales=?, other_income=?, expenses=?, expected_cash=?, counted_cash=?, difference=? 
           WHERE id=?`,
          [now, user, countedCash, cashSales, otherIncome, expenses, expectedCash, countedCash, difference, sessId]
        );
      }
    } catch (_) {}
    const [rows2] = await targetDb.query('SELECT * FROM cash_register_state WHERE store = ?', [store]);
    res.json({ ok: true, cash: rows2[0] });
  } catch (err) {
    res.status(500).json({ error: 'db_error', message: String(err && err.message || err) });
  }
});

// Cash summary (for cross-device sync)
router.get('/cash/summary', async (req, res) => {
  try {
    const store = (req.query.store || 'principal');
    const accountId = req.headers['x-account-id'] || req.query.account_id || 'default';

    if (OFFLINE_MODE) {
        const cashState = getOfflineData('cash_state', accountId);
        const state = cashState.find(s => s.store === store);
        
        if (!state) {
            return res.json({ isOpen: false, initialCash: 0, cashSales: 0, otherIncome: 0, expenses: 0, expectedCash: 0 });
        }

        if (!state.is_open) {
            return res.json({ isOpen: false, initialCash: 0, cashSales: 0, otherIncome: 0, expenses: 0, expectedCash: 0 });
        }
        
        const initialCash = Number(state.opening_amount) || 0;
        const openedAt = new Date(state.opened_at);
        
        // Calculate sales
        const sales = getOfflineData('sales', accountId);
        const cashSales = sales
            .filter(s => s.store === store && s.payment_method === 'cash' && new Date(s.date) >= openedAt)
            .reduce((sum, s) => sum + (Number(s.total) || 0), 0);
            
        // Calculate movements/income
        const movements = getOfflineData('cash_movements', accountId);
        const otherIncome = movements
            .filter(m => m.store === store && m.type === 'income' && new Date(m.date) >= openedAt)
            .reduce((sum, m) => sum + (Number(m.amount) || 0), 0);

        // Calculate expenses
        const expensesData = getOfflineData('expenses', accountId);
        const expenses = expensesData
            .filter(e => e.store === store && new Date(e.date) >= openedAt)
            .reduce((sum, e) => sum + (Number(e.amount) || 0), 0);
            
        const expectedCash = initialCash + cashSales + otherIncome - expenses;

        return res.json({ 
            isOpen: !!state.is_open, 
            initialCash, 
            cashSales, 
            otherIncome, 
            expenses, 
            expectedCash
        });
    }

    const explicitAccount = req.query.account_id;
    let targetDb = req.db;
    if (explicitAccount && explicitAccount !== req.accountId) {
      try { targetDb = await getTenantConnection(explicitAccount); } catch (_) {}
    }

    const [rows] = await targetDb.query('SELECT * FROM cash_register_state WHERE store = ? LIMIT 1', [store]);
    if (!rows.length) {
      return res.json({ isOpen: false, initialCash: 0, cashSales: 0, otherIncome: 0, expenses: 0, expectedCash: 0 });
    }

    // Cash summary (for cross-device sync)
    // MODIFIED: Now calculates cash sales from cash_movements table to support mixed payments
    // and ensure single source of truth consistent with frontend registerCashMovement
    const state = rows[0];
    if (!state.is_open) {
      return res.json({ isOpen: false, initialCash: 0, cashSales: 0, otherIncome: 0, expenses: 0, expectedCash: 0, transfersTotal: 0 });
    }
    const openedAt = state.opened_at || new Date(0);
    const initialCash = Number(state.opening_amount) || 0;
    
    let cashSales = 0;
    let otherIncome = 0;
    let expenses = 0;

    const searchOpenedAt = new Date(openedAt.getTime() - 2000); // 2 seconds buffer

    // 1. Calculate Expenses
    try {
        const [expenseRows] = await targetDb.query(
            'SELECT COALESCE(SUM(amount),0) as total FROM expenses WHERE store = ? AND date >= ?',
            [store, searchOpenedAt]
        );
        if (expenseRows && expenseRows.length) {
            expenses = Number(expenseRows[0].total) || 0;
        }
    } catch (e) {}

    // 2. Calculate Income (Sales vs Others) from cash_movements
    try {
        // Fetch all income movements since opening
        const [movements] = await targetDb.query(
            'SELECT amount, description FROM cash_movements WHERE store = ? AND type = ? AND date >= ?',
            [store, 'income', searchOpenedAt]
        );
        
        movements.forEach(m => {
            const amount = Number(m.amount) || 0;
            // Distinguish sales from other income based on description pattern
            if (m.description && (m.description.startsWith('Factura #') || m.description.startsWith('Venta'))) {
                cashSales += amount;
            } else {
                otherIncome += amount;
            }
        });

    } catch (e) {}

    const expectedCash = initialCash + cashSales + otherIncome - expenses;

    const transferMethods = ['transfer','transferencia','nequi','daviplata'];
    let transfersTotal = 0;
    let salesOnlyFallback = false;

    // Sales that don't have breakdown rows yet (legacy data)
    try {
      const [sNoPay] = await targetDb.query(
        `SELECT COALESCE(SUM(s.total),0) AS tot
         FROM sales s
         LEFT JOIN sale_payments sp ON sp.sale_id = s.id
         WHERE s.store = ? AND s.date >= ? AND s.payment_method IN (?) AND sp.sale_id IS NULL`,
        [store, searchOpenedAt, transferMethods]
      );
      transfersTotal += Number((sNoPay[0] && sNoPay[0].tot) || 0) || 0;
    } catch (_) {
      // Fallback when sale_payments table doesn't exist
      salesOnlyFallback = true;
      try {
        const [s1] = await targetDb.query(
          'SELECT COALESCE(SUM(total),0) AS tot FROM sales WHERE store = ? AND date >= ? AND payment_method IN (?)',
          [store, searchOpenedAt, transferMethods]
        );
        transfersTotal += Number((s1[0] && s1[0].tot) || 0) || 0;
      } catch (_) {}
    }

    // Prefer payment breakdown rows (avoids double counting when sales.payment_method is also set)
    if (!salesOnlyFallback) {
      try {
        const [s3] = await targetDb.query(
          'SELECT COALESCE(SUM(amount),0) AS tot FROM sale_payments WHERE store = ? AND date >= ? AND method IN (?)',
          [store, searchOpenedAt, transferMethods]
        );
        transfersTotal += Number((s3[0] && s3[0].tot) || 0) || 0;
      } catch (_) {}
    }

    try {
      const [s2] = await targetDb.query(
        'SELECT COALESCE(SUM(amount),0) AS tot FROM order_payments WHERE store = ? AND date >= ? AND method IN (?)',
        [store, searchOpenedAt, transferMethods]
      );
      transfersTotal += Number((s2[0] && s2[0].tot) || 0) || 0;
    } catch (_) {}

    res.set('Cache-Control','no-store');
    res.json({ isOpen: !!state.is_open, initialCash, cashSales, otherIncome, expenses, expectedCash, transfersTotal });
  } catch (err) {
    res.status(500).json({ error: 'db_error', message: String(err && err.message || err) });
  }
});

// Dashboard Metrics Endpoint
router.get('/dashboard/metrics', async (req, res) => {
    try {
        const store = req.query.store || 'principal';
        
        // Helper to get date ranges
        const getRanges = () => {
            const now = new Date();
            
            // Today - Allow client override for timezone correctness
            let todayStart, todayEnd;
            if (req.query.start && req.query.end) {
                todayStart = new Date(req.query.start);
                todayEnd = new Date(req.query.end);
            } else {
                todayStart = new Date(now); todayStart.setHours(0,0,0,0);
                todayEnd = new Date(now); todayEnd.setHours(23,59,59,999);
            }
            
            // This Week (starting Monday)
            const weekStart = new Date(now);
            const day = weekStart.getDay() || 7; // Sunday is 7
            if (day !== 1) weekStart.setHours(-24 * (day - 1));
            else weekStart.setHours(0,0,0,0);
            weekStart.setHours(0,0,0,0);
            
            const weekEnd = new Date(weekStart);
            weekEnd.setDate(weekStart.getDate() + 6);
            weekEnd.setHours(23,59,59,999);
            
            // This Month
            const monthStart = new Date(now.getFullYear(), now.getMonth(), 1, 0,0,0,0);
            const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23,59,59,999);
            
            // Comparison Dates
            const yesterdayStart = new Date(todayStart); yesterdayStart.setDate(yesterdayStart.getDate() - 1);
            const yesterdayEnd = new Date(todayEnd); yesterdayEnd.setDate(yesterdayEnd.getDate() - 1);
            
            const dayBeforeStart = new Date(todayStart); dayBeforeStart.setDate(dayBeforeStart.getDate() - 2);
            const dayBeforeEnd = new Date(todayEnd); dayBeforeEnd.setDate(dayBeforeEnd.getDate() - 2);

            // Last 7 days for projection
            const last7Start = new Date(todayStart); last7Start.setDate(last7Start.getDate() - 7);
            const last7End = new Date(todayEnd); last7End.setDate(last7End.getDate() - 1); // Up to yesterday

            return { todayStart, todayEnd, weekStart, weekEnd, monthStart, monthEnd, yesterdayStart, yesterdayEnd, dayBeforeStart, dayBeforeEnd, last7Start, last7End };
        };

        const { todayStart, todayEnd, weekStart, weekEnd, monthStart, monthEnd, yesterdayStart, yesterdayEnd, dayBeforeStart, dayBeforeEnd, last7Start, last7End } = getRanges();

        if (OFFLINE_MODE || !req.db) {
            const accountId = req.headers['x-account-id'] || 'default';
            const sales = getOfflineData('sales', accountId).filter(s => s.store === store);
            const saleItems = getOfflineData('sale_items', accountId);
            const products = getOfflineData('products', accountId);
            const expensesList = getOfflineData('expenses', accountId).filter(e => e.store === store);

            // Helper for offline calc
            const calcStats = (start, end) => {
                const rangeSales = sales.filter(s => {
                    const d = new Date(s.date);
                    return d >= start && d <= end;
                });
                
                const total = rangeSales.reduce((sum, s) => sum + (Number(s.total) || 0), 0);
                let cost = 0;
                
                rangeSales.forEach(s => {
                    const items = saleItems.filter(i => i.sale_id === s.id);
                    items.forEach(i => {
                        cost += (Number(i.cost) || 0) * (Number(i.qty) || 0);
                    });
                });

                const rangeExpenses = expensesList.filter(e => {
                    const d = new Date(e.date);
                    return d >= start && d <= end;
                });
                const expenses = rangeExpenses.reduce((sum, e) => sum + (Number(e.amount) || 0), 0);
                
                return { total, cost, profit: total - cost, expenses, balance: total - expenses };
            };

            const statsToday = calcStats(todayStart, todayEnd);
            const statsWeek = calcStats(weekStart, weekEnd);
            const statsMonth = calcStats(monthStart, monthEnd);
            const statsYesterday = calcStats(yesterdayStart, yesterdayEnd);
            const statsDayBefore = calcStats(dayBeforeStart, dayBeforeEnd);
            const statsLast7 = calcStats(last7Start, last7End);
            const projectedTotal = statsLast7.total / 7; // Simple average
            
            // Category distribution (Today)
            const todaySales = sales.filter(s => new Date(s.date) >= todayStart && new Date(s.date) <= todayEnd);
            const categoryMap = {};
            todaySales.forEach(s => {
                const items = saleItems.filter(i => i.sale_id === s.id);
                items.forEach(i => {
                    const product = products.find(p => p.id === i.product_id);
                    const category = product ? product.category : 'General';
                    categoryMap[category] = (categoryMap[category] || 0) + ((Number(i.price)||0) * (Number(i.qty)||0));
                });
            });
            const salesDistribution = Object.keys(categoryMap).map(cat => ({ category: cat, total: categoryMap[cat] }));

            return res.json({
                today: statsToday,
                week: statsWeek,
                month: statsMonth,
                yesterday: statsYesterday,
                dayBefore: statsDayBefore,
                projected: { total: projectedTotal },
                salesCount: todaySales.length,
                averageTicket: todaySales.length > 0 ? statsToday.total / todaySales.length : 0,
                salesDistribution
            });
        }

        // Online / DB Mode
        // Helper query
        const getStats = async (start, end) => {
            const [salesRows] = await req.db.query(
                'SELECT COALESCE(SUM(total),0) as total FROM sales WHERE store = ? AND date BETWEEN ? AND ?',
                [store, start, end]
            );
            const total = Number(salesRows[0].total) || 0;
            
            const [costRows] = await req.db.query(`
                SELECT COALESCE(SUM(si.cost * si.qty), 0) as total_cost 
                FROM sales s
                JOIN sale_items si ON s.id = si.sale_id
                WHERE s.store = ? AND s.date BETWEEN ? AND ?
            `, [store, start, end]);
            const cost = Number(costRows[0].total_cost) || 0;

            const [expenseRows] = await req.db.query(
                'SELECT COALESCE(SUM(amount),0) as total FROM expenses WHERE store = ? AND date BETWEEN ? AND ?',
                [store, start, end]
            );
            const expenses = Number(expenseRows[0].total) || 0;
            
            return { total, cost, profit: total - cost, expenses, balance: total - expenses };
        };

        const statsToday = await getStats(todayStart, todayEnd);
        const statsWeek = await getStats(weekStart, weekEnd);
        const statsMonth = await getStats(monthStart, monthEnd);
        const statsYesterday = await getStats(yesterdayStart, yesterdayEnd);
        const statsDayBefore = await getStats(dayBeforeStart, dayBeforeEnd);
        
        // Calculate projection based on last 7 days average
        const statsLast7 = await getStats(last7Start, last7End);
        const projectedTotal = statsLast7.total / 7;

        // Extra stats for Today
        const [countRows] = await req.db.query(
            'SELECT COUNT(*) as count FROM sales WHERE store = ? AND date BETWEEN ? AND ?',
            [store, todayStart, todayEnd]
        );
        const salesCount = Number(countRows[0].count) || 0;
        const averageTicket = salesCount > 0 ? statsToday.total / salesCount : 0;
        
        // Distribution (Today)
        const [distRows] = await req.db.query(`
            SELECT p.category, SUM(si.price * si.qty) as total
            FROM sales s
            JOIN sale_items si ON s.id = si.sale_id
            JOIN products p ON si.product_id = p.id
            WHERE s.store = ? AND s.date BETWEEN ? AND ?
            GROUP BY p.category
        `, [store, todayStart, todayEnd]);
        
        res.json({
            today: statsToday,
            week: statsWeek,
            month: statsMonth,
            yesterday: statsYesterday,
            dayBefore: statsDayBefore,
            projected: { total: projectedTotal },
            salesCount,
            averageTicket,
            salesDistribution: distRows
        });
        
    } catch (err) {
        console.error("Dashboard metrics error:", err);
        res.status(500).json({ error: 'db_error', message: err.message });
    }
});

// Cash movements placeholder (UI expects an endpoint)
// Cash movements implementation
router.get('/cash/movements', async (req, res) => {
  try {
    const store = (req.query.store || 'principal');
    const explicitAccount = req.query.account_id;

    if (OFFLINE_MODE) {
        const accountId = req.headers['x-account-id'] || 'default';
        let movements = [];
        
        // Income
        const cashMovements = getOfflineData('cash_movements', accountId);
        movements = movements.concat(cashMovements.filter(m => m.store === store).map(m => ({
            ...m,
            income: m.type === 'income' ? m.amount : 0,
            expense: m.type === 'expense' ? m.amount : 0,
            user: m.user || 'Sistema'
        })));
        
        // Expenses
        const expenses = getOfflineData('expenses', accountId);
        movements = movements.concat(expenses.filter(e => e.store === store).map(e => ({
            id: e.id || Date.now(),
            type: 'expense',
            amount: e.amount,
            description: e.description,
            user: 'Sistema',
            date: e.date,
            store: e.store,
            income: 0,
            expense: e.amount
        })));
        
        // Opening/Closing sessions (as informational movements)
        try {
          const sessions = getOfflineData('cash_sessions', accountId).filter(s => s.store === store);
          sessions.forEach(s => {
            movements.push({
              id: s.id,
              type: 'opening',
              amount: s.opening_amount,
              description: 'Apertura de caja',
              user: s.opened_by || 'Sistema',
              date: s.opened_at,
              store: s.store,
              income: s.opening_amount,
              expense: 0
            });
            if (s.closed_at) {
              movements.push({
                id: s.id,
                type: 'closing',
                amount: s.closing_amount,
                description: 'Cierre de caja',
                user: s.closed_by || 'Sistema',
                date: s.closed_at,
                store: s.store,
                income: 0,
                expense: 0
              });
            }
          });
        } catch (_) {}
        movements.sort((a,b) => new Date(b.date) - new Date(a.date));
        return res.json(movements.slice(0, 50));
    }

    let targetDb = req.db;
    if (explicitAccount && explicitAccount !== req.accountId) {
      try { targetDb = await getTenantConnection(explicitAccount); } catch (_) {}
    }
    
    // Combine cash_movements and expenses for display
    let movements = [];
    
    // Fetch incomes/others
    try {
        const [rows] = await targetDb.query(`
            SELECT cm.*, u.username as user_name 
            FROM cash_movements cm 
            LEFT JOIN users u ON cm.user_id = u.id 
            WHERE cm.store = ? 
            ORDER BY cm.date DESC LIMIT 50
        `, [store]);
        movements = movements.concat(rows.map(r => ({
            ...r,
            income: r.type === 'income' ? r.amount : 0,
            expense: r.type === 'expense' ? r.amount : 0,
            user: r.user_name || 'Sistema'
        })));
    } catch(e) {}
    
    // Fetch expenses
    try {
        const [rows] = await targetDb.query('SELECT * FROM expenses WHERE store = ? ORDER BY date DESC LIMIT 50', [store]);
        movements = movements.concat(rows.map(r => ({
            id: r.id,
            type: 'expense',
            amount: r.amount,
            description: r.description,
            user: 'Sistema', 
            date: r.date,
            store: r.store,
            income: 0,
            expense: r.amount
        })));
    } catch(e) {}
    
    // Include sessions as movements
    try {
        const [sess] = await targetDb.query('SELECT id, opened_at, opened_by, opening_amount, closed_at, closed_by, closing_amount, store FROM cash_sessions WHERE store = ? ORDER BY opened_at DESC LIMIT 50', [store]);
        sess.forEach(s => {
          movements.push({
            id: s.id,
            type: 'opening',
            amount: Number(s.opening_amount) || 0,
            description: 'Apertura de caja',
            user: s.opened_by || 'Sistema',
            date: s.opened_at,
            store: s.store,
            income: Number(s.opening_amount) || 0,
            expense: 0
          });
          if (s.closed_at) {
            movements.push({
              id: s.id,
              type: 'closing',
              amount: Number(s.closing_amount) || 0,
              description: 'Cierre de caja',
              user: s.closed_by || 'Sistema',
              date: s.closed_at,
              store: s.store,
              income: 0,
              expense: 0
            });
          }
        });
    } catch (_) {}
    // Sort combined
    movements.sort((a,b) => new Date(b.date) - new Date(a.date));
    res.set('Cache-Control','no-store');
    res.json(movements.slice(0, 50));
  } catch (err) {
    res.status(500).json({ error: 'db_error', message: String(err && err.message || err) });
  }
});

router.get('/inventory/movements', async (req, res) => {
  try {
    const store = (req.query.store || 'all');
    const start = req.query.start ? String(req.query.start) : '';
    const end = req.query.end ? String(req.query.end) : '';
    const limit = Math.max(1, Math.min(Number(req.query.limit || 500) || 500, 2000));
    const explicitAccount = req.query.account_id;

    if (OFFLINE_MODE) {
      const accountId = req.headers['x-account-id'] || 'default';
      let list = getOfflineData('inventory_movements', accountId) || [];
      if (store && store !== 'all') list = list.filter(m => (m.store || '') === store);
      if (start) list = list.filter(m => String(m.date || '') >= `${start}`);
      if (end) list = list.filter(m => String(m.date || '') <= `${end}T23:59:59`);
      list.sort((a, b) => new Date(b.date) - new Date(a.date));
      res.set('Cache-Control', 'no-store');
      return res.json(list.slice(0, limit));
    }

    let targetDb = req.db;
    if (explicitAccount && explicitAccount !== req.accountId) {
      try { targetDb = await getTenantConnection(explicitAccount); } catch (_) {}
    }
    await ensureInventoryMovementsTable(targetDb);

    const where = [];
    const params = [];
    if (store && store !== 'all') {
      where.push('store = ?');
      params.push(store);
    }
    if (start) {
      where.push('date >= ?');
      params.push(`${start} 00:00:00`);
    }
    if (end) {
      where.push('date <= ?');
      params.push(`${end} 23:59:59`);
    }

    const sql = `
      SELECT id, date, product_code, product_name, type, quantity, user_id, user_name, notes, current_stock, store
      FROM inventory_movements
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY date DESC
      LIMIT ${limit}
    `;
    const [rows] = await targetDb.query(sql, params);
    res.set('Cache-Control', 'no-store');
    res.json(rows.map(r => ({
      id: String(r.id),
      date: r.date ? new Date(r.date).toISOString() : new Date().toISOString(),
      productCode: r.product_code,
      productName: r.product_name,
      type: r.type,
      quantity: Number(r.quantity || 0),
      userId: r.user_id,
      userName: r.user_name,
      notes: r.notes || '',
      currentStock: r.current_stock !== null && r.current_stock !== undefined ? Number(r.current_stock) : null,
      store: r.store || null
    })));
  } catch (err) {
    res.status(500).json({ error: 'db_error', message: String(err && err.message || err) });
  }
});

router.post('/inventory/movements', async (req, res) => {
  try {
    const body = req.body || {};
    const explicitAccount = body.account_id || req.query.account_id;
    const date = body.date ? new Date(body.date) : new Date();
    const productCode = String(body.productCode || body.product_code || '').trim();
    const productName = String(body.productName || body.product_name || '').trim();
    const type = String(body.type || '').trim();
    const quantity = Number(body.quantity || 0);
    const userId = body.userId !== undefined ? String(body.userId) : (body.user_id !== undefined ? String(body.user_id) : null);
    const userName = body.userName !== undefined ? String(body.userName) : (body.user_name !== undefined ? String(body.user_name) : null);
    const notes = body.notes !== undefined ? String(body.notes) : '';
    const currentStock = body.currentStock !== undefined && body.currentStock !== null ? Number(body.currentStock) : null;
    const store = body.store !== undefined ? String(body.store) : null;

    if (!productCode || !productName || !type) {
      return res.status(400).json({ error: 'bad_request', message: 'Faltan campos requeridos' });
    }

    if (OFFLINE_MODE) {
      const accountId = explicitAccount || req.headers['x-account-id'] || 'default';
      const list = getOfflineData('inventory_movements', accountId) || [];
      const id = Date.now();
      list.unshift({
        id,
        date: date.toISOString(),
        productCode,
        productName,
        type,
        quantity,
        userId,
        userName,
        notes,
        currentStock,
        store
      });
      saveOfflineData('inventory_movements', accountId, list);
      res.set('Cache-Control', 'no-store');
      return res.json({ ok: true, id });
    }

    let targetDb = req.db;
    if (explicitAccount && explicitAccount !== req.accountId) {
      try { targetDb = await getTenantConnection(explicitAccount); } catch (_) {}
    }
    await ensureInventoryMovementsTable(targetDb);

    const [result] = await targetDb.query(
      'INSERT INTO inventory_movements (date, product_code, product_name, type, quantity, user_id, user_name, notes, current_stock, store) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [date, productCode, productName, type, quantity, userId, userName, notes, currentStock, store]
    );
    res.set('Cache-Control', 'no-store');
    res.json({ ok: true, id: result.insertId });
  } catch (err) {
    res.status(500).json({ error: 'db_error', message: String(err && err.message || err) });
  }
});

router.post('/cash/movement', async (req, res) => {
    try {
        const { type, amount, description, user, store = 'principal', account_id } = req.body || {};
        
        if (OFFLINE_MODE) {
            const targetAccount = account_id || req.headers['x-account-id'] || 'default';
            if (type === 'expense') {
                const expenses = getOfflineData('expenses', targetAccount);
                expenses.push({
                    id: Date.now(),
                    description: description || 'Gasto de caja',
                    amount: Number(amount),
                    category: 'Caja',
                    store,
                    date: new Date().toISOString()
                });
                saveOfflineData('expenses', targetAccount, expenses);
            } else {
                const movements = getOfflineData('cash_movements', targetAccount);
                movements.push({
                    id: Date.now(),
                    type,
                    amount: Number(amount),
                    description,
                    user,
                    store,
                    date: new Date().toISOString()
                });
                saveOfflineData('cash_movements', targetAccount, movements);
            }
            return res.json({ ok: true });
        }

        let targetDb = req.db;
        if (account_id && account_id !== req.accountId) {
            try { targetDb = await getTenantConnection(account_id); } catch (_) {}
        }

        if (type === 'expense') {
            await targetDb.query(
                'INSERT INTO expenses (description, amount, category, store, date) VALUES (?, ?, ?, ?, ?)',
                [description || 'Gasto de caja', amount, 'Caja', store, new Date()]
            );
            try { await updateOpenCashSession(targetDb, store, 0, 0, Number(amount) || 0); } catch (_) {}
        } else {
            let userId = null;
            if (user) {
                try {
                    const [uRows] = await targetDb.query('SELECT id FROM users WHERE username = ?', [user]);
                    if (uRows.length) userId = uRows[0].id;
                } catch (_) {}
            }
            
            await targetDb.query(
                'INSERT INTO cash_movements (type, amount, description, user_id, store, date) VALUES (?, ?, ?, ?, ?, ?)',
                [type, amount, description, userId, store, new Date()]
            );
            try {
              const desc = String(description || '');
              const isSale = desc.startsWith('Factura #') || desc.startsWith('Venta');
              if (isSale) {
                await updateOpenCashSession(targetDb, store, Number(amount) || 0, 0, 0);
              } else {
                await updateOpenCashSession(targetDb, store, 0, Number(amount) || 0, 0);
              }
            } catch (_) {}
        }
        res.json({ ok: true });
    } catch (err) {
        res.status(500).json({ error: 'db_error', message: String(err && err.message || err) });
    }
});

// ===== Pedidos (Encargos) =====
async function ensureOrdersTables(db) {
  await db.query(`
    CREATE TABLE IF NOT EXISTS orders (
      id INT AUTO_INCREMENT PRIMARY KEY,
      folio VARCHAR(64) UNIQUE,
      customer_name VARCHAR(255),
      customer_phone VARCHAR(50),
      description VARCHAR(255),
      total DECIMAL(10,2) NOT NULL DEFAULT 0,
      status VARCHAR(20) NOT NULL DEFAULT 'encargado',
      store VARCHAR(64) NOT NULL DEFAULT 'principal',
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      purchased_at DATETIME NULL,
      received_at DATETIME NULL,
      delivered_at DATETIME NULL,
      created_by VARCHAR(64),
      updated_by VARCHAR(64)
    ) ENGINE=InnoDB;
  `);
  await db.query(`
    CREATE TABLE IF NOT EXISTS order_payments (
      id INT AUTO_INCREMENT PRIMARY KEY,
      order_id INT NOT NULL,
      amount DECIMAL(10,2) NOT NULL,
      method VARCHAR(32) NOT NULL,
      user VARCHAR(64),
      store VARCHAR(64) NOT NULL DEFAULT 'principal',
      date DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_order (order_id),
      FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
    ) ENGINE=InnoDB;
  `);
  await db.query(`
    CREATE TABLE IF NOT EXISTS order_photos (
      id INT AUTO_INCREMENT PRIMARY KEY,
      order_id INT NOT NULL,
      data MEDIUMTEXT NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_order (order_id),
      FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
    ) ENGINE=InnoDB;
  `);
}

function makeOrderFolio(id) {
  const d = new Date();
  const ymd = `${d.getFullYear()}${String(d.getMonth()+1).padStart(2,'0')}${String(d.getDate()).padStart(2,'0')}`;
  return `PED-${ymd}-${String(id).padStart(4,'0')}`;
}

router.post('/orders', authorize(['cashier','admin','super_admin','local']), async (req, res) => {
  try {
    const db = req.db;
    await ensureOrdersTables(db);
    const store = (req.body.store || (req.user && req.user.store) || 'principal');
    const user = (req.user && req.user.username) || 'sistema';
    const customer_name = String(req.body.customer_name || '').trim();
    const customer_phone = String(req.body.customer_phone || '').trim();
    const description = String(req.body.description || '').trim();
    const total = Number(req.body.total || 0);
    const initial_abono = Number(req.body.abono || 0);
    const abono_method = String(req.body.abono_method || 'cash');

    if (!customer_phone) return res.status(400).json({ error: 'missing_phone', message: 'Teléfono del cliente requerido' });
    if (!description) return res.status(400).json({ error: 'missing_description', message: 'Descripción del pedido requerida' });
    if (!(total > 0)) return res.status(400).json({ error: 'invalid_total', message: 'Total debe ser mayor a 0' });

    const [result] = await db.query(
      'INSERT INTO orders (customer_name, customer_phone, description, total, status, store, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [customer_name || null, customer_phone, description, total, 'encargado', store, new Date(), user]
    );
    const id = result.insertId;
    const folio = makeOrderFolio(id);
    await db.query('UPDATE orders SET folio=? WHERE id=?', [folio, id]);

    if (initial_abono && initial_abono > 0) {
      await db.query(
        'INSERT INTO order_payments (order_id, amount, method, user, store, date) VALUES (?, ?, ?, ?, ?, ?)',
        [id, initial_abono, abono_method, user, store, new Date()]
      );
      // Registrar en caja como ingreso
      try {
        let userId = null;
        const [uRows] = await db.query('SELECT id FROM users WHERE username = ?', [user]);
        if (uRows.length) userId = uRows[0].id;
        await db.query(
          'INSERT INTO cash_movements (type, amount, description, user_id, store, date) VALUES (?, ?, ?, ?, ?, ?)',
          ['income', initial_abono, `Abono Pedido #${folio}`, userId, store, new Date()]
        );
      } catch (_) {}
      try {
        const mth = String(abono_method).toLowerCase();
        if (mth === 'cash' || mth === 'efectivo') {
          await updateOpenCashSession(db, store, 0, Number(initial_abono) || 0, 0);
        }
      } catch (_) {}
    }

    res.json({ id, folio, status: 'encargado', customer_name, customer_phone, description, total, store, created_at: new Date() });
  } catch (err) {
    res.status(500).json({ error: 'db_error', message: String(err && err.message || err) });
  }
});

router.get('/orders', authorize(['cashier','admin','super_admin','local']), async (req, res) => {
  try {
    const db = req.db;
    await ensureOrdersTables(db);
    const store = (req.query.store || 'principal');
    const status = req.query.status;
    const start = req.query.start ? new Date(req.query.start) : null;
    const end = req.query.end ? new Date(req.query.end) : null;
    let sql = 'SELECT * FROM orders WHERE store = ?';
    const params = [store];
    if (status) { sql += ' AND status = ?'; params.push(status); }
    if (start) { sql += ' AND created_at >= ?'; params.push(start); }
    if (end) { sql += ' AND created_at <= ?'; params.push(end); }
    sql += ' ORDER BY id DESC LIMIT 100';
    const [rows] = await db.query(sql, params);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: 'db_error', message: String(err && err.message || err) });
  }
});

router.get('/orders/:id', authorize(['cashier','admin','super_admin','local']), async (req, res) => {
  try {
    const db = req.db;
    await ensureOrdersTables(db);
    const id = Number(req.params.id);
    const [[order]] = await db.query('SELECT * FROM orders WHERE id = ?', [id]);
    if (!order) return res.status(404).json({ error: 'not_found' });
    const [payments] = await db.query('SELECT * FROM order_payments WHERE order_id = ? ORDER BY date ASC', [id]);
    const [photos] = await db.query('SELECT data FROM order_photos WHERE order_id = ? ORDER BY id ASC', [id]);
    res.json({ order, payments, photos: photos.map(r => r.data) });
  } catch (err) {
    res.status(500).json({ error: 'db_error', message: String(err && err.message || err) });
  }
});

router.put('/orders/:id/state', authorize(['cashier','admin','super_admin','local']), async (req, res) => {
  try {
    const db = req.db;
    await ensureOrdersTables(db);
    const id = Number(req.params.id);
    const rawNext = String(req.body.status || '');
    let next = rawNext.trim().toLowerCase().replace(/\s+/g, '_');
    if (next === 'en-local') next = 'en_local';
    if (next === 'enlocal') next = 'en_local';
    if (next === 'en_local_') next = 'en_local';
    if (next === 'no-disponible') next = 'no_disponible';
    if (next === 'nodisponible') next = 'no_disponible';
    if (next === 'canselado') next = 'cancelado';
    if (next === 'cancelled') next = 'cancelado';
    const user = (req.user && req.user.username) || 'sistema';
    const valid = ['encargado','comprado','en_local','no_disponible','cancelado','entregado'];
    if (!valid.includes(next)) return res.status(400).json({ error: 'invalid_status' });
    const [[order]] = await db.query('SELECT * FROM orders WHERE id=?', [id]);
    if (!order) return res.status(404).json({ error: 'not_found' });
    const now = new Date();
    let dateField = null;
    if (next === 'comprado') dateField = 'purchased_at';
    if (next === 'en_local') dateField = 'received_at';
    if (next === 'entregado') dateField = 'delivered_at';
    if (next === 'entregado') {
      const [[sumRow]] = await db.query('SELECT COALESCE(SUM(amount),0) AS paid FROM order_payments WHERE order_id=?', [id]);
      const paid = Number(sumRow.paid || 0);
      if (paid < Number(order.total || 0)) {
        return res.status(400).json({ error: 'pending_balance', message: 'Saldo pendiente antes de entregar' });
      }
    }
    if (dateField) {
      await db.query(`UPDATE orders SET status=?, ${dateField}=?, updated_by=? WHERE id=?`, [next, now, user, id]);
    } else {
      await db.query(`UPDATE orders SET status=?, updated_by=? WHERE id=?`, [next, user, id]);
    }
    const [[updated]] = await db.query('SELECT * FROM orders WHERE id=?', [id]);
    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: 'db_error', message: String(err && err.message || err) });
  }
});

router.post('/orders/:id/payments', authorize(['cashier','admin','super_admin','local']), async (req, res) => {
  try {
    const db = req.db;
    await ensureOrdersTables(db);
    const id = Number(req.params.id);
    const amount = Number(req.body.amount || 0);
    const method = String(req.body.method || 'cash');
    const store = (req.body.store || 'principal');
    const user = (req.user && req.user.username) || 'sistema';
    if (!(amount > 0)) return res.status(400).json({ error: 'invalid_amount' });
    const [[order]] = await db.query('SELECT * FROM orders WHERE id=?', [id]);
    if (!order) return res.status(404).json({ error: 'not_found' });
    await db.query(
      'INSERT INTO order_payments (order_id, amount, method, user, store, date) VALUES (?, ?, ?, ?, ?, ?)',
      [id, amount, method, user, store, new Date()]
    );
    try {
      let userId = null;
      const [uRows] = await db.query('SELECT id FROM users WHERE username = ?', [user]);
      if (uRows.length) userId = uRows[0].id;
      await db.query(
        'INSERT INTO cash_movements (type, amount, description, user_id, store, date) VALUES (?, ?, ?, ?, ?, ?)',
        ['income', amount, `Abono Pedido #${order.folio}`, userId, store, new Date()]
      );
    } catch (_) {}
    try {
      const mth = String(method).toLowerCase();
      if (mth === 'cash' || mth === 'efectivo') {
        await updateOpenCashSession(db, store, 0, Number(amount) || 0, 0);
      }
    } catch (_) {}
    const [[sumRow]] = await db.query('SELECT COALESCE(SUM(amount),0) AS paid FROM order_payments WHERE order_id=?', [id]);
    const paid = Number(sumRow.paid || 0);
    const saldo = Number(order.total || 0) - paid;
    res.json({ ok: true, paid, saldo });
  } catch (err) {
    res.status(500).json({ error: 'db_error', message: String(err && err.message || err) });
  }
});

router.post('/orders/:id/photos', authorize(['cashier','admin','super_admin','local']), async (req, res) => {
  try {
    const db = req.db;
    await ensureOrdersTables(db);
    const id = Number(req.params.id);
    const images = Array.isArray(req.body.images) ? req.body.images : [];
    if (!images.length) return res.status(400).json({ error: 'no_images' });
    const [[order]] = await db.query('SELECT id FROM orders WHERE id=?', [id]);
    if (!order) return res.status(404).json({ error: 'not_found' });
    for (const data of images.slice(0,3)) {
      await db.query('INSERT INTO order_photos (order_id, data, created_at) VALUES (?, ?, ?)', [id, String(data), new Date()]);
    }
    res.json({ ok: true, count: Math.min(3, images.length) });
  } catch (err) {
    res.status(500).json({ error: 'db_error', message: String(err && err.message || err) });
  }
});

async function ensureSettingsTable(db) {
  await db.query(`
    CREATE TABLE IF NOT EXISTS settings (
      store VARCHAR(64) NOT NULL,
      data MEDIUMTEXT NOT NULL,
      PRIMARY KEY (store)
    ) ENGINE=InnoDB;
  `);
  try {
    const [cols] = await db.query("SHOW COLUMNS FROM settings LIKE 'data'");
    if (cols && cols.length) {
      const t = String(cols[0].Type || '').toLowerCase();
      if (!t.includes('mediumtext') && !t.includes('longtext')) {
        await db.query('ALTER TABLE settings MODIFY data MEDIUMTEXT NOT NULL');
      }
    }
  } catch (_) {}
}

async function ensureNotesTable(db) {
  await db.query(`
    CREATE TABLE IF NOT EXISTS notes (
      id INT AUTO_INCREMENT PRIMARY KEY,
      store VARCHAR(64) NOT NULL,
      sender VARCHAR(64) NOT NULL,
      sender_role VARCHAR(16) NOT NULL,
      message TEXT NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      is_read TINYINT(1) NOT NULL DEFAULT 0,
      INDEX idx_store_created (store, created_at)
    ) ENGINE=InnoDB;
  `);
  try {
    const [cols] = await db.query("SHOW COLUMNS FROM notes LIKE 'sender_role'");
    if (!cols || !cols.length) {
      await db.query("ALTER TABLE notes ADD COLUMN sender_role VARCHAR(16) NOT NULL DEFAULT 'admin' AFTER sender");
    }
  } catch (_) {}
}

async function ensureDevolucionesTable(db) {
  await db.query(`
    CREATE TABLE IF NOT EXISTS devoluciones (
      id VARCHAR(64) PRIMARY KEY,
      date DATETIME NOT NULL,
      original_sale_id VARCHAR(64),
      original_invoice_number VARCHAR(64),
      items JSON,
      total DECIMAL(15,2) DEFAULT 0,
      reason TEXT,
      refund_method VARCHAR(32),
      cashier VARCHAR(100),
      INDEX idx_dev_sale (original_sale_id),
      INDEX idx_dev_invoice (original_invoice_number)
    ) ENGINE=InnoDB
  `);
}

async function ensureProductsRecipeSchema(db) {
  try {
    const [cols] = await db.query('SHOW COLUMNS FROM products');
    const byName = new Map((cols || []).map(c => [String(c.Field || ''), c]));

    const stockCol = byName.get('stock');
    if (stockCol) {
      const t = String(stockCol.Type || '').toLowerCase();
      if (!t.includes('decimal')) {
        await db.query("ALTER TABLE products MODIFY stock DECIMAL(12,3) NOT NULL DEFAULT 0");
      }
    }

    if (!byName.has('stock_unit')) {
      await db.query("ALTER TABLE products ADD COLUMN stock_unit VARCHAR(8) NOT NULL DEFAULT 'unit' AFTER stock");
    }
    if (!byName.has('is_component')) {
      await db.query("ALTER TABLE products ADD COLUMN is_component TINYINT(1) NOT NULL DEFAULT 0 AFTER stock_unit");
    }
    if (!byName.has('recipe_json')) {
      await db.query("ALTER TABLE products ADD COLUMN recipe_json MEDIUMTEXT NULL AFTER is_component");
    }
    if (!byName.has('variable_price')) {
      await db.query("ALTER TABLE products ADD COLUMN variable_price TINYINT(1) NOT NULL DEFAULT 0 AFTER recipe_json");
    }
    if (!byName.has('no_stock_discount')) {
      await db.query("ALTER TABLE products ADD COLUMN no_stock_discount TINYINT(1) NOT NULL DEFAULT 0 AFTER variable_price");
    }
    if (!byName.has('ingredient_group_id')) {
      await db.query("ALTER TABLE products ADD COLUMN ingredient_group_id VARCHAR(64) NULL DEFAULT NULL AFTER no_stock_discount");
    }
    if (!byName.has('heladeria_structure_json')) {
      await db.query("ALTER TABLE products ADD COLUMN heladeria_structure_json MEDIUMTEXT NULL AFTER ingredient_group_id");
    }
  } catch (_) {}
}

async function ensureIngredientGroupsTable(db) {
  try {
    await db.query(`
      CREATE TABLE IF NOT EXISTS ingredient_groups (
        id VARCHAR(64) NOT NULL,
        name VARCHAR(128) NOT NULL,
        color VARCHAR(16) NOT NULL DEFAULT '#4fc3f7',
        store VARCHAR(64) NOT NULL DEFAULT 'all',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);
  } catch (_) {}
}

async function ensureSaleItemsQtyDecimal(db) {
  try {
    const [cols] = await db.query("SHOW COLUMNS FROM sale_items LIKE 'qty'");
    if (cols && cols.length) {
      const t = String(cols[0].Type || '').toLowerCase();
      if (!t.includes('decimal')) {
        await db.query('ALTER TABLE sale_items MODIFY qty DECIMAL(12,3) NOT NULL');
      }
    }
  } catch (_) {}
}

// Claves de configuración GLOBAL — las controla solo el admin y aplican a TODA la cuenta
const GLOBAL_SETTINGS_KEYS = [
    'recipesEnabled', 'heladeriaEnabled', 'priceNegotiationEnabled',
    'ivaEnabled', 'ivaPercentage',
    'currency', 'exchangeRate',
    'alertsEnabled', 'alertThreshold',
    'storeName', 'primaryColor', 'darkMode'
];

// Settings
router.get('/settings', async (req, res) => {
  try {
    const store = (req.query.store || 'principal');
    await ensureSettingsTable(req.db);

    // 1. Cargar 'principal' primero — config maestra de la cuenta (admin)
    const [pMasterRows] = await req.db.query('SELECT data FROM settings WHERE store = ?', ['principal']);
    let principalSettings = {};
    if (pMasterRows.length) {
        try { principalSettings = JSON.parse(pMasterRows[0].data || '{}'); } catch (_) {}
    }

    // 2. Fetch settings for the requested store (para compatibilidad)
    const [rows] = await req.db.query('SELECT data FROM settings WHERE store = ?', [store]);
    
    // Define defaults
    const defaults = {
        imeiEnabled: false,
        ivaEnabled: false,
        ivaPercentage: 19,
        alertsEnabled: true,
        alertThreshold: 5,
        currency: 'COP',
        exchangeRate: 4000,
        priceNegotiationEnabled: true,
        recipesEnabled: false,
        primaryColor: '#369703',
        darkMode: false,
        storeName: 'TecnologyMaps'
    };

    // 3. Base: defaults → principal (config global del admin)
    let settings = { ...defaults, ...principalSettings };

    // 4. Aplicar settings de la sucursal específica SOLO para claves NO globales
    if (rows.length) {
        try {
            const storeData = JSON.parse(rows[0].data || '{}');
            for (const [key, value] of Object.entries(storeData)) {
                if (!GLOBAL_SETTINGS_KEYS.includes(key)) {
                    settings[key] = value;
                }
            }
        } catch (_) {}
    }

    res.json(settings);
  } catch (err) {
    res.status(500).json({ error: 'db_error', message: String(err && err.message || err) });
  }
});

router.post('/settings', authorize(['admin','super_admin','local','cashier']), async (req, res) => {
  try {
    const store = (req.body.store || 'principal');
    const userRole = (req.user && req.user.role) || 'cashier';
    await ensureSettingsTable(req.db);
    const incomingSettings = req.body.settings || req.body || {};

    // 1. Verificar si hay claves globales en el cambio
    const hasGlobalChanges = GLOBAL_SETTINGS_KEYS.some(k => k in incomingSettings);

    // Solo admin/super_admin pueden cambiar configuración global
    if (hasGlobalChanges && !['admin', 'super_admin', 'local'].includes(userRole)) {
        return res.status(403).json({ error: 'forbidden', message: 'Solo el administrador puede cambiar la configuración global' });
    }

    // 2. Si hay cambios globales, siempre guardarlos en 'principal' (config maestra)
    if (hasGlobalChanges) {
        const [pRows] = await req.db.query('SELECT data FROM settings WHERE store = ?', ['principal']);
        let pSettings = {};
        if (pRows.length) {
            try { pSettings = JSON.parse(pRows[0].data || '{}'); } catch (_) {}
        }
        // Actualizar solo las claves globales que vienen en el request
        for (const key of GLOBAL_SETTINGS_KEYS) {
            if (key in incomingSettings) {
                pSettings[key] = incomingSettings[key];
            }
        }
        if (pSettings.monthlyCertificate && incomingSettings.monthlyCertificate) {
            pSettings.monthlyCertificate = { ...pSettings.monthlyCertificate, ...incomingSettings.monthlyCertificate };
        }
        await req.db.query(
            'INSERT INTO settings (store, data) VALUES (?, ?) ON DUPLICATE KEY UPDATE data = VALUES(data)',
            ['principal', JSON.stringify(pSettings)]
        );
    }

    // 3. Guardar settings NO globales en la sucursal correspondiente
    const nonGlobalIncoming = {};
    for (const [key, value] of Object.entries(incomingSettings)) {
        if (!GLOBAL_SETTINGS_KEYS.includes(key)) {
            nonGlobalIncoming[key] = value;
        }
    }

    if (Object.keys(nonGlobalIncoming).length > 0) {
        let existingSettings = {};
        try {
            const [rows] = await req.db.query('SELECT data FROM settings WHERE store = ?', [store]);
            if (rows && rows.length) existingSettings = JSON.parse(rows[0].data || '{}') || {};
        } catch (_) {}

        const mergedSettings = { ...existingSettings, ...nonGlobalIncoming };
        if (existingSettings.monthlyCertificate && nonGlobalIncoming.monthlyCertificate) {
            mergedSettings.monthlyCertificate = { ...existingSettings.monthlyCertificate, ...nonGlobalIncoming.monthlyCertificate };
        }

        const data = JSON.stringify(mergedSettings);
        if (Buffer.byteLength(data, 'utf8') > 900000) {
            return res.status(413).json({ error: 'payload_too_large', message: 'Configuración demasiado grande para guardar' });
        }
        await req.db.query(
            'INSERT INTO settings (store, data) VALUES (?, ?) ON DUPLICATE KEY UPDATE data = VALUES(data)',
            [store, data]
        );
    }

    res.json({ ok: true });
  } catch (err) {
    console.error('Settings save error:', err);
    const msg = String(err && err.message || err);
    if (msg.toLowerCase().includes('data too long')) {
      return res.status(413).json({ error: 'payload_too_large', message: 'Configuración demasiado grande para guardar' });
    }
    res.status(500).json({ error: 'db_error', message: msg });
  }
});

// Notes
router.get('/notes', async (req, res) => {
  try {
    const store = (req.query.store || 'principal');
    await ensureNotesTable(req.db);
    const since = req.query.since ? new Date(String(req.query.since)) : null;
    let sql = 'SELECT * FROM notes WHERE store = ?';
    const params = [store];
    if (since && !isNaN(since.getTime())) {
      sql += ' AND created_at > ?';
      params.push(since);
    }
    sql += ' ORDER BY created_at ASC LIMIT 500';
    const [rows] = await req.db.query(sql, params);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: 'db_error', message: String(err && err.message || err) });
  }
});

router.post('/notes', async (req, res) => {
  try {
    const { store = 'principal', sender = 'sistema', sender_role = 'admin', message } = req.body || {};
    await ensureNotesTable(req.db);
    const msg = (message || '').trim();
    if (!msg) {
      return res.status(400).json({ error: 'invalid_message', message: 'message es requerido' });
    }
    const [result] = await req.db.query(
      'INSERT INTO notes (store, sender, sender_role, message) VALUES (?,?,?,?)',
      [store, sender, sender_role, msg]
    );
    const [rows] = await req.db.query('SELECT * FROM notes WHERE id = ?', [result.insertId]);
    res.status(201).json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: 'db_error', message: String(err && err.message || err) });
  }
});

router.put('/notes/:id/read', async (req, res) => {
  try {
    const id = Number(req.params.id);
    await ensureNotesTable(req.db);
    if (!id) return res.status(400).json({ error: 'invalid_id', message: 'ID inválido' });
    const [rows] = await req.db.query('SELECT id FROM notes WHERE id = ?', [id]);
    if (!rows.length) return res.status(404).json({ error: 'not_found', message: 'Nota no encontrada' });
    await req.db.query('UPDATE notes SET is_read = 1 WHERE id = ?', [id]);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: 'db_error', message: String(err && err.message || err) });
  }
});

router.delete('/notes/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    await ensureNotesTable(req.db);
    if (!id) return res.status(400).json({ error: 'invalid_id', message: 'ID inválido' });
    await req.db.query('DELETE FROM notes WHERE id = ?', [id]);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: 'db_error', message: String(err && err.message || err) });
  }
});

router.get('/suppliers-payments', async (req, res) => {
  try {
    const [rows] = await req.db.query('SELECT id, supplier_name, amount, date, status FROM supplier_payments ORDER BY date DESC, id DESC LIMIT 500');
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: 'db_error', message: String(err && err.message || err) });
  }
});

router.post('/suppliers-payments', async (req, res) => {
  try {
    const body = req.body || {};
    const name = (body.supplierName || body.supplier_name || '').trim();
    const amount = Number(body.totalAmount || body.amount || 0);
    const date = body.dueDate || body.date || new Date();
    const status = body.status || 'pending';
    if (!name || !amount || amount <= 0) {
      return res.status(400).json({ error: 'invalid_supplier_payment', message: 'Datos inválidos' });
    }
    const [result] = await req.db.query(
      'INSERT INTO supplier_payments (supplier_name, amount, date, status) VALUES (?,?,?,?)',
      [name, amount, date, status]
    );
    const [rows] = await req.db.query('SELECT id, supplier_name, amount, date, status FROM supplier_payments WHERE id = ?', [result.insertId]);
    res.status(201).json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: 'db_error', message: String(err && err.message || err) });
  }
});

router.post('/suppliers-payments/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!id) return res.status(400).json({ error: 'invalid_id', message: 'ID inválido' });
    const body = req.body || {};
    const fields = [];
    const params = [];
    if (body.status) {
      fields.push('status = ?');
      params.push(body.status);
    }
    if (body.totalAmount || body.amount) {
      fields.push('amount = ?');
      params.push(Number(body.totalAmount || body.amount || 0));
    }
    if (body.date || body.dueDate) {
      fields.push('date = ?');
      params.push(body.date || body.dueDate);
    }
    if (!fields.length) {
      return res.status(400).json({ error: 'no_fields', message: 'Sin cambios' });
    }
    params.push(id);
    await req.db.query(`UPDATE supplier_payments SET ${fields.join(', ')} WHERE id = ?`, params);
    const [rows] = await req.db.query('SELECT id, supplier_name, amount, date, status FROM supplier_payments WHERE id = ?', [id]);
    if (!rows.length) return res.status(404).json({ error: 'not_found', message: 'Pago de proveedor no encontrado' });
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: 'db_error', message: String(err && err.message || err) });
  }
});

router.delete('/suppliers-payments/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!id) return res.status(400).json({ error: 'invalid_id', message: 'ID inválido' });
    await req.db.query('DELETE FROM supplier_payments WHERE id = ?', [id]);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: 'db_error', message: String(err && err.message || err) });
  }
});

router.get('/payment-reminders', async (req, res) => {
  try {
    const [rows] = await req.db.query('SELECT id, title, amount, due_date, is_paid FROM payment_reminders ORDER BY due_date ASC, id DESC LIMIT 500');
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: 'db_error', message: String(err && err.message || err) });
  }
});

router.post('/payment-reminders', async (req, res) => {
  try {
    const body = req.body || {};
    const title = (body.title || '').trim();
    const amount = Number(body.amount || 0);
    const dueDate = body.dueDate || body.due_date || null;
    const isPaid = body.status === 'paid' || body.is_paid ? 1 : 0;
    if (!title || !dueDate || !amount || amount <= 0) {
      return res.status(400).json({ error: 'invalid_reminder', message: 'Datos inválidos' });
    }
    const [result] = await req.db.query(
      'INSERT INTO payment_reminders (title, amount, due_date, is_paid) VALUES (?,?,?,?)',
      [title, amount, dueDate, isPaid]
    );
    const [rows] = await req.db.query('SELECT id, title, amount, due_date, is_paid FROM payment_reminders WHERE id = ?', [result.insertId]);
    res.status(201).json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: 'db_error', message: String(err && err.message || err) });
  }
});

router.post('/payment-reminders/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!id) return res.status(400).json({ error: 'invalid_id', message: 'ID inválido' });
    const body = req.body || {};
    const fields = [];
    const params = [];
    if (body.title) {
      fields.push('title = ?');
      params.push(String(body.title).trim());
    }
    if (body.amount !== undefined) {
      fields.push('amount = ?');
      params.push(Number(body.amount || 0));
    }
    if (body.dueDate || body.due_date) {
      fields.push('due_date = ?');
      params.push(body.dueDate || body.due_date);
    }
    if (body.status || body.is_paid !== undefined) {
      const isPaid = body.status === 'paid' || body.is_paid ? 1 : 0;
      fields.push('is_paid = ?');
      params.push(isPaid);
    }
    if (!fields.length) {
      return res.status(400).json({ error: 'no_fields', message: 'Sin cambios' });
    }
    params.push(id);
    await req.db.query(`UPDATE payment_reminders SET ${fields.join(', ')} WHERE id = ?`, params);
    const [rows] = await req.db.query('SELECT id, title, amount, due_date, is_paid FROM payment_reminders WHERE id = ?', [id]);
    if (!rows.length) return res.status(404).json({ error: 'not_found', message: 'Recordatorio no encontrado' });
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: 'db_error', message: String(err && err.message || err) });
  }
});

router.delete('/payment-reminders/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!id) return res.status(400).json({ error: 'invalid_id', message: 'ID inválido' });
    await req.db.query('DELETE FROM payment_reminders WHERE id = ?', [id]);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: 'db_error', message: String(err && err.message || err) });
  }
});

// Sales (Restaurado)
// Helper para datos offline
function getOfflineData(type, accountId = 'default') {
  try {
      const p = path.join(__dirname, 'data', `${type}_${accountId}.json`);
      if (fs.existsSync(p)) {
          return JSON.parse(fs.readFileSync(p, 'utf8'));
      }
      // Fallback a archivo genérico si no existe específico
      const generic = path.join(__dirname, 'data', `${type}.json`);
      if (fs.existsSync(generic)) {
          return JSON.parse(fs.readFileSync(generic, 'utf8'));
      }
  } catch (e) {}
  return [];
}

function saveOfflineData(type, accountId, data) {
  try {
      const dir = path.join(__dirname, 'data');
      if (!fs.existsSync(dir)) fs.mkdirSync(dir);
      const p = path.join(dir, `${type}_${accountId}.json`);
      fs.writeFileSync(p, JSON.stringify(data, null, 2));
  } catch (e) {
      console.error('Error saving offline data:', e);
  }
}

router.get('/sales', authorize(['cashier', 'admin', 'super_admin']), async (req, res) => {
  try {
    const { start, end, store } = req.query;
    
    if (OFFLINE_MODE) {
        const accountId = req.headers['x-account-id'] || 'default';
        let sales = getOfflineData('sales', accountId);
        
        if (store && store !== 'all') {
            sales = sales.filter(s => s.store === store);
        }

        if (start && end) {
            const startDate = new Date(start);
            const endDate = new Date(end);
            sales = sales.filter(s => {
                const d = new Date(s.date);
                return d >= startDate && d <= endDate;
            });
        }
        
        // Ordenar descendente
        sales.sort((a, b) => new Date(b.date) - new Date(a.date));
        
        // Simular items
        const allItems = getOfflineData('sale_items', accountId);
        const products = getOfflineData('products', accountId);
        const allPayments = getOfflineData('sale_payments', accountId);
        const paymentsBySale = {};
        try {
          (allPayments || []).forEach(p => {
            if (!p || p.sale_id === undefined || p.sale_id === null) return;
            (paymentsBySale[p.sale_id] ||= []).push({
              method: p.method,
              amount: Number(p.amount) || 0,
              user: p.user || null,
              store: p.store || null,
              date: p.date || null
            });
          });
        } catch (_) {}
        
        const combined = sales.map(s => {
            const items = allItems.filter(it => it.sale_id == s.id).map(it => {
                const p = products.find(prod => prod.id == it.product_id);
                return {
                    ...it,
                    product_name: p ? p.name : 'Item Offline'
                };
            });
            return { ...s, items, payments: paymentsBySale[s.id] || [] };
        });
        
        return res.json(combined);
    }

    let query = `
      SELECT
        s.*,
        inv.invoice_number,
        COALESCE(u.name, s.cashier_user) AS cashier_name
      FROM sales s
      LEFT JOIN invoices inv ON inv.sale_id = s.id
      LEFT JOIN users u ON u.username = s.cashier_user
      WHERE 1=1
    `;
    const params = [];

    if (store && store !== 'all') {
        query += ' AND s.store = ?';
        params.push(store);
    }

    if (start && end) {
        query += ' AND s.date >= ? AND s.date <= ?';
        params.push(start, end);
    }
    
    query += ' ORDER BY s.date DESC LIMIT 1000';

    const [sales] = await req.db.query(query, params);
    const ids = sales.map(s => s.id);
    let itemsBySale = {};
    if (ids.length) {
       const [items] = await req.db.query(`
         SELECT si.*, p.name as product_name 
         FROM sale_items si 
         LEFT JOIN products p ON si.product_id = p.id 
         WHERE si.sale_id IN (?)
       `, [ids]);
      for (const it of items) {
        (itemsBySale[it.sale_id] ||= []).push(it);
      }
    }
    let paymentsBySale = {};
    if (ids.length) {
      try {
        await ensureSalePaymentsTable(req.db);
        const [payments] = await req.db.query(
          'SELECT sale_id, amount, method, user, store, date FROM sale_payments WHERE sale_id IN (?) ORDER BY id ASC',
          [ids]
        );
        for (const p of payments) {
          (paymentsBySale[p.sale_id] ||= []).push({
            method: p.method,
            amount: Number(p.amount) || 0,
            user: p.user || null,
            store: p.store || null,
            date: p.date || null
          });
        }
      } catch (_) {
        paymentsBySale = {};
      }
    }
    const combined = sales.map(s => ({ ...s, items: itemsBySale[s.id] || [], payments: paymentsBySale[s.id] || [] }));
    res.json(combined);
  } catch (err) {
    res.status(500).json({ error: 'db_error', message: String(err && err.message || err) });
  }
});

// Helper para datos offline (Ya definido arriba)

// Customers Endpoints
router.get('/customers', authorize(['cashier', 'admin', 'super_admin']), async (req, res) => {
  try {
    const { search } = req.query;
    const params = [];
    let query = `
      SELECT 
        c.id, c.name, c.email, c.phone, c.address,
        COALESCE(COUNT(DISTINCT i.sale_id), 0) AS purchases,
        COALESCE(SUM(s.total), 0) AS totalSpent
      FROM customers c
      LEFT JOIN invoices i ON i.customer_id = c.id
      LEFT JOIN sales s ON s.id = i.sale_id
    `;
    if (search) {
      query += ' WHERE c.name LIKE ? OR c.phone LIKE ? OR c.email LIKE ?';
      const term = `%${search}%`;
      params.push(term, term, term);
    }
    query += ' GROUP BY c.id ORDER BY c.name ASC LIMIT 100';
    
    if (OFFLINE_MODE) {
        const accountId = req.headers['x-account-id'] || 'default';
        let customers = getOfflineData('customers', accountId);
        if (search) {
            const term = search.toLowerCase();
            customers = customers.filter(c => 
                (c.name && c.name.toLowerCase().includes(term)) ||
                (c.phone && c.phone.includes(term)) ||
                (c.email && c.email.toLowerCase().includes(term))
            );
        }
        return res.json(customers.slice(0, 100));
    }

    const [rows] = await req.db.query(query, params);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: 'db_error', message: err.message });
  }
});

router.post('/customers', authorize(['cashier', 'admin', 'super_admin']), async (req, res) => {
  try {
    const { name, email, phone, address } = req.body;
    if (!name) return res.status(400).json({ error: 'missing_name', message: 'Nombre es requerido' });

    if (OFFLINE_MODE) {
        const accountId = req.headers['x-account-id'] || 'default';
        const customers = getOfflineData('customers', accountId);
        const newCustomer = { 
            id: Date.now(), 
            name, email, phone, address, 
            created_at: new Date().toISOString() 
        };
        customers.push(newCustomer);
        saveOfflineData('customers', accountId, customers);
        return res.status(201).json(newCustomer);
    }

    const emailTrim = (email || '').trim();
    const phoneTrim = (phone || '').trim();
    if (emailTrim) {
      const [eRows] = await req.db.query('SELECT id FROM customers WHERE email = ? LIMIT 1', [emailTrim]);
      if (eRows.length) return res.status(409).json({ error: 'duplicate_email', message: 'El email ya existe' });
    }
    if (phoneTrim) {
      const [pRows] = await req.db.query('SELECT id FROM customers WHERE phone = ? LIMIT 1', [phoneTrim]);
      if (pRows.length) return res.status(409).json({ error: 'duplicate_phone', message: 'El teléfono ya existe' });
    }

    const [result] = await req.db.query(
        'INSERT INTO customers (name, email, phone, address) VALUES (?, ?, ?, ?)',
        [name, emailTrim || null, phoneTrim || null, address]
    );
    const [rows] = await req.db.query('SELECT * FROM customers WHERE id = ?', [result.insertId]);
    res.status(201).json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: 'db_error', message: err.message });
  }
});

router.put('/customers/:id', authorize(['cashier', 'admin', 'super_admin']), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { name, email, phone, address } = req.body;
    
    if (OFFLINE_MODE) {
        const accountId = req.headers['x-account-id'] || 'default';
        const customers = getOfflineData('customers', accountId);
        const idx = customers.findIndex(c => c.id == id);
        if (idx === -1) return res.status(404).json({ error: 'not_found' });
        
        customers[idx] = { ...customers[idx], name, email, phone, address };
        saveOfflineData('customers', accountId, customers);
        return res.json(customers[idx]);
    }

    const emailTrim = (email || '').trim();
    const phoneTrim = (phone || '').trim();
    if (emailTrim) {
      const [eRows] = await req.db.query('SELECT id FROM customers WHERE email = ? AND id <> ? LIMIT 1', [emailTrim, id]);
      if (eRows.length) return res.status(409).json({ error: 'duplicate_email', message: 'El email ya existe' });
    }
    if (phoneTrim) {
      const [pRows] = await req.db.query('SELECT id FROM customers WHERE phone = ? AND id <> ? LIMIT 1', [phoneTrim, id]);
      if (pRows.length) return res.status(409).json({ error: 'duplicate_phone', message: 'El teléfono ya existe' });
    }

    await req.db.query(
        'UPDATE customers SET name=?, email=?, phone=?, address=? WHERE id=?',
        [name, emailTrim || null, phoneTrim || null, address, id]
    );
    const [rows] = await req.db.query('SELECT * FROM customers WHERE id = ?', [id]);
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: 'db_error', message: err.message });
  }
});

router.delete('/customers/:id', authorize(['admin', 'super_admin']), async (req, res) => {
  try {
    const id = Number(req.params.id);
    
    if (OFFLINE_MODE) {
        const accountId = req.headers['x-account-id'] || 'default';
        let customers = getOfflineData('customers', accountId);
        customers = customers.filter(c => c.id != id);
        saveOfflineData('customers', accountId, customers);
        return res.json({ ok: true });
    }

    await req.db.query('DELETE FROM customers WHERE id = ?', [id]);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: 'db_error', message: err.message });
  }
});

router.post('/admin/purge-customers', authorize(['cashier','admin','super_admin']), async (req, res) => {
  try {
    const confirm = String(req.headers['x-purge-confirm'] || '').toLowerCase();
    if (confirm !== 'yes') return res.status(403).json({ error: 'confirm_required', message: 'Confirmación requerida' });
    await req.db.query('DELETE FROM customers');
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: 'db_error', message: String(err && err.message || err) });
  }
});

// Customer Gestiones (CRM ligero)
router.get('/customers/:id/gestiones', authorize(['cashier','admin','super_admin']), async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (OFFLINE_MODE) {
      const accountId = req.headers['x-account-id'] || 'default';
      const gestiones = getOfflineData('customer_gestiones', accountId).filter(g => Number(g.customer_id) === id);
      return res.json(gestiones);
    }
    const [rows] = await req.db.query('SELECT * FROM customer_gestiones WHERE customer_id = ? ORDER BY created_at DESC LIMIT 50', [id]);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: 'db_error', message: err.message });
  }
});

router.post('/customers/:id/gestiones', authorize(['cashier','admin','super_admin']), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { type, note } = req.body || {};
    const created_by = (req.user && req.user.username) || 'sistema';
    if (!note || String(note).trim() === '') {
      return res.status(400).json({ error: 'missing_note', message: 'La nota/gestión es requerida' });
    }
    if (OFFLINE_MODE) {
      const accountId = req.headers['x-account-id'] || 'default';
      const gestiones = getOfflineData('customer_gestiones', accountId);
      const newG = { id: Date.now(), customer_id: id, type: type || 'nota', note, created_by, created_at: new Date().toISOString() };
      gestiones.unshift(newG);
      saveOfflineData('customer_gestiones', accountId, gestiones);
      return res.status(201).json(newG);
    }
    const [result] = await req.db.query(
      'INSERT INTO customer_gestiones (customer_id, type, note, created_by) VALUES (?, ?, ?, ?)',
      [id, type || 'nota', note, created_by]
    );
    const [rows] = await req.db.query('SELECT * FROM customer_gestiones WHERE id = ?', [result.insertId]);
    res.status(201).json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: 'db_error', message: err.message });
  }
});

router.delete('/gestiones/:id', authorize(['admin','super_admin']), async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (OFFLINE_MODE) {
      const accountId = req.headers['x-account-id'] || 'default';
      let gestiones = getOfflineData('customer_gestiones', accountId);
      gestiones = gestiones.filter(g => Number(g.id) !== id);
      saveOfflineData('customer_gestiones', accountId, gestiones);
      return res.json({ ok: true });
    }
    await req.db.query('DELETE FROM customer_gestiones WHERE id = ?', [id]);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: 'db_error', message: err.message });
  }
});

router.get('/expenses', authorize(['cashier', 'admin', 'super_admin']), async (req, res) => {
  try {
    const { start, end } = req.query;

    if (OFFLINE_MODE) {
        const accountId = req.headers['x-account-id'] || 'default';
        let expenses = getOfflineData('expenses', accountId);
        if (start && end) {
          const s = new Date(start);
          const e = new Date(end);
          expenses = expenses.filter(ex => {
            const d = new Date(ex.date);
            return d >= s && d <= e;
          });
        }
        return res.json(expenses);
    }

    let query = 'SELECT * FROM expenses';
    const params = [];
    if (start && end) {
      query += ' WHERE date >= ? AND date <= ?';
      params.push(start, end);
    }
    query += ' ORDER BY date DESC';
    const [rows] = await req.db.query(query, params);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: 'db_error', message: String(err && err.message || err) });
  }
});

router.post('/expenses', authorize(['cashier', 'admin', 'super_admin']), async (req, res) => {
  try {
    const body = req.body || {};
    const description = String(body.description || '').trim();
    const amount = Number(body.amount || 0);
    const category = body.category || 'general';
    const store = body.store || 'principal';
    const date = body.date ? new Date(body.date) : new Date();
    if (!description || !Number.isFinite(amount) || amount <= 0) {
      return res.status(400).json({ error: 'invalid_expense', message: 'Descripción y monto válidos son requeridos' });
    }
    if (OFFLINE_MODE) {
      const accountId = req.headers['x-account-id'] || 'default';
      const expenses = getOfflineData('expenses', accountId);
      const newExpense = {
        id: Date.now(),
        description,
        amount,
        category,
        date: date.toISOString(),
        store
      };
      expenses.unshift(newExpense);
      saveOfflineData('expenses', accountId, expenses);
      return res.status(201).json(newExpense);
    }
    const [result] = await req.db.query(
      'INSERT INTO expenses (description, amount, category, date, store) VALUES (?,?,?,?,?)',
      [description, amount, category, date, store]
    );
    const [rows] = await req.db.query('SELECT * FROM expenses WHERE id = ?', [result.insertId]);
    try { await updateOpenCashSession(req.db, store, 0, 0, Number(rows[0].amount) || 0); } catch (_) {}
    res.status(201).json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: 'db_error', message: String(err && err.message || err) });
  }
});

router.get('/vouchers', authorize(['cashier', 'admin', 'super_admin']), async (req, res) => {
  try {
    if (OFFLINE_MODE) {
      const accountId = req.headers['x-account-id'] || 'default';
      const vouchers = getOfflineData('vouchers', accountId);
      return res.json(vouchers);
    }
    const [rows] = await req.db.query(
      "SELECT id, description, amount, date, store FROM expenses WHERE category = 'voucher' ORDER BY date DESC"
    );
    const mapped = rows.map(r => {
      let desc = r.description || '';
      let employee = '';
      const sepIndex = desc.indexOf('||');
      if (sepIndex >= 0) {
        employee = desc.slice(sepIndex + 2);
        desc = desc.slice(0, sepIndex);
      }
      return { id: r.id, description: desc, employee, amount: Number(r.amount) || 0, date: r.date, store: r.store };
    });
    res.json(mapped);
  } catch (err) {
    res.status(500).json({ error: 'db_error', message: String(err && err.message || err) });
  }
});

router.post('/vouchers', authorize(['cashier', 'admin', 'super_admin']), async (req, res) => {
  try {
    const body = req.body || {};
    const description = String(body.description || '').trim();
    const employee = String(body.employee || '').trim();
    const amount = Number(body.amount || 0);
    const store = body.store || 'principal';
    const date = body.date ? new Date(body.date) : new Date();
    if (!description || !Number.isFinite(amount) || amount <= 0 || !date) {
      return res.status(400).json({ error: 'invalid_voucher', message: 'Descripción, monto y fecha válidos son requeridos' });
    }
    if (OFFLINE_MODE) {
      const accountId = req.headers['x-account-id'] || 'default';
      const vouchers = getOfflineData('vouchers', accountId);
      const newVoucher = {
        id: Date.now(),
        description,
        employee,
        amount,
        date: date.toISOString(),
        store
      };
      vouchers.unshift(newVoucher);
      saveOfflineData('vouchers', accountId, vouchers);
      return res.status(201).json(newVoucher);
    }
    const storedDesc = employee ? `${description}||${employee}` : description;
    const [result] = await req.db.query(
      "INSERT INTO expenses (description, amount, category, date, store) VALUES (?,?,?,?,?)",
      [storedDesc, amount, 'voucher', date, store]
    );
    const [rows] = await req.db.query('SELECT id, description, amount, date, store FROM expenses WHERE id = ?', [result.insertId]);
    const r = rows[0];
    let desc = r.description || '';
    let emp = '';
    const sepIndex = desc.indexOf('||');
    if (sepIndex >= 0) {
      emp = desc.slice(sepIndex + 2);
      desc = desc.slice(0, sepIndex);
    }
    try { await updateOpenCashSession(req.db, store, 0, 0, Number(r.amount) || 0); } catch (_) {}
    res.status(201).json({ id: r.id, description: desc, employee: emp, amount: Number(r.amount) || 0, date: r.date, store: r.store });
  } catch (err) {
    res.status(500).json({ error: 'db_error', message: String(err && err.message || err) });
  }
});

router.post('/sales', authorize(['cashier','admin','super_admin']), async (req, res) => {
  const sale = req.body || {};
  function toNum(val, def = 0) {
    if (val === null || val === undefined) return def;
    let s = val;
    if (typeof s === 'string') s = s.replace(/\s+/g, '').replace(/,/g, '.');
    const n = Number(s);
    return Number.isFinite(n) ? n : def;
  }
  if (!Array.isArray(sale.items)) {
    return res.status(400).json({ error: 'invalid_sale', message: 'items debe ser arreglo.' });
  }
  const cashier_user = sale.cashier_user || 'sistema';
  const store = sale.store || 'principal';
  const payment_method = sale.payment_method || 'cash';
  const total = toNum(sale.total, 0);
  
  if (OFFLINE_MODE) {
      const accountId = req.headers['x-account-id'] || 'default';
      const cashState = getOfflineData('cash_state', accountId);
      const state = cashState.find(s => s.store === store);
      
      if (!state || !state.is_open) {
          return res.status(400).json({ error: 'cash_closed', message: 'La caja debe estar abierta para registrar ventas (Offline).' });
      }

      const products = getOfflineData('products', accountId);
      const sales = getOfflineData('sales', accountId);
      const saleItems = getOfflineData('sale_items', accountId);
      let maxInvoice = 0;
      try {
        for (const s of sales) {
          const invRaw = s.invoice_number || s.invoiceNumber || s.invoice || '';
          const parts = String(invRaw).match(/\d+/g);
          if (!parts) continue;
          const n = Number(parts[parts.length - 1]);
          if (Number.isFinite(n) && n > maxInvoice) maxInvoice = n;
        }
      } catch (_) {}
      const assignedInvoiceNumber = String(maxInvoice + 1);
      
      const saleId = Date.now();
      const now = new Date().toISOString();
      
      // Validar stock y restar
      const componentReq = new Map();
      for (const item of sale.items) {
           const sku = (item.sku || item.code || '').toString().trim();
           const product = products.find(p => p.sku === sku || p.id == item.product_id);
           if (!product) {
               return res.status(400).json({ error: 'product_not_found', message: `Producto no encontrado: ${sku}` });
           }
           const qty = toNum(item.qty, 1);
           if (!Number.isFinite(qty) || qty <= 0) {
               return res.status(400).json({ error: 'invalid_qty', message: `Cantidad inválida para ${sku}` });
           }
           if (product.is_component) {
               return res.status(400).json({ error: 'component_not_sellable', message: `El producto ${sku} está marcado como insumo y no se vende` });
           }
           if (Number(product.stock || 0) + 1e-9 < qty) {
               return res.status(400).json({ error: 'insufficient_stock', message: `Stock insuficiente para ${sku}` });
           }

           let recipe = [];
           try {
             const raw = product.recipe_json !== undefined ? product.recipe_json : (product.recipe !== undefined ? product.recipe : null);
             if (Array.isArray(raw)) recipe = raw;
             else if (typeof raw === 'string' && raw.trim()) recipe = JSON.parse(raw);
           } catch (_) { recipe = []; }
           if (Array.isArray(recipe) && recipe.length) {
             for (const r of recipe) {
               const cSku = String((r && (r.code || r.sku || r.productCode)) || '').trim();
               const cQty = toNum((r && (r.qty || r.quantity)), 0);
               if (!cSku || !(cQty > 0)) continue;
               componentReq.set(cSku, (toNum(componentReq.get(cSku), 0) + (qty * cQty)));
             }
           }

           product.stock = Math.max(0, (product.stock || 0) - qty);
           
           saleItems.push({
               sale_id: saleId,
               product_id: product.id,
               qty,
               price: toNum(item.price, 0),
               cost: toNum(item.cost, 0)
           });
      }

      for (const [cSku, needed] of componentReq.entries()) {
        const comp = products.find(p => p.sku === cSku);
        if (!comp) {
          return res.status(400).json({ error: 'component_not_found', message: `Insumo no encontrado: ${cSku}` });
        }
        const need = toNum(needed, 0);
        if (Number(comp.stock || 0) + 1e-9 < need) {
          return res.status(400).json({ error: 'component_insufficient_stock', message: `Stock insuficiente del insumo ${cSku}` });
        }
        comp.stock = Math.max(0, (comp.stock || 0) - need);
      }
      
      sales.push({
          id: saleId,
          date: now,
          total,
          cashier_user,
          store,
          payment_method,
          invoice_number: assignedInvoiceNumber
      });

      try {
        const payments = Array.isArray(sale.payments) ? sale.payments : null;
        if (payments && payments.length) {
          const salePayments = getOfflineData('sale_payments', accountId);
          payments.forEach(p => {
            const method = String((p && p.method) || '').toLowerCase().trim();
            const amount = toNum(p && p.amount, 0);
            if (!method || !(amount > 0)) return;
            salePayments.push({
              id: Date.now() + Math.floor(Math.random() * 1000),
              sale_id: saleId,
              amount,
              method,
              user: cashier_user,
              store,
              date: now
            });
          });
          saveOfflineData('sale_payments', accountId, salePayments);
        }
      } catch (_) {}
      
      saveOfflineData('products', accountId, products);
      saveOfflineData('sales', accountId, sales);
      saveOfflineData('sale_items', accountId, saleItems);
      
      return res.status(201).json({ ok: true, sale_id: saleId, invoice_number: assignedInvoiceNumber });
  }

  // Transacción
  const conn = await req.db.getConnection();
  try {
    try { await ensureProductsRecipeSchema(conn); await ensureSaleItemsQtyDecimal(conn); } catch (_) {}
    const [cashRows] = await conn.query('SELECT * FROM cash_register_state WHERE store = ?', [store]);
    if (!cashRows.length || !cashRows[0].is_open) {
      conn.release();
      return res.status(400).json({ error: 'cash_closed', message: 'La caja debe estar abierta para registrar ventas.' });
    }

    await ensureInvoicesTable(conn);
    await ensureSalePaymentsTable(conn);
    try { await ensureInventoryMovementsTable(conn); } catch (_) {}
    await conn.beginTransaction();
    const now = new Date();
    const [saleResult] = await conn.query(
      'INSERT INTO sales (date,total,cashier_user,store,payment_method) VALUES (?,?,?,?,?)',
      [now, total, cashier_user, store, payment_method]
    );
    const saleId = saleResult.insertId;
    let cashForSession = 0;
    const payments = Array.isArray(sale.payments) ? sale.payments : null;
    if (payments && payments.length) {
      let cashAmt = 0;
      for (const p of payments) {
        const m = String(p.method || 'cash').toLowerCase();
        const a = toNum(p.amount, 0);
        await conn.query(
          'INSERT INTO sale_payments (sale_id, amount, method, user, store, date) VALUES (?, ?, ?, ?, ?, ?)',
          [saleId, a, m, cashier_user, store, now]
        );
        if (m === 'cash' || m === 'efectivo') cashAmt += a;
      }
      cashForSession = cashAmt;
      try {
        if (payments.length > 1) await conn.query('UPDATE sales SET payment_method=? WHERE id=?', ['mixed', saleId]);
      } catch (_) {}
    } else {
      cashForSession = (payment_method === 'cash' || payment_method === 'efectivo') ? total : 0;
    }

    const customerId = Number(sale.customer_id || (sale.customer && sale.customer.id));
    const extractInvoiceInt = (value) => {
      const parts = String(value || '').match(/\d+/g);
      if (!parts) return null;
      const n = Number(parts[parts.length - 1]);
      return Number.isFinite(n) ? n : null;
    };
    const getCurrentMaxInvoice = async () => {
      const [rows] = await conn.query('SELECT invoice_number FROM invoices ORDER BY id DESC LIMIT 5000');
      let max = 0;
      for (const r of rows) {
        const n = extractInvoiceInt(r.invoice_number);
        if (n !== null && n > max) max = n;
      }
      return max;
    };
    let assignedInvoiceNumber = (sale.invoice_number !== undefined && sale.invoice_number !== null)
      ? String(sale.invoice_number).trim()
      : '';
    const insertInvoiceRow = async (invNumber) => {
      if (Number.isFinite(customerId) && customerId > 0) {
        await conn.query(
          'INSERT INTO invoices (invoice_number, sale_id, customer_id, total, date, status) VALUES (?,?,?,?,?,?)',
          [String(invNumber), saleId, customerId, total, now, 'issued']
        );
      } else {
        await conn.query(
          'INSERT INTO invoices (invoice_number, sale_id, total, date, status) VALUES (?,?,?,?,?)',
          [String(invNumber), saleId, total, now, 'issued']
        );
      }
    };
    const isDuplicateInvoiceErr = (err) => {
      const code = err && err.code;
      const msg = String(err && err.message || '');
      return code === 'ER_DUP_ENTRY' || msg.includes('ER_DUP_ENTRY') || msg.toLowerCase().includes('duplicate');
    };
    try {
      if (assignedInvoiceNumber) {
        try {
          await insertInvoiceRow(assignedInvoiceNumber);
        } catch (e) {
          if (isDuplicateInvoiceErr(e)) {
            assignedInvoiceNumber = '';
          }
        }
      }
      if (!assignedInvoiceNumber) {
        for (let attempt = 0; attempt < 8; attempt++) {
          const max = await getCurrentMaxInvoice();
          const next = String(max + 1);
          try {
            await insertInvoiceRow(next);
            assignedInvoiceNumber = next;
            break;
          } catch (e) {
            if (isDuplicateInvoiceErr(e)) continue;
            throw e;
          }
        }
      }
    } catch (_) {
      assignedInvoiceNumber = '';
    }

    const componentReq = new Map();
    for (const item of sale.items) {
      let productId = toNum(item.product_id, NaN);
      const qty = toNum(item.qty, 1);
      const price = toNum(item.price, 0);
      const cost = toNum(item.cost, 0);
      if (!Number.isFinite(qty) || qty <= 0) {
        await conn.rollback();
        conn.release();
        return res.status(400).json({ error: 'invalid_qty', message: 'Cantidad inválida.' });
      }

      let productRow = null;
      if (Number.isFinite(productId)) {
        const [pRows] = await conn.query('SELECT id, stock, is_component, recipe_json, variable_price, no_stock_discount FROM products WHERE id = ? LIMIT 1 FOR UPDATE', [productId]);
        if (pRows.length) productRow = pRows[0];
      } else {
        const sku = (item.sku || item.code || '').toString().trim();
        if (!sku) {
          await conn.rollback();
          conn.release();
          return res.status(400).json({ error: 'invalid_item', message: 'Producto inválido en items.' });
        }
        const [pRows] = await conn.query(
          "SELECT id, stock, is_component, recipe_json, variable_price, no_stock_discount FROM products WHERE sku = ? AND (store = ? OR store = 'all' OR store IS NULL) ORDER BY (store = ?) DESC, (store = 'all') DESC, id ASC LIMIT 1 FOR UPDATE",
          [sku, store, store]
        );
        if (!pRows.length) {
          await conn.rollback();
          conn.release();
          return res.status(400).json({ error: 'product_not_found', message: `Producto con SKU ${sku} no existe` });
        }
        productRow = pRows[0];
      }

      if (!productRow) {
        await conn.rollback();
        conn.release();
        return res.status(400).json({ error: 'product_not_found', message: 'Producto no encontrado' });
      }

      if (productRow.is_component) {
        await conn.rollback();
        conn.release();
        return res.status(400).json({ error: 'component_not_sellable', message: 'El producto está marcado como insumo y no se vende' });
      }

      // Verificar si el producto tiene receta (stock virtual basado en insumos)
      let recipe = [];
      try {
        const raw = productRow.recipe_json;
        if (Array.isArray(raw)) recipe = raw;
        else if (typeof raw === 'string' && raw.trim()) recipe = JSON.parse(raw);
      } catch (_) { recipe = []; }
      const hasRecipe = Array.isArray(recipe) && recipe.length > 0;

      // Solo validar stock propio si NO tiene receta, NO tiene no_stock_discount y NO es precio variable
      // (los productos con receta tienen stock virtual calculado desde insumos)
      const skipStock = productRow.no_stock_discount || productRow.variable_price;
      if (!hasRecipe && !skipStock) {
        const available = toNum(productRow.stock, 0);
        if (available + 1e-9 < qty) {
          await conn.rollback();
          conn.release();
          return res.status(400).json({ error: 'insufficient_stock', message: 'Stock insuficiente' });
        }
      }

      // Acumular requerimientos de insumos si tiene receta
      if (hasRecipe) {
        for (const r of recipe) {
          const cSku = String((r && (r.code || r.sku || r.productCode)) || '').trim();
          const cQty = toNum((r && (r.qty || r.quantity)), 0);
          if (!cSku || !(cQty > 0)) continue;
          componentReq.set(cSku, (toNum(componentReq.get(cSku), 0) + (qty * cQty)));
        }
      }

      await conn.query(
        'INSERT INTO sale_items (sale_id,product_id,qty,price,cost) VALUES (?,?,?,?,?)',
        [saleId, Number(productRow.id), qty, price, cost]
      );
      // Solo descontar stock si no tiene receta, no tiene no_stock_discount y no es precio variable
      if (!hasRecipe && !skipStock) {
        await conn.query('UPDATE products SET stock = GREATEST(0, stock - ?) WHERE id = ?', [qty, Number(productRow.id)]);
      }
    }

    for (const [cSku, needed] of componentReq.entries()) {
      const need = toNum(needed, 0);
      if (!(need > 0)) continue;
      const [cRows] = await conn.query(
        "SELECT id, stock, name, sku FROM products WHERE sku = ? AND (store = ? OR store = 'all' OR store IS NULL) ORDER BY (store = ?) DESC, (store = 'all') DESC, id ASC LIMIT 1 FOR UPDATE",
        [cSku, store, store]
      );
      if (!cRows.length) {
        await conn.rollback();
        conn.release();
        return res.status(400).json({ error: 'component_not_found', message: `Insumo no encontrado: ${cSku}` });
      }
      const available = toNum(cRows[0].stock, 0);
      if (available + 1e-9 < need) {
        await conn.rollback();
        conn.release();
        return res.status(400).json({ error: 'component_insufficient_stock', message: `Stock insuficiente del insumo ${cSku}` });
      }
      await conn.query('UPDATE products SET stock = GREATEST(0, stock - ?) WHERE id = ?', [need, Number(cRows[0].id)]);
      // Registrar movimiento de inventario para el insumo consumido en la receta
      try {
        const remainingStock = Math.max(0, available - need);
        const invNote = `Venta #${assignedInvoiceNumber || saleId} (Receta)`;
        await conn.query(
          'INSERT INTO inventory_movements (date, product_code, product_name, type, quantity, user_id, user_name, notes, current_stock, store) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [now, String(cRows[0].sku || cSku), String(cRows[0].name || cSku), 'out', need, null, cashier_user || '', invNote, remainingStock, store]
        );
      } catch (_) { /* No interrumpir la venta si falla el registro de movimiento */ }
    }

    if (cashForSession > 0) {
      let userId = null;
      try {
        const [uRows] = await conn.query('SELECT id FROM users WHERE username = ?', [cashier_user]);
        if (uRows.length) userId = uRows[0].id;
      } catch (_) {}
      try {
        await conn.query('INSERT INTO cash_movements (type, amount, description, user_id, store, date) VALUES (?, ?, ?, ?, ?, ?)', ['income', cashForSession, 'Venta', userId, store, now]);
      } catch (_) {}
      try {
        await updateOpenCashSession(conn, store, cashForSession, 0, 0);
      } catch (_) {}
    }

    await conn.commit();
    conn.release();
    res.status(201).json({ ok: true, sale_id: saleId, invoice_number: assignedInvoiceNumber || null });
  } catch (err) {
    try { await conn.rollback(); } catch (_) {}
    conn.release();
    res.status(500).json({ error: 'db_error', message: String(err && err.message || err) });
  }
});

router.post('/admin/purge-sales', authorize(['super_admin']), async (req, res) => {
  try {
    if (OFFLINE_MODE) {
      const accountId = req.headers['x-account-id'] || 'default';
      saveOfflineData('sales', accountId, []);
      saveOfflineData('sale_items', accountId, []);
      return res.json({ ok: true, mode: 'offline' });
    }
    const store = req.body.store || null;
    if (store && store !== 'all') {
      const [rows] = await req.db.query('SELECT id FROM sales WHERE store = ?', [store]);
      const ids = rows.map(r => r.id);
      if (ids.length) {
        await req.db.query('DELETE FROM sale_items WHERE sale_id IN (?)', [ids]);
        await req.db.query('DELETE FROM invoices WHERE sale_id IN (?)', [ids]);
        await req.db.query('DELETE FROM sales WHERE id IN (?)', [ids]);
      }
    } else {
      await req.db.query('DELETE FROM sale_items');
      await req.db.query('DELETE FROM invoices');
      await req.db.query('DELETE FROM sales');
    }
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: 'db_error', message: String(err && err.message || err) });
  }
});

router.post('/admin/reset-user-password', authorize(['super_admin']), async (req, res) => {
  try {
    const body = req.body || {};
    const username = String(body.username || '').trim();
    const accountId = String(body.account_id || body.accountId || '').trim();
    const providedPassword = typeof body.new_password === 'string' ? body.new_password : (typeof body.password === 'string' ? body.password : '');

    if (!username || !accountId) {
      return res.status(400).json({ error: 'invalid_request', message: 'username y account_id son requeridos' });
    }

    const rawPassword = (providedPassword && providedPassword.trim() !== '')
      ? providedPassword.trim()
      : crypto.randomBytes(12).toString('base64').replace(/[^a-zA-Z0-9]/g, '').slice(0, 14);

    const passwordHash = hashPassword(rawPassword);

    let tenantDb;
    try {
      tenantDb = await getTenantConnection(accountId);
    } catch (e) {
      return res.status(500).json({ error: 'db_connection_error', message: 'No se pudo conectar a la base de datos de la cuenta' });
    }

    const [tRes] = await tenantDb.query('UPDATE users SET password = ? WHERE username = ?', [passwordHash, username]);

    let centralUpdated = 0;
    try {
      const [cRes] = await pool.query('UPDATE users SET password_hash = ? WHERE username = ?', [passwordHash, username]);
      centralUpdated = (cRes && cRes.affectedRows) || 0;
    } catch (_) {}

    try {
      await pool.query('UPDATE account_directory SET password = ? WHERE username = ?', [passwordHash, username]);
    } catch (_) {}

    const tenantUpdated = (tRes && tRes.affectedRows) || 0;
    if (!tenantUpdated && !centralUpdated) {
      return res.status(404).json({ error: 'not_found', message: 'Usuario no encontrado en esa cuenta' });
    }

    res.json({ ok: true, username, account_id: accountId, temporary_password: rawPassword });
  } catch (err) {
    res.status(500).json({ error: 'db_error', message: String(err && err.message || err) });
  }
});

  // Users
router.get('/users', authorize(['admin', 'super_admin']), async (req, res) => {
    try {
      const accountId = req.accountId;
    
    if (OFFLINE_MODE) {
         // En modo offline, devolvemos todo si no filtra por cuenta, o filtrado si lo hace
         if (!accountId || accountId === 'default' || accountId === 'all_accounts_super_admin') {
             return res.json(mockUsers);
         } else {
             return res.json(mockUsers.filter(u => u.account_id === accountId));
         }
    }
    
    // Si la cuenta es 'default' o no se especifica, y el requester es el admin (idealmente verificado por token, 
    // pero aquí asumimos que si llega aquí es porque la UI lo permitió), 
    // podríamos intentar listar TODOS los usuarios del directorio global si existiera esa relación fácil.
    // PERO, la arquitectura actual separa DBs por tenant.
    // "Ver todas las cuentas" requeriría iterar sobre todas las DBs o usar el directorio global.
    
    // Solución híbrida: Si se pide desde el contexto de admin maestro (sin cuenta específica o explícitamente 'all'),
    // intentamos devolver un resumen desde el directorio global.
    
      if (accountId === 'all_accounts_super_admin' || ((req.user && req.user.role === 'super_admin') && (!accountId || accountId === 'default' || accountId === '0000'))) {
        if (OFFLINE_MODE) {
            return res.json(mockUsers);
        }

          try {
              const [rows] = await pool.query('SELECT username, role, account_id, status, database_name FROM users');
              const users = rows.map(row => ({
                  id: 'global_' + row.username,
                  username: row.username,
                  account_id: row.account_id,
                  name: row.username,
                  role: row.role || 'unknown',
                  store: '-',
                  commission_rate: 0,
                  status: row.status || 'active'
              }));
              return res.json(users);
          } catch (e) {
              console.error('Error fetching central users:', e);
              return res.status(500).json({ error: 'db_error', message: 'Error consultando pos_central.users' });
          }
    }

    const [rows] = await req.db.query('SELECT id, username, name, role, store, commission_rate, status FROM users');
    const rowsWithAccount = rows.map(r => ({ ...r, account_id: req.accountId }));
    res.json(rowsWithAccount);
  } catch (err) {
    res.status(500).json({ error: 'db_error', message: String(err && err.message || err) });
  }
});

router.post('/users', authorize(['admin','super_admin']), async (req, res) => {
  try {
    const u = req.body || {};

    // Normalizar username para evitar problemas de espacios
    if (u.username) u.username = u.username.trim();

    if (OFFLINE_MODE) {
         if (!u.username || !u.password) {
            return res.status(400).json({ error: 'invalid_user', message: 'Username y password requeridos' });
         }
         
         const exists = mockUsers.find(user => user.username.toLowerCase() === u.username.toLowerCase());
         if (exists) {
             return res.status(409).json({ error: 'user_exists', message: 'El usuario ya existe (Offline).' });
         }
         
         const newUser = {
             id: mockUsers.length + 1,
             username: u.username,
             password: hashPassword(u.password),
             role: u.role || 'cashier',
             name: u.name || u.username,
             account_id: u.account_id || 'default',
             store: u.store || '',
             commission_rate: u.commission_rate || 0,
             status: 'active'
         };
         
         mockUsers.push(newUser);
         
         // Persistir
         fs.writeFileSync(path.join(__dirname, 'data', 'users.json'), JSON.stringify(mockUsers, null, 2));
         
         return res.json({ success: true, id: newUser.id, message: 'Usuario creado localmente (Offline Mode)' });
    }

    // Prioridad: account_id en body > header/middleware
    let targetAccountId = u.account_id || req.accountId;
    if (!OFFLINE_MODE && (String(targetAccountId).trim() === '' || String(targetAccountId).trim() === 'default')) {
      return res.status(400).json({ error: 'invalid_account_id', message: 'Account ID inválido' });
    }
    
    // Si el usuario especifica una cuenta distinta a la del header, necesitamos conectar a esa DB
    let db = req.db;
    
    if (u.account_id && u.account_id !== req.accountId) {
        console.log(`Switching context for user creation: ${req.accountId} -> ${targetAccountId}`);
        try {
            // Intentar conectar a la cuenta destino
            db = await getTenantConnection(targetAccountId);
        } catch (e) {
            // Si falla conexión (ej: no existe), db será null/undefined y entrará en lógica de provisionamiento
            db = null;
        }
    }

    // Auto-provisioning logic
    // Si hubo error de conexión (ej: BD no existe) o si la conexión existe pero falla query
    let dbReady = false;
    if (db) {
        try {
            await db.query('SELECT 1');
            dbReady = true;
        } catch(e) { dbReady = false; }
    }

    if (!dbReady) {
      console.log(`Intentando crear DB para tenant ${targetAccountId}...`);
      try {
        await createTenantDB(targetAccountId);
        // Refresh connection
        db = await getTenantConnection(targetAccountId);
      } catch (createErr) {
        return res.status(500).json({ error: 'db_create_error', message: 'Error creando base de datos: ' + createErr.message });
      }
    }

    if (!u.username || !u.password) {
      return res.status(400).json({ error: 'invalid_user', message: 'Username y password requeridos' });
    }
    
    // Prohibir crear usuario 'andres' (reservado para master admin)
    if (u.username.toLowerCase() === 'andres') {
        return res.status(400).json({ error: 'reserved_username', message: 'El usuario "andres" está reservado.' });
    }
    
    // Verificar existencia en usuarios centrales (Unicidad Global de Username)
    const [globalExisting] = await pool.query('SELECT account_id FROM users WHERE username = ?', [u.username]);
    if (globalExisting.length > 0) {
         // Si existe, verificamos si es de la misma cuenta (actualización encubierta?) o diferente
         const existingAccount = globalExisting[0].account_id;
         // Si es la misma cuenta, deja pasar y fallará en la validación local si ya existe, o actualizará.
         // Pero mejor bloquear si es otra cuenta para evitar secuestro.
         if (existingAccount !== targetAccountId) {
             return res.status(409).json({ 
                 error: 'username_taken', 
                 message: `El usuario '${u.username}' ya está registrado en otra cuenta. Por favor elija otro nombre de usuario.` 
             });
         }
    }
    
    const [existing] = await db.query('SELECT id FROM users WHERE username = ?', [u.username]);
    if (existing.length) {
      const updId = existing[0].id;
      const updPasswordHash = hashPassword(u.password);
      const updCommissionRate = u.commission_rate !== undefined ? u.commission_rate : (u.commissionRate || 0);
      await db.query(
        'UPDATE users SET password=?, name=?, role=?, store=?, commission_rate=?, status=? WHERE id=?',
        [updPasswordHash, u.name || '', u.role || 'cashier', u.store || '', updCommissionRate, u.status || 'active', updId]
      );
      try {
        await pool.query(
          `INSERT INTO users 
          (username, password_hash, role, account_id, database_name, status) 
          VALUES (?, ?, ?, ?, ?, ?) 
          ON DUPLICATE KEY UPDATE 
          password_hash = VALUES(password_hash),
          role = VALUES(role),
          account_id = VALUES(account_id),
          database_name = VALUES(database_name),
          status = VALUES(status)`,
          [
              u.username,
              updPasswordHash,
              u.role || 'cashier',
              targetAccountId,
              `pos_db_${targetAccountId}`,
              u.status || 'active'
          ]
        );
        await pool.query(
          `INSERT INTO account_directory 
          (username, account_id, password, name, role, store, status) 
          VALUES (?, ?, ?, ?, ?, ?, ?) 
          ON DUPLICATE KEY UPDATE 
          password = VALUES(password),
          name = VALUES(name),
          role = VALUES(role),
          store = VALUES(store),
          status = VALUES(status)`,
          [u.username, targetAccountId, updPasswordHash, u.name || u.username, u.role || 'cashier', u.store || 'principal', u.status || 'active']
        );
      } catch (_) {}
    const [rowsUpd] = await db.query('SELECT id, username, name, role, store, commission_rate, status FROM users WHERE id = ?', [updId]);
      const updatedUser = rowsUpd[0];
      updatedUser.account_id = targetAccountId;
      return res.status(200).json(updatedUser);
    }
    
    // Hash password
    const passwordHash = hashPassword(u.password);
    
    // Normalizar datos (commission_rate vs commissionRate)
    const commissionRate = u.commission_rate !== undefined ? u.commission_rate : (u.commissionRate || 0);

    // Registrar cuenta en central antes de insertar usuario para cumplir FK
    try {
      await pool.query(
        'INSERT IGNORE INTO accounts(account_id,database_name,status) VALUES(?,?,?)',
        [targetAccountId, `pos_db_${targetAccountId}`, 'active']
      );
    } catch (_) {}

    const [result] = await db.query(
      'INSERT INTO users (username, password, name, role, store, commission_rate, status) VALUES (?,?,?,?,?,?,?)',
      [u.username, passwordHash, u.name || '', u.role || 'cashier', u.store || '', commissionRate, u.status || 'active']
    );
    
    // Registrar en usuarios centrales (Directorio Global)
    try {
        await pool.query(
          `INSERT INTO users 
          (username, password_hash, role, account_id, database_name, status) 
          VALUES (?, ?, ?, ?, ?, ?) 
          ON DUPLICATE KEY UPDATE 
          password_hash = VALUES(password_hash),
          role = VALUES(role),
          account_id = VALUES(account_id),
          database_name = VALUES(database_name),
          status = VALUES(status)`,
          [
              u.username,
              passwordHash,
              u.role || 'cashier',
              targetAccountId,
              `pos_db_${targetAccountId}`,
              u.status || 'active'
          ]
        );
    } catch (dirErr) {
      console.error('Error updating central users:', dirErr);
      // No fallamos la request principal, pero logueamos el error
    }

    const [rows] = await db.query('SELECT id, username, name, role, store, commission_rate, status FROM users WHERE id = ?', [result.insertId]);
    // Devolver también el account_id para confirmación
    const newUser = rows[0];
    newUser.account_id = targetAccountId;
    res.status(201).json(newUser);
  } catch (err) {
    res.status(500).json({ error: 'db_error', message: String(err && err.message || err) });
  }
});

// Update user by ID (Standard)
router.put('/users/:id', authorize(['admin','super_admin']), async (req, res) => {
  try {
    const id = req.params.id;
    const u = req.body || {};
    
    // 1. Obtener usuario actual para saber username (clave primaria global)
    const [existing] = await req.db.query('SELECT username FROM users WHERE id = ?', [id]);
    if (!existing.length) {
      return res.status(404).json({ error: 'not_found', message: 'Usuario no encontrado' });
    }
    const username = existing[0].username;

    // 2. Update Local (Tenant DB)
    let updateQuery = 'UPDATE users SET name=?, role=?, store=?, commission_rate=?, status=?';
    let params = [u.name, u.role, u.store, commissionRate, u.status];
    let passwordHash = null;

    if (u.password && u.password.trim() !== '') {
        updateQuery += ', password=?';
        passwordHash = hashPassword(u.password);
        params.push(passwordHash);
    }

    updateQuery += ' WHERE id=?';
    params.push(id);

    await req.db.query(updateQuery, params);
    
    // 3. Update Global (Central Directory)
    try {
        let globalUpdateQuery = 'UPDATE account_directory SET name=?, role=?, store=?, commission_rate=?, status=?';
        let globalParams = [u.name, u.role, u.store, commissionRate, u.status];
        
        if (passwordHash) {
            globalUpdateQuery += ', password=?';
            globalParams.push(passwordHash);
        }
        
        // Si account_id cambia (migración?), también actualizarlo. 
        // Pero asumimos que el endpoint recibe el account_id correcto en el header o body
        if (u.account_id) {
            globalUpdateQuery += ', account_id=?';
            globalParams.push(u.account_id);
        }

        globalUpdateQuery += ' WHERE username=?';
        globalParams.push(username);

        await pool.query(globalUpdateQuery, globalParams);

        // Actualizar también pos_central.users utilizado en login
        const centralParts = [];
        const centralParams = [];
        if (u.role !== undefined) { centralParts.push('role=?'); centralParams.push(u.role); }
        if (u.status !== undefined) { centralParts.push('status=?'); centralParams.push(u.status); }
        if (u.account_id !== undefined) { centralParts.push('account_id=?'); centralParams.push(u.account_id); }
        if (passwordHash) { centralParts.push('password_hash=?'); centralParams.push(passwordHash); }
        if (centralParts.length > 0) {
            const centralQuery = `UPDATE users SET ${centralParts.join(', ')} WHERE username=?`;
            centralParams.push(username);
            await pool.query(centralQuery, centralParams);
        }
    } catch (gErr) {
        console.error('Error updating global directory:', gErr);
    }

    const [rows] = await req.db.query('SELECT * FROM users WHERE id = ?', [id]);
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: 'db_error', message: String(err && err.message || err) });
  }
});

router.put('/users/by-username/:username', authorize(['admin','super_admin']), async (req, res) => {
  try {
    const username = req.params.username;
    const u = req.body || {};
    const [existing] = await req.db.query('SELECT id FROM users WHERE username = ?', [username]);
    if (!existing.length) {
      return res.status(404).json({ error: 'not_found', message: 'Usuario no encontrado' });
    }
    const id = existing[0].id;

    // Construir actualización dinámica según columnas existentes (evitar errores en esquemas antiguos)
    const [cols] = await req.db.query('SHOW COLUMNS FROM users');
    const colNames = new Set(cols.map(c => c.Field));

    const commissionRate = u.commission_rate !== undefined ? u.commission_rate : (u.commissionRate || 0);
    const setParts = [];
    const params = [];
    if (colNames.has('name')) { setParts.push('name=?'); params.push(u.name || null); }
    if (colNames.has('role')) { setParts.push('role=?'); params.push(u.role || 'cashier'); }
    if (colNames.has('store')) { setParts.push('store=?'); params.push(u.store || null); }
    if (colNames.has('commission_rate')) { setParts.push('commission_rate=?'); params.push(commissionRate); }
    if (colNames.has('status')) { setParts.push('status=?'); params.push(u.status || 'active'); }
    if (u.password && u.password.trim() !== '' && colNames.has('password')) {
      setParts.push('password=?');
      params.push(hashPassword(u.password));
    }

    if (setParts.length > 0) {
      const updateQuery = `UPDATE users SET ${setParts.join(', ')} WHERE id=?`;
      params.push(id);
      await req.db.query(updateQuery, params);
    }

    // Actualizar directorio global
    try {
      const commissionForGlobal = commissionRate;
      let globalUpdate = 'UPDATE account_directory SET ';
      const gParts = [];
      const gParams = [];
      if (u.name !== undefined) { gParts.push('name=?'); gParams.push(u.name); }
      if (u.role !== undefined) { gParts.push('role=?'); gParams.push(u.role); }
      if (u.store !== undefined) { gParts.push('store=?'); gParams.push(u.store); }
      if (u.status !== undefined) { gParts.push('status=?'); gParams.push(u.status); }
      if (u.commission_rate !== undefined || u.commissionRate !== undefined) { gParts.push('commission_rate=?'); gParams.push(commissionForGlobal); }
      if (u.password && u.password.trim() !== '') { gParts.push('password=?'); gParams.push(hashPassword(u.password)); }
      if (u.account_id) { gParts.push('account_id=?'); gParams.push(u.account_id); }
      if (gParts.length > 0) {
        globalUpdate += gParts.join(', ') + ' WHERE username=?';
        gParams.push(username);
        await pool.query(globalUpdate, gParams);
      }

      // También actualizar tabla central de usuarios utilizada en login
      const centralParts = [];
      const centralParams = [];
      if (u.role !== undefined) { centralParts.push('role=?'); centralParams.push(u.role); }
      if (u.status !== undefined) { centralParts.push('status=?'); centralParams.push(u.status); }
      if (u.account_id !== undefined) { centralParts.push('account_id=?'); centralParams.push(u.account_id); }
      if (u.password && u.password.trim() !== '') { centralParts.push('password_hash=?'); centralParams.push(hashPassword(u.password)); }
      if (centralParts.length > 0) {
        const centralQuery = `UPDATE users SET ${centralParts.join(', ')} WHERE username=?`;
        centralParams.push(username);
        await pool.query(centralQuery, centralParams);
      }
    } catch (gErr) { /* log suave */ console.warn('Global directory update warn:', gErr && gErr.message || gErr); }

    const [rows] = await req.db.query('SELECT * FROM users WHERE id = ?', [id]);
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: 'db_error', message: String(err && err.message || err) });
  }
});

router.delete('/users/by-username/:username', authorize(['admin','super_admin']), async (req, res) => {
  const tId = Date.now().toString().slice(-6); // ID de traza corto
  console.log(`[${tId}] DELETE request for user: ${req.params.username}`);
  console.log(`[${tId}] Headers X-Account-ID: ${req.headers['x-account-id']}`);
  
  try {
    const username = req.params.username;
    
    if (OFFLINE_MODE) {
        // ... offline logic ...
        const initialLength = mockUsers.length;
        mockUsers = mockUsers.filter(u => u.username !== username);
        if (mockUsers.length === initialLength) {
            return res.status(404).json({ error: 'not_found', message: 'Usuario no encontrado (Offline)' });
        }
        console.log(`[OFFLINE] User ${username} deleted. Remaining: ${mockUsers.length}`);
        return res.json({ ok: true, success: true });
    }

    // Determinar la base de datos correcta.
    let targetDb = req.db;
    const headerAccountId = req.headers['x-account-id'];
    const queryAccountId = req.query.account_id;

    // Si viene un account_id explícito en la query, usarlo (útil si el header se perdió)
    if (queryAccountId && queryAccountId !== 'default' && queryAccountId !== 'undefined') {
        console.log(`[${tId}] Using explicit account_id from query: ${queryAccountId}`);
        try {
            targetDb = await getTenantConnection(queryAccountId);
        } catch (e) {
            console.warn(`[${tId}] Error connecting to query account ${queryAccountId}:`, e);
        }
    }

    // Verificación de DB actual
    try {
        if (targetDb) {
            const [dbNameRows] = await targetDb.query('SELECT DATABASE() as db');
            console.log(`[${tId}] Connected to DB: ${dbNameRows[0].db}`);
            
            // Verificación previa
            const [preCheck] = await targetDb.query('SELECT id, username, status FROM users WHERE username = ?', [username]);
            console.log(`[${tId}] Pre-check user existence: ${preCheck.length > 0 ? 'FOUND' : 'NOT FOUND'}`, preCheck[0] || '');
        } else {
            console.warn(`[${tId}] No targetDb connection available!`);
        }
    } catch (e) {
        console.error(`[${tId}] Error checking DB info:`, e);
    }

    if (headerAccountId === 'all_accounts_super_admin' || headerAccountId === 'default' || !headerAccountId) {
        try {
            // Intentar encontrar el usuario en el directorio global para saber su cuenta real
            const [rows] = await pool.query('SELECT account_id FROM account_directory WHERE username = ? OR username = ?', [username, username.trim()]);
            if (rows.length > 0) {
                const realAccountId = rows[0].account_id;
                console.log(`[${tId}] Resolved account for user ${username}: ${realAccountId} (was ${headerAccountId})`);
                targetDb = await getTenantConnection(realAccountId);
            }
        } catch (e) {
            console.warn('Error buscando usuario en directorio global:', e);
        }
    }

    // Intentar borrar de la BD del tenant (si tenemos conexión válida)
    if (targetDb) {
        console.log(`[${tId}] Intentando eliminar usuario ${username} de la DB tenant...`);
        try {
            // 1. Buscar usuario para obtener ID (Estrategia más robusta)
            const [usersFound] = await targetDb.query('SELECT id, username FROM users WHERE username = ? OR username = ?', [username, username.trim()]);
            
            if (usersFound.length > 0) {
                const userId = usersFound[0].id;
                console.log(`[${tId}] Usuario encontrado con ID: ${userId}. Procediendo a borrar por ID.`);
                
                const [delResult] = await targetDb.query('DELETE FROM users WHERE id = ?', [userId]);
                console.log(`[${tId}] Resultado DELETE por ID: ${JSON.stringify(delResult)}`);
            } else {
                 console.log(`[${tId}] Usuario ${username} no encontrado en users (ni exacto ni trim). Intentando borrado directo por username por si acaso.`);
                 const [delResult] = await targetDb.query('DELETE FROM users WHERE username = ?', [username]);
                 console.log(`[${tId}] Resultado DELETE fallback: ${JSON.stringify(delResult)}`);
                 
                 if (delResult.affectedRows === 0) {
                      // Fallback final: Renombrado ciego
                      console.log(`[${tId}] DELETE falló. Intentando soft-delete/rename forzado...`);
                      const freedUsername = `${username}_del_${Date.now()}`;
                      await targetDb.query('UPDATE users SET username = ?, status = ? WHERE username = ?', [freedUsername, 'deleted', username]);
                 }
            }
        } catch (dbErr) {
            console.warn(`[${tId}] Error deleting user ${username} from tenant DB:`, dbErr.message);
            // Si falla el borrado físico (probablemente por FK), intentamos liberar el username renombrándolo
            try {
                // ...existing rename logic...
                console.log(`[${tId}] Intentando liberar username ${username} mediante renombrado (catch)...`);
                const freedUsername = `${username}_del_${Date.now()}`;
                await targetDb.query('UPDATE users SET username = ?, status = ? WHERE username = ?', [freedUsername, 'deleted', username]);
            } catch (renameErr) {
                console.error(`[${tId}] Error al intentar renombrar usuario ${username}:`, renameErr.message);
            }
        }
    }
    
  // Eliminar del directorio global si existe
  try {
    const [gDel] = await pool.query('DELETE FROM account_directory WHERE username = ? OR username = ?', [username, username.trim()]);
    console.log(`[${tId}] Global directory delete result: ${JSON.stringify(gDel)}`);
  } catch (e) {
    console.warn(`[${tId}] Error deleting from account_directory:`, e);
    // Intentar renombrar también en global si falla el delete
    try {
        const freedUsername = `${username}_del_${Date.now()}`;
        await pool.query('UPDATE account_directory SET username = ?, status = ? WHERE username = ?', [freedUsername, 'deleted', username]);
    } catch (renameErr) {
        console.warn(`[${tId}] Error renombrando en directorio global:`, renameErr);
    }
  }

  // Eliminar del directorio central moderno (pos_central.users)
  try {
    const [cDel] = await pool.query('DELETE FROM users WHERE username = ? OR username = ?', [username, username.trim()]);
    console.log(`[${tId}] Central users delete result: ${JSON.stringify(cDel)}`);
  } catch (e) {
    console.warn(`[${tId}] Error deleting from central users:`, e);
  }
    
    res.json({ ok: true, message: 'Usuario eliminado correctamente' });
  } catch (err) {
    console.error(`[DELETE ERROR]`, err);
    res.status(500).json({ error: 'server_error', message: err.message });
  }
});

router.delete('/users/:id', authorize(['admin','super_admin']), async (req, res) => {
  try {
    const id = req.params.id;
    
  // Primero obtenemos el username para borrar del directorio global si es necesario
  const [users] = await req.db.query('SELECT username FROM users WHERE id = ?', [id]);
  const username = users[0] ? users[0].username : null;

    await req.db.query('DELETE FROM users WHERE id = ?', [id]);
    
  // Eliminar del directorio global si existe y pudimos recuperar el username
  if (username) {
      try {
        await pool.query('DELETE FROM account_directory WHERE username = ?', [username]);
      } catch (e) {
        console.warn('Error deleting from account_directory:', e);
      }
      try {
        await pool.query('DELETE FROM users WHERE username = ?', [username]);
      } catch (e) {
        console.warn('Error deleting from central users:', e);
      }
  }

    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: 'db_error', message: String(err && err.message || err) });
  }
});

// Auth
router.post('/login', async (req, res) => {
  try {
    res.set('X-Server-Debug', 'pos-server-active');
    console.log('Login attempt:', req.body.username); // DEBUG LOG
    let { username, password } = req.body;
    
    // Trim inputs to handle accidental whitespace
    username = username ? username.trim() : '';
    password = password ? password.trim() : '';
    
    if (!username || !password) {
        return res.status(400).json({ error: 'missing_credentials', message: 'Usuario y contraseña requeridos' });
    }

    let centralUser = null;

    if (OFFLINE_MODE) {
        centralUser = mockUsers.find(u => u.username.toLowerCase() === username.toLowerCase());
    } else {
        try {
            const [rows] = await pool.query('SELECT * FROM users WHERE username = ?', [username]);
            if (rows.length > 0) centralUser = rows[0];
        } catch (err) {
            console.error('Error DB users:', err);
            // Don't fail yet, try fallback
        }
    }

    // 0. Check Master Admin (Hardcoded fallback) if not found in DB or DB error
    if (!centralUser) {
        const masterUser = MASTER_ADMIN.username || 'andres';
        const masterPass = MASTER_ADMIN.password || 'andres221168';
        const masterAccount = MASTER_ADMIN.accountId || '0000';

        if (username.toLowerCase() === masterUser.toLowerCase() && password === masterPass) {
            const token = generateToken({ username: masterUser, role: 'super_admin', account_id: masterAccount, database_name: `pos_db_${masterAccount}` });
            return res.json({ success: true, user: { username: masterUser, role: 'super_admin', name: 'Master Admin', store: 'principal' }, token, account_id: masterAccount });
        }
        
        // Fallback for users that exist in the BD del tenant but not in the tabla global
        return res.status(401).json({ 
            error: 'auth_failed', 
            message: OFFLINE_MODE ? 'Modo Offline: Usuario no encontrado.' : 'Usuario no encontrado en el directorio global' 
        });
    }

    const hashedInput = hashPassword(password);
    
    // Offline mode support for plain text passwords in users.json
    let passwordValid = false;
    if (centralUser.password_hash) {
        passwordValid = (centralUser.password_hash === hashedInput);
    } else if (OFFLINE_MODE && centralUser.password) {
        passwordValid = (centralUser.password === password);
    }

    if (!passwordValid) {
        return res.status(401).json({ error: 'auth_failed', message: 'Credenciales inválidas' });
    }

    let tenantProfile = null;
    if (!OFFLINE_MODE) {
      try {
        if (centralUser.account_id && centralUser.account_id !== 'default') {
          try { await createTenantDB(centralUser.account_id); } catch (_) {}
        }
        const tenantDb = await getTenantConnection(centralUser.account_id || 'default');
        const [tRows] = await tenantDb.query('SELECT username, name, store, status FROM users WHERE username = ? LIMIT 1', [centralUser.username]);
        if (tRows && tRows.length) tenantProfile = tRows[0];
      } catch (_) {
        tenantProfile = null;
      }
    }

    const role = centralUser.role || 'cashier';
    const accountId = centralUser.account_id;
    const token = generateToken({ username: centralUser.username, role, account_id: accountId, database_name: centralUser.database_name });

    const displayName = (tenantProfile && tenantProfile.name) || centralUser.name || centralUser.username;
    const store = (tenantProfile && tenantProfile.store) || 'principal';
    const status = (tenantProfile && tenantProfile.status) || centralUser.status || 'active';

    return res.json({
      success: true,
      token,
      account_id: accountId,
      user: { username: centralUser.username, role, name: displayName, store, status }
    });

  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'server_error', message: err.message });
  }
});

// Health Check with DB status
router.get('/health/db', async (req, res) => {
    try {
        const [rows] = await pool.query('SELECT 1 as val');
        const [userRows] = await pool.query('SELECT CURRENT_USER() as user');
        const [dbRows] = await pool.query('SELECT DATABASE() as db');
        
        // Check default tenant connection
        let tenantStatus = 'unknown';
        try {
            const tenantPool = await getTenantConnection('default');
            await tenantPool.query('SELECT 1');
            tenantStatus = 'ok';
        } catch (e) {
            tenantStatus = 'error: ' + e.message;
        }

        res.json({ 
            status: 'ok', 
            database: 'connected', 
            user: userRows[0].user, 
            current_db: dbRows[0].db,
            tenant_default: tenantStatus
        });
    } catch (err) {
        console.error('Health DB Error:', err);
        res.status(500).json({ 
            status: 'error', 
            message: err.message, 
            code: err.code,
            details: 'Check server logs for more info'
        });
    }
});

// ===== DEVOLUCIONES =====
router.get('/devoluciones', authorize(['cashier', 'admin', 'super_admin']), async (req, res) => {
  try {
    if (OFFLINE_MODE) return res.json(getOfflineData('devoluciones', req.accountId));
    await ensureDevolucionesTable(req.db);
    const [rows] = await req.db.query('SELECT * FROM devoluciones ORDER BY date DESC LIMIT 500');
    const result = rows.map(r => ({
      id: r.id,
      date: r.date,
      originalSaleId: r.original_sale_id,
      originalInvoiceNumber: r.original_invoice_number,
      items: typeof r.items === 'string' ? JSON.parse(r.items || '[]') : (r.items || []),
      total: Number(r.total || 0),
      reason: r.reason || '',
      refundMethod: r.refund_method || '',
      cashier: r.cashier || ''
    }));
    res.json(result);
  } catch (err) {
    console.error('GET /devoluciones error:', err);
    res.status(500).json({ error: 'server_error', message: err.message });
  }
});

router.post('/devoluciones', authorize(['cashier', 'admin', 'super_admin']), async (req, res) => {
  try {
    const dev = req.body;
    if (!dev || !dev.id) return res.status(400).json({ error: 'missing_fields', message: 'id requerido' });
    if (OFFLINE_MODE) {
      const list = getOfflineData('devoluciones', req.accountId);
      if (!list.find(d => d.id === dev.id)) list.push(dev);
      saveOfflineData('devoluciones', req.accountId, list);
      return res.json({ success: true });
    }
    await ensureDevolucionesTable(req.db);
    await req.db.query(
      `INSERT INTO devoluciones (id, date, original_sale_id, original_invoice_number, items, total, reason, refund_method, cashier)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE date=VALUES(date), items=VALUES(items), total=VALUES(total), reason=VALUES(reason)`,
      [
        dev.id,
        dev.date ? new Date(dev.date) : new Date(),
        dev.originalSaleId || null,
        dev.originalInvoiceNumber || null,
        JSON.stringify(dev.items || []),
        Number(dev.total || 0),
        dev.reason || null,
        dev.refundMethod || null,
        dev.cashier || null
      ]
    );
    res.json({ success: true });
  } catch (err) {
    console.error('POST /devoluciones error:', err);
    res.status(500).json({ error: 'server_error', message: err.message });
  }
});

app.use('/api', router);

app.get('*', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.sendFile(path.join(__dirname, '../index.html'));
});

// Additional API under /api prefix for cash sessions listing
router.get('/cash/sessions', async (req, res) => {
  try {
    const store = (req.query.store || 'principal');
    const limit = Math.min(Number(req.query.limit || 50), 200);
    if (OFFLINE_MODE) {
      const accountId = req.headers['x-account-id'] || 'default';
      const sessions = getOfflineData('cash_sessions', accountId).filter(s => s.store === store);
      sessions.sort((a,b) => new Date(b.opened_at) - new Date(a.opened_at));
      return res.json(sessions.slice(0, limit));
    }
    const [rows] = await req.db.query(
      'SELECT id, store, opened_at, opened_by, opening_amount, closed_at, closed_by, closing_amount, cash_sales, other_income, expenses, expected_cash, counted_cash, difference FROM cash_sessions WHERE store = ? ORDER BY opened_at DESC LIMIT ?',
      [store, limit]
    );
    const now = new Date();
    const enhanced = [];
    for (const r of rows) {
      const start = r.opened_at || new Date(0);
      const end = r.closed_at || now;
      const transferMethods = ['transfer','transferencia','nequi','daviplata'];
      let transfers = 0;
      let salesOnlyFallback = false;

      // Ventas legacy sin registros en sale_payments (evita doble conteo)
      try {
        const [sNoPay] = await req.db.query(
          `SELECT COALESCE(SUM(s.total),0) AS tot
           FROM sales s
           LEFT JOIN sale_payments sp ON sp.sale_id = s.id
           WHERE s.store = ? AND s.date >= ? AND s.date <= ? AND s.payment_method IN (?) AND sp.sale_id IS NULL`,
          [store, start, end, transferMethods]
        );
        transfers += Number((sNoPay[0] && sNoPay[0].tot) || 0) || 0;
      } catch (_) {
        salesOnlyFallback = true;
        try {
          const [s1] = await req.db.query(
            'SELECT COALESCE(SUM(total),0) AS tot FROM sales WHERE store = ? AND date >= ? AND date <= ? AND payment_method IN (?)',
            [store, start, end, transferMethods]
          );
          transfers += Number((s1[0] && s1[0].tot) || 0) || 0;
        } catch (_) {}
      }

      if (!salesOnlyFallback) {
        try {
          const [s3] = await req.db.query(
            'SELECT COALESCE(SUM(amount),0) AS tot FROM sale_payments WHERE store = ? AND date >= ? AND date <= ? AND method IN (?)',
            [store, start, end, transferMethods]
          );
          transfers += Number((s3[0] && s3[0].tot) || 0) || 0;
        } catch (_) {}
      }

      try {
        const [s2] = await req.db.query(
          'SELECT COALESCE(SUM(amount),0) AS tot FROM order_payments WHERE store = ? AND date >= ? AND date <= ? AND method IN (?)',
          [store, start, end, transferMethods]
        );
        transfers += Number((s2[0] && s2[0].tot) || 0) || 0;
      } catch (_) {}

      enhanced.push({ ...r, transfers_total: transfers });
    }
    res.json(enhanced);
  } catch (err) {
    res.status(500).json({ error: 'db_error', message: String(err && err.message || err) });
  }
});
const SERVER_VERSION = '1.0.2-fix-auth-sync';

// Ensure default users exist in global directory (Auto-repair for missing users)
async function ensureDefaultUsers() {
    if (OFFLINE_MODE) return;
    
    // Default users to ensure existence
    // Maps 'luis' and 'tecnologymaps' to account '0001' as requested
    const users = [
        { username: 'andres', password: 'andres221168', role: 'super_admin', account_id: '0000', database_name: 'pos_db_0000' },
        { username: 'tecnologymaps', password: 'tecnologymaps2025', role: 'super_admin', account_id: '0000', database_name: 'pos_db_0000' },
        { username: 'luis', password: 'luis', role: 'cashier', account_id: '0001', database_name: 'pos_db_0001' },
        { username: 'admin', password: '123', role: 'admin', account_id: 'default', database_name: process.env.DB_NAME || 'pos_db' }
    ];

    try {
        console.log('Ensuring global directory schema and default users...');

        // 1. Ensure Tables Exist (Auto-init schema if missing)
        await pool.query(`
            CREATE TABLE IF NOT EXISTS accounts (
              account_id VARCHAR(64) PRIMARY KEY,
              database_name VARCHAR(128) NOT NULL,
              status VARCHAR(20) DEFAULT 'active',
              created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            ) ENGINE=InnoDB;
        `);

        await pool.query(`
            CREATE TABLE IF NOT EXISTS users (
              id INT AUTO_INCREMENT PRIMARY KEY,
              username VARCHAR(100) NOT NULL UNIQUE,
              password_hash VARCHAR(255) NOT NULL,
              role VARCHAR(50) NOT NULL,
              account_id VARCHAR(64) NOT NULL,
              database_name VARCHAR(128) NOT NULL,
              status VARCHAR(20) DEFAULT 'active',
              created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
              INDEX idx_user_account (account_id),
              FOREIGN KEY (account_id) REFERENCES accounts(account_id)
            ) ENGINE=InnoDB;
        `);
        
        // 2. Ensure default accounts exist
        await pool.query('INSERT IGNORE INTO accounts (account_id, database_name) VALUES (?, ?)', ['default', process.env.DB_NAME || 'pos_db']);
        await pool.query('INSERT IGNORE INTO accounts (account_id, database_name) VALUES (?, ?)', ['0000', 'pos_db_0000']);
        await pool.query('INSERT IGNORE INTO accounts (account_id, database_name) VALUES (?, ?)', ['0001', 'pos_db_0001']);

        // 3. Ensure users exist or update them
        for (const user of users) {
            // Check if user exists
            const [rows] = await pool.query('SELECT id, account_id FROM users WHERE username = ?', [user.username]);
            
            const hash = hashPassword(user.password);

            if (rows.length === 0) {
                console.log(`Creating default user: ${user.username} in account ${user.account_id}`);
                
                await pool.query(
                    'INSERT INTO users (username, password_hash, role, account_id, database_name) VALUES (?, ?, ?, ?, ?)',
                    [user.username, hash, user.role, user.account_id, user.database_name]
                );
            } else {
                // User exists, enforce default configuration (account + password)
                // This ensures defaults always have the correct password hash and account
                console.log(`Enforcing default user config for ${user.username}`);
                await pool.query(
                    'UPDATE users SET account_id = ?, database_name = ?, password_hash = ? WHERE username = ?',
                    [user.account_id, user.database_name, hash, user.username]
                );
            }
            
            // Also ensure the tenant DB exists for these users
            if (user.account_id !== 'default') {
                try {
                    await createTenantDB(user.account_id);
                } catch (e) {
                    console.warn(`Error ensuring DB for ${user.account_id}:`, e.message);
                }
            }
        }
    } catch (err) {
        console.error('Error ensuring default users/schema:', err);
    }
}

app.listen(PORT, '0.0.0.0', async () => {
  console.log(`Server running on port ${PORT}`);
  console.log(`Server Version: ${SERVER_VERSION}`);
  console.log(`Environment: ${process.env.NODE_ENV}`);
  
  // Initialize default users
  await ensureDefaultUsers();
});
router.get('/auth/me', async (req, res) => {
  try {
    const auth = req.headers['authorization'];
    if (!auth || !auth.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'no_token' });
    }
    const payload = verifyToken(auth.slice(7));
    if (!payload) return res.status(401).json({ error: 'invalid_token' });
    let name = payload.username;
    let store = 'principal';
    try {
      if (!OFFLINE_MODE) {
        if (payload.account_id && payload.account_id !== 'default') {
          try { await createTenantDB(payload.account_id); } catch (_) {}
        }
        const tenantDb = await getTenantConnection(payload.account_id || 'default');
        const [rows] = await tenantDb.query('SELECT name, store FROM users WHERE username = ? LIMIT 1', [payload.username]);
        if (rows && rows.length) {
          if (rows[0].name) name = rows[0].name;
          if (rows[0].store) store = rows[0].store;
        }
      }
    } catch (_) {}
    res.json({ user: { username: payload.username, role: payload.role, account_id: payload.account_id, name, store } });
  } catch (err) {
    res.status(500).json({ error: 'server_error', message: String(err && err.message || err) });
  }
});
