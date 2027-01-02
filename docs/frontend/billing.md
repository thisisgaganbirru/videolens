# Billing (client half)

User-facing name: the paid plan is called **Plus** everywhere a user reads it (owner, 2026-11-14). "Paid plan" / "paid tier" stays the technical term in these docs and in code, settings and API values (`plan: "paid"`, `PAID_RUNS_PER_DAY`); do not write "VideoLens Plus".

The paid plan, owner's "Level 3, one paid plan" (2026-11-13): $12 a month (or
a yearly price) for **60 runs a day** (UTC; 100 a month until 2026-11-14) on
our Gemini key, videos up to 10 minutes / 500 MB without a key of your own,
extra runs past the 60 billed per run with a hard cap of **200 extra runs a
calendar month**. Never described as unlimited. BYOK runs never count. History stays in the browser. The server half
(Stripe, webhooks, the per-account run count) is the backend's doc; this one
covers what the app shows and how it gets to Stripe.

No Stripe.js, no card fields, no new dependency. Checkout and the Customer
Portal are Stripe-hosted pages reached by a top-level redirect.

**Billing off looks exactly like before.** Nothing is fetched and nothing is
drawn unless the server's `billing` capability is `ok` *and* someone is
signed in (the same gate as the Account tab) *and* `GET /api/billing` answers
`{"enabled": true, ...}`. A failed request retains the reserved Upgrade /
Billing space with "Billing unavailable."; disabled billing still draws
nothing. The Plan and usage card remains independent of billing.

## Contract used

- `GET /api/billing` (bearer required; anonymous 401). Off: `{"enabled":
  false}`. On: `{"enabled": true, "plan": "free"|"paid", "status",
  "interval": "month"|"year"|null, "current_period_end", "cancel_at_period_end",
  "runs": {"limit", "used", "period"}, "extra_runs", "prices": {"month", "year", "extra_run"}}`, each
  price `{"amount", "currency"}` (minor units) or null. `runs.period`
  (2026-11-14) is `day` on both plans; missing reads as `day`
  (`BillingDetails.runs.period`). `extra_runs` (2026-11-14, backend commit
  12d30d0) is `{"used", "limit", "period": "month", "resets_at"}` on a paid
  account and null on a free one; `limit` is null when the monthly cap is
  off. Read into `BillingDetails.extraRuns` (`BillingExtraRuns`): only for
  `plan: "paid"`, and a missing, null or unreadable field (unreadable count,
  or a limit that is neither a count nor null) becomes null, so an older
  backend leaves the Billing card exactly as it was.
- `POST /api/billing/checkout` `{"interval"}` → `{"url"}`; 409
  `already_subscribed`.
- `POST /api/billing/portal` → `{"url"}`; 404 `no_billing_account`.
- Both return to `/app?view=account&billing=success|cancel`.
- `complimentary` (2026-11-14): top-level boolean on `GET /api/billing`
  (full body even with Stripe off for a complimentary account),
  `entitlement.complimentary` on `GET /api/me`, `complimentary` on a signed-in
  `GET /api/free-runs`; 409 `complimentary_plan` from checkout and portal.
  See "Complimentary Plus" below.
- `GET /api/free-runs` gains `plan` and `overage`; `GET /api/limits` gains an
  optional `paid` tier; the capabilities report gains a `billing` row.

## Layers

