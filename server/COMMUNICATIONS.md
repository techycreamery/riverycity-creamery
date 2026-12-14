# Customer communications

Checkout saves a consent snapshot on each paid order. A MongoDB worker records preferences by normalized email, including source, timestamp, version and history. SMS and marketing start unchecked. Existing opt-outs stay in effect at checkout. Marketing remains pending until the customer follows an email verification link, selects marketing and saves.

Account → Communication preferences sends a one-hour secure link. The existing browser-only login is not trusted as server authentication. Tokens travel in URL fragments, are removed from the address bar, and remain only in memory; reopening/requesting the link is necessary after refresh. This does not migrate existing customer passwords or login.

## Email photos and unsubscribe links

The order worker builds a plain-text receipt and a branded HTML receipt with inline images. It picks the scoop first, the matching container second, and a text row when neither exists. The server ships its own thumbnails. After changing the photo library, run `node server/scripts/prepare-email-images.cjs` from the repository root on macOS and restart the server. Preview the email without sending by running `node server/scripts/order-confirmation-preview.cjs delivery > /tmp/creamery-preview.html`. Use `pickup` for a pickup example.

Personalized email footers open the communication preferences page with a signed unsubscribe token valid for one year. Only a confirmed POST can turn off order emails, marketing emails or both. This action leaves text settings unchanged. Requested resets and support replies remain available. Keep the public site's `/communication-preferences` page and `/api/communications/unsubscribe` endpoint on the same origin.

Marketing campaigns retain the SendGrid marketing group link. Offline previews, shared BCC messages and copied text use an email request to hello@steelbarrelcreamery.com. Staff must process requests received by email. Local development saves preferences in `server/data/communication_preferences.json` when MongoDB is disabled. SMS suppressions and queued messages are still transient in that mode.

## Setup

Set values in the ignored server `.env` or deployment secrets. All placeholders are in `.env.example`.

- `MONGODB_URI`: reachable persistent database for live notifications. Local file mode keeps automatic delivery off.
- `COMMUNICATION_TOKEN_SECRET`: random secret of at least 32 characters.
- `PUBLIC_SITE_URL`: public HTTPS website origin.
- `TWILIO_ACCOUNT_SID`, `TWILIO_MESSAGING_SERVICE_SID`: Twilio account and messaging service.
- `TWILIO_MARKETING_MESSAGING_SERVICE_SID` (optional): send marketing texts through a second Messaging Service, if you register a separate Marketing campaign.
- `TWILIO_FROM_NUMBER` (test credentials only): Twilio test credentials reject `MessagingServiceSid`, so set `+15005550006` and leave `TWILIO_MESSAGING_SERVICE_SID` empty to exercise the API without sending.
- `TWILIO_API_KEY_SID`, `TWILIO_API_KEY_SECRET`: preferred outbound API credentials. Without an API key, outbound requests use the Account SID/Auth Token.
- `TWILIO_AUTH_TOKEN`: still required to verify incoming Twilio webhook signatures, even when outbound requests use an API key.
- `TWILIO_INBOUND_WEBHOOK_URL`: exact public URL ending `/api/communications/twilio`, matching the URL configured in Twilio, including any slash/query.
- `SENDGRID_API_KEY`: API key with Mail Send permission.
- `SENDGRID_FROM_EMAIL_ORDERS` sends paid order confirmations and resends.
- `SENDGRID_FROM_EMAIL_MARKETING` sends campaigns to verified subscribers.
- `SENDGRID_FROM_EMAIL_SUPPORT` sends staff replies, password resets and communication preference links.
- `SENDGRID_FROM_EMAIL` is an optional shared fallback for any missing sender. Verify the sender identities or authenticate their domain. The owner connections panel checks the API key and orders sender. Delivery also requires the live switch and database, and campaigns require the unsubscribe group and postal address.
- `SENDGRID_MARKETING_GROUP_ID`: numeric marketing unsubscribe group ID.
- `SENDGRID_WEBHOOK_PUBLIC_KEY`: base64 public verification key from Signed Event Webhook settings.
- `BUSINESS_POSTAL_ADDRESS`: mailing address appended to marketing messages.
- `NOTIFICATIONS_ENABLED=true`: explicitly enables delivery after setup. It defaults off. While it is off (or MongoDB is not connected), every message that comes due is rendered and logged with status `dry-run` and nothing is sent. Messages are not held for later, so switching it on never sends a backlog of old confirmations.
- `NOTIFICATIONS_ALLOW_TEST=true`: optional testing with your own recipients. This allows REAL messages for simulated Stripe payments; it does not simulate Twilio/SendGrid. Otherwise all test-order messages are suppressed.

Enable Twilio Advanced Opt-Out and POST incoming messages to `/api/communications/twilio`. Set STOP, START and HELP responses in Twilio. STOP records phone-wide suppression and disables matching account text preferences. START removes that phone block but does not silently re-enable the account preference. The customer enables texts through the secure account link. Complete sender registration required for your number and destination before live SMS.

