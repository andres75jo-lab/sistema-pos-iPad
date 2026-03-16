-- Esquema base para pos_db con soporte de sincronización

CREATE TABLE IF NOT EXISTS products (
  id INT AUTO_INCREMENT PRIMARY KEY,
  sku VARCHAR(64) NOT NULL,
  name VARCHAR(255) NOT NULL,
  category VARCHAR(128) NOT NULL,
  price DECIMAL(10,2) NOT NULL,
  cost DECIMAL(10,2) NOT NULL,
  stock INT NOT NULL DEFAULT 0,
  store VARCHAR(64) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uniq_sku_store (sku, store),
  INDEX idx_store_updated (store, updated_at)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS sales (
  id INT AUTO_INCREMENT PRIMARY KEY,
  date DATETIME NOT NULL,
  total DECIMAL(10,2) NOT NULL,
  cashier_user VARCHAR(64) NOT NULL,
  store VARCHAR(64) NOT NULL,
  payment_method VARCHAR(32) NOT NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS sale_items (
  id INT AUTO_INCREMENT PRIMARY KEY,
  sale_id INT NOT NULL,
  product_id INT NOT NULL,
  qty INT NOT NULL,
  price DECIMAL(10,2) NOT NULL,
  cost DECIMAL(10,2) NOT NULL,
  INDEX(sale_id),
  INDEX(product_id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS cash_register_state (
  store VARCHAR(64) PRIMARY KEY,
  is_open TINYINT(1) NOT NULL DEFAULT 0,
  opened_at DATETIME NULL,
  closed_at DATETIME NULL,
  opening_amount DECIMAL(10,2) NOT NULL DEFAULT 0,
  closing_amount DECIMAL(10,2) NOT NULL DEFAULT 0,
  opened_by VARCHAR(64) NULL,
  closed_by VARCHAR(64) NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS settings (
  store VARCHAR(64) PRIMARY KEY,
  data TEXT NOT NULL
) ENGINE=InnoDB;

