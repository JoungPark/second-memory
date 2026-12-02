BEGIN;

SET LOCAL lock_timeout = '5s';

ALTER TABLE "entries"
    DROP CONSTRAINT "entries_tenant_id_fkey",
    DROP CONSTRAINT "entries_user_id_fkey";

ALTER TABLE "tags" DROP CONSTRAINT "tags_tenant_id_fkey";

COMMIT;
