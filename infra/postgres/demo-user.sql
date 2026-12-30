-- The documented local demo user: guest / synthetic_demo_local_only. The password is
-- public, so setup.sh adds this user on a local database only.
INSERT INTO app.users (user_id, username, password_hash, role)
VALUES ('guest', 'guest', '9185f1f33a11027752add0b2cb5c9726:ef6f30a3e0f2269b31838a8399f223b920bf4d5b558626d5f86b8e50d9df9cc85d62c6777226a8835b03ba6cb9698aaf1cdacfa8e1fa678c9805934223bbc54e', 'admin')
ON CONFLICT DO NOTHING;
