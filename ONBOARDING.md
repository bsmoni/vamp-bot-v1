# Welcome, autoroles and announcements

Vamp uses its own black-and-white welcome cards and per-server settings. This is an independent implementation of [MEE6-style greetings](https://mee6bot.freshdesk.com/support/solutions/articles/101000529703-default-settings-for-mee6-plugins) and [Bleed-style roles](https://bleed.bot/commands?q=autorole), [system messages](https://docs.bleed.bot/configuration/messages/system) and [publishing](https://docs.bleed.bot/configuration/channels). It does not require either bot.

Pull the latest code, back up PostgreSQL, restart Vamp and [register the changed slash commands](GITHUB.md#register-slash-commands-from-github). The startup migration creates the new tables. Enable Server Members and Message Content intents. Use `,help onboarding` or `/help command:onboarding`. The examples use the default comma prefix. Use real channel and role mentions, or IDs.

## Welcome and goodbye

In a server text channel, use **Manage Server**. Choose a channel where Vamp can view, post, embed and attach files. Check these permissions if a greeting does not appear. Open **Welcome & Goodbye** in the dashboard and choose a server. Pick Welcome or Goodbye, select a primary channel and a style, and edit the message. **Embed** adds a title and footer. Use the placeholder buttons to insert a member name, server name or member count. Add up to five named HTTPS links, and optionally upload a PNG, JPG, WebP or animated GIF (up to 4 MiB, 24 million pixels including frames). Images are stored in PostgreSQL, not in a temporary CDN URL. Remove the image to restore the default card. The browser preview uses your name and does not post or ping anyone.

**Save changes** updates the next join or leave without a restart. The editor is available without Premium. Delivery options include deletion after 0–60 seconds, welcome pings and optional DMs. Choose Disabled to stop the primary post; this does not disable DMs or extra channels. Additional routes stay managed via Discord. Welcome artwork is shared with the Discord upload command; other welcome channels keep the existing banner behavior. Goodbye artwork, titles, footers and links are separate. Preview in Discord for exact formatting.

**Split deployment:** Update and restart the bot worker first, then deploy the web service using the same database. The worker creates the new tables on startup; the dashboard deliberately does not run migrations. If the dashboard deploys first, saving is disabled until the worker has run the migration and the page is reloaded. The editor adds no slash command definitions. If manually copying files from main into an existing worker with the welcome image update, copy `src/db.js`, `src/permissions.js`, `src/greetings.js`, `src/welcome-upload.js`, `src/schema.sql` and the new `src/greeting-editor.js` as one set. Back up the database and files first. Keep host environment, startup files, and local tracks unchanged.

- `,welcome add #welcome card Welcome to {server}, {user}! You’re member #{server.memberCount}.` saves a welcome card. `,welcome #welcome Welcome to {server}!` still works.
- `,welcome preview #welcome` or `/config welcome preview` shows how a greeting looks with your name. It never sends to the configured channel or pings the new member. Slash previews are private; prefix previews appear in the command channel.
- Use `,welcome add #lobby embed 30 on Hello {user}!` for a second channel. The optional number is a deletion delay from 0 to 60 seconds. Zero keeps the message. The optional on/off switch allows a ping **only to the joining member**. No role or everyone pings. Setting a new welcome route does not automatically remove other channels.
- **Custom banner or GIF:** Attach a PNG, JPEG, WebP or GIF (up to 4 MB and 24 million total pixels including animation frames) to the same message as `,welcome image`, or use `/config welcome image` with its attachment field. One image per server replaces the built-in card and appears in the primary dashboard embed when that style is selected. Existing Discord-only routes continue to use a standalone banner. The original file bytes are stored in PostgreSQL, so GIF animation works and Discord CDN links do not expire. You can upload before setting a welcome channel, but configure at least one to preview or post. Use `,welcome preview #welcome` to check and `,welcome image-remove` to restore the previously configured styles. Manage Server is required; keep Attach Files enabled for Vamp in your welcome channel. No effect on goodbye, boosts, or DM messages.
- Use `,welcome dm on Welcome to {server}, {user.name}! Please read the rules.` or `,welcome dm off`. A member's closed DMs do not prevent public welcome messages. DMs are off by default.
- `,goodbye add #goodbyes text Goodbye {user.name}!` and `,boosts add #boosts embed Thank you, {user}, for boosting {server}!` are separate. Boost announcements depend on Discord boost events or the member's first booster status change.
- Use `,welcome list`, `,welcome view #welcome`, `,welcome variables` or `,welcome remove #welcome`. Replace welcome with goodbye or boosts for those events. Removing without a channel disables all channel posts for that event, not DMs. The matching `/config welcome`, `/config goodbye` and `/config boosts` groups have add, remove, menu, view, preview and variables.
- Each event supports up to five channels, with different templates up to 400 characters each. Styles are card, embed and text. The card uses a grayscale avatar or the Vamp emblem. If generation fails Vamp uses an embed, and if attachments are disabled it sends the text. Timed deletions are best effort while the worker is online.
- Variables include `{user}`, `{user.mention}`, `{user.name}`, `{user.username}`, `{user.id}`, `{server}`, `{server.name}`, `{server.memberCount}`, `{server.id}` and `{server.boostCount}`. Member names cannot inject pings. If member notifications are disabled, `{user}` and `{user.mention}` use the display name.

## Join and self-service roles

Use **Manage Server** and **Manage Roles**. Put Vamp's role and your own role above the roles you configure. Never use staff, managed or elevated roles or roles that grant access via channel overrides. The bot rechecks the original configuring member and role privileges on assignment. Do not give Vamp Administrator.

| Action | Examples |
| --- | --- |
| Give members one or more roles | `,autorole add @Member` then `,autorole add @Player` |
| Give bots a separate role | `,autorole add @Bot bots` |
| List or remove rules | `,autorole list`, `,autorole remove @Player`, `,autorole remove @Bot bots` |
| Clear join rules as owner | `,autorole reset CONFIRM` |
| Restore a role on rejoin | `,autorole stickyrole add @Regular`, `,autorole stickyrole menu`, `,autorole stickyrole remove @Regular` |
| Reaction roles | `,autorole reactionrole add MESSAGE_ID ⭐ @Player`, `,autorole reactionrole remove MESSAGE_ID ⭐` |
| Button panels | `,autorole buttonrole add @Player #roles`, `,autorole buttonrole add @Events MESSAGE_ID`, `,autorole buttonrole remove MESSAGE_ID @Events` |
| Dropdown panels | `,autorole dropdownrole create #roles @Player`, `,autorole dropdownrole add MESSAGE_ID @Events`, `,autorole dropdownrole remove MESSAGE_ID @Events` |

The first member role is the dashboard's primary role. Additional roles are managed in Discord. Use up to ten join roles per audience and ten sticky roles. Assignments wait for membership screening. The bot must be online when the member leaves for sticky restoration. A saved role snapshot lasts up to 90 days and is consumed on return. Removing a rule does not take roles from current members. The existing moderation command `,stickyrole add @member @role` remains separate from the server-wide rule.

Use `menu` on any role group to see its current rules and panel IDs. Reaction roles use one Unicode emoji per role. Run the command in the source channel, specify the channel, or use a Discord message link. Grant Read Message History, Manage Messages and Add Reactions there. Button and dropdown controls are only added to Vamp-created role panels. They toggle one role at a time, up to 25 choices per panel. Shorthand prefixes include `,buttonrole`, `,dropdownrole` and `,reactionrole`. The original `/rolepanel` remains separate.

## Announcements

- `,announce preview #news Update | We’re opening Friday!` previews a draft. `,announce #news Update | We’re opening Friday!` posts it. The title before the vertical bar is optional. Staff need Manage Server and permission to post in the target channel. Pings are disabled. Use `/announce` with named options or `,announcement` as a shortcut.
- `,announce publish #news Update | We’re opening Friday!` posts and publishes to following servers. Only use this with a Discord Announcement channel. If publishing fails, the original post remains and Vamp returns a link.
- `,automation publisher add #news` opts a channel into publishing new staff messages to followers. `,automation publisher menu` lists channels. `,automation publisher remove #news` stops future publishing. The limit is five channels. Staff and Vamp need Send Messages and Manage Messages there. Only eligible original posts by staff are published automatically. Replies, bots and webhooks are skipped. Vamp's own `/announce` posts only publish with an explicit publish option.
- Publication to followers is not a mass DM or a broadcast to every server using Vamp. Test with a private test server before enabling it.

These are local bot features, not copies of the other bots' interfaces. The commands do not automatically register or bring the bot online.