Enable SendGrid Signed Event Webhook and POST to `/api/communications/sendgrid`. Subscribe to group unsubscribe, global unsubscribe, spam reports, delivered, bounce, dropped and deferred. Signatures use the raw body. Marketing group unsubscribe stops marketing only; global unsubscribe/spam complaints suppress all email. Duplicate unsubscribe IDs do not duplicate account history. Provider suppression is never bypassed. Restoring provider-suppressed email requires support reconciliation with the provider, followed by fresh verified consent.

Restart the backend after configuration. Live delivery and persistent database round-trip testing have not been performed yet. Keep sending off until configuration, webhooks and your own test recipients are verified.

## Text messages (SMS)

Three kinds of text, each with its own consent:

| Text | Consent | When | Quiet hours |
| --- | --- | --- | --- |
| Order confirmation | "Text me my order confirmation and a pickup or delivery reminder" at checkout | Right after payment (dropped if not sent within 2 hours) | Exempt: it answers the customer's own action |
| Pickup / delivery reminder | Same box | `SMS_PICKUP_REMINDER_MINUTES` (60) or `SMS_DELIVERY_REMINDER_MINUTES` (120) before the window starts; skipped when the order is placed inside that lead time; dropped once the window starts | Waits until quiet hours end |
| Opt-in confirmation | "Text me new flavors and offers" (separate, unchecked by default) | Once, when a number first opts in | Exempt |
| Marketing campaign | Same marketing box | Sent from Admin → Texts | Waits until quiet hours end; dropped after 24 hours |

Quiet hours default to 9 PM–8 AM in `BUSINESS_TIMEZONE` (America/Denver). Delivery windows and pickup times are also computed in that zone, so the server's host zone no longer matters. Customers' own time zones are assumed to match the shop's.

Before each send the worker rechecks the phone suppression list, the customer's current preference, the order's payment status and cancellation, and expiry. Test-mode Stripe payments are suppressed unless `NOTIFICATIONS_ALLOW_TEST=true`.

Ticking an order-text box at checkout turns order texts on for that customer even if an earlier checkout left them off. A phone that replied STOP stays blocked until it texts START.

**Keywords** (`POST /api/communications/twilio`, signature-verified against `TWILIO_INBOUND_WEBHOOK_URL`, and `AccountSid` must match `TWILIO_ACCOUNT_SID`):
- STOP, STOPALL, UNSUBSCRIBE, CANCEL, END, QUIT, OPTOUT, REVOKE: block every text to that phone (order texts and marketing) and turn off both SMS preferences.
- START, UNSTOP: lift the block, but don't re-enable preferences. The customer opts in again at checkout or through the account link.
- HELP, INFO: the app replies with `SMS_HELP_CONTACT` unless Twilio already replied. Twilio sets `OptOutType` when Advanced Opt-Out handles a keyword.

Twilio also blocks sends to a number that replied STOP (error 21610), so opt-outs hold even if the app's record were lost.

**Admin → Texts** shows send mode (live or dry run), subscriber count and quiet hours, previews a campaign (recipients, exact text, segment count and encoding, send time), and queues it only after you confirm. It also shows the latest 100 texts with status and reason. Phones are masked to their last four digits.

**Dry run:** `node server/scripts/sms-dry-run.cjs [delivery|pickup]` runs one sample order through the queue in memory with networking disabled. A server without `MONGODB_URI` also queues and logs texts in memory, but never sends them, because opt-outs kept in memory would be lost on restart.

### Choosing a sender

Use **one local 406 (10DLC) number in a Twilio Messaging Service**, registered as a **Low-Volume Standard brand** with **one Low-Volume Mixed campaign** covering confirmations, reminders and marketing. A short code costs about $1,000 per quarter, takes 6–10 weeks, and offers 100 messages per second this shop will never use. A toll-free number is a reasonable fallback if 10DLC registration stalls. If marketing volume grows past the Low-Volume Mixed limit (about 2,000 segments a day to T-Mobile), register a separate Marketing campaign on a second number and set `TWILIO_MARKETING_MESSAGING_SERVICE_SID`.

### Twilio console steps (you must do these yourself)

