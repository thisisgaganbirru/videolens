from dataclasses import dataclass, field
from datetime import datetime
from enum import Enum
from typing import Optional

from pydantic import BaseModel, Field


class RunStatus(str, Enum):
    QUEUED = "queued"
    PROCESSING = "processing"
    COMPLETE = "complete"
    FAILED = "failed"


class TranscriptSegment(BaseModel):
    start_seconds: float
    end_seconds: float
    text: str
    speaker: Optional[str] = None
    # Which slide of a multi-slide post (an Instagram carousel) the segment
    # comes from, 1-based. Model output like the timestamps, which restart at
    # 0 on every slide (an image slide's are both 0). None for one media file:
    # the engine clears it there, so the UI never labels a plain video.
    slide: Optional[int] = None


class ScreenTextSegment(BaseModel):
    start_seconds: float
    end_seconds: float
    text: str
    # See TranscriptSegment.slide.
    slide: Optional[int] = None


class AnalysisCompleteness(str, Enum):
    """What the analysis was actually able to look at.

    Deliberately *not* a field on `VideoAnalysis`: that model is handed to
    Gemini as its `response_schema`, so anything added to it becomes something
    the model fills in. This is a fact the server knows and the model must not
    be asked to assert.
    """

    FULL = "full"
    CAPTIONS_ONLY = "captions_only"


class ResourceKind(str, Enum):
    YOUTUBE_VIDEO = "youtube_video"
    VIDEO = "video"
    CHANNEL = "channel"
    ARTICLE = "article"
    BOOK = "book"
    COURSE = "course"
    PODCAST = "podcast"
    PAPER = "paper"
    TOOL = "tool"
    WEBSITE = "website"
    OTHER = "other"


class ReferencedResource(BaseModel):
    """Something outside the media that it points the viewer to: a YouTube
    video shown as a screenshot, a book, a tool. Model output, read from the
    media like the segments. It never carries a link the model chose: the
    links are found and checked afterwards (`ResourceLinker`) and written
    into the notes, so a URL here is only one legibly shown or said."""

    kind: ResourceKind
    title: str
    creator: Optional[str] = None
    platform: Optional[str] = None
    url_on_screen: Optional[str] = None
    start_seconds: Optional[float] = None


class VideoAnalysis(BaseModel):
    title: str
    summary: str
    transcript: str
    transcript_segments: list[TranscriptSegment] = Field(default_factory=list)
    screen_text: str
    screen_text_segments: list[ScreenTextSegment] = Field(default_factory=list)
    markdown: str
    # Default empty: results stored before the field existed still load.
    resources: list[ReferencedResource] = Field(default_factory=list)


@dataclass(frozen=True)
class ResourceLink:
    """The link the server found for one `ReferencedResource`. Server-known,
    so never part of `VideoAnalysis`. `verified` is True when the address
    was fetched and its title matched the resource; False is a search link
    built from the resource's own title and creator."""

    url: str
    label: str
    verified: bool


class SourceMetadata(BaseModel):
    platform: str
    source_url: str
    title: Optional[str] = None
    uploader: Optional[str] = None
    uploader_url: Optional[str] = None
    description: Optional[str] = None
    upload_date: Optional[str] = None
    like_count: Optional[int] = None
    view_count: Optional[int] = None
    comment_count: Optional[int] = None


class SlideKind(str, Enum):
    IMAGE = "image"
    VIDEO = "video"


class SlideVisual(BaseModel):
    """One slide's small picture for a multi-slide post's result. `slide` is
    1-based, the number its `screen_text_segments[].slide` carry. `thumbnail`
    is a `data:image/jpeg;base64,...` URL (longest side <= 480 px), or None
    when that slide's picture could not be made or was past the set's byte
    budget (infrastructure/media/thumbnails.py)."""

    slide: int
    kind: SlideKind
    thumbnail: Optional[str] = None


class RunMediaKind(str, Enum):
    """What a run's pictures are: key frames of one video, or the slides of
    a multi-slide post."""

    FRAMES = "frames"
    SLIDES = "slides"


class RunImage(BaseModel):
    """One picture of the media a run looked at. `index` is 1-based: the
    frame's place in time order, or the slide number the segments' `slide`
    carry. `at_seconds` is where in the video a frame was taken (None for a
    slide). `image` is a `data:image/jpeg;base64,...` URL (longest side
    <= 1000 px), or None for a slide whose picture could not be made."""

    index: int
    kind: SlideKind
    at_seconds: Optional[float] = None
    image: Optional[str] = None


