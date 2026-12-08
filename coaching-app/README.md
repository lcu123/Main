# Show Up

A private weekly-accountability app for two people: a client and his coach.
He plans, scores and commits to tasks; she runs a 30-minute weekly call from
a guided script; the app texts him between calls and tells her when he replies.

- What it does, screen by screen: [SPEC.md](SPEC.md)
- What it looks like: [`screenshots/`](screenshots) (from the automated click-through, desktop and 390 px phone)

## Run it on your computer

Needs Node 20+ and a Postgres database.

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

## Live on Railway

It runs as one Railway project, **show-up-coaching**, with three parts:

| Service | What it does |
| --- | --- |
| `app` | The website. Before each deploy it runs the database migration (`npm run predeploy:railway`). |
| `texts-cron` | Runs `npm run tick` every 15 minutes: sends due check-ins, follow-ups and reminders, then stops. |
| `Postgres` | The database. |

Both code services use this folder (`coaching-app`) of the repo. `railway.json` here only picks the
builder; each service's start command, schedule and health check live in its own Railway settings.

### Variables

On **app**:

| Name | Value |
| --- | --- |
| `DATABASE_URL` | `${{Postgres.DATABASE_URL}}` |
| `SESSION_SECRET`, `CRON_SECRET` | Long random strings (already set) |
| `APP_URL` | `https://${{RAILWAY_PUBLIC_DOMAIN}}` |
| `APP_TIME_ZONE` | `America/Los_Angeles` |
| `TEXTS_MODE` | `off` until you are ready, then `live` |
| `QUO_FROM_NUMBER` | `PNr45WWUoC` (the Cold Outbound number) |
| `QUO_API_KEY` | Your Quo API key (Quo → Settings → API). Paste it here only, never in chat or code |
| `QUO_WEBHOOK_SECRET` | From "Texts: Quo webhook" below |
| `RESEND_API_KEY`, `RESEND_FROM` | Optional, for reply emails to the coach |

On **texts-cron**: `DATABASE_URL`, `APP_TIME_ZONE`, `TEXTS_MODE`, `QUO_FROM_NUMBER`, `QUO_API_KEY`,
and `APP_URL` = `https://${{app.RAILWAY_PUBLIC_DOMAIN}}`. Keep `TEXTS_MODE` the same on both.

### Make the two logins (once)
1. On **app**, add `CLIENT_NAME`, `CLIENT_EMAIL`, `CLIENT_PASSWORD` (10+ characters), `CLIENT_PHONE`,
   and the same four `COACH_*` lines.
2. Deploy. The pre-deploy step sees `CLIENT_EMAIL` and makes (or resets) both logins.
3. Delete the eight `CLIENT_*` / `COACH_*` variables again. Change each password in Settings after the first login.

There is no sign-up page; these two are the only accounts.

To change a name later without touching passwords: set `CLIENT_EMAIL` (or `COACH_EMAIL`) and `CLIENT_NAME`
(or `COACH_NAME`), leave the passwords empty, deploy, then clear the email again.

### Texts: Quo webhook
1. Quo → Settings → Webhooks → new webhook. URL: `https://<app address>/api/quo/webhook`. Event: **message.received**. Limit it to the Cold Outbound number if Quo offers that.
2. Copy its signing secret (starts with `whsec_`) into **app** as `QUO_WEBHOOK_SECRET`.

The app only acts on texts **from the client's mobile number to the Cold Outbound number**, with a valid signature.
Every other text on that inbox (cold-outbound replies) is ignored. It only ever texts the client, and the coach if she picks "Text" for reply alerts.

### Turn texts on
1. Log in, finish onboarding, check Settings (call time, his number, check-in times).
2. Set `TEXTS_MODE=live` on **both** app and texts-cron.
3. Watch the Check-ins tab. To pause for a week: Settings → Pause all texts.

Texts go out at the times picked, day or night (Pacific time). Quo bills per text; a normal week is about 4–6 texts.
Running the text check more often is safe: each text is claimed once and never sent twice.

### Other hosts
`vercel.json` is still here for Vercel (it calls `/api/cron/tick` with `Authorization: Bearer <CRON_SECRET>`
every 15 minutes, which needs Vercel Pro). Any Postgres works for `DATABASE_URL`.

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
