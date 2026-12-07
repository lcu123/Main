# Zest Job Map (WordPress plugin)

Turns finished FieldRoutes visits with photos into job cards. The office approves each one before anything shows.
Jobs have **no page of their own**: they will be cards and pins on city pages, service pages, a Recent Work page and the "Recent jobs in Rocklin" hubs.

## What version 0.1 does (Phase 1)

- Every hour, reads FieldRoutes (read only, it never writes there):
  - photos marked "show customer"
  - on completed visits
  - for services the site shows
- Copies each photo into the media library. It turns them upright and strips all metadata (GPS, camera, date) first. FieldRoutes' links die after 15 days, so the copy is made at pull time.
- Then writes the job's **blurred** map point back into each photo as its GPS tag, on the full-size file and every size WordPress makes. The house's real point is never written. If the office switches a job to city level, its photos are tagged again with the wider point. WebP copies made by EWWW are not tagged.
- Saves a map point blurred to about half a mile, never closer than a quarter mile to the house. The real point is never saved.
  - Bed bug, roach and indoor rodent jobs get a city-level pin (about 3 miles).
- Skips:
  - customers with the FieldRoutes flag **No Website Photos**
  - properties the office has skipped
  - a second job at the same property and service within 30 days
- **Jobs → Queue** lists jobs waiting, oldest first. **Review** lets the office:
  - pick photos and a cover
  - write alt text, title and write-up
  - set the neighborhood, service, pests, home type and where
  - show the tech's first name and the review
  - tick the three privacy checks
  - Approve, Save draft, Reject, or Skip this property
- **Jobs → Pull log** shows each run. **Jobs → Settings** holds the service list, blur sizes and opt-out flag.

- Pulls stay quick:
  - photos are shrunk to 1600 px, and only as many are copied as a card can use (6)
  - a run starts no new visit after 45 seconds; when work is left, another run follows a minute later
  - **Pull now** runs in the background, so nobody waits on it

## What version 0.2 adds (Phase 2: the website)

You build each page in Elementor and drop in a Shortcode widget. The plugin makes no pages of its own.

| Shortcode | Shows | Options |
| --- | --- | --- |
| `[zest_job_feed]` | Job cards | `city`, `service`, `limit` (12), `pages="yes"` for Newer/Older links, `reviews="no"`, `heading="h2"` |
| `[zest_job_map]` | Map, with the cards under it | `city`, `service`, `height` (420), `feed="no"`, `limit`, `pages="no"` |
| `[zest_job_count]` | "Zest finished 38 rodent exclusion jobs in Rocklin in 2026." | `city`, `service`, `year` |

- Filters use names or slugs and take more than one value: `city="roseville,rocklin" service="rodent-exclusion"`.
- A block with fewer than 3 live jobs hides itself. The number is set in Settings.

Where the blocks go:
- **City hub** ("Recent jobs in Rocklin"): `[zest_job_count city="rocklin"]`, then `[zest_job_map city="rocklin"]`.
- **Recent Work page**: `[zest_job_map]` with no filter.
- **Service pages**: `[zest_job_feed service="rodent-exclusion" limit="6"]`.
- **Home page**: `[zest_job_feed limit="8"]`.

Then go to **Jobs → Settings → Website** and list:
- each hub page, e.g. `Rocklin = /recent-work/rocklin/`
- each service page, e.g. `Rodent Exclusion = /rodent-control/`

Cards and map pins link to those pages. A city with no hub links to the Recent Work page. The queue tells you when a city has enough live jobs to deserve a hub.

**Speed**
- Cards are plain HTML printed by the server. Their CSS (about 3 KB) is inline, so there's no extra file to fetch.
- Photos have their size set, `srcset` and lazy loading. Extra photos sit in a closed "See all photos" box and load only when opened.
- The map box has a fixed height. The map script (Leaflet, served from your own site) loads only when the map scrolls into view.
- Pins and counts are cached. When a job goes live, changes or comes down, the plugin clears the cache and tells Breeze to clear its page cache.
- If Flying Scripts delays scripts, keep `zjm` off its list, or the map waits for a click.

**Crawling**
- Every card's text, photos and links are in the page HTML, so they read fine with scripts off.
- Each block adds JSON-LD: an `ItemList` of the jobs. Each job is an `Article` with:
  - the photos as `ImageObject`
  - a `Service` with `provider` set to the business record
  - the blurred `Place`
  - the review, when shown
- No `AggregateRating`.
- Hub pages are ordinary WordPress pages, so All in One SEO adds them to the sitemap and gives them breadcrumbs.
- `/wp-json/zjm/v1/jobs` is a read-only JSON feed of live jobs, public fields only.

**Tracking.** GA4 events:
- `zjm_open` (card opened)
- `zjm_service` and `zjm_hub` (tag clicks)
- `zjm_quote` (quote button)
- `zjm_pin` and `zjm_pin_open` (map pins)

## What version 0.3 adds

**Write with AI** (review screen). Claude reads the office notes, the job facts and up to 4 chosen photos, and fills in the title, write-up, Google post text, pests, where, home type and empty alt texts. It also warns about what it sees in the photos (a house number, a face, a car plate) and about any text that looks like a street name. The office still edits and approves; nothing goes live from the AI alone.
- Turn it on with `define( 'ZJM_ANTHROPIC_API_KEY', '...' );` in wp-config.php (Claude Console → API keys).
- Model: Claude Opus 5.5 (`claude-opus-5-5`). Change it with `define( 'ZJM_AI_MODEL', '...' );`.
- If Claude declines a draft, Anthropic re-runs it on a fallback model (server-side fallbacks). To turn that off, remove the `fallbacks` line in `class-zjm-ai.php`.
- Cost: about 2 to 5 cents a job. Settings shows this month's count and cost.
- House style: Settings → Write with AI, one rule per line.