class RunMedia(BaseModel):
    """The pictures `GET /api/runs/{id}/media` returns. Stored beside the run
    record, never in it, so polling a run stays a small text read. Kept for
    the run's TTL only: never in saved history, never sent to Gemini."""

    kind: RunMediaKind
    images: list[RunImage]


class TokenUsage(BaseModel):
    """A run's Gemini token counts, for the person who ran it (owner
    decision 2026-11-27): the counts only, never a cost. `input_tokens` is
    the sum of `prompt_token_count` and `output_tokens` the sum of
    `candidates_token_count` + `thoughts_token_count` (thinking is billed as
    output) over every `generate_content` call of the run that returned.
    Like `AnalysisCompleteness`, a server-known fact, so deliberately not a
    field on `VideoAnalysis` (Gemini's response schema)."""

    input_tokens: int
    output_tokens: int

    def __add__(self, other: "TokenUsage") -> "TokenUsage":
        return TokenUsage(
            input_tokens=self.input_tokens + other.input_tokens,
            output_tokens=self.output_tokens + other.output_tokens,
        )


class Run(BaseModel):
    run_id: str
    owner_id: str
    status: RunStatus
    created_at: datetime
    updated_at: datetime
    stage: Optional[str] = None
    result: Optional[VideoAnalysis] = None
    error: Optional[str] = None
    source_metadata: Optional[SourceMetadata] = None
    completeness: AnalysisCompleteness = AnalysisCompleteness.FULL
    # Facts about the media, not the person. All optional with a None default
    # so a run stored before they existed still deserializes. `source_kind` is
    # "link" or "file"; `platform` is only stored for file runs ("audio_file" /
    # "video_file", from the extension - the filename itself is never kept),
    # link runs derive theirs from `source_metadata` at read time
    # (see domain/run_facts.py).
    source_kind: Optional[str] = None
    platform: Optional[str] = None
    duration_seconds: Optional[float] = None
    # What the browser needs to file the run in its own History (IndexedDB)
    # once it has been delivered. Still media facts only: a <=20 KB JPEG
    # poster as a `data:image/jpeg;base64,...` URL, and the *display*
    # dimensions (rotation applied, so a phone-shot portrait clip is taller
    # than wide). None for audio, for runs stored before these existed, and
    # whenever capturing them failed - which never fails the run.
    thumbnail: Optional[str] = None
    width: Optional[int] = None
    height: Optional[int] = None
    # The media tier the run was admitted under (`MediaTier` value). Server
    # bookkeeping, not sent to the client: it picks the staleness threshold,
    # since a signed-in + BYOK run has the longer worker timeout. None (a run
    # stored before tiers existed) reads as standard.
    media_tier: Optional[str] = None
    # True when intake admitted the run on the caller's own Gemini key, so it
    # skipped the free-run and daily-cap checks. Never the key itself. The
    # worker refuses such a run when the vault has no key for it rather than
    # spend the shared key on it (docs/backend/byok.md). Server bookkeeping,
    # not sent to the client; False for a run stored before it existed.
    admitted_byok: bool = False
    # The account the run was admitted for (a signed-in person, or the
    # account owning the API key's workspace), so the worker can save a paid
    # account's result to its server-side history once the run completes
    # (docs/backend/saved-history.md). Server bookkeeping, never sent to the
    # client; None for anonymous runs and runs stored before it existed.
    account_id: Optional[str] = None
    # The caller asked for the pictures `GET /api/runs/{id}/media` returns
    # (`RunMedia`), so the worker makes them. Server bookkeeping, not sent
    # to the client; False for a run stored before it existed.
    include_media: bool = False
    # How many slides a multi-slide post (an Instagram carousel or a
    # single-image post) was analyzed as. A media fact like the duration,
    # which for such a post is the video slides' total and is left unset
    # when every slide is an image. None for a single media file.
    slide_count: Optional[int] = None
    # The same post's slides as small pictures, in order, for the person's own
    # result and their browser History (like `thumbnail`). Set alongside
    # `slide_count` (written with the poster, just before the run completes)
    # and None otherwise. Kept only for this record's TTL: never in a paid
    # account's saved history, never sent to Gemini, never shared.
    slides: Optional[list[SlideVisual]] = None
    # The run's Gemini input and output token counts (`TokenUsage`), written
    # with the result. None while it runs, when Gemini reported no counts,
    # and for runs stored before it existed. Kept only for this record's
    # TTL, like the rest of the result: never in saved history.
    usage: Optional[TokenUsage] = None


