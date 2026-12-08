# Request flow: checkout

## Request

Draw how a checkout request moves through our system, from the browser to the confirmation email. The details are in docs/checkout.md.

## Questions

1. Which service calls the payment provider, and which provider is it?
   Answer: tillpoint calls Adyen.
2. Which component holds the idempotency keys, and which service checks them?
   Answer: dedupe (Redis) holds them; basket-api checks them.
3. Which component sends the confirmation email, and through which provider?
   Answer: letterbox, through Postmark.
4. Which components consume order.placed?
   Answer: letterbox and ledger-sync.
