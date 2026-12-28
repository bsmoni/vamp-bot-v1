# Vamp V1 • No monthly hosting fee

This is a self-hosted deployment, not an already-running service. A free host cannot guarantee 24/7 uptime. Oracle can reclaim idle Always Free instances, home-region capacity may be unavailable, and signup usually requires identity verification. Do not use artificial activity to evade resource policies. Only choose resources explicitly marked Always Free and check the cost estimate before creating anything. Do not upgrade to a paid plan for this guide. No Railway or paid database required.

## Free VM and address

1. Create an account at https://www.oracle.com/cloud/free/ . See the [current limits](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm). Use your home region. Choose an **Always Free eligible** Ubuntu 24.04 VM.Standard.A1.Flex instance with **1 OCPU and 4 GB RAM** and the default boot disk, assuming you have unused quota. Use a public subnet with an internet gateway and IPv4 address. Save the SSH private key securely. A free trial alone is not enough; verify the permanent eligibility label.
2. In the VM network security list or NSG, allow inbound TCP 22 only from your own IP, and TCP 80 and 443 from the public internet. Ensure the VM's own firewall allows these too. Keep the default outbound rules for Discord HTTPS, PostgreSQL inside Docker and outbound voice UDP. Do not open 5432 or 3000 publicly. The Compose file publishes only the reverse proxy.
3. Use your own domain or sign in to https://www.duckdns.org/ and choose an available free subdomain. Point its IPv4 record to the VM's public IP. Check that it resolves correctly. If the VM address changes, update DNS. The examples below use YOURNAME.duckdns.org; replace it everywhere. Caddy obtains and renews certificates for a correctly pointed domain. Do not enter an IP address or http:// in DOMAIN.
4. Complete the Discord setup in README.md. Set the OAuth2 redirect to https://YOURNAME.duckdns.org/auth/callback.

## Copy and start

On your PC, in the folder containing the ZIP, replace the key path and IP:

```sh
scp -i YOUR_KEY.pem Vamp_V2.zip ubuntu@YOUR_VM_IP:~/
ssh -i YOUR_KEY.pem ubuntu@YOUR_VM_IP
```

On the VM, install Docker Engine & Docker Compose using [Docker's Ubuntu guide](https://docs.docker.com/engine/install/ubuntu/). The official apt repository method supports Arm. Then:

```sh
sudo apt update
sudo apt install -y unzip openssl
sudo systemctl enable --now docker
sudo docker compose version
unzip Vamp_V2.zip
cd Vamp
umask 077
cp .env.example .env
chmod 600 .env
openssl rand -hex 32
nano .env
```

Paste the random hex value into POSTGRES_PASSWORD. Set DOMAIN to your own hostname and set the three Discord values. Set TEST_GUILD_ID for the first test. Leave PREMIUM_SKU_ID blank until you have a published user subscription. For Compose, the local DATABASE_URL, PUBLIC_URL, PORT and TRUST_PROXY values at the bottom of .env are overridden automatically. Save with Ctrl+O, Enter, then Ctrl+X.

```sh
sudo docker compose up -d --build
sudo docker compose ps
sudo docker compose logs --tail=40 vamp
sudo docker compose exec vamp npm run check
sudo docker compose exec vamp npm run register
```

Use the printed invite to install Vamp on your test guild. Open https://YOURNAME.duckdns.org/ and test the dashboard. Verify /health, /ping, ,help and /voicemaster setup. After testing, clear the test commands then remove TEST_GUILD_ID and rebuild the app's running configuration:

```sh
sudo docker compose exec vamp npm run register -- --clear-test
nano .env
sudo docker compose up -d
sudo docker compose exec vamp npm run register
```

Use the generated invite for other servers. If you add or change the SKU, run sudo docker compose up -d again. Use sudo docker compose restart vamp for a simple restart without changed environment variables. The containers use restart: unless-stopped, which handles crashes and server reboots when Docker starts. Unhealthy status alone does not force a restart. Check /health and logs periodically. If the VM is reclaimed, rebuild from backup. Don't rely on one free machine for an uptime guarantee.

## Recovery and backups

Use a regular PostgreSQL backup. Store an encrypted copy **off the VM**, including a private copy of .env, your allowed tracks and this ZIP. Avoid leaving backups publicly accessible. Normal restarts preserve the named volume. Never use down -v unless you intend to erase data. The initial database password is set on first startup; changing .env alone does not rotate it.

```sh
umask 077
sudo docker compose exec -T db pg_dump -U vamp -d vamp -Fc > "$HOME/vamp-backup.dump"
test -s "$HOME/vamp-backup.dump"
```

Use SCP to copy the dump to a secure computer. To restore on a **fresh machine with an empty database** after configuration, start only db, wait until healthy, then restore before starting Vamp:

```sh
sudo docker compose up -d db
sudo docker compose ps
sudo docker compose exec -T db pg_restore -U vamp -d vamp --no-owner --exit-on-error < "$HOME/vamp-backup.dump"
sudo docker compose up -d --build
```

If the VM is not available, the local PC instructions in README.md are a fallback. Keep the PC awake and use only one bot instance at a time. A disconnected laptop, closed terminal, sleeping PC or home internet interruption will take the bot offline.

## Common issues

* Invalid or disallowed intents: enable Server Members and Message Content under Bot and confirm any required approvals. Never paste your token into a support message.
* Missing commands: check Application ID, chosen guild ID, install scopes and registration. Don't register every startup.
* OAuth error: check the exact domain, /auth/callback and HTTPS. For a login loop clear the cookies for your domain. Never share a redirect URL containing a login code.
* No certificate: verify DNS, allow ports 80/443, then inspect sudo docker compose logs --tail=80 caddy.
* Missing voice features: check Connect, Speak, Move Members, Manage Channels, Manage Roles, Set Voice Channel Status, UDP access and role order. The #voice-controls channel should be usable for buttons. Music depends on FFmpeg and DAVE support.
* Missing Premium: use a published User Subscription SKU. Check Discord Store status for the buyer, then use Check purchase and Activate this server. Vamp verifies the application, SKU, buyer and expiry.
* A public server should have a dedicated private log and limited staff permissions. Do not use Administrator to fix a permissions error.

Official references: [Discord application setup](https://docs.discord.com/developers/quick-start/getting-started) · [Privileged intents](https://docs.discord.com/developers/events/gateway) · [Discord subscriptions](https://docs.discord.com/developers/monetization/managing-skus) · [Caddy HTTPS](https://caddyserver.com/docs/automatic-https).
