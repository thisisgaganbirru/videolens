import asyncio
import hashlib
import json
import logging
import os
import uuid
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any

from ..domain.entities import (
    AccountFreeRunClaim,
    AuthMethod,
    BillingAccount,
    FreeRunClaim,
    FreeRunPeriod,
    FreeRunScope,
    PlanStanding,
    Principal,
    Run,
    RunStart,
    SpendClaim,
)
from ..domain.entitlements import MediaLimits
from ..domain.errors import (
    DeviceTokenInvalidError,
    ExtraRunsCapReachedError,
    FreeRunsExhaustedError,
    IdempotencyKeyReusedError,
    InvalidSourceError,
    LongRunInProgressError,
    MediaValidationError,
    QuotaExceededError,
    RunSchedulingError,
    RunStartInProgressError,
    TermsNotAcceptedError,
)
from ..domain.policies import is_well_formed_source_url, seconds_until_next_utc_day
from ..domain.run_facts import file_platform
from ..domain.ports import (
    AccountFreeRunAllowance,
    DeviceTokenSigner,
    ExtraRunLedger,
    FreeRunAllowance,
    JobQueue,
    LongRunGuard,
    MediaProcessor,
    ObjectStore,
    RunRepository,
    RunStarts,
    SpendCap,
    UploadedFile,
)
from .billing import BillingPlans
from .entitlements import EntitlementResolver

logger = logging.getLogger("videolens")

FREE_RUNS_USED_MESSAGE = "You have used your free runs. Add your own Gemini key to keep going."
ACCOUNT_FREE_RUNS_USED_MESSAGE = (
    "You have used today's free runs. Add your own Gemini key to keep going, or come back tomorrow."
)
# Complimentary Plus past its included runs: refused like a free account
# out of runs (402 `free_runs_used`), never billed (docs/backend/billing.md).
PLUS_RUNS_USED_MESSAGE = (
    "You have used today's Plus runs. Add your own Gemini key to keep going, or come back tomorrow."
)
# The same two for a run made with a VideoLens API key (the MCP server,
# scripts), without the Gemini key: there it does not lift the limit.
API_KEY_FREE_RUNS_USED_MESSAGE = "You have used today's free runs. Come back tomorrow."
API_KEY_PLUS_RUNS_USED_MESSAGE = "You have used today's Plus runs. Come back tomorrow."
EXTRA_RUNS_CAP_MESSAGE = (
    "You have reached this month's limit on extra runs. Add your own Gemini key to keep going, "
    "or wait for next month."
)


@dataclass(frozen=True)
class _Admission:
    """The free run `_admit` took, and the allowance it came from (the
    device one or the account one), so the hold, the refund and the release
    go back to the same counter."""

    allowance: Any  # FreeRunAllowance | AccountFreeRunAllowance | _ExtraRunHold: same hold/refund/release shape
    claim: FreeRunClaim | AccountFreeRunClaim | None


class _ExtraRunHold:
    """A paid account's run past its included ones, as an "allowance" with
    the same hold/release/refund shape, so intake's failure path voids it
    exactly where it would hand a free run back. Nothing is counted: the
    ledger row is the extra run, billed only once the run completes. The
    monthly safety cap is checked by the same write that holds the row, so
    concurrent admissions at the cap cannot all pass."""

    def __init__(self, ledger: ExtraRunLedger, account: BillingAccount, period: str, cap: int) -> None:
        self._ledger = ledger
        self._account = account
        self._period = period
        self._cap = cap

    async def hold(self, run_id: str, claim: None) -> None:
        held = await self._ledger.hold(
            run_id,
            account_id=self._account.account_id,
            customer_id=self._account.stripe_customer_id,
            period=self._period,
            cap=self._cap,
        )
        if not held:
            raise ExtraRunsCapReachedError(EXTRA_RUNS_CAP_MESSAGE, limit=self._cap)

    async def release(self, run_id: str, *, refund: bool) -> bool:
        return await self._ledger.void(run_id)

    async def refund(self, claim: None) -> None:
        return None


