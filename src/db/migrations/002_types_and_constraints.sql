-- Exact money instead of floating point.
ALTER TABLE wallets ALTER COLUMN balance TYPE numeric(14, 2) USING round(coalesce(balance, 0)::numeric, 2);
ALTER TABLE wallets ALTER COLUMN balance SET DEFAULT 0, ALTER COLUMN balance SET NOT NULL;
ALTER TABLE history ALTER COLUMN amount TYPE numeric(14, 2) USING round(coalesce(amount, 0)::numeric, 2);
ALTER TABLE history ALTER COLUMN amount SET NOT NULL;
ALTER TABLE transactions ALTER COLUMN amount TYPE numeric(14, 2) USING round(coalesce(amount, 0)::numeric, 2);
ALTER TABLE transactions ALTER COLUMN amount SET NOT NULL;

-- Real timestamps instead of locale-formatted text, which sorted alphabetically.
ALTER TABLE history ALTER COLUMN date TYPE timestamptz USING date::timestamptz;
ALTER TABLE history ALTER COLUMN date SET DEFAULT now();
ALTER TABLE messages ALTER COLUMN send_date TYPE timestamptz USING send_date::timestamptz;
ALTER TABLE messages ALTER COLUMN send_date SET DEFAULT now();

UPDATE users SET is_verify = false WHERE is_verify IS NULL;
ALTER TABLE users ALTER COLUMN is_verify SET DEFAULT false, ALTER COLUMN is_verify SET NOT NULL;

-- Balances may be negative in v1 data, so the rule applies to new writes only.
ALTER TABLE wallets ADD CONSTRAINT wallets_balance_not_negative CHECK (balance >= 0) NOT VALID;

CREATE UNIQUE INDEX users_email_key ON users (lower(email));
CREATE UNIQUE INDEX wallets_wallet_key ON wallets (wallet);
-- One chat per pair of people, whoever started it. v1 allowed A-B next to B-A: merge those first.
CREATE TEMP TABLE chat_merge ON COMMIT DROP AS
SELECT chat_id,
       min(chat_id) OVER (PARTITION BY least(user1_id, user2_id), greatest(user1_id, user2_id)) AS keep_id
FROM chat;
UPDATE messages m SET chat_id = c.keep_id FROM chat_merge c WHERE m.chat_id = c.chat_id AND c.chat_id <> c.keep_id;
DELETE FROM chat USING chat_merge c WHERE chat.chat_id = c.chat_id AND c.chat_id <> c.keep_id;
CREATE UNIQUE INDEX chat_pair_key ON chat (least(user1_id, user2_id), greatest(user1_id, user2_id));

CREATE INDEX history_wallet_date_idx ON history (wallet_id, date DESC);
CREATE INDEX history_transact_idx ON history (transact_id);
CREATE INDEX messages_chat_date_idx ON messages (chat_id, send_date DESC);
CREATE INDEX chat_user2_idx ON chat (user2_id);
