# Deploy runbook

Narrata runs on the shared `jankominek.com` VPS behind the Traefik of the
[Infrastructure](https://github.com/H7KZ/Infrastructure) repository, deployed exactly like Kreditozrouti
and Ohlidame: immutable snapshots applied by the pinned [Toolkit](https://github.com/H7KZ/Toolkit)
(`deployment/toolkit`, version in `deployment/toolkit.lock`) from GitHub Actions.

| Environment | Domain                       | Compose project | Trigger                                    |
| ----------- | ---------------------------- | --------------- | ------------------------------------------ |
| development | `narrata-dev.jankominek.com` | `narrata-dev`   | every push to `main` (after `_verify.yml`) |
| production  | `narrata.jankominek.com`     | `narrata`       | manual **Deploy**, `mode=promote`          |

Stack per environment (`deployment/<env>/`): `api` (2 replicas in production; Traefik routes `/api`,
prefix stripped), `worker` (1, same image as the api), `web` (2 in production, Next.js), `postgres` (1,
volume `narrata-postgres-volume-<env>`, private network `narrata-internal-network-<env>`). Development runs
one replica of each. Images: `ghcr.io/h7kz/narrata/api`, `ghcr.io/h7kz/narrata/web`.

## One-time setup

1. **Infrastructure Traefik is up** on the host (`docker ps --filter label=com.docker.compose.project=global`).
   It owns ports 80/443 and the external `public-network`. Narrata has no ingress or monitoring stack.
2. **Cloudflare DNS** in the `jankominek.com` zone, both **proxied** (orange cloud), pointing at the VPS:
   - `A narrata` → VPS IPv4 (plus `AAAA` if the host has IPv6)
   - `A narrata-dev` → VPS IPv4 (plus `AAAA`)

   Flat names on purpose: Universal SSL covers only one level (`*.jankominek.com`). SSL/TLS mode
   **Full (strict)**; Traefik serves a valid Let's Encrypt certificate for each name.

3. **GitHub settings**: run `scripts/setup-github.sh` once (needs `gh auth login`). It creates the
   Environments, sets the variables and generates the app secrets. Names it sets:

   | Scope                     | Secrets                                                                                                                                                                                                                                                              | Variables                   |
   | ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- |
   | Environment `production`  | `POSTGRES_PASSWORD`, `CREDENTIALS_SECRET`                                                                                                                                                                                                                            | `PROJECT=prod`, `DOMAIN`    |
   | Environment `development` | `POSTGRES_PASSWORD`, `CREDENTIALS_SECRET`                                                                                                                                                                                                                            | `PROJECT=dev`, `DOMAIN`     |
   | Repository                | `SSH_HOST`, `SSH_PORT`, `SSH_PRIVATE_KEY`, `SSH_HOST_FINGERPRINT`, `BACKUP_B2_KEY_ID`, `BACKUP_B2_KEY`, `BACKUP_AGE_RECIPIENT`, `BACKUP_B2_READER_KEY_ID`, `BACKUP_B2_READER_KEY`, `BACKUP_AGE_IDENTITY`, `HC_PING_KEY`, `ALERT_DISCORD_WEBHOOK_URL`, `RUNNER_TOKEN` | `SSH_USER`, `BACKUP_BUCKET` |

   Optional: Environment variable `WORKER_CONCURRENCY` (1-8, default 2). `RUNNER_TOKEN`, `HC_PING_KEY`
   and `ALERT_DISCORD_WEBHOOK_URL` may stay unset. Add required reviewers to the `production` Environment.

4. **Toolkit on the VPS** (once per server; skip if another repository already installed the loader, but
   run it anyway if `/usr/local/libexec/toolkit-run-bundle` is missing):

   ```bash
   # VPS as deploy
   git clone https://github.com/H7KZ/Narrata.git ~/narrata-checkout && cd ~/narrata-checkout
   bash deployment/toolkit verify
   # VPS as root
   cd /home/deploy/narrata-checkout && sudo deployment/toolkit install --deploy-user deploy
   ```

## First deploy (in order, wait for green)

1. **Infrastructure Traefik** healthy (above).
2. **Host Sync** (`gh workflow run host-sync.yml`): installs the control copy `/opt/toolkit/narrata/`,
   `/etc/toolkit/narrata.env`, the backup timer (`BACKUP_AT`, :25 every 4 h) and runs the first backup.
3. **Deploy development**: push to `main`, or `gh workflow run deploy.yml -f environment=development -f mode=build`.
   The toolkit creates the network and volume, waits for container health and three green HTTPS checks of
   `https://narrata-dev.jankominek.com/` and `/api/ready`, then the run publishes the qualified release manifest.
4. **Promote production**: `gh workflow run deploy.yml -f environment=production -f mode=promote` (empty
   `ref`/`run_id` = latest qualified development release). No rebuild: production runs the exact digests
   development qualified, then the run tags `v<YYYY.MM.DD-N>` and publishes a GitHub Release.

Other Deploy inputs: `operation=stage` (snapshot without activating), `mode=reuse|existing` (existing images),
`verify=false` (skip `_verify.yml`, manual runs only), `no_cache=true`.

## Rollback

**Actions → Rollback** (`rollback.yml`): `environment`, `operation=rollback`, `release_id=previous` (or a
version such as `2026.11.28-12`, or `operation=activate` for a staged snapshot, `operation=reconcile` to
re-apply `current`). It restores the saved Compose model and image digests; it never rolls the database back.
A failed health gate during Deploy already keeps the running release. Schema migrations run at api/worker
start and are forward-only, so rolling back across a migration needs a restored backup.

## Backups

- Component `postgres` (`deployment/backup/components.sh`): production `pg_dump --format=custom`, zstd +
  age encrypted, uploaded to B2 every 4 h at :25 UTC (host-wide stagger: Ohlidame :15, Narrata :25,
  Kreditozrouti :35, PortfolioV7 :45, Infrastructure :55). Development is not backed up.
- **Backup Verify** (`backup-verify.yml`) checks freshness daily and runs a weekly restore drill into a
  throwaway `postgres:17` container with the read-only key and `BACKUP_AGE_IDENTITY`.
- Restore: Toolkit [backups guide](https://github.com/H7KZ/Toolkit/tree/main/docs/backups.md)
  (`pg_restore --no-owner` into a stopped stack's fresh volume).
- Postgres image changes are manual (digest-pinned, Dependabot ignores it): take a backup first; a major
  upgrade needs dump/restore.

## Rotate CREDENTIALS_SECRET

The key seals BYOK provider keys only while a job is queued or running, and salts client hashes (used for
the per-client job limit). Rotation loses nothing durable, but jobs in flight at the switch fail (their
sealed key no longer opens) and per-client job counting restarts.

1. Pick a quiet moment (no active jobs: `SELECT count(*) FROM jobs WHERE state IN ('queued','running')`).
2. `openssl rand -hex 32 | gh secret set CREDENTIALS_SECRET --env production --repo H7KZ/Narrata`
3. Redeploy the same images: **Deploy**, `environment=production`, `mode=promote` (or `mode=reuse` with
   the current `ref`). api and worker restart with the new key together.

Never rotate `POSTGRES_PASSWORD` by only changing the secret: Postgres keeps the password it was
initialised with. Run `ALTER USER narrata PASSWORD '...'` in the container first, then update the secret
and redeploy.

## Hackathon archive

`https://hackathon27112026.jankominek.com` serves the UI as presented at the 4FIS hackathon (JOJO,
commit `a3f748f`) with an archive banner (`deployment/hackathon/overlay`). It is one stateless container,
compose project `narrata-hackathon`: no API, database or LLM key, only the recorded demos
(`/chat?demo=1`). Deploy or redeploy with the manual **Hackathon archive** workflow. One-time DNS: a
proxied `A`/`AAAA` record `hackathon27112026` in the `jankominek.com` zone, pointing at the VPS like
`narrata`. Cloudflare caches the prerendered pages (`s-maxage` of a year), so after a redeploy with a
different image purge the cache for that host.

## Known gap

The api keys clients by the right-most `X-Forwarded-For` hop (`TRUST_PROXY=1`). Behind Cloudflare →
Traefik that hop is the Cloudflare edge, not the visitor (Infrastructure's n8n uses 2 proxy hops for
this reason), so per-client rate limits and the per-client job limit group visitors per Cloudflare edge
until the api honours `CF-Connecting-IP` or a hop count.

## Local

`make dev` (Postgres in Docker, apps on the host) or `make up-app` / `docker compose -f docker-compose.local.yml
--profile app up --build` (whole stack from the production Dockerfiles; web :3000 calls the api on :4000).
