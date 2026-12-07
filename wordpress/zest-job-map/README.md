# Zest Job Map (WordPress plugin)

Turns finished FieldRoutes visits with photos into job cards. The office approves each one before anything shows.
Jobs have **no page of their own**: they will be cards and pins on city pages, service pages, a Recent Work page and the "Recent jobs in Rocklin" hubs.

## What version 0.1 does (Phase 1)

- Every hour, reads FieldRoutes (read only, it never writes there):
  - photos marked "show customer"
  - on completed visits
  - for services the site shows
- Copies each photo into the media library. It turns them upright and strips all metadata (GPS, camera, date) first. FieldRoutes' links die after 15 days, so the copy is made at pull time.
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

Not in this version: nothing shows on the site yet. The map, feeds, schema and Recent Work page are Phase 2. "Write with AI" comes next. Google Business posting is Phase 3.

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
- the blur (2,000 points: never under the minimum, never far off)
- the FieldRoutes encoding
- the service list
- the street-address check

## Still to confirm on the live account

- The field that holds a photo's file link in `document/get` with `includeDocumentLink=1`. The code takes `documentLink`, `link`, `documentURL` or `url`. If no photos copy, the Pull log will say "no photo could be copied".
- That `servicedBy` is the tech on completed visits. It is for this office: 44 of 44 matched in the video work.
- How the No Website Photos flag shows in `customerFlag/get`: by code or by value. Both are checked.