def _fingerprint(file: UploadedFile | None, source_url: str | None, include_media: bool) -> str:
    """What a start asks for, hashed: a file name can carry personal
    information and a link can be private."""
    source = [source_url] if file is None else [file.filename, file.size]
    return hashlib.sha256(json.dumps([source, include_media]).encode()).hexdigest()


class CreateRunUseCase:
    """Accepts a media source (file or URL), applies the intake business
    rules (terms accepted, exactly one source, free-run allowance, daily
    spend cap), and schedules the run for analysis.

    `distributed` mirrors the deployment topology (Redis queue + S3 present):
    in that mode an uploaded file is pushed to object storage and the local
    copy is deleted immediately, since the worker that processes it runs in
    a different process than the one that received the upload.
    """

    def __init__(
        self,
        *,
        runs: RunRepository,
        media: MediaProcessor,
        storage: ObjectStore,
        queue: JobQueue,
        spend_cap: SpendCap,
        free_runs: FreeRunAllowance,
        device_tokens: DeviceTokenSigner,
        distributed: bool,
        account_free_runs: AccountFreeRunAllowance | None = None,
        entitlements: EntitlementResolver | None = None,
        long_runs: LongRunGuard | None = None,
        billing: BillingPlans | None = None,
        starts: RunStarts | None = None,
    ) -> None:
        self._runs = runs
        self._media = media
        self._storage = storage
        self._queue = queue
        self._spend_cap = spend_cap
        self._free_runs = free_runs
        self._device_tokens = device_tokens
        self._distributed = distributed
        # None (tests, older wiring) = no account allowance: everyone is on
        # the device rule, exactly as before it existed.
        self._account_free_runs = account_free_runs
        # None (tests, older wiring) = standard limits for everyone and no
        # long-run guard, exactly as before per-caller limits existed.
        self._entitlements = entitlements
        self._long_runs = long_runs
        # None (tests, older wiring) or disabled = nobody is on the paid plan.
        self._billing = billing
        # None (tests, older wiring) = idempotency keys are ignored.
        self._starts = starts

    async def execute(
        self,
        *,
        principal: Principal,
        accept_terms: bool,
        file: UploadedFile | None,
        url: str | None,
        gemini_api_key: str | None,
        device_token: str | None = None,
        client_ip: str = "",
        include_media: bool = False,
        idempotency_key: str | None = None,
    ) -> Run:
        """A start repeated by the same caller with the same
        `idempotency_key` returns the run the first one made: nothing is
        counted, billed or queued again. A start that was refused frees its
        key (docs/backend/run-intake.md, "Retried starts")."""
        if not accept_terms:
            raise TermsNotAcceptedError("Accept the media-use terms before analysis.")

        run_id = str(uuid.uuid4())
        source_url = url.strip() if url else None
        if (file is None) == (source_url is None):
            if file is not None:
                await file.close()
            raise InvalidSourceError("Provide exactly one source: either a media file or a public URL.")
        if source_url is not None and not is_well_formed_source_url(source_url):
            # Before any counter is touched: a malformed link costs nothing.
            raise InvalidSourceError("That link doesn't look right. Paste the full http:// or https:// address.")

        async def start() -> Run:
            return await self._start(
                run_id=run_id,
                principal=principal,
                file=file,
                source_url=source_url,
                gemini_api_key=gemini_api_key,
                device_token=device_token,
                client_ip=client_ip,
                include_media=include_media,
            )

        key = (idempotency_key or "").strip()
        if not key or self._starts is None:
            return await start()

        claim = RunStart(run_id=run_id, fingerprint=_fingerprint(file, source_url, include_media))
        # Before any counter: a retry must cost nothing, and must find its
        # run even when that run was the caller's last one for today.
        earlier = await self._claim_start(principal.subject, key, claim)
        if earlier is not None:
            if file is not None:
                await file.close()
            return earlier
        try:
            run = await start()
        except BaseException:
            # Refused, failed or cancelled: no run exists, so the same key may
            # try again. Shielded so a second cancel cannot leave it held.
            await asyncio.shield(self._release_start(principal.subject, key, claim))
            raise
        try:
            await self._starts.mark_queued(principal.subject, key, claim)
        except Exception:
            # The run is queued and fine; only a retry would notice.
            logger.exception("Could not remember the start of run %s", run_id)
        return run

    async def _claim_start(self, owner_id: str, key: str, claim: RunStart) -> Run | None:
        """The run this key already started, or None once `claim` holds it."""
        assert self._starts is not None
        for _ in range(2):
            held = await self._starts.claim(owner_id, key, claim)
            if held is None:
                return None
            if held.fingerprint != claim.fingerprint:
                raise IdempotencyKeyReusedError()
            if not held.queued:
                raise RunStartInProgressError()
            run = await self._runs.get(held.run_id)
            if run is not None:
                return run
            # Its run is already forgotten, so there is nothing to hand back.
            await self._starts.release(owner_id, key, held)
        raise RunStartInProgressError()

    async def _release_start(self, owner_id: str, key: str, claim: RunStart) -> None:
        """Bookkeeping only: it must not replace the refusal's own error."""
        assert self._starts is not None
        try:
            await self._starts.release(owner_id, key, claim)
        except Exception:
            logger.exception("Could not free the start key of run %s", claim.run_id)

    async def _start(
        self,
        *,
        run_id: str,
        principal: Principal,
        file: UploadedFile | None,
        source_url: str | None,
        gemini_api_key: str | None,
        device_token: str | None,
        client_ip: str,
        include_media: bool,
    ) -> Run:
        # The paid plan (a subscription or complimentary Plus) decides the
        # counter, the media limits and the daily cap below, with or
        # without the caller's own key.
        plan = await self._plan(principal)
        # Nothing below this line may run for a caller who isn't allowed to
        # start one: no download, no FFmpeg, no budget spent.
        admission = await self._admit(
            principal=principal,
            gemini_api_key=gemini_api_key,
            device_token=device_token,
            client_ip=client_ip,
            plan=plan,
        )
        try:
            if admission is not None:
                # Held before the job is enqueued, so the pipeline can find it
                # however quickly the download fails: a link that cannot be
                # fetched hands the free run back (ProcessRunUseCase).
                await admission.allowance.hold(run_id, admission.claim)
            # Signed in + own key: the bigger set; anyone else: standard, with
            # a plain-words hint about what signing in / a key would unlock.
            limits = (
                self._entitlements.media_limits(principal, byok=bool(gemini_api_key), paid=plan.paid)
                if self._entitlements is not None
                else None
            )
            return await self._accept(
                run_id=run_id,
                principal=principal,
                file=file,
                source_url=source_url,
                gemini_api_key=gemini_api_key,
                limits=limits,
                include_media=include_media,
                # Paid runs are paid for (included in the plan, or billed as
                # an extra run), so the shared cap on free spend does not
                # apply to them (docs/backend/billing.md). Complimentary Plus
                # is the paid plan too, bounded by its included runs.
                exempt_daily_cap=plan.paid,
            )
        except Exception:
            # A rejected intake (over the daily cap, too long, unschedulable)
            # must not cost the caller one of their free runs. Drop the hold
            # first so nothing later can hand the same run back a second time.
            if admission is not None:
                await self._refund_admission(run_id, admission)
            raise
        except asyncio.CancelledError:
            # As in `_accept`: nothing was queued, so no worker will hand the
            # run back. Shielded so a second cancel cannot cut it short.
            if admission is not None:
                await asyncio.shield(self._refund_cancelled_admission(run_id, admission))
            raise

    @staticmethod
    async def _refund_admission(run_id: str, admission: _Admission) -> None:
        await admission.allowance.release(run_id, refund=False)
        await admission.allowance.refund(admission.claim)

    async def _refund_cancelled_admission(self, run_id: str, admission: _Admission) -> None:
        """Bookkeeping only: it must not replace the cancellation."""
        try:
            await self._refund_admission(run_id, admission)
        except Exception:
            logger.exception("Could not hand back the free run of cancelled run %s", run_id)

    async def _plan(self, principal: Principal) -> PlanStanding:
        if self._billing is None or not principal.authenticated or not principal.account_id:
            return PlanStanding()
        return await self._billing.standing(principal.account_id)

    async def _admit(
        self,
        *,
        principal: Principal,
        gemini_api_key: str | None,
        device_token: str | None,
        client_ip: str,
        plan: PlanStanding = PlanStanding(),
    ) -> _Admission | None:
        """Whether this caller may start a run on the shared Gemini key.

        The one seam a plan check slots into: "own key: always", "signed-in
        account: within today's account free runs", or "anyone else:
        within today's device free runs". Returns the free run taken, so it
        can be handed back if the intake is rejected after this point; None
        when nothing was taken.
        """
        accounts = self._account_free_runs
        # Before the own-key exemption: an agent's runs stay inside the plan
        # whoever pays for Gemini (docs/backend/free-runs.md, "API keys").
        if principal.is_agent and principal.account_id and accounts is not None:
            # Refused past the limit on every plan, never an extra run: an
            # agent in a loop must not be able to run up a bill.
            if plan.paid and self._billing is not None:
                return await self._admit_included(principal.account_id, accounts, API_KEY_PLUS_RUNS_USED_MESSAGE)
            if accounts.enabled:
                return await self._admit_free(principal.account_id, accounts, API_KEY_FREE_RUNS_USED_MESSAGE)
        # A caller-supplied key spends their own quota, not ours: never
        # counted against the paid plan's included runs, never billed.
        if gemini_api_key:
            return None
        if plan.subscription is not None and self._billing is not None and accounts is not None:
            return await self._admit_paid(plan.subscription, accounts)
        if plan.complimentary and principal.account_id and self._billing is not None and accounts is not None:
            return await self._admit_included(principal.account_id, accounts, PLUS_RUNS_USED_MESSAGE)
        if principal.authenticated and principal.account_id and accounts is not None and accounts.enabled:
            # Instead of the device counter, never on top of it: no device
            # token needed, the device count is not touched, and no IP
            # backstop (the account is the identity; docs/backend/free-runs.md).
            return await self._admit_free(principal.account_id, accounts, ACCOUNT_FREE_RUNS_USED_MESSAGE)
        if not self._free_runs.enabled:
            return None
        device_id = self._device_tokens.verify(device_token or "")
        if device_id is None:
            raise DeviceTokenInvalidError("This device needs a fresh token. Reload and try again.")
        claim = await self._free_runs.try_consume(device_id, client_ip)
        if claim is None:
            status = await self._free_runs.status(device_id)
            # Same answer whichever counter tripped: the device's numbers.
            raise FreeRunsExhaustedError(
                FREE_RUNS_USED_MESSAGE,
                limit=status.limit,
                used=status.used,
                scope=FreeRunScope.DEVICE.value,
                period=FreeRunPeriod.DAY.value,
            )
        return _Admission(allowance=self._free_runs, claim=claim)

    async def _admit_free(self, account_id: str, accounts: AccountFreeRunAllowance, refusal: str) -> _Admission:
        """One of the account's free runs for today, or a 402 saying `refusal`."""
        claim = await accounts.try_consume(account_id, period=FreeRunPeriod.DAY)
        if claim is not None:
            return _Admission(allowance=accounts, claim=claim)
        status = await accounts.status(account_id, period=FreeRunPeriod.DAY)
        raise FreeRunsExhaustedError(
            refusal,
            limit=status.limit,
            used=status.used,
            scope=FreeRunScope.ACCOUNT.value,
            period=FreeRunPeriod.DAY.value,
        )

    async def _admit_paid(self, paid: BillingAccount, accounts: AccountFreeRunAllowance) -> _Admission:
        """The paid plan: the account's daily counter ("YYYY-MM-DD", the same
        row the free plan counts on, so a run is counted once whichever plan
        took it) with the plan's limit (`PAID_RUNS_PER_DAY`), then, past it,
        an extra run billed on completion. Never a 402 for running past the
        included runs; only the monthly safety cap on extra runs (keyed on
        the UTC month, not the day) refuses."""
        billing = self._billing
        assert billing is not None
        claim = await accounts.try_consume(
            paid.account_id, limit=billing.paid_runs_per_day, period=billing.paid_runs_period
        )
        if claim is not None:
            return _Admission(allowance=accounts, claim=claim)
        # The cap itself is enforced when the row is held (`_ExtraRunHold`).
        cap = max(0, billing.extra_runs_monthly_cap)
        return _Admission(allowance=_ExtraRunHold(billing.ledger, paid, billing.extra_runs_period(), cap), claim=None)

    async def _admit_included(self, account_id: str, accounts: AccountFreeRunAllowance, refusal: str) -> _Admission:
        """The paid plan's included runs only (`PAID_RUNS_PER_DAY`, the same
        daily counter), for complimentary Plus, which has no Stripe customer
        to bill, and for API keys on either kind of Plus. Past the limit it
        is refused exactly as a free account out of runs is (402
        `free_runs_used`, scope account); no ledger row is ever written."""
        billing = self._billing
        assert billing is not None
        claim = await accounts.try_consume(account_id, limit=billing.paid_runs_per_day, period=billing.paid_runs_period)
        if claim is not None:
            return _Admission(allowance=accounts, claim=claim)
        status = await accounts.status(account_id, limit=billing.paid_runs_per_day, period=billing.paid_runs_period)
        raise FreeRunsExhaustedError(
            refusal,
            limit=status.limit,
            used=status.used,
            scope=FreeRunScope.ACCOUNT.value,
            period=billing.paid_runs_period.value,
        )

    async def _accept(
        self,
        *,
        run_id: str,
        principal: Principal,
        file: UploadedFile | None,
        source_url: str | None,
        gemini_api_key: str | None,
        limits: MediaLimits | None = None,
        exempt_daily_cap: bool = False,
        include_media: bool = False,
    ) -> Run:
        # BYOK runs skip the daily budget too: it exists purely to bound our
        # own Gemini spend. So do paid runs (`exempt_daily_cap`).
        spend = None
        if not gemini_api_key and not exempt_daily_cap:
            # Taken before the upload is saved or probed, not after: a cap
            # checked late would let every concurrent upload past it and
            # still cost the disk and FFmpeg work of each one once it is hit.
            # A rejection below hands the unit straight back instead.
            spend = await self._spend_cap.try_consume()
            if spend is None:
                raise QuotaExceededError(
                    "VideoLens AI has reached its limit for today. Add your own Gemini key "
                    "from the menu to keep going, or try again tomorrow.",
                    # The budget is per UTC day (DailyBudget), so it frees at midnight UTC.
                    retry_after_seconds=seconds_until_next_utc_day(datetime.now(timezone.utc)),
                )
        try:
            if spend is not None:
                # Held for the worker: a link that cannot be fetched, or media
                # that fails before Gemini, hands it back (ProcessRunUseCase).
                await self._spend_cap.hold(run_id, spend)
            return await self._schedule(
                run_id=run_id,
                principal=principal,
                file=file,
                source_url=source_url,
                gemini_api_key=gemini_api_key,
                limits=limits,
                include_media=include_media,
            )
        except Exception:
            if spend is not None:
                await self._refund_spend(run_id, spend)
            raise
        except asyncio.CancelledError:
            # Cancelled mid-intake (the API shutting down during an upload):
            # nothing was queued, so no worker will hand the unit back. Shielded
            # so a second cancel cannot cut the refund short. Cancelled inside
            # enqueue after the job was written, this under-counts by one, the
            # same edge as an enqueue that raises after writing.
            if spend is not None:
                await asyncio.shield(self._refund_spend(run_id, spend))
            raise

    async def _refund_spend(self, run_id: str, spend: SpendClaim) -> None:
        """A rejected intake (bad media, too long, unschedulable) never
        reached Gemini, so its daily cap unit goes back. The hold is dropped
        first so the worker can never hand the same unit back again.
        Bookkeeping only: it must not replace the rejection's own error."""
        try:
            await self._spend_cap.release(run_id, refund=False)
            await self._spend_cap.refund(spend)
        except Exception:
            logger.exception("Could not hand back the daily cap unit for run %s", run_id)

    async def _schedule(
        self,
        *,
        run_id: str,
        principal: Principal,
        file: UploadedFile | None,
        source_url: str | None,
        gemini_api_key: str | None,
        limits: MediaLimits | None,
        include_media: bool = False,
    ) -> Run:
        saved = None
        source_key = None
        platform = None
        duration_seconds = None
        slot_key = None
        try:
            if file is not None:
                saved = await self._media.save_upload(run_id, file, limits)
                duration_seconds = await self._media.enforce_duration_cap(run_id, saved.path, limits)
                slot_key = await self._claim_long_run(run_id, limits, duration_seconds, saved.size_bytes)
                # Only the extension of the *saved* path is consulted (the
                # adapter names it "upload<ext>"), never the submitted
                # filename, which can carry personal information.
                platform = file_platform(os.path.splitext(saved.path)[1])
                if self._distributed:
                    source_key = await self._storage.upload_source(run_id, saved.path)
                    self._media.cleanup_run_dir(run_id)

            run = await self._runs.create(
                run_id,
                principal.subject,
                source_kind="file" if file is not None else "link",
                platform=platform,
                duration_seconds=duration_seconds,
                media_tier=limits.tier.value if limits is not None else None,
                # Recorded so the worker never runs it on the shared key: it
                # skipped the free-run and daily-cap checks above.
                admitted_byok=bool(gemini_api_key),
                # So the worker can save a paid account's result once the run
                # completes (docs/backend/saved-history.md).
                account_id=principal.account_id,
                include_media=include_media,
            )
            await self._queue.enqueue(
                run_id,
                saved_path=saved.path if saved and not self._distributed else None,
                run_dir=saved.run_dir if saved and not self._distributed else None,
                source_url=source_url,
                source_key=source_key,
                gemini_api_key=gemini_api_key,
                limits=limits,
            )
            return run
        except (MediaValidationError, LongRunInProgressError):
            await self._release_long_run(slot_key, run_id)
            self._media.cleanup_run_dir(run_id)
            raise
        except Exception as exc:
            await self._release_long_run(slot_key, run_id)
            self._media.cleanup_run_dir(run_id)
            if source_key:
                await self._storage.delete_source(source_key)
            raise RunSchedulingError("VideoLens is having trouble right now. Try again in a moment.") from exc

    async def _claim_long_run(
        self,
        run_id: str,
        limits: MediaLimits | None,
        duration_seconds: float | None,
        size_bytes: int | None,
    ) -> str | None:
        """Take the account's one long-run slot when this upload is above the
        standard limits. Returns the slot key it holds, or None when the run
        is standard-length (never refused for the guard) or not on the bigger
        tier. A link's length is unknown here; the worker claims for it."""
        if limits is None or not limits.long_run_key or self._entitlements is None or self._long_runs is None:
            return None
        if not self._entitlements.is_long(duration_seconds=duration_seconds, size_bytes=size_bytes):
            return None
        if not await self._long_runs.try_acquire(limits.long_run_key, run_id):
            raise LongRunInProgressError()
        return limits.long_run_key

    async def _release_long_run(self, slot_key: str | None, run_id: str) -> None:
        if slot_key is None or self._long_runs is None:
            return
        try:
            await self._long_runs.release(slot_key, run_id)
        except Exception:  # noqa: BLE001 - the slot expires on its own
            pass
