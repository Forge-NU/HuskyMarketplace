# Deploying the moderation worker

The worker checks every submitted listing and approves, blocks, or flags it.
It must run 24/7: if it stops, new listings stay "pending" until it's back.
Nothing gets approved while it's down.

## Where it runs now

An Oracle Cloud server (Always Free, Pay As You Go account, $0 within the free limits):

- Instance `husky-moderation`, Ubuntu 24.04, VM.Standard.A1.Flex (4 OCPU, 24 GB), US West (Phoenix)
- The worker runs in a Docker container named `husky-moderation` that restarts on crashes and reboots
- Secrets live only in `~/moderation.env` on the server (readable by its owner only)

Ask Allan for the server's IP address and SSH access.

## Order matters

1. Deploy the worker and check it's running.
2. Merge `feature/moderation` and run `supabase db push`. This turns off auto-approve.

If step 2 happens first, new listings get stuck on pending.
Before step 2, the worker logs `could not fetch listings` every 10 seconds. That's expected.

## Secrets

Never put these in code or the repo.

| Name | Where to find it |
|---|---|
| `SUPABASE_URL` | Supabase dashboard → Project Settings → API |
| `SUPABASE_SERVICE_ROLE_KEY` | Project Settings → API Keys → Secret keys (`sb_secret_...`). This key skips all security rules, so only the worker gets it |

## Everyday commands

Log in from your laptop:
```
ssh -i ~/.ssh/husky-moderation.key ubuntu@<server-ip>
```

On the server:
```
docker logs --tail 20 husky-moderation    # what it's doing (ALLOW / FLAG / BLOCK lines)
docker restart husky-moderation           # restart it
docker ps                                 # check it's running
```

## Deploy new worker code

From the repo on your laptop, copy the code (not the test photos) to the server:
```
cd src/backend/moderation
rsync -av -e "ssh -i ~/.ssh/husky-moderation.key" Dockerfile .dockerignore requirements.txt *.py ubuntu@<server-ip>:~/moderation/
```

Then on the server, rebuild and replace the container:
```
cd ~/moderation && docker build -t husky-moderation .
docker rm -f husky-moderation
docker run -d --name husky-moderation --restart unless-stopped --env-file ~/moderation.env \
  --log-opt max-size=10m --log-opt max-file=3 husky-moderation
```

## Set up a new server from scratch

1. Oracle Cloud → Create a VM instance: Ubuntu 24.04, VM.Standard.A1.Flex (4 OCPU / 24 GB),
   new public subnet, "Generate a key pair for me" and download the private key.
   If it says out of capacity, try another availability domain. Pay As You Go accounts rarely hit this.
2. Give it a public IP: instance → Networking → VNIC → IP administration → Edit → Ephemeral public IP.
3. On the server, install Docker:
   ```
   sudo apt update && sudo apt upgrade -y && sudo apt install -y docker.io
   sudo usermod -aG docker ubuntu && sudo reboot
   ```
4. Create the secrets file, then add the two lines from the Secrets table:
   ```
   install -m 600 /dev/null ~/moderation.env && vim ~/moderation.env
   ```
5. Copy the code and start the container (see "Deploy new worker code").

Keep a $1 budget alert on the Oracle account (Billing → Budgets) so any charge sends an email.

## Test it locally first

```
docker build -t husky-moderation src/backend/moderation
docker run --rm -p 7860:7860 \
  -e SUPABASE_URL=http://host.docker.internal:54321 \
  -e SUPABASE_SERVICE_ROLE_KEY=<local service key> \
  husky-moderation
```
