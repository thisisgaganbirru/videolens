from datetime import datetime
from typing import Literal, Optional

from pydantic import BaseModel

from ...domain.entities import AnalysisCompleteness, RunStatus, SourceMetadata, TokenUsage, VideoAnalysis


class RunCreateResponse(BaseModel):
    run_id: str
    status: RunStatus


class SlideThumbnailResponse(BaseModel):
    """One slide of a multi-slide post as a small picture. `slide` is 1-based
    and matches `screen_text_segments[].slide`; `thumbnail` is a
    `data:image/jpeg;base64,...` URL (longest side <= 480 px) or null when
    that slide's picture could not be made."""

    slide: int
    kind: Literal["image", "video"]
    thumbnail: Optional[str] = None


class RunStatusResponse(BaseModel):
    run_id: str
    status: RunStatus
    stage: Optional[str] = None
    result: Optional[VideoAnalysis] = None
    source_metadata: Optional[SourceMetadata] = None
    completeness: AnalysisCompleteness = AnalysisCompleteness.FULL
    error: Optional[str] = None
    source_kind: Optional[Literal["link", "file"]] = None
    platform: Optional[str] = None
    duration_seconds: Optional[float] = None
    # Everything the browser needs to file this run into its own History
    # (IndexedDB) once delivered: a <=20 KB `data:image/jpeg;base64,...`
    # poster and the display size (rotation applied). None for audio and for
    # runs stored before these existed.
    thumbnail: Optional[str] = None
    width: Optional[int] = None
    height: Optional[int] = None
    orientation: Optional[Literal["landscape", "portrait"]] = None
    # A multi-slide post (an Instagram carousel): how many slides it was
    # analyzed as. Its segments then carry `slide`. None for one media file.
    slide_count: Optional[int] = None
    # The same post's slides as small pictures, ordered by slide number; set
    # once the run is complete, None for one media file. For the person's own
    # result and browser History only: shares carry text and the post link,
    # and a paid account's saved history never stores them. Not on the list
    # (`RunSummary`) either, for the same reason as `thumbnail`.
    slides: Optional[list[SlideThumbnailResponse]] = None
    # The run's Gemini token counts, `{"input_tokens", "output_tokens"}`
    # summed over its calls (output includes thinking); set once the run is
    # complete, null before that and when Gemini reported none. Counts only,
    # never a cost. Sent for every run; the client decides who sees it. Not
    # on `RunSummary`, and never in saved history.
    usage: Optional[TokenUsage] = None


class RunImageResponse(BaseModel):
    """`index` is 1-based: a frame's place in time order, or the slide number
    (as `screen_text_segments[].slide`). `at_seconds` is set for frames only.
    `image` is a `data:image/jpeg;base64,...` URL (longest side <= 1000 px),
    null for a slide whose picture could not be made."""

    index: int
    kind: Literal["image", "video"]
    at_seconds: Optional[float] = None
    image: Optional[str] = None


class RunMediaResponse(BaseModel):
    """`GET /api/runs/{run_id}/media`. `kind` is null and `images` empty until
    `status` is "complete", for a run created without `include_media`, and
    for one with no picture (audio, captions only)."""

    run_id: str
    status: RunStatus
    kind: Optional[Literal["frames", "slides"]] = None
    images: list[RunImageResponse] = []


class RunSummary(BaseModel):
    """One history card. Every field past `created_at` is optional: runs
    stored before they existed have none of them, and the derivations live in
    `domain/run_facts.py`, not here."""

    run_id: str
    status: RunStatus
    title: Optional[str] = None
    created_at: datetime
    source_kind: Optional[Literal["link", "file"]] = None
    # "youtube" | "instagram" | "tiktok" | "audio_file" | "video_file" | "other"
    platform: Optional[str] = None
    duration_seconds: Optional[float] = None
    summary_snippet: Optional[str] = None
    orientation: Optional[Literal["landscape", "portrait"]] = None
    # Cheap and useful for the card's shape. The thumbnail is deliberately
    # not here: a 20-row list of inline JPEGs is ~0.5 MB per poll.
    width: Optional[int] = None
    height: Optional[int] = None
    slide_count: Optional[int] = None


