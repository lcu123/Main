-- Passwords are gone. Kept through 0001 so the password build could keep running during that deploy;
-- now nothing reads it, and a NULL hash must never meet the old password check after a rollback.
ALTER TABLE "users" DROP COLUMN IF EXISTS "password_hash";
