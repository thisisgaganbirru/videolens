"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { Check } from "lucide-react";
import { formatPrice } from "@/components/format";
import {
  ACCOUNT_FREE_RUNS_PER_DAY,
  FREE_SAVED_RUNS,
  PAID_EXTRA_RUNS_PER_MONTH,
  PLUS_MONTHLY_PRICE,
} from "@/application/accountAllowance";
import { useAccount } from "@/application/useAccount";
import { accountEntryFrom } from "@/application/useAccountEntry";
import { useAuthUser } from "@/application/useAuthSession";
import { useBilling, useBillingActions } from "@/application/useBilling";
import { useCapabilities } from "@/application/useCapabilities";
import { useFreeRuns } from "@/application/useFreeRuns";
import { mainTabHref } from "@/application/useMainTab";
import { durationLabel, useMediaLimits } from "@/application/useMediaLimits";

/* Hallmark · component: plan cards · genre: editorial · theme: custom (app/tokens.css)
 * states: prerender / loading (action's room held) · signed out · free · Plus
 *         · complimentary · Plus not sold here · price or plan unreadable
 *
 * The two plans on /pricing (owner's pick, 2027-01-02, from references): Plus
 * is one wide card, the offer beside what it adds, and Free a plain row under
 * it. The green card is the Account page's plan card.
 *
 * Numbers are the server's once it has answered (`GET /api/limits`, and
 * `GET /api/billing` for a signed-in reader, the only one it tells a price);
 * until then the constants in accountAllowance.ts. The button never offers
 * what this server does not sell. docs/frontend/pricing-page.md. */

export default function PricingPlans() {
  const auth = useAuthUser();
  const capabilities = useCapabilities();
  const userId = auth.ready ? (auth.user?.id ?? null) : null;
  const { showAccount } = accountEntryFrom(auth, capabilities.auth);
  const sold = showAccount && capabilities.billing?.state === "ok";

  const { billing, pending: billingPending } = useBilling(userId, sold);
  /* Any of the three can know first, or alone: with Stripe off there is no
     plan read, and with an own Gemini key saved there is no run count. */
  const freeRuns = useFreeRuns(auth.ready ? (auth.user?.id ?? "") : null);
  const { account, loading: accountLoading } = useAccount(showAccount ? userId : null);
  const paid =
    userId !== null &&
    (billing?.plan === "paid" || freeRuns.banner?.plan === "paid" || account?.entitlement?.plan === "paid");

  const limits = useMediaLimits(userId !== null, paid);
  const actions = useBillingActions();

  const month = billing ? billing.prices.month : PLUS_MONTHLY_PRICE;
  const monthly = month && formatPrice(month);
  const yearly = billing?.prices.year ? formatPrice(billing.prices.year) : null;
  const extraRun = billing?.prices.extraRun ? formatPrice(billing.prices.extraRun) : null;
  const price = monthly ?? yearly;

  const known = auth.ready && capabilities.settled && (paid || (!billingPending && !accountLoading));
  const busy = actions.busy !== null;

  let action: ReactNode;
  if (!known) {
    action = null;
  } else if (paid) {
    action = (
      <Link href={mainTabHref("account")} className="btn btn-pill plan__btn">
        See your plan
      </Link>
    );
  } else if (!sold) {
    /* No report at all is a server that could not be reached, which says
       nothing about whether it sells the plan. */
    action = (
      <p className="plan__note">
        {capabilities.report ? "Plus isn’t on sale yet." : "Plus can’t be bought just now. Try again later."}
      </p>
    );
  } else if (userId === null) {
    action = (
      <Link href={mainTabHref("account")} className="btn btn-pill plan__btn">
        Sign in to get Plus
      </Link>
    );
  } else if (billing && price) {
    action = (
      <>
        <button
          type="button"
          className="btn btn-pill plan__btn"
          onClick={() => void actions.run(monthly ? "month" : "year")}
          aria-disabled={busy || undefined}
        >
          {actions.busy === (monthly ? "month" : "year") ? "Opening…" : "Upgrade to Plus"}
        </button>
      </>
    );
  } else {
    action = <p className="plan__note">Plus can’t be bought just now. Try again later.</p>;
  }

  const yours = <span className="plan__yours">Your plan</span>;

  return (
    <div className="plans">
      <section className="plan plan--plus" aria-labelledby="plan-plus">
        <div className="plan__offer">
          <div className="plan__head">
            <h2 id="plan-plus" className="plan__name">
              Plus
            </h2>
            {known && paid && yours}
          </div>
          <p>For when you save videos every day</p>
          <p className="plan__price">
            {price ? (
              <>
                <span className="plan__amount">{price}</span> {monthly ? "a month" : "a year"}
              </>
            ) : (
              <span className="plan__amount">Plus</span>
            )}
          </p>
          <div className="plan__action" aria-busy={!known || undefined}>
            {action}
          </div>
          <div role="status" className="plan__status">
            {actions.error ?? (actions.handedOff ? "Opened in your browser. Come back here when you’re done." : null)}
          </div>
          {/* Nothing to cancel where Plus isn't sold; the line's room stays. */}
          <div className="plan__terms">
            {!known || paid || sold ? "Cancel anytime." : null}
            {known && sold && !paid && billing && monthly && yearly && (
              <button
                type="button"
                className="plan__yearly"
                onClick={() => void actions.run("year")}
                aria-disabled={busy || undefined}
              >
                {actions.busy === "year" ? "Opening…" : `Or pay ${yearly} a year`}
              </button>
            )}
          </div>
        </div>
        <ul className="plan__list">
          <Item>
            <strong>{limits.paidRunsPerDay} runs a day</strong>, up from {ACCOUNT_FREE_RUNS_PER_DAY}
          </Item>
          <Item>
            {/* Not quoted until the server reports a length for the plan. */}
            {limits.paidMinutes !== null ? (
              <>
                <strong>Videos up to {limits.paidMinutes} minutes</strong>, up from{" "}
                {limits.standardSeconds % 60 === 0 ? limits.standardSeconds / 60 : durationLabel(limits.standardSeconds)}
              </>
            ) : (
              <strong>Longer videos</strong>
            )}
          </Item>
          <Item>
            <strong>Every run saved</strong> to your account
          </Item>
          <Item>
            <strong>Extra runs</strong> past {limits.paidRunsPerDay}, {extraRun ? `${extraRun} each` : "billed one by one"}, up
            to {PAID_EXTRA_RUNS_PER_MONTH} a month
          </Item>
          <Item>Works in Claude, Cursor and Codex</Item>
        </ul>
      </section>

      <section className="plan plan--free" aria-labelledby="plan-free">
        <div className="plan__head">
          <h2 id="plan-free" className="plan__name">
            Free
          </h2>
          <span className="plan__name">$0</span>
          {known && userId !== null && !paid && yours}
        </div>
        <p>
          {ACCOUNT_FREE_RUNS_PER_DAY} runs a day with a free account, videos up to {durationLabel(limits.standardSeconds)},
          last {FREE_SAVED_RUNS} runs saved. No card needed.
        </p>
        <Link href="/app" className="btn btn-secondary btn-pill">
          {userId === null ? "Start for free" : "Start analyzing"}
        </Link>
      </section>
    </div>
  );
}

function Item({ children }: { children: ReactNode }) {
  return (
    <li>
      <Check aria-hidden="true" />
      <span>{children}</span>
    </li>
  );
}