**Office extras**
- A live preview of the card on the review screen.
- Approval is refused when the write-up copies a recent job by more than 80%.
- Every day at 5 a.m.: jobs pending more than 30 days are rejected and their photos deleted.
- Optional Slack note each morning with how many jobs wait: `define( 'ZJM_SLACK_WEBHOOK', 'https://hooks.slack.com/...' );`
- Queue screen: a note when a city has enough live jobs to deserve a hub page.

**Hub stats and FAQ**, read once a day from all finished FieldRoutes visits this year (not only the ones with photos):

| Shortcode | Shows |
| --- | --- |
| `[zest_job_stats city="Rocklin"]` | "Zest finished 312 visits in Rocklin in 2026, most often for general pest control." and the latest visit date |
| `[zest_job_faq city="Rocklin"]` | Questions and answers from those numbers, with FAQPage schema |

**Feeds**
- RSS of live jobs: `/feed/zest-jobs/`
- IndexNow: when a job goes live or comes down, its hub, service and Recent Work pages are sent to Bing and others. Only on the live site. Switch in Settings.

**Google Business posts**. Approved jobs with "Post this job to Google" ticked go to the closest of your Google profiles, with the cover photo and a "Learn more" button to the card. Office hours only (9 to 5), oldest first, 1 a day by default. Taking a job down deletes its Google post. Sensitive jobs and text that looks like a street are never sent. Only the live site posts.

Set up (needs Google's approval of the Business Profile API first, which can take weeks):
1. Google Cloud Console: make a project, ask for Business Profile API access, turn on "My Business Account Management", "My Business Business Information" and "Google My Business" APIs.
2. Credentials → OAuth client, type Web. Add the redirect URI shown on the plugin's Settings page.
3. In wp-config.php: `define( 'ZJM_GOOGLE_CLIENT_ID', '...' );` and `define( 'ZJM_GOOGLE_CLIENT_SECRET', '...' );`
4. Settings → **Connect Google**. Google sends you back to a page with one line to paste into wp-config.php (`ZJM_GOOGLE_REFRESH_TOKEN`). The plugin does not save it.
5. Settings → **Load my Google profiles**, untick any you don't want, tick "Post approved jobs to Google", Save.

Map tiles come from OpenStreetMap. That's free with credit shown, but their rules ask heavy sites to use a paid tile service. If traffic grows, a tile key can be swapped in.

## Install

1. Add the keys to `wp-config.php`, above "That's all, stop editing". Use a FieldRoutes key made just for the website: Admin → API → Manage Keys. Read access is all it needs.

   ```php
   define( 'ZJM_FR_BASE_URL', 'https://zestlawnpest.fieldroutes.com' );
   define( 'ZJM_FR_AUTH_KEY', '...' );
   define( 'ZJM_FR_AUTH_TOKEN', '...' );
   define( 'ZJM_FR_OFFICE_ID', 1 );
   ```

2. Zip the `zest-job-map` folder, then go to Plugins → Add New → Upload Plugin and activate it.
3. Make the hourly pull run on time, not only when someone visits the site. In Cloudways go to Application → Cron Job Management and add this, every 15 minutes:

   ```
   wget -q -O - "https://zestlawnpest.com/wp-cron.php?doing_wp_cron" >/dev/null 2>&1
   ```

   Then add `define( 'DISABLE_WP_CRON', true );` to `wp-config.php`.
4. In FieldRoutes, make a customer flag called **No Website Photos**. Use it for anyone who says no.
5. Open **Jobs** and press **Pull now**. The first pull reaches back 90 days and does 25 visits per run. Each later hour picks up the rest.

Admins and Editors get the `zjm_approve_jobs` permission on activation.

## FieldRoutes use

- Each run makes about 8 to 10 reads, in batches. The daily limit is 3,000 reads, shared with every other tool.
- Each run stops at 400 calls, and stays under 60 a minute.
- The wire format matches this repo's Python client (`src/fr_mcp/client.py`):
  - form-encoded bodies
  - `key[]` lists
  - JSON filters
  - the request echo (which holds the keys) is thrown away
  - a param FieldRoutes ignores is an error

## Check it

```
php tests/run.php
```

This checks:
- the stat summary
- the blur (2,000 points: never under the minimum, never far off)
- the photo geotag (the point read back matches, nothing else is written)
- the FieldRoutes encoding
- the service list
- the street-address check

## Still to confirm on the live account

(Confirmed Dec 6, 2026: `document/get` with `includeDocumentLink=1` returns the file link as `documentLink`.)

- Google posting has never run against Google (not approved yet). It was tested against fake answers: post, refusal, delete on take-down.
- Write with AI has never run against the real Claude API (no key here). Tested against a fake answer.
- That FieldRoutes takes the stats search (`status` 1 with a `dateCompleted` filter), and how long the first year's read takes.
- That `servicedBy` is the tech on completed visits. It is for this office: 44 of 44 matched in the video work.
- How the No Website Photos flag shows in `customerFlag/get`: by code or by value. Both are checked.
