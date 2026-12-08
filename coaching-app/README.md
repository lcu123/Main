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

Open http://localhost:3000 and log in with the email you put in `.env.local`. With texts in test mode the login code is printed in the server log instead of texted (`npm run dev` only; a production build needs `LOGIN_CODES_IN_LOG=1` for that, which must never be set on Railway).
Texts stay in test mode (logged in the Check-ins tab, never sent) unless `TEXTS_MODE=live`.

```bash
npm test
```

To also run the two login-burst tests on a real Postgres (they make and drop their own throwaway database):

```bash
TEST_DATABASE_URL=postgres://postgres@localhost:5432/postgres npm test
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
| `TEXTS_MODE` | `live`. Login codes are texts, so the live site lets nobody log in while this is anything else |
| `QUO_FROM_NUMBER` | `PNr45WWUoC` (the Cold Outbound number) |
| `QUO_API_KEY` | Your Quo API key (Quo → Settings → API). Paste it here only, never in chat or code |
| `QUO_WEBHOOK_SECRET` | From "Texts: Quo webhook" below |
| `RESEND_API_KEY`, `RESEND_FROM` | Optional, for reply emails to the coach |

On **texts-cron**: `DATABASE_URL`, `APP_TIME_ZONE`, `TEXTS_MODE`, `QUO_FROM_NUMBER`, `QUO_API_KEY`,
and `APP_URL` = `https://${{app.RAILWAY_PUBLIC_DOMAIN}}`. Keep `TEXTS_MODE` the same on both.

### Make the two logins (once)
1. On **app**, add `CLIENT_NAME`, `CLIENT_EMAIL`, `CLIENT_PHONE`, and the same three `COACH_*` lines.
2. Deploy. The pre-deploy step sees the emails and makes both logins. Each must have its own phone.
3. Clear `CLIENT_EMAIL` and `COACH_EMAIL` again, so later deploys leave the logins alone.

There is no sign-up page; these two are the only accounts.

There are no passwords. Each person logs in with their email or mobile number and a 6-digit code texted to the
mobile on file (from `QUO_FROM_NUMBER`). The phone is the key to the login, so it can't be changed inside the app.
To change only a phone: set `CLIENT_PHONE` (or `COACH_PHONE`) on **app**, deploy, then clear it again.
To change a name too: also set that person's `*_EMAIL` (the same email as now) and `*_NAME`. Anything left empty
keeps what is on file. The deploy stops with a plain message if a phone already belongs to the other login, or if
an email belongs to the other person's role.

Locked out (too many codes asked for)? Redeploy **app**: every deploy clears all login codes and their limits.
"Quo refused it" on the login page means a settings problem: check `QUO_API_KEY` and `QUO_FROM_NUMBER` on **app**.

### Texts: Quo webhook
1. Quo → Settings → Webhooks → new webhook. URL: `https://<app address>/api/quo/webhook`. Event: **message.received**. Limit it to the Cold Outbound number if Quo offers that.
2. Copy its signing secret (starts with `whsec_`) into **app** as `QUO_WEBHOOK_SECRET`.

The app only acts on texts **from the client's mobile number to the Cold Outbound number**, with a valid signature.
Every other text on that inbox (cold-outbound replies) is ignored. It only ever texts the client, and the coach if she picks "Text" for reply alerts.

### Turn texts on
1. Set `TEXTS_MODE=live` on **both** app and texts-cron (the app needs it to text login codes).
2. Log in, finish onboarding, check Settings (call time, his number, check-in times).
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
| `tests/` | 56 tests of the logic on an in-memory Postgres, including texts, login codes and webhook signatures. Two of them run only with `TEST_DATABASE_URL` set to a real Postgres server: they fire parallel bursts at the login limits, which the in-memory one can't. |

## Safety rules built in
- Texts are test-only unless `TEXTS_MODE=live`. A failed or timed-out send is never retried (no double texts).
- Each scheduled text is claimed once in the database, so two cron calls at once can't both send it.
- The app can only text the two numbers in its own user table.
- Webhooks without a valid Quo signature, or more than 5 minutes old, are refused.
- Login is by a 6-digit code texted to the person's own mobile. A code works once, for 10 minutes, only in the browser that asked for it, and dies after 5 wrong tries. At most 3 codes per 15 minutes and 10 a day per login, so guessing is capped at 50 tries a day. Requests for one login take turns, so a burst of requests can't slip past these limits. The login page gives the same answer whether or not a login exists. Only a keyed hash of each code is stored. Sessions are signed cookies, 30 days.
- Uploaded files are always downloaded, never opened in the browser, and only for a logged-in user.