class CapabilityState(str, Enum):
    OK = "ok"
    DEGRADED = "degraded"
    UNAVAILABLE = "unavailable"
    DISABLED = "disabled"


class Capability(BaseModel):
    """One thing the service needs in order to accept work, and whether it is
    actually there right now.

    `probed` is the honest half of this record: True means the check really
    exercised the dependency, False means it only read configuration. A health
    report that cannot tell those apart eventually reports "ok" for something
    that has never once worked.
    """

    name: str
    state: CapabilityState
    detail: str
    probed: bool
    # Operator-only half, excluded from serialization: this report is served
    # unauthenticated, so component versions, deployment topology and live
    # quota counts must not travel with it. Same split as
    # `UserFacingError.log_detail`, for the same reason.
    log_detail: Optional[str] = Field(default=None, exclude=True)


class CapabilityReport(BaseModel):
    state: CapabilityState
    mode: str
    capabilities: list[Capability]


class InstagramReel(BaseModel):
    """One reel of someone else's account. `caption` is untrusted text.
    `video_url` is Meta's own temporary link to the file, None when Meta
    leaves it out (licensed audio, or the owner turned downloads off)."""

    url: str
    video_url: Optional[str] = None
    caption: Optional[str] = None
    posted_at: Optional[datetime] = None
    view_count: Optional[int] = None
    like_count: Optional[int] = None
    comment_count: Optional[int] = None


class InstagramReelPage(BaseModel):
    username: str
    items: list[InstagramReel]
    next_cursor: Optional[str] = None


class ListedInstagramReel(BaseModel):
    """A reel an account lookup returned, remembered for a run of its link."""

    username: str
    reel: InstagramReel


class ReleaseEntry(BaseModel):
    name: str
    tag: str
    published_at: str
    url: str


class LatestRelease(BaseModel):
    """What an installed APK needs to decide whether it is out of date.

    `version_code` is the Android build number, which is the only field the
    update check compares - `version_name` and `url` exist to describe the
    update once one is found.
    """

    version_code: int
    version_name: str
    url: str


class ReleaseIndex(BaseModel):
    releases: list[ReleaseEntry]
    latest: Optional[LatestRelease] = None


class AuthMethod(str, Enum):
    """How the caller proved who they are. `require_person` in the API layer
    accepts only TOKEN: an API key or the online MCP server may run analyses
    but never manage keys, billing or the account."""

    ANONYMOUS = "anonymous"
    TOKEN = "token"
    API_KEY = "api_key"
    # The online MCP server, for a person who connected it (docs/mcp-online.md).
    MCP = "mcp"


@dataclass(frozen=True)
class McpCaller:
    """The person the online MCP server says it is calling for."""

    subject: str
    email: Optional[str] = None


@dataclass(frozen=True)
class Principal:
    """Who is calling, and on whose behalf.

    `subject` identifies the caller: `client:<X-Client-ID>` (anonymous),
    `user:<sub>` (a signed-in person's identity-provider subject),
    `key:<key_id>` (an API key) or `mcp:<account_id>` (the online MCP server
    on that account's behalf). `account_id` is set for a signed-in person
    and, for an API key, is the account that owns the key's workspace, so
    quota is per person however many keys they mint.
    """

    subject: str
    authenticated: bool
    method: AuthMethod = AuthMethod.ANONYMOUS
    account_id: Optional[str] = None
    workspace_id: Optional[str] = None
    email: Optional[str] = None

    @property
    def is_agent(self) -> bool:
        """An assistant or script acting for an account. Its runs always stay
        inside the plan's daily runs (docs/backend/free-runs.md, "API keys")."""
        return self.method in (AuthMethod.API_KEY, AuthMethod.MCP)

    @property
    def owner_id(self) -> str:
        """What runs are scoped to.

        The subject, in this phase. The target is the workspace
        (`workspace:<id>`), so a key and the web app see one history, but
        `CreateRunUseCase` writes `principal.subject` as a run's owner and is
        deliberately not modified in auth phase 1 (`docs/auth-plan.md`). Read
        and list go through this property via `policies.can_access_run`, so
        switching to the workspace is this line plus the one in
        `create_run.py`, together.
        """
        return self.subject


