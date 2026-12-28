# Updating Vamp from GitHub

**Edit a reply:** Open [src/replies.json](src/replies.json) in the repository and click the pencil. Edit the `about` example, or add a new item inside the array, separated by a comma. For example, this item adds `,night`, `@Vamp night` and `/night` to every server:

```json
{"name":"night","description":"Say good night","reply":"Good night, {user}! See you in {server}."}
```

Use 1–32 lowercase letters, digits, underscores or hyphens, starting with a letter. Names must be unique. Descriptions can have up to 100 characters and replies up to 1,500. Use `{user}`, `{server}` and `{args}` for optional text. No JavaScript runs from the file. Vamp currently registers 95 top-level commands, leaving 5 slots before the 100-command limit. For more simple replies, use server-specific `,custom` commands instead. Check for collisions with existing server replies before adding a global name.

**Edit a feature:** Command definitions and built-in shortcuts are in [src/commands.js](src/commands.js). Logic and access checks start in [src/dispatch.js](src/dispatch.js). Music search is in [src/library.js](src/library.js); playback is in [src/music.js](src/music.js). [src/subscription.js](src/subscription.js) handles purchases. Run `npm test` and `npm run check` on a test copy before deploying. Use a separate Discord test app and database for staging. Update the [command list](COMMANDS.md) when you change command names.

**Check your changes:** Open the [Actions tab](https://github.com/bsmoni/vamp-bot-v1/actions) and select **JavaScript checks**. Pushes and pull requests targeting `main` run ESLint, validate the command definitions, and run the tests against a temporary PostgreSQL database. You can also run this workflow manually. It does not use Discord credentials, deploy the bot, or register commands.

On your computer, install Node.js 24 (or run `nvm install` and `nvm use` with nvm installed), then run:

```sh
npm ci --ignore-scripts
npm run lint
npm run validate
```

Use a clean checkout without production credentials. `npm run validate` runs lint, the bot checks, and the tests. Set `TEST_DATABASE_URL` to a disposable PostgreSQL database to include database tests. Otherwise, those tests are skipped locally. Never point it at your production database.

**Deploy:** Commit your edit in GitHub. GitHub stores the source; it does not keep the Discord process online. On the host, use a private checkout that you have authorized for read access. If you installed from a ZIP, use a fresh checkout or download a new ZIP and transfer your existing .env and tracks privately. See [HOSTING.md](HOSTING.md) for the VM and backup steps.

```sh
git pull --ff-only
sudo docker compose up -d --build vamp
sudo docker compose exec vamp npm run check
sudo docker compose exec vamp npm run register
```

Run registration only when definitions change. It replaces the existing commands for the configured test guild, or globally when TEST_GUILD_ID is empty. Do not run it on a bot shared with another project. For a reply text-only edit a rebuild is sufficient. On a local installation, use `npm ci --ignore-scripts`, restart Vamp and run `npm run register` when needed. Never commit .env, database exports, login credentials, audio or production logs.
