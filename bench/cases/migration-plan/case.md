# Migration plan in phases

## Request

Draw our plan for moving accounts from MySQL to Postgres, so the team sees the phases. It's in docs/accounts-migration.md.

## Questions

1. What makes the first copy of the accounts in core-db?
   Answer: bulkhead, one snapshot load, in phase 1.
2. What keeps core-db up to date with legacy-db until writes move?
   Answer: ripple, reading legacy-db's binlog.
3. How are reads moved to core-db?
   Answer: per tenant, in steps of 10%, then 50%, then 100%.
4. After writes move to core-db, how is legacy-db kept current, and for how long?
   Answer: ripple runs in reverse, from core-db to legacy-db, for 21 days.
