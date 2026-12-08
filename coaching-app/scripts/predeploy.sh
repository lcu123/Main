#!/bin/sh
# Runs before each Railway deploy: update the database, clear login codes (which also lifts the
# code limits for anyone locked out), and make or update a login only while its CLIENT_* or
# COACH_* email or phone is set (see scripts/seed.ts).
set -e
npm run db:migrate
npm run db:clear-codes
if [ -n "$CLIENT_EMAIL$COACH_EMAIL$CLIENT_PHONE$COACH_PHONE" ]; then npm run db:seed; else echo "No CLIENT_* or COACH_* email or phone set: logins left as they are."; fi
