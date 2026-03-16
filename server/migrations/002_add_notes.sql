-- Agregar tabla de notas por tienda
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

