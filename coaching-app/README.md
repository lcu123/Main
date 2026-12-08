# Show Up

A private weekly-accountability app for two people: a client and his coach.
He plans, scores and commits to tasks; she runs a 30-minute weekly call from
a guided script; the app texts him between calls and tells her when he replies.

- What it does, screen by screen: [SPEC.md](SPEC.md)
- What it looks like: [`screenshots/`](screenshots) (from the automated click-through, desktop and 390 px phone)

## Run it on your computer

Needs Node 20+ and a Postgres database (a free Supabase project works, or a local Postgres).

```bash
npm install
```

```bash
cp .env.example .env.local
```

Fill in `DATABASE_URL` and `SESSION_SECRET` (and the `CLIENT_*` / `COACH_*` lines) in `.env.local`, then:

```bash
set -a; . ./.env.local; set +a; npm run db:migrate && npm run db:seed
```

```bash
npm run dev
```

Open http://localhost:3000 and log in with the email and password you put in `.env.local`.
Texts stay in test mode (logged in the Check-ins tab, never sent) unless `TEXTS_MODE=live`.

```bash
npm test
```

## Go live (about 30 minutes)

### 1. Database: Supabase
1. Make a new project at supabase.com. Pick the US West region.
2. Project Settings → Database → Connection string. Copy the **Transaction pooler** string (port 6543) for `DATABASE_URL`, and the **Session pooler** or direct string (port 5432) for `DATABASE_URL_DIRECT`.

### 2. App: Vercel
1. Import this GitHub repo in Vercel. Set **Root Directory** to `coaching-app`.
2. Add these Environment Variables (Settings → Environment Variables):

| Name | Value |
| --- | --- |
| `DATABASE_URL` | Supabase pooler string (port 6543) |
| `DATABASE_URL_DIRECT` | Supabase direct/session string (port 5432) |
| `SESSION_SECRET` | 48 random characters: `openssl rand -base64 48` |
| `APP_URL` | Your Vercel address, e.g. `https://show-up.vercel.app` |
| `CRON_SECRET` | Another long random string |
| `TEXTS_MODE` | `off` for now |
| `QUO_API_KEY` | Your Quo API key (Quo → Settings → API). Paste it here only, never in chat or code |
| `QUO_FROM_NUMBER` | `PNr45WWUoC` (the Cold Outbound number, +1 916-776-8826) |
| `QUO_WEBHOOK_SECRET` | From step 4 below |
| `RESEND_API_KEY`, `RESEND_FROM` | Optional, for reply emails to the coach |

3. Deploy. The build runs the database migration first (`vercel.json`).

### 3. Make the two logins (once)
On your computer, with the Supabase strings in `.env.local` and the real names, emails, passwords (10+ characters) and the two mobile numbers in the `CLIENT_*` / `COACH_*` lines:

```bash
set -a; . ./.env.local; set +a; npm run db:seed
```

Run it again any time to reset a password. Then delete the passwords from `.env.local`.
There is no sign-up page; these two are the only accounts.

### 4. Texts: Quo webhook
1. Quo → Settings → Webhooks → new webhook. URL: `https://<your app>/api/quo/webhook`. Event: **message.received**. Limit it to the Cold Outbound number if Quo offers that.
2. Copy its signing secret (starts with `whsec_`) into Vercel as `QUO_WEBHOOK_SECRET`, and redeploy.

The app only acts on texts **from the client's mobile number to the Cold Outbound number**, with a valid signature.
Every other text on that inbox (cold-outbound replies) is ignored. It only ever texts the client, and the coach if she picks "Text" for reply alerts.

### 5. Scheduled texts: the cron
`vercel.json` asks Vercel to call `/api/cron/tick` every 15 minutes. Vercel's free (Hobby) plan only allows once a day and refuses the deploy otherwise, so either:
- use Vercel Pro, or
- delete the `crons` line from `vercel.json` and use a free outside scheduler (cron-job.org, or a GitHub Actions schedule) to call
  `GET https://<your app>/api/cron/tick` every 15 minutes with the header `Authorization: Bearer <CRON_SECRET>`.

Calling it more often is safe: each text is claimed once and never sent twice.

### 6. Turn texts on
1. Log in, finish onboarding, check Settings (call time, his number, check-in times).
2. Set `TEXTS_MODE=live` in Vercel and redeploy.
3. Watch the Check-ins tab. To pause for a week: Settings → Pause all texts.

Texts only go out 8am–8pm Pacific. Quo bills per text; a normal week is about 4–6 texts.

## Where things live

| Path | What |
| --- | --- |
| `src/content/words.ts` | Every word on screen: onboarding, task types, the leverage questions, the call script, the text messages. Edit here. |
| `src/lib/` | The logic: tasks, calls, check-ins, Quo, stats, login. No screens. |
| `src/app/` | Pages and the three API routes (`api/quo/webhook`, `api/cron/tick`, `api/files/[id]`). |
| `src/components/` | Task row, type menu, leverage scorer and radar, charts. |
| `drizzle/` | Database migrations (made by `npx drizzle-kit generate` after changing `src/lib/schema.ts`). |
| `tests/` | 36 tests of the logic on an in-memory Postgres, including texts and webhook signatures. |

## Safety rules built in
- Texts are test-only unless `TEXTS_MODE=live`. A failed or timed-out send is never retried (no double texts).
- Each scheduled text is claimed once in the database, so two cron calls at once can't both send it.
- The app can only text the two numbers in its own user table.
- Webhooks without a valid Quo signature, or more than 5 minutes old, are refused.
- Login locks for 15 minutes after 10 wrong passwords. Sessions are signed cookies, 30 days.
- Uploaded files are always downloaded, never opened in the browser, and only for a logged-in user.
