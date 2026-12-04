# Razorpay Test Mode

Test Mode orders and webhook events are isolated from real entitlements. Captured test payments show a sandbox expiry, which defaults to 24 hours. Live checkout can be restricted to an explicit QA allowlist or opened to authenticated Rankbit accounts.

Configure only the deployment environment at `/etc/rankbit/backend.env`. Credentials and webhook secrets stay on EC2. The key ID is returned to the authorized browser only when it opens an order.

- `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`
- `RAZORPAY_TEST_EMAILS` contains a comma-separated allowlist of existing account emails.
- `RAZORPAY_TEST_PLANS=seasonal` enables Seasonal Pass only. To add Session 1 in Test Mode, use `session,seasonal`.
- `RAZORPAY_TEST_ACCESS_HOURS=24` sets the sandbox expiry.
- LASTMILE is applied automatically by default. Session 1 Pass is ₹199 MRP and ₹99 payable. Seasonal Pass is ₹399 MRP and ₹189 payable. The existing `RAZORPAY_TEST_LASTMILE=false` override disables the default promotion. If supplied, `RANKBIT_LASTMILE_EXPIRES_AT` takes precedence and must be a timestamp with an explicit UTC offset.

Set automatic capture in the Razorpay **Test Mode** dashboard. Register the webhook URL `https://api.rankbit.in/api/payments/razorpay/webhook` using the same secret configured on EC2. Subscribe to `payment.authorized`, `payment.captured`, `payment.failed`, `order.paid`, and `refund.processed`. Review Razorpay Test Mode logs for successful delivery.

## Live webhook verification before checkout

Configure the Live Mode webhook at the same URL with a distinct secret. Set `RAZORPAY_LIVE_WEBHOOK_SECRET` only in the restricted API environment. Keep the existing Test Mode credentials and `RAZORPAY_WEBHOOK_SECRET` separate. A browser opens the URL with GET. Razorpay delivers signed POST requests. Signature verification uses the raw request body and does not require a Clerk session or an Origin header.

A valid Live Mode delivery without a matching Rankbit order creates an idempotent `verification_only` receipt in `payment_events`. For matched live orders, signed webhooks and authenticated status checks reconcile against the Live Mode Orders and Payments APIs. A captured order is the server-owned entitlement record. Verified refunds (including partial refunds) remove access from that order. Checkout dismissal remains resumable. An ambiguous order creation is held for reconciliation by receipt to avoid creating a second chargeable order.

## Restricted live QA rollout

- Add `RAZORPAY_LIVE_KEY_ID` and `RAZORPAY_LIVE_KEY_SECRET` in the restricted EC2 service environment. Keep the existing Test Mode values.
- Set `RANKBIT_SESSION_PASS_EXPIRES_AT` and `RANKBIT_SEASONAL_PASS_EXPIRES_AT` to the approved timestamps, including the UTC offset. Each order keeps the expiry approved when it was created.
- Set `RAZORPAY_LIVE_QA_EMAILS` to existing verified Rankbit QA account emails and `RAZORPAY_LIVE_QA_ENABLED=true` for a restricted rollout.
- Set `RAZORPAY_LIVE_PUBLIC_ENABLED=true` and remove the two QA variables for public checkout. To stop new live orders, unset the public switch and leave QA disabled. Keep the live credentials and webhook secret in place to continue reconciling existing orders and refunds.
- Verify webhook event types in `payment_events.event` alongside mode and processing status. Matched events also record provider order and payment IDs.

Outstanding manual QA includes a genuine ₹189 Seasonal Pass purchase and proof that a genuine Live Mode refund webhook alone revokes access without an authenticated status check. The automated Seasonal and webhook-only refund tests use simulated Razorpay responses.

For additional sandbox coupons, insert a document into `payment_coupons`. For example, `{_id:"PRACTICE10",mode:"test",active:true,type:"percent",value:10,expiresAt:ISODate("2027-01-31T18:29:59Z"),maxRedemptions:100,plans:["seasonal"]}`. Use `type:"fixed"` for a value in paise. A coupon replaces LASTMILE. A limited coupon reserves a slot when the order is created and the same buyer can reopen that order. Keep a reservation while a gateway order could still be paid. A definitive creation rejection releases the reservation. Investigate ambiguous creation by matching the Rankbit receipt before resetting it. A verified refund removes test access.

Test Mode supports the complete checkout and reconciliation flow. A real paid entitlement and final pass dates require a separate Live Mode release with explicit approval.
