# Deployment across two regions

## Request

Draw how ferry is deployed across the two regions and what happens on failover. It's described in docs/regions.md.

## Questions

1. Which region takes writes in normal operation?
   Answer: eu-west-1, where the Aurora writer is.
2. What moves traffic to the other region?
   Answer: the on-call flips the region in switchyard, which changes the Cloudflare load balancer's pool; nothing switches on its own.
3. What is not copied to the standby region, and how is it restored after a failover?
   Answer: the ferry-search OpenSearch index; the reindex job rebuilds it from the database, in about 40 minutes.
4. What does the lighthouse runbook do?
   Answer: it promotes the Aurora secondary in eu-central-1, starts the reindex job, and raises ECS there from 2 to 16 tasks.