class Account(BaseModel):
    """A signed-in person. `external_id` is the identity provider's `sub`
    claim; it is the only thing a token carries, so it is what accounts are
    looked up by."""

    account_id: str
    external_id: str
    email: Optional[str] = None
    default_workspace_id: Optional[str] = None
    created_at: datetime
    # The 30-day deletion hold (docs/backend/saved-history.md): set by
    # `DELETE /api/me`, cleared by a restore. While `purge_at` is set the
    # account is refused everywhere except `POST /api/me/restore`; once it
    # has passed, the cleanup job removes the account for good.
    deleted_at: Optional[datetime] = None
    purge_at: Optional[datetime] = None
    # Complimentary Plus (docs/backend/billing.md): on the paid plan without
    # Stripe, never billed. Set only by hand in SQL by the owner.
    complimentary_plus: bool = False

    @property
    def pending_deletion(self) -> bool:
        return self.purge_at is not None


class WorkspaceRole(str, Enum):
    OWNER = "owner"
    MEMBER = "member"


class Workspace(BaseModel):
    """Where API keys (and, later, seats and plans) live. Every account gets
    one on first sign-in; not shown in the UI in this phase."""

    workspace_id: str
    name: str
    owner_account_id: str
    created_at: datetime


class ApiKey(BaseModel):
    """The visible half of an API key. The secret is hashed at issue time and
    never stored, so this is all a listing can ever show."""

    key_id: str
    workspace_id: str
    name: str
    # The first characters of the secret (`vl_live_` plus a few), kept so a
    # list of keys is recognisable. Not enough to authenticate with.
    prefix: str
    scopes: list[str] = Field(default_factory=lambda: ["runs:write", "runs:read"])
    last_used_at: Optional[datetime] = None
    revoked_at: Optional[datetime] = None
    created_at: datetime

    @property
    def active(self) -> bool:
        return self.revoked_at is None


@dataclass(frozen=True)
class ApiKeyCreated:
    """A freshly issued key together with its secret: the only moment the
    plaintext exists on the server side. Returned to the caller once."""

    key: ApiKey
    secret: str


@dataclass(frozen=True)
class MediaSlide:
    """One item of a multi-slide post, as a local file in the run directory.
    VIDEO covers anything ffmpeg reads as timed media (a slide with no
    picture is normalized to audio like any other file)."""

    path: str
    kind: SlideKind


@dataclass(frozen=True)
class AnalysisContext:
    """Server-known facts about the run an analysis belongs to, for the
    engine's usage log and its pre-flight token estimate. Never sent to the
    model and never part of `VideoAnalysis`. Every field may be unknown.

    `duration_seconds` is the media's length; for a multi-slide post, the
    total of its video slides (what `enforce_slides_cap` returns). `tier`
    is the `MediaTier` value the run was admitted under (standard,
    signed_in_byok, paid), not the account's plan."""

    run_id: Optional[str] = None
    duration_seconds: Optional[float] = None
    tier: Optional[str] = None
    # Where the engine adds each returned call's token counts; the run
    # reads the total once the analysis is done. None = nothing collected.
    usage: Optional["TokenUsageMeter"] = field(default=None, compare=False, repr=False)


class TokenUsageMeter:
    """Collects a run's `TokenUsage` across its Gemini calls. Mutable on
    purpose (`AnalysisContext` is frozen and only carries it). A call
    without counts adds nothing; with none at all, `total` stays None."""

    def __init__(self) -> None:
        self._total: Optional[TokenUsage] = None

    def add(self, usage: Optional[TokenUsage]) -> None:
        if usage is None:
            return
        self._total = usage if self._total is None else self._total + usage

    @property
    def total(self) -> Optional[TokenUsage]:
        return self._total


