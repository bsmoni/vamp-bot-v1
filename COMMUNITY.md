# Vamp • Community commands

The [Community catalog](https://bleed.bot/commands?category=community) is a reference for the 45 slash paths, not a dependency. Vamp uses its own code, permissions and database. See [all command arguments](COMMANDS.md). Use /help command:community or ,help community for a quick list.

## Getting started

1. Back up PostgreSQL. Pull the new files and restart Vamp. Startup creates the new tables and adds the giveaway columns without replacing existing accounts.
2. [Register the changed commands](GITHUB.md#register-slash-commands-from-github) in a test server. Registration does not host or start the bot. Test on a separate app before publishing globally.
3. Use a server text channel with the default comma prefix or your server’s chosen prefix. Replace channel and member examples with actual Discord mentions or IDs. Prefix arguments are positional; use `-` to skip an optional argument. Slash options are named.
4. Use public, non-age-restricted text channels where everyone can see the channel and Vamp can send messages and embeds. Grant **Read Message History** for boards and staff actions, **Add Reactions** for voting, and **Manage Roles** for level rewards. Do not grant Administrator to the bot.

| Feature | Example | What happens |
| --- | --- | --- |
| Suggestions | `,suggest config #ideas` then `,suggest create Friday game night` | Members submit proposals and vote with reactions. |
| Confessions | `,confessions config #confessions` then **/confess** | The member gets a private form. The post is public and its author is hidden. |
| Starboard | `,starboard config #highlights 3` | Three ⭐ reactions by other people feature a message. |
| Clownboard | `,clownboard config #clownboard 3` | Three 🤡 reactions feature a message. Use only with community consent. |
| Birthdays | `,birthday config #birthdays` then `,birthday set 04-21` | Save a month and day with no birth year. Announcements use UTC. |
| Bump reminders | `,bumpreminder config #bump` | Remind members two hours after a recognized DISBOARD success message. |
| Tags | `,tags add rules Please read #rules` then `,tag rules` | Staff save reusable text. Members can use, search or browse tags. |
| Levels | `,levels config on 10 #level-ups` then `,levels roles 5 @Regular` | Enable 10 XP per minute and a safe level-five reward. |
| Giveaways | `,giveaways start 2h 3 Gift cards` | Select up to three different entrants after two hours. |

Run a configuration command without options to view settings, or with `off` to disable the feature. For example, `,starboard config off`. Manage Server is required for setup unless stated below. Some options use slash arguments rather than a separate panel. Configuration and the associated data are scoped to each server.

## Moderating posts

- **Suggestions:** Copy the Vamp message ID. Use `,suggest reply ID Thanks!`, `,suggest consider ID`, `,suggest progress ID`, `,suggest approve ID`, `,suggest deny ID` or `,suggest reset ID`. Decisions edit the original post, preserving reactions. Add an optional public note. Older posts created before this update are not tracked. The dashboard suggestion channel is the default until overridden by a community configuration.
- **Confessions:** Tell members before enabling this feature that **the server owner can identify authors**. The database retains the author's ID with the post, not the confession text. Only the owner may use `/confessions author` privately. The corresponding prefix lookup sends a DM, never a public identity. Staff may block or unblock by member ID or confession number. Manage Messages is required to delete a post. Owner-only `,confessions reset CONFIRM` disables the feature and clears its block list, not the posts. Never enter a confession in a public prefix message. `,confess` only directs users to the form.
- **Boards:** Only public, non-NSFW messages from non-bot users qualify. A board copies a text excerpt and links back to the original. No attachments are copied. The first 100 reacting accounts are checked for eligible votes. Board entries are snapshots: edits, deletions and later reaction changes do not update them. Remove the board copy directly if needed.
- **Birthdays:** `,birthday view`, `,birthday list` and `,birthday set remove` are available even when announcements are off. Entries are visible in that server. The bot checks every five minutes and announces once per UTC day, not at a guaranteed time. A Feb 29 date only matches on leap years.
- **Bumps:** A message must come from DISBOARD in the configured channel with a recognized English “bump done” embed. No auto-bumping or deletion of messages. Reminders survive restart. Only a configured, mentionable, non-managed role can be pinged; never everyone. No other pings are sent.

## Leveling and giveaways

- Level 1 starts at 0 XP. Each 100 XP adds a level. Only eligible non-command messages earn XP. Change the rate or toggle an ignored channel or role ID using `/levels config`. Use `,levels messages {user} hit level {level}!` or `,levels messages off`. Available placeholders are `{user}`, `{level}`, `{xp}` and `{server}`.
- `,levels roles` lists rewards. `,levels roles 5 off` removes a rule. Manage Roles is required for role configuration and sync. Rewards stack and are additive; lowering XP does not take roles away. The bot rechecks the original configuring member, role order and privileges before granting any reward. Use `,levels sync @member` or `,levels sync - 1` for page one of 25 accounts.
- Staff can set XP, set a level or subtract XP. Server-owner-only `,levels import CONFIRM ID=100,ID=250` accepts up to 50 current members at a time. Replace each ID with a different Discord user ID. Imports replace XP for the listed accounts only. No external bot credentials or automatic migration. `,levels reset CONFIRM` resets the whole server; supply a member after CONFIRM to target only that person. `,levels cleanup CONFIRM 1` checks 25 accounts for departed users. Coins and inventory are not affected.
- `,giveaways menu` lists active giveaways. Use the message ID for end, cancel and reroll. Use minutes or an m/h/d/w duration up to seven days. One entry per account. Reroll excludes the immediately preceding winners. The old `,giveaway 10 Prize` and `,gstart 10 Prize` formats still select one winner.

## Compatibility

Vamp implements the 45 Community slash names with comma equivalents and some shortcuts. It does not copy the other bot’s UI, support cross-server confessions from DMs, or reproduce its entire separate prefix catalog. The grouped slash commands replace /suggest, /rank, /leaderboard, /endgiveaway and /reroll. Use /suggest create, /levels rank, /levels leaderboard view, /giveaways end and /giveaways reroll instead. The old comma forms remain available.
