BEGIN;

SET LOCAL lock_timeout = '5s';

DROP TABLE "users" RESTRICT;
DROP TABLE "tenants" RESTRICT;

COMMIT;