1. Upgrade the Twilio account from trial (registration and toll-free verification need a paid account).
2. **Trust Hub → Customer Profile**: create the Primary Business Profile (legal name and EIN exactly as on IRS records, address, website, authorized contact).
3. **Messaging → Regulatory Compliance → A2P 10DLC**: register a **Low-Volume Standard** brand. The fee is billed by Twilio.
4. **Phone Numbers → Buy a number**: a local Montana (406) number with SMS.
5. **Messaging → Services → Create**: add the number to the sender pool. Under **Integration → Incoming messages**, choose "Send a webhook" (HTTP POST) to `https://steelbarrelcreamery.com/api/communications/twilio`, and set `TWILIO_INBOUND_WEBHOOK_URL` to exactly that URL. Vercel forwards `/api/*` to the Render backend. Use the apex domain: `www.steelbarrelcreamery.com` answers with a 301 redirect, Twilio does not follow redirects on webhook POSTs, and the signature covers the exact URL. The domain must point at the Vercel deployment first: as of 2026-12-11 it is served by GoDaddy's site builder (`Server: DPS`), and `/api/*` returns 404 there.
6. Register a campaign on that Messaging Service: use case **Low Volume Mixed**. Give it:
   - a description that covers all three message types;
   - the opt-in description: two separate, unchecked checkout boxes, with the wording from `client/src/components/CheckoutPage.jsx`, and a public link or screenshot of the checkout page;
   - sample messages: one each from the dry-run output;
   - "embedded links: no" (unless `SMS_HELP_CONTACT` is a URL), and age-gated content: no;
   - the opt-out, help and opt-in keywords above, with replies.
   Wait for approval. Campaign vetting takes up to about 5 business days. The app must not send before approval: Twilio has blocked unregistered 10DLC traffic to US numbers since 2023.
7. **Messaging Service → Opt-Out Management**: enable **Advanced Opt-Out**. Edit the STOP, START and HELP replies so they name Steel Barrel Creamery. The HELP reply needs a contact method.
8. **Account → API keys**: create a Standard API key for `TWILIO_API_KEY_SID`/`TWILIO_API_KEY_SECRET`. Copy the Account SID and Auth Token: the token verifies webhooks.
9. Set the variables in `.env.example` on the server host, with `NOTIFICATIONS_ENABLED=false`. Place a test order to your own phone with `NOTIFICATIONS_ALLOW_TEST=true` and check Admin → Texts. Once that looks right, set `NOTIFICATIONS_ENABLED=true` and restart.

Optional, to test the Twilio API without sending: use the Test Account SID and Auth Token from the console, `TWILIO_FROM_NUMBER=+15005550006`, and an empty `TWILIO_MESSAGING_SERVICE_SID`. Test credentials don't trigger webhooks or status callbacks.

Not included: delivery receipts (status callbacks), a monthly cap per recipient (keep campaigns at or under `SMS_MARKETING_MAX_PER_MONTH`), per-recipient time zones, and scheduling campaigns for a later date.

## Marketing email campaigns

Create a JSON file with `subject` and `text`. From `server/`, preview eligible-recipient count:

```sh
node scripts/marketing-email.cjs summer-flavors campaign.json
```

After approving the content and audience, explicitly queue it:

```sh
node scripts/marketing-email.cjs summer-flavors campaign.json --queue
```

Reusing a campaign ID does not duplicate sends to the same customer. The worker rechecks verified consent and suppressions before sending, and includes the provider's unsubscribe group and mailing address. No campaign was queued or sent during implementation. A campaign editor UI is not included.

## Delivery records

The paid order is saved before notification work. A worker scans every ten seconds for paid orders with consent snapshots, including orders left unqueued by a restart. Old orders without consent snapshots are not backfilled. Unique message keys use the payment intent and channel. Indexes initialize before the worker starts.

Collections: `communicationpreferences`, `smssuppressions`, `communicationmessages`. Message states: queued, sending, accepted, suppressed (with a `reason`), failed, dry-run. SMS records keep the exact `body`, `category` (transactional or marketing), `sendAfter` and `sentAt`, which makes this collection the send log shown in Admin → Texts. Accepted means accepted by the provider, not delivered to the customer. SendGrid delivery events update a separate delivery status. Twilio delivery receipts are not tracked. A message already in flight cannot be recalled after an opt-out.

Failed or stale sending jobs are not automatically retried because provider acceptance can be ambiguous. Reconcile them with provider logs before manually requeuing a definitively unsent message. Monitor these states in production. Multi-instance deployments need a shared gateway rate limiter; access links currently have a bounded per-process IP limit and database email/time-bucket deduplication.

## Verification

```sh
node --test server/scripts/communications.test.cjs server/scripts/sms.test.cjs
node server/scripts/sms-dry-run.cjs            # one sample order through the SMS queue, nothing sent
npm run test:checkout --prefix client
npm run build --prefix client
```

Provider tests are mocked; no customer messages are sent. Tests cover consent defaults, token tampering/expiry, webhook signatures, STOP/account updates, email unsubscribe records, send failures, test-order suppression and opt-out checks immediately before queued sends.

References:
- https://www.twilio.com/docs/messaging/tutorials/advanced-opt-out
- https://www.twilio.com/docs/usage/security
- https://www.twilio.com/docs/sendgrid/for-developers/tracking-events/getting-started-event-webhook-security-features
- https://www.twilio.com/docs/sendgrid/api-reference/mail-send/mail-send
- https://www.twilio.com/docs/sendgrid/for-developers/sending-email/suppressions
