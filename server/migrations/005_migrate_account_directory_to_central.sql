INSERT INTO users (username, password_hash, role, account_id, database_name, status)
SELECT username,
       IF(LENGTH(password)=64, password, SHA2(password,256)) AS password_hash,
       role,
       account_id,
       CONCAT('pos_db_', account_id) AS database_name,
       status
FROM account_directory;

DROP TABLE IF EXISTS account_directory;