class MediaLimitsResponse(BaseModel):
    max_duration_seconds: int
    max_file_size_mb: int


class PaidLimitsResponse(MediaLimitsResponse):
    # The plan's included runs (PAID_RUNS_PER_DAY), so the upgrade copy a free
    # account reads follows the setting instead of a number in the frontend.
    runs_per_day: int


class LimitsResponse(BaseModel):
    """`GET /api/limits`. The media-limit sets: `standard` for everyone,
    `signed_in_byok` for a signed-in caller who sends their own Gemini key,
    `paid` for a paid-plan account (with or without a key;
    docs/backend/billing.md), with the plan's included runs a day."""

    standard: MediaLimitsResponse
    signed_in_byok: MediaLimitsResponse
    paid: PaidLimitsResponse


class FreeRunsResponse(BaseModel):
    """`device_token` is always present: the one sent, if it was genuine,
    else a newly issued one the client should store and send back as
    `X-Device-Token`. `enabled=False` means no free-run limit applies.
    `scope` says which counter the numbers are: "device" or "account" (a
    signed-in account). `period` says how long it runs (since 2026-11-14):
    "day" (UTC; the device, a free account, and since 2026-11-14 the paid
    plan's included runs) or "month" (UTC calendar month; a monthly plan
    counter, none today). `resets_at` is its end.

    Signed in only (left out for anonymous callers, so their response is
    unchanged): `plan` "free" or "paid"; `overage` true on the paid plan,
    where runs past `limit` are billed as extra runs instead of refused
    (false on complimentary Plus, which is refused past `limit`);
    `complimentary` true on complimentary Plus (no subscription, never
    billed), false otherwise."""

    device_token: str
    enabled: bool
    scope: str = "device"
    period: Literal["day", "month"] = "day"
    limit: int
    used: int
    remaining: int
    resets_at: datetime
    plan: Optional[Literal["free", "paid"]] = None
    overage: Optional[bool] = None
    complimentary: Optional[bool] = None


class PriceResponse(BaseModel):
    """An amount in the currency's smallest unit (cents), as Stripe has it."""

    amount: int
    currency: str


class BillingPricesResponse(BaseModel):
    month: Optional[PriceResponse] = None
    year: Optional[PriceResponse] = None
    extra_run: Optional[PriceResponse] = None


class BillingRunsResponse(BaseModel):
    """`period`: "day" on both plans since 2026-11-14 (the paid plan was
    "month" before). Always sent."""

    limit: int
    used: int
    period: Literal["day", "month"] = "day"


class BillingExtraRunsResponse(BaseModel):
    """Paid plan only: billed extra runs this UTC month, counted as the
    `PAID_EXTRA_RUNS_MONTHLY_CAP` check counts them (held, due and reported;
    not voided). `limit` is null when the cap is off. `resets_at` is 00:00
    UTC on the first of next month."""

    used: int
    limit: Optional[int] = None
    period: Literal["month"] = "month"
    resets_at: datetime


class BillingResponse(BaseModel):
    """`GET /api/billing`. With billing off only `{"enabled": false}` is
    sent (every other field is left out), except to a complimentary Plus
    account, which gets the full body with `enabled: false`.
    `complimentary`: on the paid plan through complimentary Plus, not a
    paying subscription (hide checkout and "Manage billing")."""

    enabled: bool
    plan: Optional[Literal["free", "paid"]] = None
    status: Optional[str] = None
    interval: Optional[Literal["month", "year"]] = None
    current_period_end: Optional[datetime] = None
    cancel_at_period_end: Optional[bool] = None
    runs: Optional[BillingRunsResponse] = None
    # null unless plan is "paid" through a subscription.
    extra_runs: Optional[BillingExtraRunsResponse] = None
    prices: Optional[BillingPricesResponse] = None
    complimentary: bool = False


class CheckoutRequest(BaseModel):
    interval: Literal["month", "year"] = "month"


class BillingUrlResponse(BaseModel):
    """A Stripe-hosted page to send the browser to."""

    url: str