@dataclass
class SavedUpload:
    path: str
    run_dir: str
    metadata: Optional[SourceMetadata] = None
    # yt-dlp's hints for the history poster: candidate poster image URLs
    # (best first) and the reported video size. Unset for uploads and for the
    # direct-HTTP route, which have no publisher info to offer.
    thumbnail_urls: tuple[str, ...] = ()
    width: Optional[int] = None
    height: Optional[int] = None
    # Bytes on disk, when the adapter measured them (the one-long-run-per-
    # account guard counts a file above the standard size as long). For a
    # multi-slide post, every slide together.
    size_bytes: Optional[int] = None
    # Set only for a multi-slide post (an Instagram carousel, or a post that
    # is a single image), in the post's own order; `path` is then the first
    # slide's file. Empty for one media file, which keeps the old pipeline.
    slides: tuple[MediaSlide, ...] = ()


@dataclass(frozen=True)
class LinkDetails:
    """What a site itself says about a video that is analyzed from its
    address, with no file downloaded: the post's metadata and its poster."""

    metadata: SourceMetadata
    thumbnail_urls: tuple[str, ...] = ()


@dataclass(frozen=True)
class MediaVisuals:
    """The poster and display size `MediaProcessor.describe_visuals` found.
    Every field may be None - a missing poster is a cosmetic gap, not an
    error."""

    thumbnail: Optional[str] = None
    width: Optional[int] = None
    height: Optional[int] = None
    # A multi-slide post's per-slide pictures (`Run.slides`); None when
    # `describe_visuals` was not given any slides.
    slides: Optional[tuple[SlideVisual, ...]] = None


@dataclass
class CaptionTrack:
    """A subtitle track recovered when the media itself could not be fetched.

    Carries no timing: the pipeline only reaches for this once the video is
    already unavailable, so the goal is a usable transcript, not a second-rate
    imitation of the full analysis.
    """

    text: str
    language: str
    automatic: bool
    metadata: Optional[SourceMetadata] = None
    # yt-dlp's own reported length, when it gave one. The media was never
    # downloaded on this path, so there is nothing to ffprobe.
    duration_seconds: Optional[float] = None
    # Same poster hints as `SavedUpload` - the info dict is fetched either way.
    thumbnail_urls: tuple[str, ...] = ()
    width: Optional[int] = None
    height: Optional[int] = None


class FreeRunScope(str, Enum):
    """Which counter a caller's free runs come from. DEVICE: anonymous (and
    signed-in callers when the account allowance is off), per UTC day.
    ACCOUNT: a signed-in account, across devices: per UTC day on the free
    plan (since 2026-11-14), per UTC calendar month on the paid plan."""

    DEVICE = "device"
    ACCOUNT = "account"


class FreeRunPeriod(str, Enum):
    """How long a counter runs before it resets. DAY: a UTC day, keyed
    "YYYY-MM-DD" (the device allowance, and the free plan's account
    allowance, and since 2026-11-14 the paid plan's included runs). MONTH: a
    UTC calendar month, keyed "YYYY-MM" (the paid plan's included runs
    before 2026-11-14; still a valid key). The two key formats never
    overlap, so day and month counters can share a table without colliding."""

    DAY = "day"
    MONTH = "month"


@dataclass(frozen=True)
class FreeRunStatus:
    """Where one device (or, with `scope=ACCOUNT`, one account) stands
    against its free-run allowance.

    `used` is the device's own count; the per-IP backstop is deliberately
    not reflected here (it is not something a device can see or act on).
    `enabled=False` means there is no free-run limit at all.
    """

    enabled: bool
    limit: int
    used: int
    remaining: int
    resets_at: datetime
    scope: FreeRunScope = FreeRunScope.DEVICE
    period: FreeRunPeriod = FreeRunPeriod.DAY


@dataclass(frozen=True)
class FreeRunClaim:
    """One free run taken from the allowance, held so it can be handed back
    if the run is rejected before it is scheduled. `day` pins the refund to
    the UTC day the run was taken from, even if midnight passes in between."""

    device_id: str
    client_ip: str
    day: str


@dataclass(frozen=True)
class RunStart:
    """One use of a caller's idempotency key on `POST /api/runs`.
    `fingerprint` is a hash of what was asked for, so a key sent again with a
    different source is noticed. `queued` is False while intake is still
    working on it: until then the run may yet be refused."""

    run_id: str
    fingerprint: str
    queued: bool = False


@dataclass(frozen=True)
class SpendClaim:
    """One unit taken from the shared daily cap (`DAILY_RUN_CAP`), held so
    it can be handed back if the run never reaches Gemini. `day` pins the
    refund to the UTC day it was taken from. `counted` is False when the cap
    is off: nothing was taken, so there is nothing to give back."""

    day: str
    counted: bool = True


