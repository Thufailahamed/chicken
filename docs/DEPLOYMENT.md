# Deployment (Cloudflare)

Prerequisites: Cloudflare account, `pnpm`, Node 22+. All commands from `apps/api`.

1. **Log in:** `npx wrangler login`
2. **Create D1:** `npx wrangler d1 create farm-db` → put the `database_id` into `wrangler.jsonc`.
3. **Create R2 bucket:** `npx wrangler r2 bucket create farm-attachments`
4. **Secrets:**
   ```bash
   npx wrangler secret put JWT_SECRET        # 32+ random bytes, e.g. openssl rand -base64 48
   npx wrangler secret put BOOTSTRAP_TOKEN   # one-time; delete after creating the organisation
   ```
5. **Migrate:** `pnpm db:migrate:remote`
6. **Deploy:** `pnpm deploy` (Worker + `OrgWriter` Durable Object + daily cron `30 0 * * *` = 06:00 Colombo).
7. **Bootstrap** the organisation with `POST /v1/bootstrap`, then remove the secret: `npx wrangler secret delete BOOTSTRAP_TOKEN`.
8. **Mobile:** set `EXPO_PUBLIC_API_URL` to the Worker URL, then `npx eas-cli@latest build --platform all`.

## Environments
Add `env.staging` to `wrangler.jsonc` with its own D1/R2 and deploy with `--env staging`.

## Backup & recovery
* D1 **Time Travel** restores to any minute in the last 30 days: `npx wrangler d1 time-travel restore farm-db --timestamp <ISO>`.
* Off-site dumps: `npx wrangler d1 export farm-db --remote --output backup-$(date +%F).sql` (schedule weekly; store in R2 or offline).
* R2 attachments: enable bucket versioning / lifecycle as needed.

## Security checklist
* Service credentials never ship in the app; the app only holds the user's refresh token (SecureStore).
* All authorisation is in the Worker (permission per command/report); every query filters by `org_id`.
* Consider a Cloudflare **Rate Limiting** rule on `/v1/auth/login` (not yet configured).
* PBKDF2-SHA256 100k iterations (Workers maximum).
