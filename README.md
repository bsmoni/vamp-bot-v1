# Vamp V2 • Discord bot and server dashboard

A powerful, all-in-one Discord assistant built for every server.

Node.js 24, discord.js 14, PostgreSQL, Express, Discord OAuth2, and local audio via FFmpeg. One application for many servers. Default prefix: a single comma. No bot token is included. This source is not already installed, hosted or monetized.
[Edit commands in GitHub](GITHUB.md) · [Command list](COMMANDS.md) · [Moderation](MODERATION.md) · [Community](COMMUNITY.md) · [Welcome, roles and announcements](ONBOARDING.md) · [Music setup](tracks/README.md) · [Free hosting guide](HOSTING.md)


## First look (no secrets or Discord account required)

Install [Node.js 24 LTS](https://nodejs.org/). Open a terminal in this folder. Run:

```sh
npm ci --ignore-scripts
npm run preview
```

Open http://127.0.0.1:3090 in a browser. This separate loopback-only simulation uses fake servers. Choose **After Hours** for the Premium editor. It never talks to Discord, and all changes vanish on restart. Stop with Ctrl+C. Do not expose this preview process publicly. For the real bot, run start instead of preview.

## 1. Discord application

1. Open https://discord.com/developers/applications and choose **New Application**. Use Vamp or your existing Vamp app. Upload **public/avatar.png** as the bot avatar. Copy the **Application ID** from General Information.
2. Under **Bot**, enable **Server Members Intent** (welcome, goodbye, autoroles, member data) and **Message Content Intent** (comma commands, link and spam filters). Presence is not needed. For verified apps, request the necessary approvals before deployment. Keep the bot private during testing. Enable Public Bot when ready for other people to invite it.
3. Under **Installation**, enable **Guild Install** with **bot** and **applications.commands**. Use the generated invite from npm run check, not Administrator. Disable user installation for this project. Leave Interactions Endpoint URL empty: the bot listens through the gateway.
4. In **OAuth2**, add the exact redirect URL. Local: **http://localhost:3000/auth/callback**. Public: **https://YOUR-HOSTNAME/auth/callback**. No trailing slash. Save. Copy the OAuth2 **Client Secret**, not the public key.
5. In **Bot**, get the bot token. Resetting invalidates the old one. Put secrets only in your private .env file. Never send them in chat, commit them, or upload .env publicly. Copy .env.example to .env. Set DISCORD_CLIENT_ID, DISCORD_CLIENT_SECRET and DISCORD_TOKEN. For first launch set TEST_GUILD_ID to your private server's ID (Developer Mode → Copy Server ID).
6. After installing, place Vamp's role above roles and members it needs to manage, but below your own highest staff role. Give it access to intended channels. Don't grant it Administrator. For tickets, create a staff role, ticket categories and a separate private transcript channel. Make sure your staff role can manage the target categories and assign the support role.

## 2. Launch

**Free cloud:** follow [HOSTING.md](HOSTING.md) for Oracle Always Free, a free hostname, automatic restart, HTTPS and backups. You can skip the local section.

**Local PC:** install PostgreSQL 17+ and FFmpeg (available on PATH). In pgAdmin, connect as your database admin. In the Query Tool on a fresh database server, run each statement separately, substituting a private random hex password:

```sql
CREATE ROLE vamp LOGIN PASSWORD 'REPLACE_WITH_RANDOM_HEX';
CREATE DATABASE vamp OWNER vamp;
```

In .env set DATABASE_URL=postgresql://vamp:YOUR_HEX_PASSWORD@127.0.0.1:5432/vamp and PUBLIC_URL=http://localhost:3000. Keep TRUST_PROXY=0. If using Windows, copy the example with PowerShell: Copy-Item .env.example .env. Use your editor to save the file as UTF-8. Then:

```sh
npm ci --ignore-scripts
npm run check
npm run register
npm start
```

The first run creates tables automatically in the empty database. Copy the printed invite URL to your browser and add Vamp to your test server. Try /ping and ,help. Open http://localhost:3000 and sign in. Use localhost, not 127.0.0.1, for this redirect. /health returns ready only when the database and gateway are connected. The PC must stay awake with the process running. A local dashboard is not publicly reachable. Use only one worker per app and database.

**GitHub option:** See [Register slash commands from GitHub](GITHUB.md#register-slash-commands-from-github) to preview or publish with a manual workflow. For a local preview, run `npm run register -- --dry-run`.

**Going public:** registration replaces the full set of commands for that app and scope. Use a dedicated app. With TEST_GUILD_ID still set, run npm run register -- --clear-test to remove only test commands. Remove TEST_GUILD_ID from .env, then run npm run register for global registration. In Docker replace npm run with sudo docker compose run --rm vamp npm run. No need to register on every boot. Public Bot, guild install and any Discord verification/intent approvals are separate from registration.

## 3. Configure your community

* **VoiceMaster:** In a server text channel run /voicemaster setup or ,vm setup with Manage Server, Manage Channels and Manage Roles. It creates a Vamp Voice category, #voice-controls and the Join to Create lobby. Joining creates a temporary room, moves the member and posts controls. An existing owned room is reused. The dashboard's VoiceMaster page controls the default name, limit, bitrate, region and per-room panel. /voicemaster menu links there. /join-to-create setup is an alias. /join-to-create panel posts a fresh control panel. /voicemaster reset requires RESET and refuses occupied temporary rooms; it removes only tracked setup channels, never an arbitrary selected lobby. Keep #voice-controls dedicated to this purpose.
* **Community:** See [setup examples and permissions](COMMUNITY.md) for the 45 Community paths. Use /help command:community or ,help community. Confessions are off by default. Only the server owner can identify an author, and the form warns the author before submission.
* **Moderation:** See [setup, permissions and safety](MODERATION.md). Run /config setup and /mute setup as the owner in a test server. Slash moderation replies are private. Bulk actions have additional safeguards.
* **Tickets:** On the dashboard pick a server → Ticket panels → choose a public text channel, title and instructions. Add one to 25 unique ticket types. Choose a private category and support role per type. Post another panel in a different channel as needed. Members can have one open ticket per panel option. /tickets panel posts a single-option dropdown for the configured default route. /tickets open uses that default. Staff can claim, and the opener or staff can close. Closing uploads the latest 100 messages as plain text if the private log is configured; not attachment contents. No log means no transcript. A configured but unavailable log blocks closing, until a new log is chosen or logging is intentionally turned off. Deleting a panel does not delete open tickets.
* **Security:** Turn filters on only after checking the server's policy. Link filtering is pattern-based, not a malware scanner. Spam filtering deletes excess messages and attempts a one-minute timeout. Raid detection alerts staff; it does not mass-ban. Message edit/delete logs use IDs, not message text. /lockdown denies @everyone Send Messages; explicit role overrides may still allow it. /unlock restores the old setting.
* **Welcome and announcements:** Use **Welcome & Goodbye** on the dashboard to edit the primary channels, preview embeds, upload separate greeting images or GIFs and add social buttons. See [examples and permissions](ONBOARDING.md) for custom greeting cards and uploaded welcome images/GIFs, welcome DMs, goodbye and boost messages, announcements and publisher settings. Use /config welcome preview or ,welcome preview before enabling member pings.
* **Roles:** /rolepanel posts a self-assignment button. Use a low, non-managed role with no elevated permissions or channel-specific grants. /autorole add sets a safe new-member role. See [role setup](ONBOARDING.md#join-and-self-service-roles) for multiple join roles, sticky roles, buttons, reaction roles and dropdowns. Vamp checks the original assigning staff member again at runtime.
* **Custom commands:** ,custom rules Welcome to {server}, {user}! then ,rules or /run name:rules. Use {args} to include text after the command. These are text templates, not executable code. The default limit is 10 per server. Set different replies, prefixes and channels per guild.
* **Music:** Put permitted audio in tracks/. Run /tracks and /play query:filename. Use /queue view, /queue pause, /queue resume, /skip or /stop. Title and artist search and YouTube link matching use only your approved catalog. No audio downloaded from URLs. Empty by default. The host must allow outbound voice UDP. Playback queues are in memory, not restored after restart.

## 4. Enable Premium

The app uses **Discord Premium Apps**, not private card collection. First complete Discord's eligibility, verification, team, payout and policy onboarding. In the Developer Portal go to Monetization → Manage SKUs → Create SKU → **User Subscription**. Select a monthly price, add your benefits, publish to **Store & API**, and put the ID in PREMIUM_SKU_ID. Restart Vamp. Do not reuse a guild SKU. Until you complete this, checkout is disabled. No price is hard-coded.

In the dashboard, click **Subscribe on Discord** and complete checkout under the same account you use to sign in. Click **Check purchase** to refresh. Discord handles payment, renewal and cancellation. A redirect alone never grants access. Publish your support contact, terms and privacy notice before selling. Test with Discord test entitlements first.

Personal Premium follows the buyer everywhere Vamp is installed. Use **Invite to another server**, select a server you manage and click **Reload servers**. If it was created after sign-in, sign in again. Select the server, then click **Activate this server** to share benefits. Repeat for additional servers. No extra purchase is required. Only one subscriber can activate a given server at a time. A subscriber can unlink a server without canceling their subscription. Management actions require Manage Server. Vamp periodically rechecks both the subscription and server permissions, and removes links on expiry or loss of management rights.

On migration, back up PostgreSQL first. V1 guild grants keep their stored expiration. V2 does not convert existing purchases or renew guild SKUs: resolve any existing subscriptions in Discord before switching plans. The new tables are created at startup.

Personal Premium unlocks /profile and /voicemaster ghost and unghost, subject to room permissions. Activating a server shares these perks and unlocks /style, 100 custom commands, and server-specific avatar, nickname and embed styling. Upload a static PNG/JPEG/WebP up to 1 MB and 4 megapixels. Use the included public/avatar.png for testing. This calls the guild member endpoint, never the global bot profile. Discord may limit profile updates. On expiry, Vamp attempts to reset its server avatar and nickname and disables premium commands. Existing custom commands above the free limit are retained; new ones require capacity.

For an owner-controlled test grant, run npm run premium -- SERVER_ID 7 (or 0 to remove the grant). This is operator-only, not a customer billing flow. It cannot cancel a paid subscription.

## 5. What to test before inviting the public

* Run npm test. For PostgreSQL tests, set TEST_DATABASE_URL to a disposable database with permission to create schemas. The tests create and remove temporary schemas. Without it the database tests are skipped.
* Confirm the comma, mention and slash formats work, a regular user cannot ban or change settings, and a moderator cannot target someone above them. Verify two test servers have separate replies, XP and balances.
* Post two panels and try each as a regular member. Check channel visibility from a second account, claim the ticket and confirm the transcript arrives in the intended private staff channel.
* Join the voice lobby, change the room name, test claim and transfer, and exit. Confirm it disappears. Check role cleanup and Discord server bitrate limits. Verify voice playback with your own allowed audio.
* Sign in with a non-admin and confirm no servers are editable. Test a Discord subscription entitlement and removal. Do not rely on test grants as proof of checkout.
* Bot logs: npm start locally or sudo docker compose logs --tail=100 vamp in Docker. Don't post raw logs containing personal data. See [COMMANDS.md](COMMANDS.md) for the full command map and [HOSTING.md](HOSTING.md) for operations.

## V2 boundaries

Independent implementation, not a copy of another bot's code. Bleed-style command names cover selected functionality only. No advanced anti-nuke, social feeds, scripting language, third-party music integrations or automatic sharding. VoiceMaster supports the 19 documented command names, not every setting or tier. No separate public/private category routing, random room, custom role-based locks, or scripted interface. Role overwrites and Discord administrator access still apply. Temporary room controls act only on the active room. Slash interactions and prefix commands are supported in ordinary server text channels, not DMs or threads. Voice panel buttons also work in temporary room chat. Prefix messages are visible to the channel. Use slash commands for private moderation replies. Sensitive prefix lookups are sent by DM.

Greeting settings (including social links and one uploaded image per event per guild, removable in the dashboard or with `,welcome image-remove` for welcomes), publisher channels, automatic role rules and role panel entries are stored per guild. Sticky-role departure records are retained for up to 90 days or until the member returns. Community data includes server-specific tags, birthdays (month and day only), suggestions and author IDs, confession author IDs (not confession text), blocks, reaction board links and reminder schedules. See [Community](COMMUNITY.md) before enabling these features. The dashboard stores server IDs, settings, role/channel IDs, custom text, activity, warnings, moderation cases, notes, proof links, schedules, restrictions, XP, coins, inventory, ticket metadata, voice state and subscription status in PostgreSQL. OAuth sessions expire in eight hours. Access tokens are used for sign-in only. Ticket transcript content is sent to Discord, not stored by Vamp in PostgreSQL. Audit rows, saved pin text and published giveaways are pruned after 30 days. Other records persist until removed by the operator. Remove a departed server's data by deleting its row in guilds after confirming the ID and backup; dependent rows cascade. Review privacy and retention before launch.
