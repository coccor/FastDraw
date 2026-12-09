# Moving accounts from MySQL to Postgres

The `accounts` table lives in **legacy-db** (MySQL 5.7, end of life in March). It moves to **core-db** (Postgres 16). **accounts-svc** is the only service that reads or writes accounts. Each phase is behind a flag in **flagpole**.

**Phase 1, snapshot.** **bulkhead**, our bulk loader, copies the whole table from a legacy-db replica to core-db once. accounts-svc does not change.

**Phase 2, change capture.** **ripple** reads legacy-db's binlog from the snapshot's position and applies every change to core-db, a few seconds behind. accounts-svc still reads and writes legacy-db only.

**Phase 3, reads move, tenant by tenant.** flagpole sends the reads of 10% of tenants to core-db, then 50%, then 100%, a week apart. **diffwatch** compares a sample of reads from both databases; more than 0.02% mismatches stops the rollout.

**Phase 4, writes move.** accounts-svc writes to core-db. ripple turns around and copies every change from core-db back to legacy-db for 21 days, so the flag can be turned back with nothing lost.

**Phase 5, cleanup.** ripple stops. legacy-db's table is made read-only, exported to cold storage, and dropped a month later.
