
-- Insert/Update users for account 0001
INSERT INTO pos_db.users (username, password, name, role, account_id, database_name, status, password_hash)
VALUES 
('luis', 'c5ff177a86e82441f93e3772da700d5f6838157fa1bfdc0bb689d7f7e55e7aba', 'admin', 'admin', '0001', 'pos_db_0001', 'active', 'c5ff177a86e82441f93e3772da700d5f6838157fa1bfdc0bb689d7f7e55e7aba'),
('mariana', 'a410b5bf29327087f83e5a424c32316c8da82978be253494f15cb4be2aa76484', 'cashier', 'cashier', '0001', 'pos_db_0001', 'active', 'a410b5bf29327087f83e5a424c32316c8da82978be253494f15cb4be2aa76484'),
('tecnologymaps@gmail.com', '1e3817f9bee771cd7d72d1b3e2d022a79370d462d06d355d01181b21257baf9b', 'tecnologymaps', 'cashier', '0001', 'pos_db_0001', 'active', '1e3817f9bee771cd7d72d1b3e2d022a79370d462d06d355d01181b21257baf9b')
ON DUPLICATE KEY UPDATE 
account_id=VALUES(account_id), database_name=VALUES(database_name), password_hash=VALUES(password_hash);

-- Insert/Update users for account 0010
INSERT INTO pos_db.users (username, password, name, role, account_id, database_name, status, password_hash)
VALUES
('l', 'acac86c0e609ca906f632b0e2dacccb2b77d22b0621f20ebece1a4835b93f6f0', 'l', 'admin', '0010', 'pos_db_0010', 'active', 'acac86c0e609ca906f632b0e2dacccb2b77d22b0621f20ebece1a4835b93f6f0')
ON DUPLICATE KEY UPDATE
account_id=VALUES(account_id), database_name=VALUES(database_name), password_hash=VALUES(password_hash);
