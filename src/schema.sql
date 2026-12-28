CREATE TABLE IF NOT EXISTS guilds (
 id text PRIMARY KEY,
 settings jsonb NOT NULL DEFAULT '{}',
 revision integer NOT NULL DEFAULT 0, auto_author text,
 premium_until timestamptz, paid_until timestamptz, branded boolean NOT NULL DEFAULT false
);
CREATE TABLE IF NOT EXISTS responses (
 guild text NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
 name text NOT NULL, body text NOT NULL, PRIMARY KEY(guild,name)
);
CREATE TABLE IF NOT EXISTS accounts (
 guild text NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
 uid text NOT NULL, xp integer NOT NULL DEFAULT 0 CHECK(xp>=0),
 coins integer NOT NULL DEFAULT 0 CHECK(coins>=0),
 last_xp timestamptz, last_daily timestamptz, last_work timestamptz,
 PRIMARY KEY(guild,uid)
);
CREATE TABLE IF NOT EXISTS inventory (
 guild text NOT NULL, uid text NOT NULL, item text NOT NULL, qty integer NOT NULL DEFAULT 1,
 PRIMARY KEY(guild,uid,item), FOREIGN KEY(guild,uid) REFERENCES accounts(guild,uid) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS warnings (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 guild text NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
 uid text NOT NULL, moderator text NOT NULL, reason text NOT NULL, created timestamptz DEFAULT now()
);
CREATE INDEX IF NOT EXISTS warnings_lookup ON warnings(guild,uid,id DESC);
CREATE TABLE IF NOT EXISTS tickets (
 guild text NOT NULL REFERENCES guilds(id) ON DELETE CASCADE, uid text NOT NULL,
 channel text UNIQUE, staff text NOT NULL, category text NOT NULL, claimant text,
 closing boolean NOT NULL DEFAULT false, created timestamptz DEFAULT now(),
 route text NOT NULL DEFAULT 'default', PRIMARY KEY(guild,uid,route)
);
CREATE TABLE IF NOT EXISTS panels (
 guild text NOT NULL REFERENCES guilds(id) ON DELETE CASCADE, message text PRIMARY KEY,
 channel text NOT NULL, kind text NOT NULL, role text, author text NOT NULL, data jsonb
);
CREATE TABLE IF NOT EXISTS draws (
 guild text NOT NULL REFERENCES guilds(id) ON DELETE CASCADE, message text PRIMARY KEY,
 channel text NOT NULL, prize text NOT NULL, ends timestamptz NOT NULL, winner text,
 finalized boolean NOT NULL DEFAULT false, published boolean NOT NULL DEFAULT false
);
CREATE INDEX IF NOT EXISTS draw_due ON draws(ends) WHERE NOT published;
CREATE TABLE IF NOT EXISTS entries (
 message text NOT NULL REFERENCES draws(message) ON DELETE CASCADE,
 uid text NOT NULL, PRIMARY KEY(message,uid)
);
CREATE TABLE IF NOT EXISTS rooms (
 guild text NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
 channel text PRIMARY KEY, uid text NOT NULL, renamed timestamptz, join_role text, role_author text, UNIQUE(guild,uid)
);
CREATE TABLE IF NOT EXISTS sessions (
 hash text PRIMARY KEY, guilds text[] NOT NULL, uid text NOT NULL, username text NOT NULL,
 csrf text NOT NULL, expires timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS audit (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 guild text NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
 actor text NOT NULL, action text NOT NULL, created timestamptz DEFAULT now()
);
CREATE INDEX IF NOT EXISTS audit_guild ON audit(guild,id DESC);
CREATE TABLE IF NOT EXISTS locks (
 guild text NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
 channel text PRIMARY KEY, previous boolean
);
CREATE TABLE IF NOT EXISTS voice_setup (
 guild text PRIMARY KEY REFERENCES guilds(id) ON DELETE CASCADE, category text, lobby text, interface text
);
CREATE TABLE IF NOT EXISTS voice_roles (
 guild text NOT NULL REFERENCES guilds(id) ON DELETE CASCADE, channel text NOT NULL, uid text NOT NULL, role text NOT NULL, PRIMARY KEY(guild,channel,uid,role)
);
-- Paid access is keyed by the subscriber, not the guild where checkout started.
CREATE TABLE IF NOT EXISTS subscribers (
 uid text PRIMARY KEY, app text NOT NULL, sku text NOT NULL,
 checked_at timestamptz NOT NULL DEFAULT now(), paid_until timestamptz
);
CREATE TABLE IF NOT EXISTS premium_links (
 guild text PRIMARY KEY REFERENCES guilds(id) ON DELETE CASCADE,
 uid text NOT NULL REFERENCES subscribers(uid) ON DELETE CASCADE,
 verified_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS premium_links_uid ON premium_links(uid);
CREATE TABLE IF NOT EXISTS shortcuts (
  guild text NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
  name text NOT NULL, template text NOT NULL, PRIMARY KEY(guild,name)
);
ALTER TABLE draws ADD COLUMN IF NOT EXISTS canceled boolean NOT NULL DEFAULT false;
