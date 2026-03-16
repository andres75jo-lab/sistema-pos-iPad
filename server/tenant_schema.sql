-- Esquema base para CADA Tenant (Base de datos aislada)
-- No requiere account_id porque la base de datos es exclusiva para la cuenta.

CREATE TABLE IF NOT EXISTS products (
  id INT AUTO_INCREMENT PRIMARY KEY,
  sku VARCHAR(64) NOT NULL,
  name VARCHAR(255) NOT NULL,
  category VARCHAR(128) NOT NULL,
  price DECIMAL(10,2) NOT NULL,
  cost DECIMAL(10,2) NOT NULL,
  stock DECIMAL(12,3) NOT NULL DEFAULT 0,
  stock_unit VARCHAR(8) NOT NULL DEFAULT 'unit',
  is_component TINYINT(1) NOT NULL DEFAULT 0,
  recipe_json MEDIUMTEXT NULL,
  store VARCHAR(64) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uniq_sku_store (sku, store),
  INDEX idx_store_updated (store, updated_at)
) ENGINE=InnoDB;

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


CREATE TABLE IF NOT EXISTS schema_migrations (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uniq_name (name)
);

CREATE TABLE IF NOT EXISTS sales (
  id INT AUTO_INCREMENT PRIMARY KEY,
  date DATETIME NOT NULL,
  total DECIMAL(10,2) NOT NULL,
  cashier_user VARCHAR(64) NOT NULL,
  store VARCHAR(64) NOT NULL,
  payment_method VARCHAR(32) NOT NULL,
  INDEX idx_sales_store (store),
  INDEX idx_sales_date (date)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS sale_items (
  id INT AUTO_INCREMENT PRIMARY KEY,
  sale_id INT NOT NULL,
  product_id INT NOT NULL,
  qty DECIMAL(12,3) NOT NULL,
  price DECIMAL(10,2) NOT NULL,
  cost DECIMAL(10,2) NOT NULL,
  INDEX(sale_id),
  INDEX(product_id)
) ENGINE=InnoDB;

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

CREATE TABLE IF NOT EXISTS cash_register_state (
  store VARCHAR(64) NOT NULL,
  is_open TINYINT(1) NOT NULL DEFAULT 0,
  opened_at DATETIME NULL,
  closed_at DATETIME NULL,
  opening_amount DECIMAL(10,2) NOT NULL DEFAULT 0,
  closing_amount DECIMAL(10,2) NOT NULL DEFAULT 0,
  opened_by VARCHAR(64) NULL,
  closed_by VARCHAR(64) NULL,
  PRIMARY KEY (store)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS settings (
  store VARCHAR(64) NOT NULL,
  data MEDIUMTEXT NOT NULL,
  PRIMARY KEY (store)
) ENGINE=InnoDB;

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

CREATE TABLE IF NOT EXISTS users (
    id INT AUTO_INCREMENT PRIMARY KEY,
    username VARCHAR(100) NOT NULL,
    password VARCHAR(255) NOT NULL,
    name VARCHAR(100),
    role VARCHAR(50) DEFAULT 'cashier',
    store VARCHAR(50),
    commission_rate DECIMAL(5, 2) DEFAULT 0,
    status VARCHAR(20) DEFAULT 'activo',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY unique_username (username)
);

CREATE TABLE IF NOT EXISTS customers (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    email VARCHAR(255),
    phone VARCHAR(50),
    address TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Gestiones/Notas por cliente (CRM ligero)
CREATE TABLE IF NOT EXISTS customer_gestiones (
    id INT AUTO_INCREMENT PRIMARY KEY,
    customer_id INT NOT NULL,
    type VARCHAR(32) DEFAULT 'nota',
    note TEXT NOT NULL,
    created_by VARCHAR(64),
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_customer (customer_id),
    FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS expenses (
    id INT AUTO_INCREMENT PRIMARY KEY,
    description VARCHAR(255) NOT NULL,
    amount DECIMAL(10,2) NOT NULL,
    category VARCHAR(100),
    date DATETIME DEFAULT CURRENT_TIMESTAMP,
    store VARCHAR(64)
);

CREATE TABLE IF NOT EXISTS employee_vouchers (
    id INT AUTO_INCREMENT PRIMARY KEY,
    employee_id INT,
    amount DECIMAL(10,2) NOT NULL,
    reason TEXT,
    date DATETIME DEFAULT CURRENT_TIMESTAMP,
    status VARCHAR(20) DEFAULT 'pending'
);

CREATE TABLE IF NOT EXISTS supplier_payments (
    id INT AUTO_INCREMENT PRIMARY KEY,
    supplier_name VARCHAR(255) NOT NULL,
    amount DECIMAL(10,2) NOT NULL,
    date DATETIME DEFAULT CURRENT_TIMESTAMP,
    status VARCHAR(20) DEFAULT 'paid'
);

CREATE TABLE IF NOT EXISTS payment_reminders (
    id INT AUTO_INCREMENT PRIMARY KEY,
    title VARCHAR(255) NOT NULL,
    amount DECIMAL(10,2),
    due_date DATETIME,
    is_paid TINYINT(1) DEFAULT 0
);

CREATE TABLE IF NOT EXISTS cash_movements (
    id INT AUTO_INCREMENT PRIMARY KEY,
    type VARCHAR(20) NOT NULL, -- income, expense, withdrawal, deposit
    amount DECIMAL(10,2) NOT NULL,
    description TEXT,
    user_id INT,
    date DATETIME DEFAULT CURRENT_TIMESTAMP,
    store VARCHAR(64)
);

-- Historial de sesiones de caja (aperturas/cierres)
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

-- Pedidos (Encargos)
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
CREATE TABLE IF NOT EXISTS employees (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    role VARCHAR(100),
    salary DECIMAL(10,2),
    start_date DATE,
    store VARCHAR(64),
    status VARCHAR(20) DEFAULT 'active'
);

CREATE TABLE IF NOT EXISTS attendance (
    id INT AUTO_INCREMENT PRIMARY KEY,
    employee_id INT NOT NULL,
    employee_name VARCHAR(255),
    clock_in DATETIME NOT NULL,
    clock_out DATETIME,
    store VARCHAR(64),
    INDEX idx_store_date (store, clock_in)
);

CREATE TABLE IF NOT EXISTS invoices (
    id INT AUTO_INCREMENT PRIMARY KEY,
    invoice_number VARCHAR(50) NOT NULL,
    sale_id INT,
    customer_id INT,
    total DECIMAL(10,2),
    date DATETIME DEFAULT CURRENT_TIMESTAMP,
    status VARCHAR(20) DEFAULT 'issued',
    UNIQUE KEY uniq_invoice (invoice_number)
);

INSERT INTO users (username, password, name, role, store, status) 
VALUES ('andres', '30c06f10091788eb4b87e78e9f442c8e544df88029361f40daf04d4e4363daec', 'Andres Admin', 'super_admin', 'principal', 'active');
