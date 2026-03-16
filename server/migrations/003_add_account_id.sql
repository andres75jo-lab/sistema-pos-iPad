
-- Add account_id to tables to support multi-tenancy
-- Default to 'default' for existing data

-- Products
ALTER TABLE products ADD COLUMN account_id VARCHAR(64) NOT NULL DEFAULT 'default';
-- Drop old unique key if it exists (might fail if key name differs, but standard is uniq_sku_store)
-- We use IGNORE or check schema, but standard SQL doesn't support IF EXISTS easily for keys in all DBs.
-- Assuming standard naming from init.sql
ALTER TABLE products DROP INDEX uniq_sku_store;
ALTER TABLE products ADD UNIQUE KEY uniq_sku_store_account (sku, store, account_id);

-- Sales
ALTER TABLE sales ADD COLUMN account_id VARCHAR(64) NOT NULL DEFAULT 'default';
ALTER TABLE sales ADD INDEX idx_sales_account (account_id);

-- Cash Register State
ALTER TABLE cash_register_state ADD COLUMN account_id VARCHAR(64) NOT NULL DEFAULT 'default';
ALTER TABLE cash_register_state DROP PRIMARY KEY;
ALTER TABLE cash_register_state ADD PRIMARY KEY (store, account_id);

-- Settings
ALTER TABLE settings ADD COLUMN account_id VARCHAR(64) NOT NULL DEFAULT 'default';
ALTER TABLE settings DROP PRIMARY KEY;
ALTER TABLE settings ADD PRIMARY KEY (store, account_id);

-- Notes
ALTER TABLE notes ADD COLUMN account_id VARCHAR(64) NOT NULL DEFAULT 'default';
ALTER TABLE notes ADD INDEX idx_notes_account (account_id);
