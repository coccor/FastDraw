# Comparing two options

## Request

Compare the two options in docs/catalog-read-options.md so the team can pick one.

## Questions

1. Which new components does option B add?
   Answer: the Kafka topic catalog.commands, shelf-projector and shelfview (Elasticsearch).
2. In option A, what removes a product from hotshelf?
   Answer: only its 45 minute TTL and the nightly flush at 03:00; writes do not touch it.
3. In option B, where do writes go first?
   Answer: to the catalog.commands topic; shelf-projector then applies them to catalog-db and shelfview.
4. In option A, where do writes go?
   Answer: straight to catalog-db, as today.
