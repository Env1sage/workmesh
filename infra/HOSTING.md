# WorkMesh hosting plan

Nothing here is online yet. Every file named below is in `infra/production`. The setup was run in full on a local computer over HTTPS, including a backup, a restore check and a full restore. `setup-server.sh` and the Amazon steps still need a real server and account.

## What to buy

| Item | Choice | About |
| --- | --- | --- |
| Server | Amazon Lightsail, Ubuntu 24.04, Mumbai, 4 GB memory, 80 GB disk | $24 a month |
| Backups | Amazon S3 bucket in Singapore | $0.025 per GB a month |
| Email | Amazon SES in Mumbai, for sending and receiving | Paid per email |
| Address | A name such as `work.cranberrydesign.com` | Uses the domain you have |

Move to the 8 GB server ($44) when the disk passes 60 GB or the team passes about 50 people. Taxes are extra. Mumbai includes 2 TB of traffic a month on the 4 GB plan.

KeyMesh goes on its own server, never on this one.

## How it is protected

| Risk | Protection |
| --- | --- |
| Someone attacks the server | Only ports 80, 443 and 22 are open. SSH takes keys only, never passwords or root. Repeated failures are blocked. Security updates install themselves, with a restart at 3:30 am if one needs it. |
| Someone reaches the database | It has no open port and no way to the internet. Only the API can talk to it. |
| Someone breaks into one part | Each part runs without admin rights on a read-only disk, with no extra system powers. |
| Someone listens in | HTTPS everywhere, renewed automatically. Browsers refuse plain HTTP after the first visit. |
| Someone injects a script | The browser runs only scripts that came with the page. Received emails open in a locked frame. |
| Someone guesses a password | 10 wrong tries for an address, or 50 from one place, stop sign-in for 15 minutes. A new device sends an email warning. |
| Someone breaks into GitHub | GitHub holds no key to the server. The server only reads code, and only takes versions that are on `main` and marked live. Whoever can merge to `main` can change what runs, so give few people that access and turn on two-step login there. |
| Someone copies the database | Bank, tax and contact details are encrypted with a key kept outside it. |
| The server dies or is held to ransom | Encrypted backups every night at 2 am, in another country, kept 30 days. The server cannot erase older versions of them. |
| A backup turns out to be useless | `restore-test.sh` restores it to a throwaway database and checks every file. |

WorkMesh itself has no two-step login. That comes with KeyMesh.

## Going live

Steps marked **you** need your account, card or password.

1. **You:** create the AWS account with two-step login on the root user. Set a billing alert. Make a separate admin user for daily work.
2. **You:** in Lightsail, create the server above with your SSH key, attach a static IP, and open only 22, 80 and 443 in its firewall. Limit 22 to your own address if it does not change.
3. **You:** point `work.cranberrydesign.com` at the static IP with an A record.
4. Let the server read the code, and nothing else. On the server:

   ```bash
   sudo ssh-keygen -t ed25519 -N '' -f /root/.ssh/id_ed25519
   sudo cat /root/.ssh/id_ed25519.pub
   ```

   **You:** on GitHub, open the repository's Settings, Deploy keys, add that line, and leave write access off. Then:

   ```bash
   sudo git clone --branch main git@github.com:Env1sage/workmesh.git /opt/workmesh
   ```
5. On the server, in `/opt/workmesh/infra/production`:

   ```bash
   sudo ./setup-server.sh
   sudo ./make-env.sh work.cranberrydesign.com
   ```

   Check that you can still sign in from a second window before closing the first.
6. **You:** save `DATA_KEY` (in `api.env`) and `RESTIC_PASSWORD` (in `backup.env`) in the password vault. If both the server and these are lost, no backup can be read.
7. **You:** set up Amazon email and backups as below, and fill in `api.env` and `backup.env`.
8. Start it: `sudo docker compose up -d --build --wait`
9. Move the current data in, as below.
10. `sudo ./backup.sh`, then `sudo ./restore-test.sh`. It must say PASSED.
11. Turn on automatic updates: `sudo systemctl enable --now workmesh-deploy.timer`. The server now looks for an approved version every 5 minutes.
12. Go through the checklist at the end.

### Amazon email

