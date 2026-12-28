# Vamp V2 command reference

Use @Vamp followed by a command, or use / with Discord options, or replace it with the server prefix (default comma) and give arguments in order. Angle brackets are required, square brackets are optional. Use mentions or IDs for member/role/channel options. Use spaces inside a final text argument. For example: `,vm name Midnight Lounge`, `,vm permit @member`, `,vm limit 5`, `,jtc setup`.

**Premium:** /profile, /style, /voicemaster ghost and unghost. **Server management:** always use a staff role for moderation, panel setup and configuration. Prefix responses are public.

## Quick aliases for comma commands

`,vm` → `,voicemaster` · `,alias` → `,config-alias` · `,guildinfo` → `,serverinfo` · `,memberinfo` → `,userinfo` · `,bot` → `,botinfo` · `,mc` → `,membercount` · `,coinflip` → `,flip` · `,q` → `,queue` · `,jtc` → `,join-to-create` · `,joincreate` → `,join-to-create` · `,mute` → `,timeout` · `,unmute` → `,untimeout` · `,clear` → `,purge` · `,av` → `,avatar` · `,ui` → `,userinfo` · `,si` → `,serverinfo` · `,lb` → `,leaderboard` · `,bal` → `,balance` · `,gstart` → `,giveaway` · `,gend` → `,endgiveaway` · `,greroll` → `,reroll` · `,np` → `,nowplaying` · `,lock` → `,lockdown` · `,open` → `,ticket`

## Commands

- `/8ball <question>` — Ask a question
- `/about [args]` — Learn about Vamp
- `/alias-add <shortcut> <command>` — Add a shortcut to a built-in command
- `/alias-menu` — List server shortcuts
- `/alias-remove <shortcut>` — Remove a server shortcut
- `/autorole add <role>` — Assign a safe role to new members
- `/autorole remove` — Stop automatic role assignment
- `/avatar [user]` — Show an avatar
- `/balance [user]` — Show server coins
- `/ban <user> [reason]` — Ban a member
- `/banner [user]` — Show a member’s profile banner
- `/botinfo` — Show Vamp version, uptime and server count
- `/buy <item>` — Buy an item
- `/channelinfo [channel]` — Show information about a visible text channel
- `/choose <choices>` — Pick a random option
- `/claim` — Claim this support ticket
- `/clearwarnings <user>` — Clear warnings for one member
- `/close` — Archive and close this ticket
- `/config alias add <shortcut> <command>` — Add a shortcut to a built-in command
- `/config alias remove <shortcut>` — Remove a server shortcut
- `/config alias menu` — List server shortcuts
- `/config welcome add <channel> [text]` — Choose a welcome channel and optional message
- `/config welcome remove` — Turn off welcome messages
- `/config goodbye add <channel> [text]` — Choose a goodbye channel and optional message
- `/config goodbye remove` — Turn off goodbye messages
- `/custom <name> <reply>` — Create or update a custom reply
- `/customs` — List server commands
- `/daily` — Claim 100 coins every 24 hours
- `/dashboard` — Open server settings
- `/eco daily` — Claim 100 coins every 24 hours
- `/eco work` — Earn 25 coins each hour
- `/eco shop` — Show collectible items
- `/eco balance [user]` — Show server coins
- `/eco pay <user> <amount>` — Send coins to another member
- `/eco buy <item>` — Buy an item
- `/eco inventory` — View your collectibles
- `/embed <title> <text>` — Send a formatted message
- `/endgiveaway <message>` — End a giveaway early
- `/flip` — Flip a coin
- `/giveaway <minutes> <prize>` — Run a giveaway
- `/giveaway-cancel <message>` — Cancel a giveaway without selecting a winner
- `/giveaways menu` — List active giveaways in visible channels
- `/giveaways cancel <message>` — Cancel a giveaway without selecting a winner
- `/giveaways start <minutes> <prize>` — Run a giveaway
- `/giveaways end <message>` — End a giveaway early
- `/giveaways reroll <message>` — Draw a different winner
- `/giveaways-menu` — List active giveaways in visible channels
- `/goodbye <channel> [text]` — Choose a goodbye channel and optional message
- `/help [command]` — Browse commands or look up one command
- `/inventory` — View your collectibles
- `/invite` — Get the public server invite
- `/join-to-create setup` — Create a Join to Create lobby and control panel
- `/join-to-create menu` — Show server settings and the dashboard link
- `/join-to-create reset <confirm>` — Remove VoiceMaster setup and empty rooms
- `/join-to-create config` — Show server settings and the dashboard link
- `/join-to-create panel` — Post room controls here
- `/kick <user> [reason]` — Remove a member
- `/leaderboard` — Top ten members by XP
- `/levels rank [user]` — Show level and XP
- `/levels leaderboard view` — Top ten members by XP
- `/lockdown` — Block @everyone from sending in this channel
- `/logs message <channel>` — Set a private event log channel
- `/membercount` — Show this server’s member count
- `/noautorole` — Stop automatic role assignment
- `/nogoodbye` — Turn off goodbye messages
- `/nowelcome` — Turn off welcome messages
- `/nowplaying` — Show the current track
- `/pause` — Pause playback
- `/pay <user> <amount>` — Send coins to another member
- `/ping` — Check bot latency
- `/play <query>` — Play or queue a track
- `/poll <question>` — Start a yes or no poll
- `/prefix [symbol]` — Set the server prefix
- `/premium` — Check personal and server Premium status
- `/profile` — Show your XP, balance and collectibles
- `/purge <count>` — Delete recent messages in this channel
- `/queue remove <position>` — Remove a queued track
- `/queue move <position> <new_position>` — Move a queued track
- `/queue repeat <option>` — Set repeat mode
- `/queue view` — View the music queue
- `/queue pause` — Pause playback
- `/queue resume` — Resume playback
- `/queue stop` — Stop playback
- `/queue-move <position> <new_position>` — Move a queued track
- `/queue-remove <position>` — Remove a queued track
- `/queue-repeat <option>` — Set repeat mode
- `/rank [user]` — Show level and XP
- `/reroll <message>` — Draw a different winner
- `/resume` — Resume playback
- `/role <user> <role>` — Toggle a safe role for a member
- `/roleinfo <role>` — Show details about a server role
- `/rolepanel <role>` — Post a self-role button
- `/roles` — Show the server’s roles
- `/roll [sides]` — Roll a die
- `/room <action> [value]` — Manage your temporary voice room
- `/run <name> [args]` — Run a custom command
- `/security` — View the server protection settings
- `/serveravatar [user]` — Show a member’s server avatar
- `/serverbanner` — Show the server banner
- `/servericon` — Show the server icon
- `/serverinfo` — Show server details
- `/shop` — Show collectible items
- `/skip` — Skip playback
- `/slowmode <seconds>` — Set slowmode in this channel
- `/stop` — Stop playback
- `/style <color> <footer>` — Set Premium embed color and signature
- `/suggest <text>` — Submit a suggestion for voting
- `/ticket` — Open a private support ticket
- `/ticketpanel [title]` — Post a dropdown using the default ticket route
- `/tickets open` — Open a private support ticket
- `/tickets claim` — Claim this support ticket
- `/tickets close` — Archive and close this ticket
- `/tickets panel [title]` — Post a dropdown using the default ticket route
- `/timeout <user> <minutes> [reason]` — Timeout a member
- `/tracks` — List songs and artists in the music library
- `/unban <id> [reason]` — Remove a ban by user ID
- `/uncustom <name>` — Delete a custom reply
- `/unlock` — Restore the channel’s previous @everyone send setting
- `/untimeout <user> [reason]` — End a timeout
- `/userinfo [user]` — Show member details
- `/voicemaster setup` — Create a Join to Create lobby and control panel
- `/voicemaster menu` — Show server settings and the dashboard link
- `/voicemaster config` — Show controls for your room
- `/voicemaster name <name>` — Rename your room
- `/voicemaster limit <limit>` — Set the maximum occupancy
- `/voicemaster lock` — Restrict new connections
- `/voicemaster unlock` — Restore normal connection access
- `/voicemaster ghost` — Hide the room from the channel list
- `/voicemaster unghost` — Restore visibility
- `/voicemaster permit <target>` — Allow a member or role to access the room
- `/voicemaster reject <target>` — Deny a member or role access to the room
- `/voicemaster role [role]` — Give participants a temporary role, or omit to clear
- `/voicemaster claim` — Claim a room after the owner leaves
- `/voicemaster transfer <member>` — Transfer your room to a participant
- `/voicemaster music <setting>` — Let only the owner speak
- `/voicemaster status <status>` — Set the voice channel status
- `/voicemaster bitrate <kbps>` — Change audio bitrate
- `/voicemaster info` — Show the current room and its owner
- `/voicemaster reset <confirm>` — Remove VoiceMaster setup and empty rooms
- `/volume [volume]` — View or change volume
- `/warn <user> [reason]` — Record a warning
- `/warnings <user>` — Review recent warnings
- `/welcome <channel> [text]` — Choose a welcome channel and optional message
- `/work` — Earn 25 coins each hour

