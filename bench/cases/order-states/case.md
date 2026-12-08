# State machine from code: an order's life

## Request

Draw the order lifecycle defined in src/orders/lifecycle.ts.

## Questions

1. From which states can a customer cancel an order?
   Answer: draft, awaiting_payment and packing.
2. After how many failed payments is an order cancelled automatically?
   Answer: after the 4th failed payment (payment_failed to cancelled).
3. What happens when the carrier loses a shipped order?
   Answer: it moves to written_off.
4. Which states are final?
   Answer: cancelled, refunded and written_off.
