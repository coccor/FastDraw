# Faster product reads: two options

**Today.** **catalog-api** answers every product read from **catalog-db** (Postgres). The joins across prices, stock and translations put p95 at 900 ms. Writes come from the back office through catalog-api straight into catalog-db. We need p95 under 100 ms.

## Option A: a cache in front of the database

catalog-api first looks for the product in **hotshelf** (Redis). On a miss it reads catalog-db as today and stores the result in hotshelf with a 45 minute TTL. A cron job flushes hotshelf every night at 03:00. Writes still go straight to catalog-db and never touch hotshelf, so a product can be up to 45 minutes out of date. One new component, about a week of work.

## Option B: commands through a log, two read stores

catalog-api stops writing to catalog-db. Every write becomes a command on the Kafka topic **catalog.commands**. A new service, **shelf-projector**, reads the topic in order and applies each command twice: to catalog-db (still the system of record) and to a denormalised product document in **shelfview** (Elasticsearch). catalog-api reads products from shelfview only. A write shows up in reads about a second later. Three new components, about six weeks, and it gives us product search for free.
