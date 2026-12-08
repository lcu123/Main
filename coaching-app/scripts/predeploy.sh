#!/bin/sh
# Runs before each Railway deploy: update the database, clear login codes (which also lifts the
# code limits for anyone locked out), and make or update a login only while its CLIENT_* or
# COACH_* variables are set.
set -e
npm run db:migrate
npm run db:clear-codes
if [ -n "$CLIENT_EMAIL$COACH_EMAIL" ]; then npm run db:seed; else echo "No CLIENT_EMAIL or COACH_EMAIL set: logins left as they are."; fi
