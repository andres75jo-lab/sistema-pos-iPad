
CREATE TABLE IF NOT EXISTS pos_db.account_directory (
    username VARCHAR(100) PRIMARY KEY,
    account_id VARCHAR(64),
    password VARCHAR(255),
    name VARCHAR(100),
    role VARCHAR(50),
    store VARCHAR(50),
    status VARCHAR(20)
);
