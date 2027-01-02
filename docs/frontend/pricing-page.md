# Pricing page

`/pricing`: what is free, what Plus costs and adds, four questions. Added
2027-01-02 at the owner's request. Before it, the price was only on the
Account page, to a signed-in reader, where billing is on.

## Files

| File | Role |
|---|---|
| `frontend/app/pricing/page.tsx` | The headline, the questions, metadata |
| `frontend/components/PricingPlans.tsx` | Client: the Plus card and the Free row, their numbers and the Plus button |
| `frontend/app/pricing/pricing.css` | `.pricing*`, `.plan*` |
| `frontend/public/og/pricing.png` | Link preview, from `scripts/render-og.mjs` (no price on it) |

Linked from the footer and the home page's "What does it cost?". Also in
`app/sitemap.ts` and `EXPORTED_ROUTES` (`application/landingRedirect.ts`).

## Where the numbers come from

| On the page | Source |
|---|---|
| $12 a month | Stripe's price from `GET /api/billing` for a signed-in reader where billing is on. Everyone else reads `PLUS_MONTHLY_PRICE` (`application/accountAllowance.ts`), because that endpoint needs a sign-in. **Changing the Stripe price means changing the constant too** |
| Yearly price, price of an extra run | Stripe only; not shown when it reports none. The owner has not set a yearly price |
| 60 runs a day, 3 and 10 minutes | `GET /api/limits`; Plus's length is not quoted until it answers |
| 10 runs a day, last 50 runs, 200 extra runs | Constants in `accountAllowance.ts`, matching the server's defaults |

Nothing says "unlimited".

## Layout

One wide green card for Plus: who it is for, price and button on the left, what
it adds on the right, each line against the free number. Free is a plain row
under it. The owner chose this on 2027-01-02 from three designs drawn from real
pricing pages; this one follows Readwise's. On a phone everything stacks, Plus
first. "Cancel anytime." is left out where Plus isn't sold.

## The Plus button

| Reader | What the card shows |
|---|---|
| Reads not in yet | Empty, with the button's height held |
| On Plus (subscription or complimentary, any read says so) | "Your plan", "See your plan" → Account |
| Billing off on this server | "Plus isn't on sale yet." |
| Server unreachable, or the plan read failed | "Plus can't be bought just now. Try again later." |
| Signed out, billing on | "Sign in to get Plus" → Account |
| Signed in, free | "Upgrade to Plus" → Stripe Checkout, and the yearly price if there is one |

## Not checked

Real Stripe, a real account, Safari, the installed app on a phone. The checks
ran on a production build with the API mocked.

## Changelog

- 2027-01-02 · Claude (project thread) · created
- 2027-01-02 · Claude (project thread) · rebuilt the plans as one wide Plus card over a Free row (owner's pick)
