# Webhook delivery

Every event a customer subscribes to is written to the **outbox** table in the same transaction as the change that caused it.

1. **hooks-dispatcher** reads new rows from the outbox.
2. It signs the JSON payload with Ed25519, using our private key from **keyring**, and puts the signature in the `Ferrule-Sig` header. Customers check it with our public key.
3. It POSTs the payload to the customer's endpoint with a 15 second timeout.
4. A 2xx answer marks the delivery delivered. Anything else (another status, a timeout, a refused connection) schedules a retry.
5. Retries wait 2 minutes, 20 minutes, 3 hours, then 18 hours: 4 retries after the first attempt.
6. When the 4th retry fails, the delivery is moved to **parking-lot**. Nobody is notified: customers see it in **hooks-console**.
7. When 5 deliveries to the same endpoint are parked within 24 hours, the endpoint is disabled until the customer turns it on again.

From hooks-console customers can replay a parked delivery; a replay goes back to step 2 as a new delivery.
