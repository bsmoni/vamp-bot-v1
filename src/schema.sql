CREATE TABLE IF NOT EXISTS guilds (
 id text PRIMARY KEY,
 settings jsonb NOT NULL DEFAULT '{}',
 revision integer NOT NULL DEFAULT 0, auto_author text,
 premium_until timestamptz, paid_until timestamptz, branded boolean NOT NULL DEFAULT false
);
-- A single persistent welcome image per server; never store expiring CDN URLs.
CREATE TABLE IF NOT EXISTS welcome_images (
 guild text PRIMARY KEY REFERENCES guilds(id) ON DELETE CASCADE,
 format text NOT NULL CHECK(format IN ('png','jpeg','gif','webp')),
 image bytea NOT NULL CHECK(octet_length(image) BETWEEN 1 AND 4194304)
);
-- Keep existing Discord uploads in welcome_images. A goodbye never reuses it.
CREATE TABLE IF NOT EXISTS goodbye_images (
 guild text PRIMARY KEY REFERENCES guilds(id) ON DELETE CASCADE,
 format text NOT NULL CHECK(format IN ('png','jpeg','gif','webp')),
 image bytea NOT NULL CHECK(octet_length(image) BETWEEN 1 AND 4194304)
);
-- Separate from guild settings so older workers can still read the settings.
CREATE TABLE IF NOT EXISTS greeting_designs (
 guild text NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
 kind text NOT NULL CHECK(kind IN ('welcome','goodbye')),
 design jsonb NOT NULL,
 PRIMARY KEY(guild,kind)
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
-- Snapshot ticket controls on creation so panel edits never change old tickets.
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS policy jsonb NOT NULL DEFAULT '{}';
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

-- All moderation records belong to a single guild. Existing warnings and locks remain intact.
CREATE TABLE IF NOT EXISTS mod_cases (
 guild text NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
 id bigint GENERATED ALWAYS AS IDENTITY, uid text NOT NULL, actor text NOT NULL,
 action text NOT NULL, reason text NOT NULL, created timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(guild,id)
);
CREATE INDEX IF NOT EXISTS mod_cases_user ON mod_cases(guild,uid,id DESC);
CREATE TABLE IF NOT EXISTS mod_notes (
 guild text NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, uid text NOT NULL, actor text NOT NULL,
 body text NOT NULL, created timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS mod_notes_user ON mod_notes(guild,uid,id DESC);
CREATE TABLE IF NOT EXISTS mod_proof (
 guild text NOT NULL, case_id bigint NOT NULL, id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 actor text NOT NULL, link text NOT NULL, channel text NOT NULL,
 FOREIGN KEY(guild,case_id) REFERENCES mod_cases(guild,id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS mod_config (
 guild text NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
 name text NOT NULL, value text NOT NULL, PRIMARY KEY(guild,name)
);
CREATE TABLE IF NOT EXISTS mod_effects (
 guild text NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
 kind text NOT NULL, uid text NOT NULL, actor text NOT NULL, value text NOT NULL DEFAULT '',
 expires timestamptz, PRIMARY KEY(guild,kind,uid)
);
CREATE INDEX IF NOT EXISTS mod_due ON mod_effects(expires) WHERE expires IS NOT NULL;
CREATE TABLE IF NOT EXISTS mod_overwrites (
 guild text NOT NULL REFERENCES guilds(id) ON DELETE CASCADE, channel text NOT NULL,
 subject text NOT NULL, kind text NOT NULL, previous jsonb NOT NULL,
 PRIMARY KEY(guild,channel,subject,kind)
);
CREATE TABLE IF NOT EXISTS mod_reminders (
 guild text NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, uid text NOT NULL, body text NOT NULL,
 due timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS mod_reminder_due ON mod_reminders(due);
CREATE TABLE IF NOT EXISTS mod_schedules (
 guild text NOT NULL REFERENCES guilds(id) ON DELETE CASCADE, channel text NOT NULL,
 actor text NOT NULL, interval_hours integer NOT NULL CHECK(interval_hours BETWEEN 24 AND 720),
 due timestamptz NOT NULL, archive boolean NOT NULL DEFAULT false, body text NOT NULL DEFAULT '',
 PRIMARY KEY(guild,channel)
);
CREATE INDEX IF NOT EXISTS mod_schedules_due ON mod_schedules(due);
CREATE TABLE IF NOT EXISTS mod_pins (
 guild text NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
 channel text NOT NULL, message text NOT NULL, author text NOT NULL, body text NOT NULL,
 created timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(guild,channel,message)
);
-- Guild-scoped community data. Keep it separate from dashboard-managed settings.
CREATE TABLE IF NOT EXISTS community_options (
 guild text NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
 feature text NOT NULL, data jsonb NOT NULL DEFAULT '{}', PRIMARY KEY(guild,feature)
);
CREATE TABLE IF NOT EXISTS community_tags (
 guild text NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
 name text NOT NULL, body text NOT NULL, PRIMARY KEY(guild,name)
);
CREATE TABLE IF NOT EXISTS community_birthdays (
 guild text NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
 uid text NOT NULL, birthday text NOT NULL, PRIMARY KEY(guild,uid)
);
CREATE INDEX IF NOT EXISTS community_birthdays_day ON community_birthdays(guild,birthday);
CREATE TABLE IF NOT EXISTS community_posts (
 guild text NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
 kind text NOT NULL, message text NOT NULL, channel text NOT NULL, uid text NOT NULL,
 number bigint GENERATED ALWAYS AS IDENTITY, body text NOT NULL DEFAULT '',
 status text NOT NULL DEFAULT 'Open', created timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(guild,message), UNIQUE(guild,number)
);
CREATE INDEX IF NOT EXISTS community_recent ON community_posts(guild,kind,uid,created DESC);
CREATE TABLE IF NOT EXISTS community_blocks (
 guild text NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
 uid text NOT NULL, PRIMARY KEY(guild,uid)
);
CREATE TABLE IF NOT EXISTS community_board_posts (
 guild text NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
 kind text NOT NULL, source text NOT NULL, destination text NOT NULL, message text,
 PRIMARY KEY(guild,kind,source)
);
CREATE TABLE IF NOT EXISTS community_bumps (
 guild text PRIMARY KEY REFERENCES guilds(id) ON DELETE CASCADE,
 message text NOT NULL, due timestamptz NOT NULL, sent boolean NOT NULL DEFAULT false
);
CREATE TABLE IF NOT EXISTS community_rewards (
 guild text NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
 level integer NOT NULL, role text NOT NULL, actor text NOT NULL, PRIMARY KEY(guild,level)
);
ALTER TABLE draws ADD COLUMN IF NOT EXISTS winner_count integer NOT NULL DEFAULT 1 CHECK(winner_count BETWEEN 1 AND 20);
ALTER TABLE draws ADD COLUMN IF NOT EXISTS winners text[] NOT NULL DEFAULT '{}';

-- Guild-scoped welcome, role and announcement automation.
CREATE TABLE IF NOT EXISTS announcement_publishers (
 guild text NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
 channel text NOT NULL, actor text NOT NULL, PRIMARY KEY(guild,channel)
);
CREATE TABLE IF NOT EXISTS auto_roles (
 guild text NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
 kind text NOT NULL CHECK(kind IN ('members','bots','sticky')),
 role text NOT NULL, actor text NOT NULL, PRIMARY KEY(guild,kind,role)
);
CREATE TABLE IF NOT EXISTS auto_role_restore (
 guild text NOT NULL, uid text NOT NULL, role text NOT NULL,
 kind text NOT NULL DEFAULT 'sticky', recorded timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(guild,uid,role), FOREIGN KEY(guild,kind,role) REFERENCES auto_roles(guild,kind,role) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS auto_role_controls (
 guild text NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
 kind text NOT NULL CHECK(kind IN ('button','dropdown','reaction')), channel text NOT NULL, message text NOT NULL,
 role text NOT NULL, actor text NOT NULL, emoji text NOT NULL DEFAULT '',
 PRIMARY KEY (guild,message,role), UNIQUE(guild,message,kind,emoji,role)
);
CREATE INDEX IF NOT EXISTS auto_role_events ON auto_role_controls(guild,channel,message,emoji);
CREATE UNIQUE INDEX IF NOT EXISTS unique_role_emoji ON auto_role_controls(guild,message,emoji) WHERE kind='reaction';