| Layer | File | What |
|---|---|---|
| domain | `domain/entities.ts` | `BillingPlan`, `BillingInterval`, `BillingPrice(s)`, `BillingExtraRuns`, `BillingStatus`, `BillingDetails` (the enabled variant); `FreeRunsStatus.plan/overage`; `MediaLimitsTable.paid` |
| domain | `domain/ports.ts` | `BillingGateway` (`fetchBilling`, `startCheckout`, `openPortal`) |
| infrastructure | `infrastructure/billingGateway.ts` | `FetchBillingGateway` over the shared `ApiClient` (bearer rides along). Normalises: only a literal `enabled: true` turns billing on; unreadable run counts throw; a price needs a count and a 3-letter currency or it is null; the redirect URL must be `https:` |
| infrastructure | `infrastructure/container.ts` | `billingGateway` |
| application | `application/useBilling.ts` | Module store (like `useFreeRuns`) with an owner epoch. `useBilling(userId, enabled)` (called once, HomeScreen) and `useBillingActions()` (Plan group) |
| application | `application/useMainTab.ts` | `takeSearchParam(name)`: read a query param and strip it with `replaceState`, keeping Next's history state |
| components | `components/panels/AccountPanel.tsx` | `PlanCard` with `PlusOffer`, `ExtraRunsLine` and the space held for them, the checkout-return notice |
| components | `components/FreeRunsBanner.tsx` | Paid strip copy; the "or upgrade" link on a spent free account |
| components | `components/format.ts` | `formatPrice` (Intl, the currency's own exponent, whole amounts without decimals), `formatLongDay` |

## Account: everything in the plan card (2026-12-27)

The Upgrade and Billing groups moved into the green plan card (`PlanCard`,
layout in `auth-sign-in.md`). The rules in the next section still hold; the
drawing changed:

- **Free, billing on** (`PlusOffer`): the comparison table is one sentence,
  "Plus: 60 runs a day, videos up to 10 minutes with no Gemini key, history
  on every device" (numbers from `GET /api/limits`; the length is left out
  until the server reports one). Then "Upgrade to Plus", the price beside
  it, the quiet yearly control, and the extra-run terms with "Billed through
  Stripe. Cancel anytime."
- **Paid:** "$12 a month. Renews January 27, 2027." (or "Ends") under the
  plan name, "Manage billing" at the card's top right (filled when the
  payment failed), then "4 of 200 extra runs used this month" and the terms.
- **Pending or failed:** the offer's or the subscription's lines are laid
  out unseen (`.acct-plan-hold`), picked by the `data-plan-paid` stamp; a
  complimentary stamp holds the length line only. Failed says "Billing
  unavailable." in that space.

## Account: Plan and usage, then Upgrade or Billing (2026-11-14)

The single "Plan" group is now three (`AccountPanel.tsx`). The earlier pitch
sentence ("30 runs a day instead of 10, videos up to 10 minutes, and no
Gemini key needed") is gone: it read as if a free account needed a key.

- **Plan and usage** (`PlanUsageGroup`) is drawn for every signed-in
  account and does **not** depend on billing; it is documented in
  `auth-sign-in.md`. With billing on it takes the plan name from this read
  as well as from `/api/free-runs`.
- **Upgrade** (`UpgradeGroup`; free account, billing on). A two-column table
  (real `<table>`, sr-only caption "Your free account compared with the paid
  plan"), columns "Your free account" and "Plus":
  - "Runs a day": `runs.limit` (10) against `PAID_RUNS_PER_DAY` (60).
  - "Video length" (only when `/api/limits` reports a `paid` tier): "Up to 3
    minutes" + "or 10 with your own Gemini key" against "Up to 10 minutes" +
    "with no Gemini key". "No key needed" is never offered as a paid benefit
    on its own: a free account's runs need no key either. The one
    paid-only point is the longer video without a key.
  - Then the price ("$12 a month"; the yearly price when there is no monthly
    one), one primary button "Upgrade to Plus" (monthly checkout, yearly when
    that is the only price), and, when both prices exist, a quiet text
    control "Or pay $120 a year". No price, no button.
  - On its own line: "Past the 60, extra runs are $0.15 each, up to 200 a
    month." (no extra-run price: "…are billed per run, up to 200 a month.").
    Never "unlimited".
  - Note under the card: "Billed through Stripe. Cancel anytime. Runs with
    your own Gemini key never count."
- **Billing** (`BillingGroup`; paid). Rows "Price" → "$12 a month" / "$120 a
  year" ("Billed monthly|yearly" if that price is null) and "Renews" /
  "Ends" (`cancel_at_period_end`) → the date; "Payment failed. Update your
  card in Manage billing." when `status` is `past_due` or `unpaid` (Manage
  billing turns primary); "Extra runs this month" → "37 of 200" (the
  server's `extra_runs.used` and `limit`; just "37" when the limit is null,
  never an invented cap; no row when the field is absent or null); the
  extra-run terms line, unchanged; "Manage billing". Runs left today is in
  the Plan and usage card directly above and is not repeated.
- **Reserved height.** `useBilling().pending` is true from the moment an
  owner is set until the read answers (`Snapshot.settled`, success or
  failure). Meanwhile the panel lays out the group it expects (Upgrade, or
  Billing if `/api/free-runs` already said `paid`) with stand-in values,
  `visibility: hidden`, `aria-hidden`, `inert`, so the groups below do not
  drop when the real one lands. The stand-in's card frame is shown (its
  contents stay hidden), and static muted placeholder lines are painted
  inside that frame by an absolutely positioned overlay, so the dimensions
  never change. On failure the same framed card says "Billing unavailable.";
  a later successful read recovers it. (Codex's first pass drew the lines
  over an invisible group, which read as a blank hole; reviewed 2026-11-14.)
  The stand-in is the Billing card when `/api/free-runs`, `/api/billing` or
  the session's `/api/me` entitlement already says `paid`.
  `useBilling().failed` distinguishes failure from disabled billing; a
  failed refresh keeps the last-known data for sizing and entitlements.
  With billing off nothing is reserved. The
  paid stand-in carries an extra-runs row (0 of 200), so the row is reserved
  too; an older backend without the field leaves the row invisible and
  unannounced, preserving its space when the card lands.
