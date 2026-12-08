# Show Up: build spec

A private app for one client and one coach (his wife). It gives their weekly
coaching a fixed shape: plan big, pick the highest-leverage work, commit out
loud once a week, and get a nudge by text in between.

Built with Next.js (App Router), Postgres through Drizzle, hosted on
Railway. Texts through Quo, coach emails through Resend. All screen text is in
`src/content/words.ts`.

## People and access
- Two accounts, made by `npm run db:seed`: **client** and **coach**. No sign-up page.
- No passwords. Log in with your email or mobile number, then a 6-digit code texted to your mobile. A code works once, for 10 minutes, only in the browser that asked for it, and dies after 5 wrong tries. At most 3 codes per 15 minutes and 10 a day per login. A redeploy clears all codes. Phones are set from the server settings only (each login its own), never in the app.
- Both see the same plan. Only the coach can commit/uncommit tasks, run the weekly call, write coach notes and mark check-ins seen.

## 1. Onboarding (client, once, 9 screens)
A progress bar shows "N / 9". Answers save as he goes; Back keeps them.

| # | Screen | Saves |
| - | --- | --- |
| 1 | Welcome: why the weekly ritual works | |
| 2 | What to expect | |
| 3 | Planning Questionnaire 1/5: What do you do? | `whatIDo` |
| 4 | 2/5: Big 12-month goal, then 3–5 projects | `bigGoal12mo`; each project becomes a **milestone** with its own color. Next is off until there is one. |
| 5 | 3/5: Biggest opportunities | `opportunities` |
| 6 | 4/5: What has stopped you | `blockers` |
| 7 | 5/5: Ambitions outside work | `outsideAmbitions` |
| 8 | Schedule: weekly call day and time, check-in text days and times (any hour); shows his mobile | profile |
| 9 | Agreements, with a required "I agree to show up each and every week" box | `agreedAt`; sets the first call |

Until he agrees, every page sends him back to onboarding. The answers stay editable on the Profile page.

## 2. Dashboard
**Banner** (navy): next call as "Monday, December 14th at 6:00 am" with a live days/hours/mins/secs countdown. The coach gets **Start weekly call** (or Resume, if one is open).

**Tabs**: Schedule, Archive, Stats, Check-ins (red count of unseen replies for the coach), Files.

### Schedule tab
- **Success This Month**: last 4 weeks, bars = committed tasks finished (left axis), line = hours spent (right axis). Only committed work counts.
- **Committed Tasks**: this week's.
- **Uncommitted Tasks**: add box (title + milestone), then the list sorted by leverage score, highest first.
- **Milestones**: up to 8 active, 12 colors. Edit name/color, drop one (moves to "Dropped", can be brought back). Warning above 5.

### A task row
Milestone color down the left edge, then:
- **Type circle**. Click → round menu with 5 types and a legend:
  🚀 High Leverage, 🧘 Self Care, 🗂️ Organization & Delegation, 🏃 Habit Building, ✖️ None of these.
  Plus "Reset: Remove task type" and "Mark as completed!".
- Title, milestone, when planned, planned and spent hours. Double-click (or ⋯) opens Edit.
- **☰ steps** with a done/total count: add, tick, delete implementation steps.
- **Leverage %** for High Leverage tasks (click to score again).
- **✓** check-off on committed tasks.
- Coach only: **Commit / Uncommit**.
- The coach's note shows under the row.

### Leverage scorer
Picking High Leverage opens 6 questions, each answered 1–5 (click or press 1–5):
Aligned, Courage, ON the business, Needs accountability, Important > urgent, Growth.
A six-sided radar chart fills in as he answers. Result = sum ÷ 30, shown as a percent (e.g. 26/30 → 87%). "Complete" saves it.

### Edit Task
Milestone, title, hours spent, steps, coach note (coach only), then:
Update Task · Completed! Send to archive · Check off as done · Delete (asks "Are you sure?" first).

### Archive tab
Finished tasks, filter by milestone.

### Stats tab
Tasks done per week and hours per week (last 4 weeks), % of committed tasks finished (from call reviews), weekly call streak, average "how did the week feel", an 8-week chart, finished tasks by type.

