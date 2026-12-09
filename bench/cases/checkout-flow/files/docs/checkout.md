# Checkout

A checkout is a `POST /checkout` from the browser with the basket id and an `Idempotency-Key` header.

1. The browser's request reaches **edge-gw** (Envoy). edge-gw asks **authz** whether the session cookie is valid; an invalid session gets a 401 there.
2. edge-gw forwards the request to **basket-api**.
3. basket-api looks up the idempotency key in **dedupe** (Redis, 24 hour TTL). If the key is there, basket-api returns the response stored with it and stops: the customer is never charged twice.
4. basket-api reads the basket and prices from **basket-db** (Postgres).
5. basket-api calls **tillpoint**, our payments service, over gRPC. tillpoint charges the card through **Adyen** and returns the payment reference.
6. basket-api writes the order to **orders-db** (Postgres), stores the response in dedupe under the key, and publishes `order.placed` on **bus** (NATS JetStream).
7. basket-api answers the browser with `201 Created` and the order number.

After the response, two consumers pick up `order.placed` on their own:

- **letterbox** renders the confirmation email and sends it through **Postmark**.
- **ledger-sync** posts the sale to **NetSuite**.

If tillpoint declines the payment, basket-api answers `402` and nothing is published.
