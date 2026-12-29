# Vamp moderation

This is an independent implementation based on the public [moderation catalog](https://bleed.bot/commands?category=moderation) and [setup guide](https://docs.bleed.bot/security/moderation). It includes the 85 listed moderation slash paths and the comma equivalents, plus prefix-only tools. Names match, but arguments, permissions and workflows are Vamp's own. See [COMMANDS.md](COMMANDS.md) for the registered names and [the command definitions](src/mod-specs.js) for the prefix shortcuts.

## Deploy safely

1. Back up PostgreSQL. Deploy the updated source, run `npm ci --ignore-scripts` and restart Vamp. On startup it creates the extra tables without replacing existing warnings. Old warning records are not retroactively turned into cases.
2. Run [Register Discord commands](https://github.com/bsmoni/vamp-bot-v1/actions) with **preview**, then **test** in a private test guild. Verify Discord permissions before choosing **global**. See [GITHUB.md](GITHUB.md). The registration job is separate from hosting.
3. Keep the bot role above the members and roles it must manage. Never grant Administrator just to make a command work. The acting moderator must also have the necessary Discord permissions. The bot checks them at execution time, including for aliases. For locks and mutes, check Manage Roles and the channel overwrites. For voice moves, check Move Members and channel visibility. For nicknames, threads, and pins, grant Manage Nicknames, Manage Threads, and Pin Messages respectively. Channel replacement also requires Manage Webhooks so Vamp can check for integrations. This permission is deliberately **not** requested by the invite.
4. Use `/logs message` in a private staff channel, or let the owner run `/config setup` to create a private log and the jail channel. The owner runs `/mute setup` separately. These commands modify channel overwrites. Review them in the test guild first. Never share a log channel with general members. To grant staff access to the jail channel, configure its permissions in Discord.
5. Try `/warn add`, `/warn list`, `/history`, and `/case view`. Test a short timeout and a temporary mute with a non-admin test account. Check that the roles, permissions, and log output are correct before enabling bulk actions.

## Commands

A server can use its configured prefix, or a mention of Vamp. Use `,help mod`, `,help mod 2` or `,help mod 3` to browse the moderation commands. Examples below use the default comma. Use Discord's fields with slash commands. In the prefix form, pass an ID or a mention, use `-` for omitted optional arguments before a later one, and put free text last.

| Task | Slash | Comma example |
| --- | --- | --- |
| Warn or review | /warn add, /warn list | `,warn @member Repeated spam`, `,warnings @member` |
| Temporary timeout | /timeout add, /timeout remove | `,timeout @member 15m Spam`, `,untimeout @member` |
| Text, image or reaction mute | /mute add, /mute image add, /mute reaction add | `,mute @member 1h`, `,imute @member 1h`, `,rmute @member 1h` |
| Release a restriction | /mute remove, /mute image remove, /mute reaction remove | `,unmute @member`, `,iunmute @member`, `,runmute @member` |
| Jail or release | /jail add, /jail remove | `,jail @member 1d Reason`, `,unjail @member` |
| Filter messages | /purge chat, /purge reactions | `,purge links 10`, `,purge bots 10`, `,purge contains 20 phrase` |
| Case notes and proof | /case notes add, /case proof add | `,notes add @member Note`, `,proof add 12 https://discord.com/channels/…` |
| Channel locks | /lockdown channel, /lockdown unlock | `,lockdown #channel`, `,unlock #channel` |
| Nickname | /rename, /forcenickname set | `,rename @member New Name`, `,forcenickname @member Name` |
| Ban with an expiry | /ban with duration | `,tempban @member 1d Rule violation` |
| Move members | /drag | `,drag @member #voice` |
| Private moderation messages | /invoke set, /invoke view, /invoke clear | `,invoke set warn dm Warning in {server}: {reason}` |

Use `m`, `h`, `d` or `w` for durations. The old `,mute @member 15 reason` remains a 15-minute timeout; use `,mute @member 15m reason` for a role mute. `,mute add` is the explicit role route. A direct Discord timeout is limited to 28 days. A moderator can add `--silent` to suppress a notification. An unsuccessful DM does not undo the action.

## Safety and differences

- A command's default Discord permissions do not replace runtime checks. Role changes are limited to safe roles and protected members cannot be targeted. Role-based restrictions are additional checks, not extra privileges. Configured roles and aliases are per server. A separate role or member allow can override a mute, jail or lock. Vamp rejects conflicts it detects instead of stripping unrelated roles. Changes made later in Discord must be reviewed by staff.
- `/case remove` and `/case removeall` delete records, **not** active punishments. They require the owner and `CONFIRM`. Notes are private. Proof is a reference to a Discord message in a channel the caller can read, not a copied attachment. Custom invoke messages are plain text with `{user}`, `{moderator}`, `{server}`, `{case}` and `{reason}`. No arbitrary scripting, embed builder or modal is used.
- Slash replies are ephemeral. For sensitive prefix lookups, Vamp sends the result by DM. The **typed prefix command itself** is still visible in the channel. Use slash commands for sensitive data. Server owners can opt in to recent deletion, edit and reaction recovery with `/moderation snipe` set to `on`. Inform members first. The bounded cache is in memory for 60 seconds, scoped to the channel, and cleared on opt-out or restart. It cannot restore deleted attachments or uncached messages.
- `/purge chat` inspects up to the most recent 100 messages and skips pinned messages, the invoking message and messages close to or beyond Discord's two-week bulk limit. Timed polls use reaction totals at the closing time; they don't prevent later reactions. Timeout and membership lists depend on available Discord data. Thread watch is for archived, unlocked public threads, not private threads.
- Bulk unban, raid response, mass role changes and other destructive actions require owner authorization and `CONFIRM`. Limits apply. Review the result and audit log if an operation fails midway. Use `/unban cancel` or `,role cancel` for active tasks. For hardbans, use Vamp's unban command as the owner to remove the protection first. The default ban deletes no messages; softbans delete one day.
- **Channel replacement is destructive.** The owner must name another channel and type `CONFIRM`. Only use a disposable channel. A clone has a new ID, and links, integrations and messages can be lost. Vamp checks for known conflicts, but cannot detect external integrations. Schedules run every 24–720 hours. Use `/channel nuke remove` to stop one. The optional archive saves only the text of pins for 30 days, not a backup. The owner can review it with `,archive ORIGINAL_CHANNEL_ID`. Do not grant Manage Webhooks if you don't want replacements enabled.
- Moderation cases, notes, evidence links, restriction settings and schedules are stored in PostgreSQL. Retain only what you need. Temporary actions and reminders require the worker to be running and the database available. The worker checks due actions about every 15 seconds, including after a restart. If the host is offline, expiry can be delayed. For a strict time limit use Discord's native timeout.