@dataclass(frozen=True)
class AccountFreeRunClaim:
    """One run taken from an account's counter. `period` is the counter's
    key: "YYYY-MM-DD" (UTC day: the free plan, and the paid plan's included
    runs) or "YYYY-MM" (UTC month, if a plan counts monthly). It pins a refund to the day or month the
    run was taken from, even if midnight or the month turns in between."""

    account_id: str
    period: str


# ------------------------------------------------------------------ billing
#
# The paid plan (docs/backend/billing.md): one Stripe subscription per
# account, monthly or yearly, with `PAID_RUNS_PER_DAY` shared-key runs
# a UTC day included and every run past them billed as one "extra run" (a Stripe
# Billing Meter event, sent only once the run completed). Amounts are never
# here: they live in Stripe Prices, read through `BillingGateway.prices`.


@dataclass(frozen=True)
class Price:
    """One Stripe Price as the client shows it: `amount` in the currency's
    minor units (cents), `currency` lower-case ISO 4217."""

    amount: int
    currency: str


@dataclass(frozen=True)
class BillingPrices:
    """The plan's three prices. Any may be None: not configured (yearly is
    optional), or Stripe could not be read just now."""

    month: Optional[Price] = None
    year: Optional[Price] = None
    extra_run: Optional[Price] = None


@dataclass(frozen=True)
class SubscriptionSnapshot:
    """A Stripe subscription reduced to what the plan check needs. Built by
    the gateway from a fresh read, so webhook ordering never matters.
    `interval` is the base price's ("month" | "year"); `account_id` is the
    one the subscription's metadata names, when it names one."""

    subscription_id: str
    customer_id: str
    status: str
    price_id: Optional[str] = None
    interval: Optional[str] = None
    current_period_end: Optional[datetime] = None
    cancel_at_period_end: bool = False
    account_id: Optional[str] = None


@dataclass(frozen=True)
class BillingAccount:
    """An account's Stripe link (`billing_accounts`): the customer, and the
    subscription it holds or last held. Subscription fields are None until a
    checkout completes."""

    account_id: str
    stripe_customer_id: str
    stripe_subscription_id: Optional[str] = None
    status: Optional[str] = None
    price_id: Optional[str] = None
    interval: Optional[str] = None
    current_period_end: Optional[datetime] = None
    cancel_at_period_end: bool = False
    updated_at: Optional[datetime] = None


@dataclass(frozen=True)
class PlanStanding:
    """Which plan an account is on right now, and why
    (`BillingPlans.standing`).

    - `subscription`: the account's billing row when a Stripe subscription
      grants the paid plan now (active or trialing, within its period plus
      the grace). Billing follows it: extra runs past the included ones are
      admitted and billed through the meter.
    - `complimentary`: on the paid plan through `accounts.complimentary_plus`
      and NOT through a paying subscription. Never billed: no extra runs,
      no ledger row, no meter event, no checkout or portal. False whenever
      `subscription` is set (the real subscription wins).

    Neither: the free plan."""

    subscription: Optional[BillingAccount] = None
    complimentary: bool = False

    @property
    def paid(self) -> bool:
        """On the paid plan ("Plus"): paid media limits, the paid plan's
        included runs, saved history."""
        return self.subscription is not None or self.complimentary

    @property
    def billable(self) -> bool:
        """Runs past the included ones may be admitted as billed extra runs."""
        return self.subscription is not None


@dataclass(frozen=True)
class BillingWebhookEvent:
    """A verified Stripe event, reduced by the gateway. Only ids: never a
    card, an address or an email. `subscription_id` is the subscription the
    event concerns (directly, or through its invoice or checkout session);
    `account_id` is the one the object's metadata / client reference names."""

    event_id: str
    type: str
    customer_id: Optional[str] = None
    subscription_id: Optional[str] = None
    account_id: Optional[str] = None


@dataclass(frozen=True)
class ExtraRunCharge:
    """A completed extra run waiting to be (or being) reported to Stripe."""

    run_id: str
    account_id: str
    stripe_customer_id: str
    completed_at: datetime


@dataclass(frozen=True)
class HeldExtraRun:
    """An extra run admitted but not yet settled (ledger state `held`), as
    the reconciliation job sees it."""

    run_id: str
    account_id: str
    held_at: datetime