1. In SES, Mumbai region, ask for production access. Until Amazon agrees, it only sends to addresses you have verified.
2. Create SMTP credentials in SES. Put them in `api.env`, with special characters in the password URL-encoded:

   ```
   SMTP_URL=smtps://USER:PASSWORD@email-smtp.ap-south-1.amazonaws.com:465
   MAIL_FROM=WorkMesh <no-reply@cranberrydesign.com>
   ```
3. Create a private S3 bucket for received mail in Mumbai. Attach `aws/mail-bucket-policy.json`. Add a lifecycle rule that deletes `aside/` after 30 days.
4. Create an IAM user with only `aws/app-permissions.json`, and put its key in `api.env`.
5. In WorkMesh, open Company mail and add the domain. It lists the DNS records to add.
6. In SES, add a receipt rule for the domain: turn on spam and virus scanning, and deliver to the bucket with the prefix `incoming/`.

Adding the MX record moves **all** mail for that domain to WorkMesh. If `cranberrydesign.com` has mailboxes elsewhere today, create the same addresses here first, or start with a subdomain such as `team.cranberrydesign.com`.

Founders should keep a personal email outside WorkMesh for sign-in links, so a mail problem never locks them out.

### Backups

1. Create a private S3 bucket in Singapore. Turn on versioning, and a lifecycle rule that deletes old versions after 30 days.
2. Create an IAM user with only `aws/backup-permissions.json`. It cannot erase old versions, so an attacker on the server cannot destroy past backups.
3. Fill in `backup.env`. Add a `BACKUP_PING_URL` from a service such as healthchecks.io, so a missed night warns you.

### Moving the current data in

Give the founder a real email in WorkMesh first. The live version never sends to `.test` addresses.

On this computer, from the project folder:

```bash
docker exec workmesh-postgres-1 pg_dump -U workmesh -Fc workmesh > backups/move.dump
```

Copy `backups/move.dump` and `apps/api/uploads` to the server, into `/opt/move`. Put the `DATA_KEY` from `apps/api/.env` in the server's `api.env`, and in the vault. Then:

```bash
sudo docker compose stop caddy web api
sudo docker compose exec -T postgres dropdb -U workmesh --force workmesh
sudo docker compose exec -T postgres createdb -U workmesh workmesh
sudo docker compose exec -T postgres pg_restore -U workmesh -d workmesh --no-owner --exit-on-error < /opt/move/move.dump
sudo docker run --rm -v /opt/move/uploads:/from:ro -v workmesh-live_uploads:/to alpine sh -c 'cp /from/* /to/ && chown -R 1000:1000 /to'
sudo docker compose up -d --wait
sudo rm -r /opt/move
```

## Looking after it

| When | What |
| --- | --- |
| Always | An uptime monitor on `https://work.cranberrydesign.com/api/v1/health` |
| Every update | Nothing on the server. Merging `develop` into `main` on GitHub starts it, as `CONTRIBUTING.md` explains. The server backs up, updates, and goes back if the new version does not start. To see what happened: `journalctl -u workmesh-deploy` |
| Every month | `pnpm audit`, then `sudo docker compose build --pull` and start again |
| Every quarter | `sudo ./restore-test.sh`, and check who still has server and AWS access |
| After a disaster | New server, steps 4 and 5, put the saved `DATA_KEY` and `RESTIC_PASSWORD` back, then `sudo ./restore-live.sh` |

## Before anyone uses it

- [ ] `https://` works, and `http://` moves to it
- [ ] Signing in to the server with a password is refused
- [ ] `restore-test.sh` says PASSED
- [ ] A sign-in email arrives in Gmail, not in spam
- [ ] An email sent from Gmail arrives in the WorkMesh inbox, and the reply arrives back
- [ ] The Sign-ins page shows your real address, not one starting with 172
- [ ] An intern, an employee and a client login each see only what they should
- [ ] Test people and clients are gone
- [ ] Both secrets are in the vault

## Cloudflare, if you want it

It hides the server's address and absorbs attacks. Put the web address behind it, set `BEHIND_CLOUDFLARE=true`, and let the Lightsail firewall accept 80 and 443 only from Cloudflare's addresses. Do all three, or a visitor could fake where they come from. Its free plan limits uploads to 100 MB, and WorkMesh allows source files up to 200 MB.