### Check-ins tab
Every text sent (or logged in test mode) and every reply, newest first, with the task it was about. The coach marks replies seen and can keep a private note on each.

### Files tab
Upload (up to 4 MB), list, download, delete. Stored in Postgres.

## 3. Weekly call (coach runs it)
Full-screen, navy bar with a timer counting toward 30:00 (turns red after), and links to all 8 steps.
Every step shows a gold **script box** of what to ask. The script lives in `CALL` in `words.ts`.

| # | Step | What happens |
| - | --- | --- |
| 1 | Open | "How are you feeling about this week?" 1–10 buttons |
| 2 | Review the last 7 days | Each task committed before the call: **Done** (→ archive, counts as finished), **Not done** (→ back to uncommitted), **Carry over** (stays committed). Hours for each. Notes. |
| 3 | Wins | Text box |
| 4 | Roadblocks | Text box |
| 5 | Milestones check | The milestone panel, plus notes |
| 6 | Choose this week's tasks | Committed list on top, uncommitted below by leverage, Commit buttons, add box. Warning above 5. |
| 7 | Commit | For each task: when exactly, planned hours. Warning above 5. Big **I commit.** button; Next is refused until it's pressed. |
| 8 | Close | Next call date and time (defaults to the regular slot), private notes, **Finish call** |

Finishing saves a call record (length, feeling, per-task review, wins, roadblocks, notes, committed task list) and sets the next call.
The client sees "Your coach starts the call" and can follow the script on his own screen. A call started by mistake can be thrown away.

## 4. Texts between calls
Runs every 15 minutes (`npm run tick` on Railway, or `/api/cron/tick` from any scheduler). Texts go out at any hour, day or night (Pacific time). Nothing goes out while paused or before onboarding is done.

- **Check-in** at each day/time he picked (sent within 2 hours of it), naming his top committed task, rotating between message wordings:
  "Hey, it's check-in time. How's "Write the job ad" going? Reply 1 = not started, 2 = in progress, 3 = done."
- **Follow-up**, once, if no reply in 4 hours (skipped after 12).
- **Reminder** the day before the call, after the reminder time (default 6pm).

**Replies** (Quo webhook): only from his mobile to the Cold Outbound number, with a valid signature.
The reply attaches to the last text (48-hour window). "1", "2" or "3" plus any note; **"3" marks the task done**.
Then the coach hears about it by email, text, or not at all (Settings).

Sends are claimed once in the database and never retried, so a hiccup can't double-text.
`TEXTS_MODE` must be `live` to really send; otherwise everything is logged as "test mode, not sent".

## 5. Settings and Profile
- **Settings**: regular call day/time, his mobile (shown, not editable), check-in times, reminder time, how the coach hears about replies, pause all texts, move just the next call, and which mobile your login codes go to.
- **Profile**: the five questionnaire answers (editable), the coach's private notes, and past calls with length, done count, feeling and wins.

## 6. Look
Light warm background, gold small-caps headings, navy banner and call bar, purple-to-green gradient buttons, green and yellow empty states, own name ("Show Up") and check-mark logo. Works at phone width (390 px): tested on every screen.

## Not included (on purpose)
Payments, upsells, courses, videos, shipping or personal-detail forms, public sign-up.

## Data
`users`, `login_failures`, `profile` (one row: answers, schedule, settings), `milestones`, `tasks` (type, leverage answers and %, status, commit week, steps, hours, coach note), `calls`, `check_ins` (texts out and replies), `inbound_messages` (stops a resent webhook counting twice), `files`.

## Tested
- 56 logic tests (`npm test`; the two burst tests on a real Postgres server when `TEST_DATABASE_URL` is set) on a real in-memory Postgres: login codes (single use, expiry, wrong tries, limits, bursts of requests and guesses, a stranger's tries never locking the owner out), leverage math, time zones, tasks, milestones, onboarding, the call flow, the chart, texts (claimed once under load, night-time sends, follow-ups, reminders, numbers it may text), replies, webhook signatures.
- A Playwright click-through as both people at desktop and phone width, with screenshots in `screenshots/`:
  login, all of onboarding, tasks and types, the scorer, a whole weekly call, check-in texts and a reply that marks a task done, files, settings, stats.
