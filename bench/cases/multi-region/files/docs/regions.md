# ferry in two regions

ferry runs **active-passive**: **eu-west-1** serves all traffic, **eu-central-1** stands by.

**In each region** an Application Load Balancer sends requests to the `ferry-api` service on ECS Fargate (16 tasks in eu-west-1, 2 in eu-central-1). Each region has its own **ferry-search** OpenSearch domain for product search.

**Traffic.** `api.ferry.io` points at a **Cloudflare load balancer** with one pool per region. Only the eu-west-1 pool is enabled. Cloudflare's health checks alert the on-call but never switch pools: a person decides.

**Data.**
- **Aurora Postgres**: the writer is in eu-west-1. An Aurora Global Database secondary in eu-central-1 follows it, usually less than a second behind, and takes no writes.
- **S3**: the `ferry-uploads` bucket is copied to eu-central-1 by cross-region replication.
- **ferry-search** is not copied. eu-central-1's index is empty until a failover.

**Failover.** The on-call opens **switchyard**, our internal tool, and flips the active region; switchyard disables the eu-west-1 pool and enables eu-central-1's. Then they run the **lighthouse** runbook: it promotes the Aurora secondary in eu-central-1 to writer, starts the **reindex** job, which rebuilds ferry-search from the database in about 40 minutes, and raises ECS in eu-central-1 from 2 to 16 tasks. Search answers empty until reindex finishes.
