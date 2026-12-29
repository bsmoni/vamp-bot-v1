# Updating Vamp from GitHub

**Edit a reply:** Open [src/replies.json](src/replies.json) in the repository and click the pencil. Edit the `about` example. To add a new top-level name you must first free a slot. For example, replacing the existing item with this one adds `,night`, `@Vamp night` and `/night` to every server:

```json
{"name":"night","description":"Say good night","reply":"Good night, {user}! See you in {server}."}
```

Use 1–32 lowercase letters, digits, underscores or hyphens, starting with a letter. Names must be unique. Descriptions can have up to 100 characters and replies up to 1,500. Use `{user}`, `{server}` and `{args}` for optional text. No JavaScript runs from the file. Vamp currently registers all 100 top-level slash commands. To keep /about, add more subcommands to existing groups or use the server-specific custom command system instead. For more simple replies, use server-specific `,custom` commands instead. Check for collisions with existing server replies before adding a global name.

**Edit a feature:** Command definitions and built-in shortcuts are in [src/commands.js](src/commands.js). See [the moderation registry](src/mod-specs.js) and [moderation setup](MODERATION.md) for the expanded command set. Community definitions are in [src/community-specs.js](src/community-specs.js). See [Community setup](COMMUNITY.md). Welcome, autorole and announcement definitions are in [src/onboarding-specs.js](src/onboarding-specs.js), with [examples and permission notes](ONBOARDING.md). Logic and access checks start in [src/dispatch.js](src/dispatch.js). Music search is in [src/library.js](src/library.js); playback is in [src/music.js](src/music.js). [src/subscription.js](src/subscription.js) handles purchases. Run `npm test` and `npm run check` on a test copy before deploying. Use a separate Discord test app and database for staging. Update the [command list](COMMANDS.md) when you change command names.

**Check your changes:** Open the [Actions tab](https://github.com/bsmoni/vamp-bot-v1/actions) and select **JavaScript checks**. Pushes and pull requests targeting `main` run ESLint, validate the command definitions, and run the tests against a temporary PostgreSQL database. You can also run this workflow manually. It does not use Discord credentials, deploy the bot, or register commands.

On your computer, install Node.js 24 (or run `nvm install` and `nvm use` with nvm installed), then run:

```sh
npm ci --ignore-scripts
npm run lint
npm run validate
```

Use a clean checkout without production credentials. `npm run validate` runs lint, the bot checks, and the tests. Set `TEST_DATABASE_URL` to a disposable PostgreSQL database to include database tests. Otherwise, those tests are skipped locally. Never point it at your production database.

## Register slash commands from GitHub

Vamp already includes [src/register.js](src/register.js). The new [Register Discord commands](.github/workflows/register-discord.yml) workflow is manual, restricted to the repository owner on the `main` branch, and separate from deployment. It only publishes slash command definitions, not comma commands. No database or dashboard client secret is needed.

1. Open the [Actions tab](https://github.com/bsmoni/vamp-bot-v1/actions), select **Register Discord commands** and click **Run workflow**. Choose `main` and leave the target as **preview** to see the command list without credentials or changes to Discord.
2. Before your first real registration, open [Settings → Secrets and variables → Actions](https://github.com/bsmoni/vamp-bot-v1/settings/secrets/actions). Select **New repository secret** for each of these two entries:
   * `DISCORD_CLIENT_ID`: the **Application ID** in the [Discord Developer Portal](https://discord.com/developers/applications) under **General Information**.
   * `DISCORD_TOKEN`: the **bot token** from the same application, under **Bot**. Do not use a client secret, public key or your personal account token. Never paste a token into a workflow input, a file, a commit, a screenshot or a chat.
3. Install Vamp on your test server with the bot and application command scopes. Choose **test** in the workflow, paste the numeric server ID under `guild_id` and leave confirmation blank. To copy a server ID, enable Discord Developer Mode and use **Copy Server ID** on that server. Check the job summary and try `/ping` after the bot is running.
4. When you are ready to publish to all servers, choose **global**, leave the server ID empty, and type **GLOBAL** in the confirmation field. Check the result under **Actions**. If a test copy is still present, it may take precedence in that server. To remove just that copy, use `npm run register -- --clear-test` locally with its `TEST_GUILD_ID` set.

**Important:** publishing replaces all application commands for the app in the selected scope, including any context menu commands. Use a dedicated Vamp app. The registrar checks the token's application ID before writing. Do not share repository write access with untrusted users. Updating a command's implementation still requires deploying the bot to your host. Use either the workflow or the local registration step below, not both.

**Deploy:** Commit your edit in GitHub. GitHub stores the source; it does not keep the Discord process online. On the host, use a private checkout that you have authorized for read access. If you installed from a ZIP, use a fresh checkout or download a new ZIP and transfer your existing .env and tracks privately. See [HOSTING.md](HOSTING.md) for the VM and backup steps.

```sh
git pull --ff-only
sudo docker compose up -d --build vamp
sudo docker compose exec vamp npm run check
sudo docker compose exec vamp npm run register
```

Run registration only when definitions change. It replaces the existing commands for the configured test guild, or globally when TEST_GUILD_ID is empty. Do not run it on a bot shared with another project. For a reply text-only edit a rebuild is sufficient. On a local installation, use `npm ci --ignore-scripts`, restart Vamp and run `npm run register` when needed. Never commit .env, database exports, login credentials, audio or production logs.