## Comparison

Names and syntax are based on public documentation for [VoiceMaster](https://docs.bleed.bot/configuration/voicemaster), [giveaways](https://docs.bleed.bot/miscellaneous/giveaway), [music](https://docs.bleed.bot/miscellaneous/music) and [levels](https://docs.bleed.bot/configuration/level-rewards). Vamp is independent and not affiliated with Bleed. This list covers Vamp only. The same command name does not imply identical internals. /voicemaster menu opens the Vamp dashboard for configuration. The music library is local-only. Ticket routes are configured in the dashboard. No third-party integrations are required.

## Prefixes and aliases

Vamp keeps the default comma, slash commands and mentions. For example, use `@Vamp play Moonlight Luna`, `,play Moonlight Luna` or `/play query:Moonlight Luna`. See [music setup](tracks/README.md) to connect your own audio to a YouTube video ID. Change the prefix with `,prefix set !!` and return to the default with `!!prefix reset`.

Use `,alias add bye ban {0} Rule violation` to define a shortcut. `,bye @member` runs the same permission and role checks as a normal ban. Manage shortcuts with `/config alias add`, `/config alias menu` and `/config alias remove`. You can use argument slots like `{0}` and `{1}` with a prefix command. Shortcuts cannot call each other. Each server has its own shortcuts.

## Coverage

Vamp supports 95 top-level slash commands and 144 complete paths, plus shortcuts and server-specific replies. This is a partial match to Bleed's public catalog, not a drop-in replacement. The comparison is limited to the commands listed here. Vamp uses its own arguments and permissions, local music only, and single-winner giveaways. It does not include third-party music providers, social feeds, or Bleed-specific scripting and security features. For a current reference see [Bleed’s documentation](https://docs.bleed.bot/overview/introduction). Keep Vamp's Message Content intent enabled for comma commands.