- **Actions.** A press asks the server for the URL (label "Opening…",
  `aria-disabled` on every control), then `window.location.assign(url)`.
  `already_subscribed` → "You are already on Plus." + re-read;
  `no_billing_account` → a sentence + re-read; anything else through
  `classifyGatewayError`. A `pageshow` with `persisted` (back button from
  Stripe restoring the page from bfcache) clears "Opening…" and re-reads.

## Returning from Checkout

`?billing=` is read once per load (`takeCheckoutReturn`) and stripped, so a
reload does not repeat the notice. The notice sits under the Account header
in an always-mounted `role="status"` slot (empty, it takes no space):

- `cancel` → "Checkout cancelled. Nothing was charged." (quiet tone).
- `success` → "Confirming payment…" while the plan is re-read at 0, 1.5, 4,
  8, 13 and 20 s (the webhook can land after the redirect); it stops at the
  first `paid` and becomes "You’re on Plus.", else "We have not seen
  your payment yet. If you completed checkout, it will show here shortly."
  Either way the free-runs read is revalidated so the strip and upload limits
  follow.
- Signed out on return (paid in a browser where the app's session is not):
  "Checkout finished. Sign in with the email you paid with to see your plan."

The plan is also re-read on `visibilitychange` → visible and on the native
app's resume, throttled to once per 1.5 s.

## Free-runs strip and limits

- Paid, not exhausted: "**N of 60 runs left today.**" with no pill.
- Paid, past the allowance with `overage`: "**You have used today's 30
  runs.** Extra runs are billed at $0.xx each, up to 200 a month." Not
  blocked.
- Free account spent, billing on: the add-key sentence gains ", or upgrade
  for 30 a day." ("upgrade" links to Account).
- `useMediaLimits(signedIn, paid)`: `paid` tier when the plan is paid and the
  server reported one, else `signed_in_byok` with a key, else `standard`.
  `paid` comes from the billing read or the free-runs `plan`, whichever knows.

## The installed app (decision)

No Browser plugin. In the Capacitor WebView, `location.assign` to a host that
is not the app's own goes through `BridgeWebViewClient.shouldOverrideUrlLoading`
→ `bridge.launchIntent`, which opens it with `ACTION_VIEW` in the system
browser and leaves the WebView where it was: the same path `target="_blank"`
links already take (`UpdatePrompt`). So the same code works on web and
Android. After the hand-off the panel says "Opened in your browser. Come back
here when you’re done." and the plan is re-read on resume. The Stripe return
URL then lands in the browser, not the app: there the user sees the web app
(signed out unless they also signed in there, hence the signed-out notice).
Paying in the browser is deliberate: Stripe's pages need a real browser, and
an in-app WebView checkout is what store policies look hardest at.

## CSP (finding: no change)

`security/csp.mjs` needs nothing. `connect-src` governs `fetch`, and every
billing fetch goes to the API origin, which is already allowed. Moving to
`checkout.stripe.com` / `billing.stripe.com` is a top-level navigation, which
CSP does not govern (`navigate-to` never shipped). `form-action 'self'` does
not apply: no form posts to Stripe. `Permissions-Policy: payment=()` only
restricts the Payment Request API in our own documents, not Stripe's page.
No inline script was added, so the hashes are unchanged.

## Legal (drafts)

Terms gain a "Paid plan" section (headed "Plus" since 2026-11-14) (auto-renewing monthly/yearly until
cancelled; cancel in Manage billing and keep access to the end of the paid
period; extra runs billed per run at the checkout price; BYOK runs do not
count; no refunds for partial periods except where the law requires; price
changes announced before renewal). Privacy gains "Payments" (Stripe processes
payments; we never see or store the card number; we keep the Stripe customer
and subscription IDs, plan status and renewal date, a daily run count and,
since 2026-11-14, a monthly extra-run count),
and "Third-party services" names Stripe. **Both are drafts for the owner's
legal review.** The media-terms key moved to `videolens-media-terms-v3`
(v1 and v2 retired) so everyone re-accepts once.

## Error codes (follow-up, 2026-11-13)

| Where | Response | What the app says |
|---|---|---|
| `POST /api/runs` | 402 `extra_runs_cap` (`limit`, default 200) | "You’ve reached this month’s limit of N extra runs. Your included runs come back tomorrow." (2026-11-14; was "Runs reset next month.") (`createRunFailureMessage` in `runsGateway.ts`; shown as the run's error line; no upgrade offer, the account is already paid; not treated as `free_runs_used`) |
| `DELETE /api/me` | 503 `subscription_cancel_failed` | Deletion problem `subscription` in `useAccount.ts`: "We couldn’t cancel your subscription, so your account was not deleted. Your account and subscription are unchanged. Try again in a moment." Checked before the generic 503 ("not available"); the form stays usable |
| checkout / portal | 400 `invalid_interval`, 503 `billing_disabled` / `billing_unavailable` | "Billing is unavailable right now. Try again later." (`useBillingActions`) |

Deleting an account cancels any subscription immediately (no refund for the
rest of the period); billing rows are deleted, Stripe keeps its customer
record for invoices and tax. Terms "Plus" and Privacy "Payments" say so
(still drafts).

## Known limits

- The comparison's "60 a day" is the server's `paid.runs_per_day` from
  `GET /api/limits` (since 2026-12-26; the constant `PAID_RUNS_PER_DAY` is
  only the stand-in until that read lands or from an older server). The terms
  line's "200 a month" is still a constant (`PAID_EXTRA_RUNS_PER_MONTH`): the
  free body carries no extra-run cap (`extra_runs` is null there). The paid card's "Extra runs this month" row
  uses the server's own `extra_runs.limit`; the terms sentence beside it
  still uses the constant. If the server's cap setting changes, change the
  constant too.
- `extra_runs.used` counts runs still in flight past the included ones
  (backend `held` rows), so it can be one or two ahead of what Stripe has
  billed. `resets_at` is read but not shown.
- A user who pays in the browser and never signs in there sees the plan only
  after the app next reads billing (resume or tab visible).

## Complimentary Plus (2026-11-14)

An account the owner flags by hand in the database is on the paid plan with
no Stripe subscription, even on a server with Stripe unconfigured (backend:
`docs/backend/billing.md`). Rule in the client: **if any read says
`complimentary: true`, the account is Plus, whatever `enabled` says**, and
nothing is offered to buy or manage.

- **Where it is read.** `GET /api/free-runs` `complimentary` →
  `FreeRunsStatus.complimentary` / `FreeRunsBanner.complimentary` (forces
  `plan: "paid"` and `overage: false`); `GET /api/me`
  `entitlement.complimentary` (`AccountEntitlement.complimentary`, optional);
  `GET /api/billing` `complimentary` → `BillingDetails.complimentary`.
  `HomeScreen` ORs the plan and run-count reads; `AccountPanel` adds `/api/me`.
- **The billing body.** `normalise` now returns a details object for
  `enabled: true` *or* `complimentary: true`. `BillingDetails.stripe` carries
  the server's own `enabled`; `enabled: true` on the client type means "the
  body describes a plan". Complimentary bodies never carry `extraRuns`.
  `/api/billing` is still only requested when the `billing` capability is
  `ok` (Stripe on): with Stripe off nothing new is fetched, and the
  run-count and `/api/me` reads carry the flag instead. So an ordinary
  account on a Stripe-off server makes exactly the requests it did before.
- **Account.** Plan and usage reads "Plus" with one muted line under the
  name, "Complimentary. Nothing to pay." (`.acct-plan-sub`). No Upgrade
  group, no Billing group (so no price, renewal, extra-runs row or Manage
  billing), no stand-in for either. Runs come from the run count (60 a day).
- **Layout hold.** The pre-paint stamp `data-plan-paid` is now
  `"complimentary"` (stored `videolens-plan-paid = c`) when the last read
  said complimentary, empty for a subscription (stored `1`, unchanged).
  With that stamp, CSS leaves the extra-run lines out of the space held
  while the plan is unknown (`.acct-ghost-extra`). Measured return-visit layout shift on Account:
  0 at 412, 0.0009 at 1280 (Stripe on and off). The first visit on a
  device (no stamp) still lays out the Upgrade stand-in and drops it, like
  any first visit.
- **Out of runs.** Past the 60 the server answers 402 `free_runs_used`.
  `markFreeRunsUsed` keeps the last read's plan and `complimentary` for the
  same scope (it used to force `free`), so the strip says "You've used
  today's 60 runs. They reset at <time>." and the block offers only "Use
  your own Gemini key" (`blockedOffer` is `key`: the plan is never `free`).
  No "Upgrade to Plus" anywhere.
- **409 `complimentary_plan`** on checkout or portal: no control asks for
  either, so it can only follow a stale screen. `useBillingActions` shows
  "Your account has complimentary Plus. There is nothing to pay for." and
  re-reads the plan.
- **Saved History** is gated on sign-in and the server's `saved_history`
  answer, never on billing, so it shows for complimentary exactly as for a
  subscriber, Stripe on or off (`saved-history.md`). Landing reads the run
  count's `plan`, which is `paid`: "60 runs a day on Plus."

## Saved history and the plan (2026-11-14)

The Upgrade comparison has a third row group, History: "Last 20 in this
browser" against "Saved to your account, on every device". After a plan
ends, saved runs are kept until `expires_at`; History shows a quiet notice
with the date and the Account page's History row says "Saved to your account
until <date>". Restoring a held account calls `refreshBilling()`; it comes
back on the free plan. See `saved-history.md`.

## Changelog

- 2026-11-14 · Codex · added static billing loading lines and an unavailable overlay within the existing reservation, retained the paid extra-runs row's space for older responses, and strengthened Account usage emphasis without changing the upgrade comparison

- 2026-11-13 · frontend agent · created: billing gateway + `useBilling`, Account Plan group, checkout-return notice, paid strip copy and "or upgrade" link, paid upload tier, Terms "Paid plan" and Privacy "Payments" drafts, terms key v3, CSP reviewed (no change)
- 2026-11-13 · frontend agent · handled 402 `extra_runs_cap`, 503 `subscription_cancel_failed` on account deletion, and 400 `invalid_interval` / 503 `billing_disabled`/`billing_unavailable` on checkout and portal; Terms and Privacy say deleting the account cancels the subscription immediately
- 2026-11-14 · frontend agent · free-plan pitch no longer leads with "100 runs a month" (the free account is now 10 a day): "videos up to 10 minutes without your own key, and runs past the daily limit", included runs and extra-run price as a trailing clause; offer flagged for an owner rethink
- 2026-11-14 · frontend agent · paid plan is 30 runs a day: pitch "The paid plan: 30 runs a day instead of 10, videos up to 10 minutes, and no Gemini key needed. Past the 30, extra runs are $X each, up to 200 a month."; paid card "N of L used today." and "Extra runs are $X each, up to 200 a month."; identity "Runs left today"; `runs.period` read (missing = day); `PAID_RUNS_PER_MONTH` removed; Terms and Privacy follow
- 2026-11-14 · frontend agent · Account refinement: the Plan group is split into Plan and usage (always, see auth-sign-in.md), Upgrade (two-column comparison, price, one "Upgrade to paid" action, yearly as a quiet link, extra-run terms on their own line) and Billing (price, renews/ends, terms, Manage billing); pitch sentence removed; `useBilling().pending` + an inert stand-in reserve the group's height; extra runs used this month not shown (not in the API)
- 2026-11-14 · frontend agent · paid Billing card shows "Extra runs this month" ("N of L", or "N" when the cap is off) from the new `extra_runs` field (`BillingExtraRuns`, normalised to null when absent/unreadable or on a free plan); the reserved paid stand-in includes the row; terms sentence unchanged
- 2026-11-14 · frontend agent · loading / failed billing now shows the reserved card's frame with the static lines or "Billing unavailable." inside it (was a blank hole); `/api/me`'s plan also picks the paid stand-in; extra-runs row and reserved heights re-verified in the browser
2026-11-14 · frontend agent · Upgrade comparison gains a History row (last 20 in this browser vs saved to your account, on every device); restoring a held account re-reads the plan (`refreshBilling`); the plan-ended window for saved runs is shown on History and the Account History row (see saved-history.md)
- 2026-11-14 · frontend agent · Account stand-in: until a read names the plan both stand-ins are rendered and the pre-paint `data-plan-paid` hint (last plan read, `videolens-plan-paid`; written from billing/free-runs in HomeScreen and from a paid `/api/me` entitlement in AccountPanel, cleared by a free read and on sign-out) picks Billing vs Upgrade: paid at 412 0.0239 -> 0.0000 with the hint (first visit and a stale hint still 0.0239 once). Paid plan with failed reads shows "Length unavailable" instead of the free length
- 2026-11-14 · frontend agent · paid plan is named Plus in the UI
- 2026-11-14 · frontend agent · complimentary Plus: `complimentary` read from billing, free-runs and `/api/me` (a complimentary billing body reads as paid even with `enabled: false`); Account shows Plus with "Complimentary. Nothing to pay." and no Upgrade/Billing group; `data-plan-paid="complimentary"` stamp holds the layout; a 402 past the 30 keeps the plan (no upgrade offer); 409 `complimentary_plan` handled
- 2026-12-26 · claude (project thread) · the paid plan includes 60 runs a day (`PAID_RUNS_PER_DAY`, was 30)
- 2026-12-26 · claude (project thread) · the app's Plus daily number comes from the server: `paid.runs_per_day` in `GET /api/limits`
- 2026-12-27 · Claude (project thread) · Account: upgrade offer and subscription lines moved into the green plan card; comparison table replaced by one sentence
- 2026-12-27 · Claude (project thread) · the Plus offer says "every run saved, not just your last 50"; free accounts now save 50 (saved-history.md)
- 2027-01-02 · Claude (project thread) · `/pricing` shows the plans to everyone and starts the same checkout (`pricing-page.md`)
