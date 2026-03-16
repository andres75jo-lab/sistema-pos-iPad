const mysql = require('mysql2/promise');
const fs = require('fs');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../server/.env') });

const dbConfig = {
  host: process.env.DB_HOST || 'localhost',
  user: process.env.DB_USER || 'tecnologymaps',
  password: process.env.DB_PASSWORD || 'tecnologymaps2025',
  port: Number(process.env.DB_PORT || 3306),
};

async function syncAllTenants() {
  console.log('Starting Multi-Tenant Database Sync...');
  let connection;
  try {
    connection = await mysql.createConnection(dbConfig);
    
    // 1. Get all tenant databases
    const [rows] = await connection.query("SHOW DATABASES LIKE 'pos_db_%'");
    let databases = rows.map(r => Object.values(r)[0]);
    
    // Check if pos_db exists (legacy default)
    const [legacy] = await connection.query("SHOW DATABASES LIKE 'pos_db'");
    if (legacy.length > 0) {
        databases.push('pos_db');
    }

    console.log(`Found ${databases.length} databases to sync:`, databases);

    // 2. Read schema
    const schemaPath = path.join(__dirname, '../server/tenant_schema.sql');
    const schemaSql = fs.readFileSync(schemaPath, 'utf8');
    const statements = schemaSql
      .split(';')
      .map(s => s.trim())
      .filter(s => s.length > 0);

    // 3. Apply schema to each DB
    for (const dbName of databases) {
      console.log(`Syncing database: ${dbName}...`);
      try {
        // Connect specifically to this database
        const dbConn = await mysql.createConnection({
            ...dbConfig,
            database: dbName
        });

        for (const statement of statements) {
            try {
                // Execute each statement (CREATE TABLE IF NOT EXISTS)
                await dbConn.query(statement);
            } catch (err) {
                // Log but continue (some statements might fail if they are inserts that violate unique keys, etc)
                // For CREATE TABLE IF NOT EXISTS, it shouldn't fail even if exists.
                console.warn(`Warning in ${dbName}: ${err.message.substring(0, 100)}`);
            }
        }
        await dbConn.end();
        console.log(`✓ Synced ${dbName}`);
      } catch (err) {
        console.error(`Error syncing ${dbName}:`, err.message);
      }
    }
    console.log('All databases synced successfully.');
  } catch (err) {
    console.error('Fatal error during sync:', err);
    process.exit(1);
  } finally {
    if (connection) await connection.end();
  }
}

syncAllTenants();