# ------------------------------------------------------------ saved history
#
# Paid accounts' run results, kept on the server (docs/backend/saved-history.md;
# owner decisions 2026-11-14). Result text, a source descriptor and the
# run's small poster thumbnail (as `Run.thumbnail`): no other media, never a
# key.


@dataclass(frozen=True)
class SavedRunSource:
    """Where a saved run came from: facts about the source, never the media.
    `source_url` is the public link a link run was made from (None for a
    file run: the server never keeps a file name)."""

    source_kind: Optional[str] = None
    platform: Optional[str] = None
    source_url: Optional[str] = None
    source_title: Optional[str] = None
    uploader: Optional[str] = None
    duration_seconds: Optional[float] = None
    width: Optional[int] = None
    height: Optional[int] = None
    # A multi-slide post's slide count (`Run.slide_count`).
    slide_count: Optional[int] = None

    def to_dict(self) -> dict:
        return {key: value for key, value in self.__dict__.items() if value is not None}

    @classmethod
    def from_dict(cls, data: dict | None) -> "SavedRunSource":
        data = data or {}
        return cls(**{key: data.get(key) for key in cls.__dataclass_fields__})


@dataclass(frozen=True)
class SavedRunSummary:
    """One row of the saved-history list: no transcript, no notes."""

    run_id: str
    title: str
    summary_snippet: Optional[str]
    source: SavedRunSource
    completeness: str
    created_at: datetime
    # The keyset cursor's tie-breaker (the row's own uuid).
    saved_id: str = ""
    # The poster exactly as the live run's `thumbnail`: a <=20 KB
    # `data:image/jpeg;base64,...` URL, or None when the run had none.
    thumbnail: Optional[str] = None


@dataclass(frozen=True)
class SavedRun:
    """A saved run in full. `result` is a `VideoAnalysis` as a dict (title,
    summary, transcript, on-screen text, notes, and their segments)."""

    run_id: str
    account_id: str
    title: str
    summary_snippet: Optional[str]
    source: SavedRunSource
    result: dict
    completeness: str
    created_at: datetime
    saved_id: str = ""
    thumbnail: Optional[str] = None


@dataclass(frozen=True)
class PendingAccountPurge:
    """An account whose deletion hold has ended, for the cleanup job."""

    account_id: str
    external_id: str


class SavedRunFilter(str, Enum):
    """Where a saved run came from, as History's filter bar names it."""

    ALL = "all"
    INSTAGRAM = "instagram"
    TIKTOK = "tiktok"
    YOUTUBE = "youtube"
    FILES = "files"


# An upload's platform when the row has no `source_kind` to say "file".
UPLOAD_PLATFORMS = ("audio_file", "video_file")


@dataclass(frozen=True)
class SavedRunView:
    """Which of an account's saved runs a list asks for, and in what order.
    `terms` are lower-case; every one must appear in the title or the summary
    snippet. The default is everything, newest first."""

    source: SavedRunFilter = SavedRunFilter.ALL
    terms: tuple[str, ...] = ()
    oldest_first: bool = False

    def matches(self, *, title: str, summary_snippet: Optional[str], source: "SavedRunSource") -> bool:
        if self.source is SavedRunFilter.FILES:
            if source.source_kind != "file" and source.platform not in UPLOAD_PLATFORMS:
                return False
        elif self.source is not SavedRunFilter.ALL and source.platform != self.source.value:
            return False
        text = f"{title}\n{summary_snippet or ''}".lower()
        return all(term in text for term in self.terms)


@dataclass(frozen=True)
class SavedRunCursor:
    """Keyset position: list the rows strictly after this one in the order
    asked for (older ones, or newer ones when the oldest come first)."""

    created_at: datetime
    saved_id: str


@dataclass(frozen=True)
class SavedRunPage:
    items: list
    next_cursor: Optional[SavedRunCursor] = None


@dataclass(frozen=True)
class SavedHistoryStatus:
    """Whether new runs are being saved (`saving`). `limit` is how many a
    free account keeps, newest first, and `used` how many it has; both None
    on the paid plan, which has no limit. Once a paid plan ended,
    `expires_at` is when the runs past `limit` are removed for good. All off
    on a deployment with no database or billing."""

    saving: bool = False
    expires_at: Optional[datetime] = None
    limit: Optional[int] = None
    used: Optional[int] = None
