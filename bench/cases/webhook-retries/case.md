# Loop with retries: webhook delivery

## Request

Draw how we deliver webhooks to customers, including retries and what happens when they keep failing. See docs/webhooks.md.

## Questions

1. How many times is a failed delivery retried, and at what intervals?
   Answer: 4 times: after 2 minutes, 20 minutes, 3 hours and 18 hours.
2. How is a payload signed, and where does the key come from?
   Answer: with an Ed25519 signature in the Ferrule-Sig header, using our private key from keyring.
3. What happens after the last retry fails?
   Answer: the delivery is moved to parking-lot; nobody is notified.
4. When is a customer's endpoint disabled?
   Answer: after 5 parked deliveries within 24 hours.