class RunListResponse(BaseModel):
    runs: list[RunSummary]


class WorkspaceResponse(BaseModel):
    workspace_id: str
    name: str


class EntitlementResponse(BaseModel):
    """What the caller may do. One plan (`free`) in this phase; the numbers
    are the deployment's own limits."""

    plan: str
    max_duration_seconds: int
    max_file_size_mb: int
    metered: bool
    api_access: bool
    library: bool
    # `plan` is "paid" through complimentary Plus, not a paying
    # subscription: no checkout, no portal, never billed.
    complimentary: bool = False


class SavedHistoryResponse(BaseModel):
    """Server-side saved history (docs/backend/saved-history.md). `saving`:
    new runs are saved. `limit`: how many a free account keeps, newest first,
    and `used` how many it has now (both null on the paid plan, which has no
    limit). `expires_at`: the paid plan ended, and at this time all but the
    newest `limit` runs are removed for good (null otherwise)."""

    saving: bool = False
    expires_at: Optional[datetime] = None
    limit: Optional[int] = None
    used: Optional[int] = None


class AccountResponse(BaseModel):
    """`GET /api/me`. Identity and entitlement, no usage. Kept separate from
    the domain entities so nothing internal (key hashes, other members)
    can leak through a new field."""

    subject: str
    method: str
    email: Optional[str] = None
    account_id: Optional[str] = None
    workspace: Optional[WorkspaceResponse] = None
    entitlement: EntitlementResponse
    # False on a deployment with no account store: sign-in still works, but
    # there is nowhere to keep API keys.
    accounts_enabled: bool
    saved_history: SavedHistoryResponse = SavedHistoryResponse()


class AccountDeletionResponse(BaseModel):
    """`DELETE /api/me`: the account is in the deletion hold. Signing in
    again before `purge_at` can restore it (`POST /api/me/restore`)."""

    status: Literal["pending_deletion"] = "pending_deletion"
    purge_at: datetime


class AccountRestoreResponse(BaseModel):
    """`POST /api/me/restore`. `restored` false: it was not in the hold."""

    restored: bool


class SavedRunSourceResponse(BaseModel):
    source_kind: Optional[Literal["link", "file"]] = None
    platform: Optional[str] = None
    # The public link a link run was made from; null for a file run (the
    # server never keeps a file name).
    source_url: Optional[str] = None
    source_title: Optional[str] = None
    uploader: Optional[str] = None
    duration_seconds: Optional[float] = None
    width: Optional[int] = None
    height: Optional[int] = None
    slide_count: Optional[int] = None


class SavedRunSummaryResponse(BaseModel):
    """One saved-history card: no transcript, no notes."""

    run_id: str
    title: str
    summary_snippet: Optional[str] = None
    completeness: AnalysisCompleteness = AnalysisCompleteness.FULL
    created_at: datetime
    source: SavedRunSourceResponse
    # The poster, same field and shape as a live run's `thumbnail`: a
    # <=20 KB `data:image/jpeg;base64,...` URL, or null when it has none.
    thumbnail: Optional[str] = None


class SavedRunListResponse(SavedHistoryResponse):
    """`GET /api/history`: newest first. `next_cursor` is opaque; send it
    back as `?cursor=` for the next page; null on the last page."""

    items: list[SavedRunSummaryResponse]
    next_cursor: Optional[str] = None


class SavedRunResponse(SavedRunSummaryResponse):
    """`GET /api/history/{run_id}`: the full saved result."""

    result: VideoAnalysis


class SavedRunsDeletedResponse(BaseModel):
    deleted: int


class ApiKeyCreateRequest(BaseModel):
    name: str = ""


class ApiKeyResponse(BaseModel):
    key_id: str
    name: str
    prefix: str
    scopes: list[str]
    active: bool
    last_used_at: Optional[datetime] = None
    revoked_at: Optional[datetime] = None
    created_at: datetime


class ApiKeyCreatedResponse(ApiKeyResponse):
    # Shown once. The server keeps only its hash.
    secret: str


class ApiKeyListResponse(BaseModel):
    keys: list[ApiKeyResponse]
