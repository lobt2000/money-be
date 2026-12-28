-- The schema of v1. IF NOT EXISTS lets a database created by v1 be adopted without losing data.
CREATE TABLE IF NOT EXISTS wallets (
    id VARCHAR(255) PRIMARY KEY,
    balance double precision,
    wallet VARCHAR(255)
);

CREATE TABLE IF NOT EXISTS users (
    id VARCHAR(255) PRIMARY KEY,
    email VARCHAR(255) NOT NULL,
    password VARCHAR(255) NOT NULL,
    wallet_id VARCHAR(255) REFERENCES wallets (id),
    is_verify boolean
);

CREATE TABLE IF NOT EXISTS history (
    id VARCHAR(255) PRIMARY KEY,
    amount double precision,
    action VARCHAR(255) NOT NULL,
    wallet_id VARCHAR(255) NOT NULL,
    status VARCHAR(255) NOT NULL,
    date VARCHAR(255) NOT NULL,
    card VARCHAR(255),
    wallet VARCHAR(255),
    comment VARCHAR(255),
    transact_id VARCHAR(255)
);

CREATE TABLE IF NOT EXISTS transactions (
    id VARCHAR(255) PRIMARY KEY,
    reciever_id VARCHAR(255) NOT NULL,
    sender_id VARCHAR(255) NOT NULL,
    amount double precision,
    status VARCHAR(255)
);

CREATE TABLE IF NOT EXISTS chat (
    chat_id VARCHAR(255) PRIMARY KEY,
    user1_id VARCHAR(255) NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    user2_id VARCHAR(255) NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    last_message_id VARCHAR(255)
);

CREATE TABLE IF NOT EXISTS messages (
    message_id VARCHAR(255) PRIMARY KEY,
    text text NOT NULL,
    send_date VARCHAR(255) NOT NULL,
    chat_id VARCHAR(255) NOT NULL REFERENCES chat (chat_id) ON DELETE CASCADE,
    sender_id VARCHAR(255) NOT NULL
);
