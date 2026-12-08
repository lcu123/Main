#!/bin/sh
# Runs before each Railway deploy: update the database, and make or reset the two logins
# only while the CLIENT_*/COACH_* variables are set (remove them after the first deploy).
set -e
npm run db:migrate
if [ -n "$CLIENT_EMAIL" ]; then npm run db:seed; else echo "No CLIENT_EMAIL set: logins left as they are."; fi
