# Deploying the moderation worker

The worker checks every submitted listing and approves, blocks, or flags it.
It must run 24/7: if it stops, new listings stay "pending" until it's back.

## Order matters

1. Deploy the worker (below) and check it's running.
2. Merge `feature/moderation` and run `supabase db push`. This turns off auto-approve.

If step 2 happens first, new listings get stuck on pending.

## Secrets

Set these in the host's **secrets** settings. Never put them in code or a public repo.

| Name | Where to find it |
|---|---|
| `SUPABASE_URL` | Supabase dashboard → Project Settings → API |
| `SUPABASE_SERVICE_ROLE_KEY` | Same page. This key skips all security rules, so only the worker gets it |

## Hugging Face Space (free)

1. huggingface.co → New Space → SDK: **Docker** → visibility: **Private**.
2. Copy every file in this folder into the Space, except `.venv/`, `test_images/`, and `test.jpg`.
3. Make sure the Space's `README.md` starts with:
   ```
   ---
   title: Husky Moderation Worker
   sdk: docker
   app_port: 7860
   ---
   ```
4. Space → Settings → **Variables and secrets** → add the two secrets above.
5. The Space builds (about 5–10 minutes the first time). When it's running, its page says
   `moderation worker running`, and the **Logs** tab shows `ALLOW` / `FLAG` / `BLOCK` lines.

Free Spaces can go to sleep when nobody visits the page. If listings start staying pending,
check the Space first and restart it, or ping its page on a schedule with a free uptime monitor.

## Railway or Render

Point the service at this folder (`src/backend/moderation`). They detect the `Dockerfile`.
Add the two secrets as environment variables. Pick a plan with at least 2 GB of memory.

## Test it locally first

```
docker build -t husky-moderation src/backend/moderation
docker run --rm -p 7860:7860 \
  -e SUPABASE_URL=http://host.docker.internal:54321 \
  -e SUPABASE_SERVICE_ROLE_KEY=<local service key> \
  husky-moderation
```
