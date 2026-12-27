"use client";

import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { AudioLines, ChevronDown, LayoutGrid, List, Search, Trash2, X } from "lucide-react";
import { HISTORY_LIMIT, removeFromDevice, useRunHistory, type HistoryEntry } from "@/application/useRunHistory";
import { useFollowUnfinished } from "@/application/useFollowUnfinished";
import {
  addNewlySaved,
  deleteAllSavedRuns,
  deleteSavedRun,
  goneSavedRuns,
  loadMoreSaved,
  refreshSavedHistory,
  SAVED_PAGE_SIZE,
  type SavedHistoryState,
} from "@/application/useSavedHistory";
import { chooseHistoryLayout, useHistoryLayout } from "@/application/useHistoryLayout";
import { useSavedSearch } from "@/application/useSavedSearch";
import type { SavedOpenOutcome } from "@/application/useAnalysisRun";
import { classifyGatewayError } from "@/application/gatewayError";
import type { RunSourceKind, SavedRunSummary } from "@/domain/entities";
import { sourceTitle } from "@/domain/slides";
import ConfirmDialog from "@/components/ConfirmDialog";
import { formatLongDay } from "@/components/format";
import {
  HISTORY_FILTERS,
  buildHistory,
  isAudio,
  isLandscape,
  platformLabel,
  posterBadge,
  posterDate,
  posterLabel,
  posterTint,
  posterTitle,
  type HistoryFilter,
  type HistoryGroup,
  type HistorySort,
} from "@/components/history";

/* History — a poster grid (design/shots/HistoryA*.png, HistoryMobile.png,
   HistoryWeb.png). Everything that decides *what* shows lives in the pure
   components/history.ts; this file only renders. Filtering, search and sort
   are client-side over the <=20 runs this browser keeps (IndexedDB, Phase
   5a) — there is no paging to coordinate with.

   Saved history (2026-11-14, docs/frontend/saved-history.md): while the
   signed-in account saves runs (or its plan ended and they are kept until a
   date), the page lists the account's runs, newest first, a page at a time
   with "Load more", and puts what only this browser has in a second, quieter
   group. It has the same filter bar (2026-12-27): while pages are still on
   the server the server answers it (useSavedSearch), because what is loaded
   cannot speak for what is not; once everything is loaded the page answers
   by itself, like the browser-only one.

   Layout (owner, 2026-12-27): the newest finished run is a large card on top
   (LatestRun), the rest, runs still going included, follow as one unbroken grid or, with the switch in
   the bar, as a list under day headings (Runs). Every other case (anonymous, an older backend, sign-in off) is exactly the
   browser-only page above. */

interface HistoryPanelProps {
  onOpenRun: (runId: string, sourceKind?: RunSourceKind | null) => void;
  /** Leaves History for the intake — the empty state's one action. */
  onAnalyze: () => void;
  /** The signed-in account's saved runs (useSavedHistory). Absent or `off`:
   *  the browser-only page. */
  saved?: SavedHistoryState;
  /** The plan or the run count says paid; decides what the header says
   *  before the first read has answered. */
  paid?: boolean;
  /** This server sells Plus and this account is not on it. */
  canUpgrade?: boolean;
  /** Someone is signed in here but not read yet, so the page does not say
   *  what is only true signed out. */
  sessionPending?: boolean;
  onOpenSaved?: (summary: SavedRunSummary) => Promise<SavedOpenOutcome>;
  onOpenAccount?: () => void;
}

/** "December 14, 2026", or null for nothing honest to show. */
function longDay(iso: string | null | undefined): string | null {
  if (!iso) return null;
  return Number.isNaN(new Date(iso).getTime()) ? null : formatLongDay(iso);
}

export default function HistoryPanel(props: HistoryPanelProps) {
  const { onOpenRun, onAnalyze, saved, sessionPending = false } = props;
  const local = useRunHistory();
  useFollowUnfinished((local.runs ?? []).filter(isUnfinished).map((run) => run.run_id).join(","));
  const mode = saved?.mode ?? "off";
  const savedView =
    saved && (mode === "saving" || mode === "window" || mode === "failed" || mode === "pending");

  /* Keyed by person: one account's search never outlives its sign-in. */
  if (savedView && saved) return <SavedHistory key={saved.owner} {...props} saved={saved} local={local} />;

  return (
    <div className="history">
      <header className="history-head">
        <h1 className="history-title">History</h1>
        {/* Signed in without saved history: still only on this device, said
            without "not synced", which reads as a fault there (owner,
            2026-12-27). */}
        {sessionPending ? null : (
          <p className="history-lede">
            {saved?.owner
              ? `Your last ${HISTORY_LIMIT} runs on this device.`
              : `Your last ${HISTORY_LIMIT} runs, saved in this browser. Not synced.`}
          </p>
        )}
      </header>
      <HistoryBody {...local} onOpenRun={onOpenRun} onAnalyze={onAnalyze} />
      {/* After the list, not above it: the hold is learned from a read that
          lands after first paint, and a notice above would push the page. */}
      {mode === "held" ? (
        <div className="history-notice" role="status">
          <p>
            Your account is scheduled for deletion, so runs saved to it are not shown here. Restore it
            from Account to bring them back.
          </p>
          {props.onOpenAccount ? (
            <button type="button" className="acct-link" onClick={props.onOpenAccount}>
              Go to Account
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function HistoryBody({
  runs,
  error,
  retrying,
  retry,
  onOpenRun,
  onAnalyze,
}: ReturnType<typeof useRunHistory> & Pick<HistoryPanelProps, "onOpenRun" | "onAnalyze">) {
  /* The browser will not store anything (some private modes). Nothing is
     broken and nothing can be retried, so this is the calm empty-state
     voice, not the red failure ladder — and the way forward is the app,
     which still works. */
  if (error?.kind === "storage")
    return (
      <div className="history-empty" data-error-kind="storage" role="status">
        <p className="history-empty-title">{error.message}</p>
        <p className="history-empty-body">
          This browser isn’t letting VideoLens save anything, which private browsing often
          does. You can still analyze videos; their results just won’t be kept here
          afterwards.
        </p>
        <button type="button" className="btn btn-primary" onClick={onAnalyze}>
          Analyze a video
        </button>
      </div>
    );
  /* .error-inline, not .error-block: one condition inside a view, not the
     whole app having failed. The wording is the hook's. */
  if (error)
    return (
      <div role="alert" className="error-inline history-state" data-error-kind={error.kind}>
        <p>{error.message}</p>
        <button
          type="button"
          onClick={retry}
          className="btn btn-secondary"
          aria-disabled={retrying || undefined}
        >
          {retrying ? "Retrying…" : "Try again"}
        </button>
      </div>
    );
  if (runs === null)
    return (
      <p role="status" className="pending-note history-state">
        Loading your runs…
      </p>
    );
  /* Nothing has been analyzed in this browser yet (or History was cleared).
     Not an error, so no red and no retry: one way forward instead. */
  if (runs.length === 0)
    return (
      <div className="history-empty">
        <p className="history-empty-title">No runs yet.</p>
        <p className="history-empty-body">
          Analyze a link or a file, and its notes and transcript will appear here to read again later.
        </p>
        <button type="button" className="btn btn-primary" onClick={onAnalyze}>
          Analyze a video
        </button>
      </div>
    );

  return <HistoryGrid runs={runs} onOpenRun={onOpenRun} />;
}

/** `GET /api/history?q=` takes no more than this. */
const SEARCH_MAX = 200;

/** What the bar was set to when a run was opened from it, so coming back from
 *  that run finds the same list. Used once, by the same person, and only in
 *  memory: a search is never stored. */
let leftFor: { owner: string | null; filter: HistoryFilter; query: string; sort: HistorySort } | null = null;

/** What the filter bar is set to. Both Histories (this browser's runs, the
 *  account's) hold one. */
function useHistoryView(owner: string | null) {
  const [start] = useState(() => (leftFor?.owner === owner ? leftFor : null));
  const [filter, setFilter] = useState<HistoryFilter>(start?.filter ?? "all");
  const [query, setQuery] = useState(start?.query ?? "");
  const [sort, setSort] = useState<HistorySort>(start?.sort ?? "newest");
  useEffect(() => {
    leftFor = null;
  }, []);
  const allFilter = useRef<HTMLButtonElement>(null);

  const clear = () => {
    setFilter("all");
    setQuery("");
    /* The button that was pressed goes away with the message, so focus moves
       to the filter now in force. Not the search field: on a phone that would
       open the keyboard over the runs just asked for. */
    allFilter.current?.focus();
  };

  return {
    filter,
    setFilter,
    query,
    setQuery,
    sort,
    setSort,
    allFilter,
    clear,
    /** Called as a run is opened (see `leftFor`). */
    remember: () => {
      leftFor = { owner, filter, query, sort };
    },
    narrowed: filter !== "all" || query.trim() !== "",
  };
}

/* Sort is on every width since refinement 4 (HIS-03): the phone boards drew
   none, so portrait had no way to see the oldest runs first while landscape
   did. On a phone it shares the search row (globals.css, HISTORY block). */
function HistoryControls({ view }: { view: ReturnType<typeof useHistoryView> }) {
  const searchId = useId();
  const sortId = useId();
  return (
    <div className="history-controls">
      <div className="history-filters" role="group" aria-label="Show runs from">
        {HISTORY_FILTERS.map((option) => (
          <button
            key={option.id}
            ref={option.id === "all" ? view.allFilter : undefined}
            type="button"
            className="filter-pill"
            aria-pressed={view.filter === option.id}
            onClick={() => view.setFilter(option.id)}
          >
            {option.label}
          </button>
        ))}
      </div>
      <div className="history-search">
        <label htmlFor={searchId} className="sr-only">
          Search your runs
        </label>
        <Search className="search-icon" aria-hidden="true" />
        <input
          id={searchId}
          type="search"
          className="field field-pill"
          placeholder="Search runs"
          autoComplete="off"
          spellCheck={false}
          maxLength={SEARCH_MAX}
          value={view.query}
          onChange={(event) => view.setQuery(event.target.value)}
        />
      </div>
      <div className="history-sort">
        <label htmlFor={sortId} className="sr-only">
          Sort
        </label>
        <select
          id={sortId}
          className="sort-select"
          value={view.sort}
          onChange={(event) => view.setSort(event.target.value as HistorySort)}
        >
          <option value="newest">Newest</option>
          <option value="oldest">Oldest</option>
        </select>
        <ChevronDown className="sort-chevron" aria-hidden="true" />
      </div>
      <LayoutSwitch />
    </div>
  );
}

const LAYOUTS = [
  { id: "grid", label: "Grid", Icon: LayoutGrid },
  { id: "list", label: "List", Icon: List },
] as const;

/** Grid or list. Both choices side by side where there is room; on a phone
 *  one button that goes to the other (globals.css shows one of the two). */
function LayoutSwitch() {
  const layout = useHistoryLayout();
  const other = LAYOUTS.find((option) => option.id !== layout) ?? LAYOUTS[0];
  return (
    <>
      <div className="layout-switch" role="group" aria-label="Layout">
        {LAYOUTS.map(({ id, label, Icon }) => (
          <button
            key={id}
            type="button"
            className="layout-switch__option"
            aria-label={label}
            title={label}
            aria-pressed={layout === id}
            onClick={() => chooseHistoryLayout(id)}
          >
            <Icon aria-hidden="true" />
          </button>
        ))}
      </div>
      <button
        type="button"
        className="layout-toggle"
        aria-label={`Show as a ${other.id}`}
        onClick={() => chooseHistoryLayout(other.id)}
      >
        <other.Icon aria-hidden="true" />
      </button>
    </>
  );
}

function isUnfinished(run: HistoryEntry): boolean {
  return run.status === "queued" || run.status === "processing";
}

/** The run that gets the large card: the one that finished last, while the
 *  page shows everything newest first. The start time stands in where this
 *  browser did not see a run finish, and decides between equals. Runs still going (there can be several) and
 *  failed ones stay below it, and one takes the card only when it finishes
 *  (owner, 2026-12-27). Under a filter or a search the matches are what was
 *  asked for, so there is no large card. */
function latestOf(groups: HistoryGroup<HistoryEntry>[], view: ReturnType<typeof useHistoryView>): HistoryEntry | null {
  if (view.narrowed || view.sort !== "newest") return null;
  const time = (run: HistoryEntry) => new Date(run.finished_at ?? run.created_at).getTime() || 0;
  return groups
    .flatMap((group) => group.runs)
    .filter((run) => run.status === "complete")
    .reduce<HistoryEntry | null>((best, run) => (best && time(best) >= time(run) ? best : run), null);
}

/** The runs under the large card: one unbroken grid (each card has its date;
 *  a heading per day left a short day's row mostly empty), or a list under
 *  its day headings. */
function Runs({
  groups,
  without = null,
  render,
  trailing,
}: {
  groups: HistoryGroup<HistoryEntry>[];
  /** The run already shown as the large card. */
  without?: string | null;
  render: (run: HistoryEntry) => ReactNode;
  /** After the last run, inside its list (blank cards for the next page). */
  trailing?: ReactNode;
}) {
  const layout = useHistoryLayout();
  const rest = groups
    .map((group) => ({ ...group, runs: group.runs.filter((run) => run.run_id !== without) }))
    .filter((group) => group.runs.length > 0);
  if (rest.length === 0 && !trailing) return null;
  if (layout === "grid" || rest.length === 0)
    return (
      <ul className="poster-grid" data-layout={layout}>
        {rest.flatMap((group) => group.runs.map(render))}
        {trailing}
      </ul>
    );
  return (
    <div className="history-groups">
      {rest.map((group, index) => (
        <section key={group.bucket} className="history-group">
          <h2 className="history-group-label">{group.label}</h2>
          <ul className="poster-grid" data-layout="list">
            {group.runs.map(render)}
            {index === rest.length - 1 ? trailing : null}
          </ul>
        </section>
      ))}
    </div>
  );
}

function HistoryGrid({
  runs,
  onOpenRun,
}: {
  runs: HistoryEntry[];
  onOpenRun: HistoryPanelProps["onOpenRun"];
}) {
  const view = useHistoryView(null);
  const { filter, query, sort, narrowed } = view;

  /* "Today" is fixed for the life of this list rather than read on every
     keystroke, so a run cannot hop groups mid-search at midnight. A fresh
     visit to the tab remounts and reads it again. */
  const now = useMemo(() => new Date(), []);
  const groups = useMemo(
    () => buildHistory(runs, { filter, query, sort, now }),
    [runs, filter, query, sort, now]
  );
  const shown = groups.reduce((n, group) => n + group.runs.length, 0);
  const removal = useDeviceRemoval();
  const latest = latestOf(groups, view);
  const open = (run: HistoryEntry) => {
    view.remember();
    onOpenRun(run.run_id, run.source_kind);
  };

  return (
    <>
      <HistoryControls view={view} />

      {/* Announces the count only once something has narrowed the list — a
          polite "9 runs" on first paint would be noise. */}
      <p className="sr-only" role="status" aria-live="polite">
        {narrowed ? `${shown} ${shown === 1 ? "run" : "runs"} shown` : ""}
      </p>

      {shown === 0 ? (
        <div className="history-empty">
          <p className="history-empty-title">No runs match.</p>
          <p className="history-empty-body">
            {query.trim()
              ? "Nothing in your last 20 runs has that in its title or summary. Try a shorter word, or show every source."
              : "None of your last 20 runs came from there."}
          </p>
          <button type="button" className="btn btn-secondary" onClick={view.clear}>
            Show all runs
          </button>
        </div>
      ) : (
        <div className="history-runs">
          {latest ? (
            <LatestRun run={latest} now={now} onOpen={() => open(latest)} onRemove={() => removal.ask(latest)} />
          ) : null}
          <Runs
            groups={groups}
            without={latest?.run_id}
            render={(run) => (
              <Poster key={run.run_id} run={run} now={now} onOpen={() => open(run)} onRemove={() => removal.ask(run)} />
            )}
          />
        </div>
      )}
      <RemoveFromDeviceDialog removal={removal} />
    </>
  );
}

/* ---------- removing a run from this device ---------- */

const REMOVE_FALLBACK = "That run could not be removed from this browser. Nothing changed.";

/** "Remove from this device" (2026-11-20): this browser's copy of one run
 *  goes, after a confirmation. Never the account's saved copy, which has its
 *  own "Delete from your account" on its card; the wording keeps the two
 *  apart. */
function useDeviceRemoval() {
  const [pending, setPending] = useState<HistoryEntry | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ask = (run: HistoryEntry) => {
    setError(null);
    setPending(run);
  };
  const cancel = () => setPending(null);
  const confirm = async () => {
    if (!pending || busy) return;
    setBusy(true);
    setError(null);
    try {
      await removeFromDevice(pending.run_id);
      setPending(null);
    } catch {
      setError(REMOVE_FALLBACK);
    } finally {
      setBusy(false);
    }
  };

  return { pending, busy, error, ask, cancel, confirm };
}

const REMOVE_COPIES_FALLBACK =
  "Some copies could not be removed from this browser. The ones still here are unchanged; try again.";

/** "Remove this browser's copies" (2026-11-20): signed in, a run saved to the
 *  account is drawn as its saved card, so this browser's own copy of it has
 *  no card (and no cross) of its own. This removes those copies, never the
 *  saved runs. */
function useLocalCopiesRemoval() {
  const [pending, setPending] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ask = (runIds: string[]) => {
    setError(null);
    setPending(runIds);
  };
  const cancel = () => setPending(null);
  const confirm = async () => {
    if (!pending || busy) return;
    setBusy(true);
    setError(null);
    const outcomes = await Promise.allSettled(pending.map((runId) => removeFromDevice(runId)));
    setBusy(false);
    if (outcomes.some((outcome) => outcome.status === "rejected")) setError(REMOVE_COPIES_FALLBACK);
    else setPending(null);
  };

  return { pending, busy, error, ask, cancel, confirm };
}

function RemoveFromDeviceDialog({
  removal,
  savedElsewhere = false,
}: {
  removal: ReturnType<typeof useDeviceRemoval>;
  /** The account saves runs: say its copies are not touched. */
  savedElsewhere?: boolean;
}) {
  return (
    <ConfirmDialog
      open={removal.pending !== null}
      title="Remove from this device?"
      confirmLabel="Remove from this device"
      busyLabel="Removing…"
      busy={removal.busy}
      error={removal.error}
      onConfirm={() => void removal.confirm()}
      onCancel={removal.cancel}
    >
      {removal.pending ? (
        <p>
          &ldquo;{posterTitle(removal.pending)}&rdquo; is removed from this browser&rsquo;s History.
          {savedElsewhere
            ? " Runs saved to your account are not touched."
            : " Nothing saved anywhere else changes."}
        </p>
      ) : null}
    </ConfirmDialog>
  );
}

/* ---------- saved to the account ---------- */

/** A saved run as the poster grid draws it. Saved runs are finished runs. */
function savedEntry(item: SavedRunSummary): HistoryEntry {
  const source = item.source ?? null;
  return {
    run_id: item.run_id,
    status: "complete",
    title:
      item.title?.trim() ||
      (source?.source_title?.trim() ? sourceTitle(source.source_title.trim(), { slideCount: source.slide_count }) : null),
    created_at: item.created_at,
    source_kind: source?.source_kind ?? null,
    platform: source?.platform ?? null,
    duration_seconds: source?.duration_seconds ?? null,
    slide_count: source?.slide_count ?? null,
    summary_snippet: item.summary_snippet ?? null,
    width: source?.width ?? null,
    height: source?.height ?? null,
    thumbnail_url: item.thumbnail ?? null,
    expired: false,
  };
}

type PendingDelete = { kind: "one"; summary: SavedRunSummary } | { kind: "all" };

const DELETE_ONE_FALLBACK = "That run could not be deleted. Nothing changed.";
const DELETE_ALL_FALLBACK = "Your saved runs could not be deleted. Nothing changed.";

function SavedHistory({
  onOpenRun,
  onAnalyze,
  onOpenSaved,
  onOpenAccount,
  paid = false,
  canUpgrade = false,
  saved,
  local,
}: HistoryPanelProps & { saved: SavedHistoryState; local: ReturnType<typeof useRunHistory> }) {
  const now = useMemo(() => new Date(), []);
  const [opening, setOpening] = useState<string | null>(null);
  const [openError, setOpenError] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingDelete | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const keptUntil = longDay(saved.status?.expires_at);
  const loading = saved.mode === "pending" || (!saved.settled && saved.items.length === 0);
  const failed = saved.mode === "failed";
  /* A free account's room (2026-12-27): `limit` runs, the oldest making way.
     Not counted while a plan's window is running, when more are kept, nor
     over the limit for any other reason (a payment still settling). */
  const limit = saved.status?.limit ?? null;
  const used = saved.status?.used ?? null;
  const counted = saved.mode === "saving" && limit !== null && used !== null && used <= limit;

  /* Runs found gone (404) since the list was read, fixed at mount so the
     list never drops a card while it is still on screen. */
  const [hidden] = useState(goneSavedRuns);
  const items = useMemo(
    () => (hidden.size > 0 ? saved.items.filter((item) => !hidden.has(item.run_id)) : saved.items),
    [saved.items, hidden]
  );

  /* The filter bar. The server is asked only while it holds runs that are
     not loaded; `search.items` is then the list, and until it answers (or if
     it cannot) the loaded matches stand in for it, which newest first is
     simply how that answer begins. */
  const view = useHistoryView(saved.owner);
  const { filter, query, sort, narrowed } = view;
  const search = useSavedSearch(
    saved.nextCursor && !failed && (narrowed || sort !== "newest")
      ? { source: filter, query: query.trim(), sort }
      : null
  );
  const { state: searchState, items: found, nextCursor: foundCursor } = search;
  const answered = searchState === "answered";
  const listed = useMemo(
    () => (answered ? found.filter((item) => !hidden.has(item.run_id)) : items),
    [answered, found, hidden, items]
  );
  const more = answered ? search : saved;
  const byId = useMemo(
    () => new Map([...items, ...listed].map((item) => [item.run_id, item])),
    [items, listed]
  );

  /* Runs this account has going right now are only in this browser until they
     finish, but they belong with the account's runs, not in the group at the
     end. One seen going keeps its place here after it finishes, until the
     account's copy replaces it. */
  const [followed, setFollowed] = useState<ReadonlySet<string>>(new Set());
  const started = (local.runs ?? []).filter((run) => isUnfinished(run) && !followed.has(run.run_id));
  if (started.length > 0) setFollowed(new Set([...followed, ...started.map((run) => run.run_id)]));
  const going = useMemo(
    () =>
      saved.saves
        ? (local.runs ?? []).filter((run) => followed.has(run.run_id) && !byId.has(run.run_id))
        : [],
    [saved.saves, local.runs, followed, byId]
  );
  const toSave = going
    .filter((run) => run.status === "complete")
    .map((run) => run.run_id)
    .join(",");
  useEffect(() => {
    if (toSave) void addNewlySaved();
  }, [toSave]);

  /* The account's list has no finish time; this browser knows it for the
     runs it saw finish. */
  const finishedAt = useMemo(() => new Map((local.runs ?? []).map((run) => [run.run_id, run.finished_at])), [local.runs]);
  const savedGroups = useMemo(() => {
    const saves = listed.map((item) => ({ ...savedEntry(item), finished_at: finishedAt.get(item.run_id) }));
    return buildHistory([...going, ...saves], { filter, query, sort, now });
  }, [going, listed, finishedAt, filter, query, sort, now]);
  const latest = latestOf(savedGroups, view);
  const savedShown = savedGroups.reduce((n, group) => n + group.runs.length, 0);

  /* What only this browser has: not among the account's loaded runs, and
     (while more pages are still on the server) not past the last one loaded,
     so a run that is on a later page is not shown as browser-only. When the
     server answered a filter, its answer is the list to compare with: the
     same filter is applied to both. After a failed read the server's list is
     unknown: everything local. */
  const localOnly = useMemo(() => {
    if (!local.runs) return [];
    if (failed) return local.runs;
    const cursor = answered ? foundCursor : saved.nextCursor;
    const last = listed.length > 0 ? new Date(listed[listed.length - 1].created_at).getTime() : null;
    const oldestFirst = answered && sort === "oldest";
    return local.runs.filter((run) => {
      if (byId.has(run.run_id) || going.includes(run)) return false;
      if (!cursor || last === null) return true;
      const t = new Date(run.created_at).getTime();
      return Number.isNaN(t) || (oldestFirst ? t <= last : t >= last);
    });
  }, [local.runs, failed, answered, foundCursor, saved.nextCursor, listed, sort, byId, going]);
  const localGroups = useMemo(
    () => buildHistory(localOnly, { filter, query, sort, now }),
    [localOnly, filter, query, sort, now]
  );
  const localShown = localGroups.reduce((n, group) => n + group.runs.length, 0);
  /* 2026-11-20: runs this browser also keeps a copy of, though they are
     saved to the account (their cards are the saved ones, with the bin for
     the account's copy). Their local copies are removed together, by name,
     so the two removals are never confused. */
  const localCopies = useMemo(
    () => (failed || !local.runs ? [] : local.runs.filter((run) => byId.has(run.run_id)).map((run) => run.run_id)),
    [local.runs, failed, byId]
  );
  const copies = useLocalCopiesRemoval();

  const open = async (summary: SavedRunSummary) => {
    if (!onOpenSaved || opening) return;
    setOpenError(null);
    setOpening(summary.run_id);
    view.remember();
    const outcome = await onOpenSaved(summary);
    /* Shown or gone: History is being left, so nothing here is redrawn
       (a redraw would drop a gone card under the finger, a visible shift). */
    if (outcome.kind === "shown" || outcome.kind === "gone") return;
    setOpening(null);
    if (outcome.kind === "error") setOpenError(outcome.message);
  };

  const confirmDelete = async () => {
    if (!pending || deleting) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      if (pending.kind === "one") {
        await deleteSavedRun(pending.summary.run_id);
        search.forget(pending.summary.run_id);
      } else await deleteAllSavedRuns();
      setPending(null);
    } catch (err: unknown) {
      setDeleteError(
        classifyGatewayError(err, pending.kind === "one" ? DELETE_ONE_FALLBACK : DELETE_ALL_FALLBACK).message
      );
    } finally {
      setDeleting(false);
    }
  };

  const ask = (next: PendingDelete) => {
    setDeleteError(null);
    setPending(next);
  };

  const localActions = (run: HistoryEntry) => ({
    onOpen: () => {
      view.remember();
      onOpenRun(run.run_id, run.source_kind);
    },
    onRemove: () => removal.ask(run),
  });
  const savedActions = (run: HistoryEntry) => {
    const summary = byId.get(run.run_id);
    if (!summary) return localActions(run);
    return {
      busy: opening === run.run_id,
      onOpen: () => void open(summary),
      onDelete: () => ask({ kind: "one", summary }),
    };
  };

  const emptySaved = saved.settled && !failed && items.length === 0 && !saved.nextCursor && going.length === 0;
  /* Nothing to filter, no bar. It is there while the first page loads, so the
     posters land under it instead of being pushed down by it. */
  const hasBar = loading || items.length > 0 || localOnly.length > 0;
  /* Still looking with nothing to show for it yet: blank posters, not a "no
     runs match" the answer may take back. Oldest first the loaded runs are
     the wrong end of the list, so they never stand in. */
  const searching = searchState === "searching";
  const searchBlank = searching && (savedShown === 0 || sort === "oldest");
  const removal = useDeviceRemoval();

  return (
    <div className="history" data-saved={saved.mode}>
      <header className="history-head">
        {counted ? (
          <div className="history-head__row">
            <h1 className="history-title">History</h1>
            <SavedMeter used={used} limit={limit} onUpgrade={canUpgrade ? onOpenAccount : undefined} />
          </div>
        ) : (
          <h1 className="history-title">History</h1>
        )}
        {saved.mode === "window" || (saved.mode === "saving" && limit !== null && !counted) ? (
          <p className="history-lede">Runs saved to your account, on any device where you sign in.</p>
        ) : !counted && (limit === null && (saved.status !== null || paid)) ? (
          <p className="history-lede">
            Every run is saved to your account, so it is here on any device where you sign in.
          </p>
        ) : null}
      </header>

      {saved.mode === "window" ? (
        <div className="history-notice" role="status">
          <p>
            {limit !== null
              ? `Your Plus plan has ended. Every saved run stays until ${keptUntil ?? "30 days after that"}. From then on your account keeps your last ${limit}, and older ones are deleted. Resubscribe before then and they all stay.`
              : `Your Plus plan has ended, so new runs are no longer saved. These are kept ${keptUntil ? `until ${keptUntil}` : "for 30 days after Plus ended"}, then deleted. Resubscribe before then and they stay.`}
          </p>
          {onOpenAccount ? (
            <button type="button" className="acct-link" onClick={onOpenAccount}>
              Go to Account
            </button>
          ) : null}
        </div>
      ) : null}

      <div className="history-saved-alert" aria-live="polite">
        {openError ? (
          <p role="alert" className="error-inline history-state">
            {openError}
          </p>
        ) : null}
      </div>

      {hasBar ? <HistoryControls view={view} /> : null}
      <p className="sr-only" role="status" aria-live="polite">
        {narrowed && !loading && !searching
          ? `${savedShown + localShown}${answered && foundCursor ? " or more" : ""} ${savedShown + localShown === 1 ? "run" : "runs"} shown`
          : ""}
      </p>

      {loading || searchBlank ? (
        <SavedLoading />
      ) : failed ? (
        <div role="alert" className="error-inline history-state">
          <p>Your saved runs could not be loaded. Check your connection and try again.</p>
          <button
            type="button"
            className="btn btn-secondary"
            aria-disabled={saved.refreshing || undefined}
            onClick={() => {
              if (!saved.refreshing) void refreshSavedHistory();
            }}
          >
            {saved.refreshing ? "Retrying…" : "Try again"}
          </button>
        </div>
      ) : emptySaved ? (
        <div className="history-empty">
          <p className="history-empty-title">No saved runs yet.</p>
          <p className="history-empty-body">
            {!saved.saves
              ? "Nothing was saved to your account while Plus was active."
              : "The notes and transcript of every run you finish will appear here, on any device where you sign in."}
          </p>
          {saved.saves ? (
            <button type="button" className="btn btn-primary" onClick={onAnalyze}>
              Analyze a video
            </button>
          ) : null}
        </div>
      ) : savedShown === 0 && searchState !== "failed" && !more.nextCursor ? (
        <div className="history-empty">
          <p className="history-empty-title">{localShown > 0 ? "No saved runs match." : "No runs match."}</p>
          <p className="history-empty-body">
            {query.trim()
              ? "No run saved to your account has that in its title or summary. Try a shorter word, or show every source."
              : "None of the runs saved to your account came from there."}
          </p>
          <button type="button" className="btn btn-secondary" onClick={view.clear}>
            Show all runs
          </button>
        </div>
      ) : (
        <>
          {searchState === "failed" ? (
            <div role="alert" className="error-inline history-state">
              <p>
                {savedShown > 0
                  ? "Only the runs already loaded are shown. The rest could not be searched."
                  : "Your saved runs could not be searched. Check your connection and try again."}
              </p>
              <button type="button" className="btn btn-secondary" onClick={search.retry}>
                Try again
              </button>
            </div>
          ) : null}
          <div className="history-runs">
            {latest ? <LatestRun run={latest} now={now} {...savedActions(latest)} /> : null}
            {/* Load more (2026-11-14): the next page's space is taken the
                moment it is asked for, at the end of the list, so the control
                moves with the press and the posters land in place instead of
                pushing it down when they arrive. */}
            <Runs
              groups={savedGroups}
              without={latest?.run_id}
              render={(run) => <Poster key={run.run_id} run={run} now={now} {...savedActions(run)} />}
              trailing={more.loadingMore ? <GhostPosters count={SAVED_PAGE_SIZE} /> : null}
            />
          </div>
          <div className="history-saved-foot">
            {/* A search still on its way, or failed, has no next page of its
                own to offer. */}
            {more.nextCursor && !searching && searchState !== "failed" ? (
              <button
                type="button"
                className="btn btn-secondary"
                aria-disabled={more.loadingMore || undefined}
                onClick={() => {
                  if (more.loadingMore) return;
                  if (answered) search.loadMore();
                  else void loadMoreSaved();
                }}
              >
                {more.loadingMore ? "Loading…" : more.loadMoreFailed ? "Try again" : "Load more runs"}
              </button>
            ) : !narrowed && !searching && searchState !== "failed" && items.length > 0 ? (
              /* The list says it is over, rather than ending on "Delete all". */
              <p className="history-saved-end">That&rsquo;s every saved run.</p>
            ) : null}
            {/* Both act on the whole list, so neither is offered under part
                of it, where "all" could be read as "all of these". */}
            {!narrowed && items.length > 0 ? (
              <button type="button" className="acct-link history-delete-all" onClick={() => ask({ kind: "all" })}>
                Delete all saved runs
              </button>
            ) : null}
            {!narrowed && localCopies.length > 0 ? (
              <button type="button" className="acct-link history-remove-copies" onClick={() => copies.ask(localCopies)}>
                Remove this browser&rsquo;s copies
              </button>
            ) : null}
          </div>
          <p className="sr-only" role="status" aria-live="polite">
            {more.loadMoreFailed ? "More runs could not be loaded." : ""}
          </p>
          {more.loadMoreFailed ? (
            <p className="history-saved-note">More runs could not be loaded. Check your connection and try again.</p>
          ) : null}
        </>
      )}

      {localGroups.length > 0 ? (
        <section className="history-local" aria-labelledby="history-local-title">
          <h2 id="history-local-title" className="history-group-label">
            Only in this browser
          </h2>
          <p className="history-local-note">
            {failed
              ? "What this browser keeps on its own. Not synced."
              : "Not saved to your account: older runs, and runs that did not finish."}
          </p>
          <Runs
            groups={localGroups}
            render={(run) => (
              <Poster key={run.run_id} run={run} now={now} {...localActions(run)} />
            )}
          />
        </section>
      ) : null}

      <RemoveFromDeviceDialog removal={removal} savedElsewhere />

      <ConfirmDialog
        open={copies.pending !== null}
        title="Remove this browser’s copies?"
        confirmLabel="Remove from this device"
        busyLabel="Removing…"
        busy={copies.busy}
        error={copies.error}
        onConfirm={() => void copies.confirm()}
        onCancel={copies.cancel}
      >
        {copies.pending ? (
          <p>
            This browser keeps its own copy of{" "}
            {copies.pending.length === 1 ? "1 run" : `${copies.pending.length} runs`} saved to your account. The
            copies are removed from this browser. The runs stay saved to your account, on every device.
          </p>
        ) : null}
      </ConfirmDialog>

      <ConfirmDialog
        open={pending !== null}
        title={pending?.kind === "all" ? "Delete all saved runs?" : "Delete this run?"}
        confirmLabel={pending?.kind === "all" ? "Delete all saved runs" : "Delete run"}
        busyLabel="Deleting…"
        busy={deleting}
        error={deleteError}
        onConfirm={() => void confirmDelete()}
        onCancel={() => setPending(null)}
      >
        {pending?.kind === "all" ? (
          <p>
            Every run saved to your account is removed, on every device. This cannot be undone. Runs this
            browser keeps on its own stay here.
          </p>
        ) : pending ? (
          <p>
            &ldquo;{posterTitle(savedEntry(pending.summary))}&rdquo; is removed from your account, on every
            device. This cannot be undone. A copy this browser keeps on its own stays here.
          </p>
        ) : null}
      </ConfirmDialog>
    </div>
  );
}

/** A free account's room, small and beside the title (owner, 2026-12-27, in
 *  place of the "last 20 runs" line): how many runs are saved, how many are
 *  left, and the way to more. */
function SavedMeter({ used, limit, onUpgrade }: { used: number; limit: number; onUpgrade?: () => void }) {
  const left = limit - used;
  return (
    <div className="saved-meter" data-full={left === 0 || undefined}>
      <span className="saved-meter__room">
        <span className="saved-meter__text">
          {left > 0 ? `${used} saved, ${left} left` : `${used} saved. New runs replace the oldest.`}
        </span>
        <span className="saved-meter__track" aria-hidden="true">
          <span className="saved-meter__fill" style={{ width: `${(used / limit) * 100}%` }} />
        </span>
      </span>
      {onUpgrade ? (
        <button
          type="button"
          className="acct-link saved-meter__upgrade"
          aria-label="Upgrade to Plus to keep every run"
          onClick={onUpgrade}
        >
          Upgrade
        </button>
      ) : null}
    </div>
  );
}

/* While the first page is on its way: one row of blank posters the size of
   the real ones, so the grid lands in space already taken. */
function GhostPosters({ count }: { count: number }) {
  return (
    <>
      {Array.from({ length: count }, (_, n) => (
        <li key={`ghost-${n}`} className="poster-item history-ghost" aria-hidden="true">
          <span className="poster">
            <span className="poster-thumb history-ghost-thumb" />
            <span className="poster-title history-ghost-line" />
            <span className="poster-summary history-ghost-line" />
            <span className="poster-date history-ghost-line history-ghost-line--short" />
          </span>
        </li>
      ))}
    </>
  );
}

function SavedLoading() {
  const layout = useHistoryLayout();
  return (
    <div className="history-runs">
      <p role="status" className="sr-only">
        Loading your saved runs…
      </p>
      <ul className="poster-grid" data-layout={layout} aria-hidden="true">
        <GhostPosters count={6} />
      </ul>
    </div>
  );
}

/** What a run's card can do. Shared by the poster and the large card. */
interface RunCardProps {
  run: HistoryEntry;
  now: Date;
  onOpen: () => void;
  /** Saved runs only: removes it from the account (after a confirmation). */
  onDelete?: () => void;
  /** This browser's runs only: removes this browser's copy (after a
   *  confirmation). A card has one or the other, never both. */
  onRemove?: () => void;
  /** This run's saved copy is being fetched. */
  busy?: boolean;
}

/** The picture, or what stands in for it. */
function Thumb({ run }: { run: HistoryEntry }) {
  const chip = platformLabel(run);
  const badge = posterBadge(run);
  return (
    <span className="poster-thumb" data-tint={posterTint(run.run_id)} aria-hidden="true">
      {/* The stored poster, over the tint (which stays as the colour
          behind it while it decodes). Empty alt: the button's label
          already names the run. A plain <img>: the source is a blob:
          URL from IndexedDB (or the account's data: URL), which
          next/image cannot optimise. */}
      {run.thumbnail_url && (
        // eslint-disable-next-line @next/next/no-img-element
        <img className="poster-img" src={run.thumbnail_url} alt="" decoding="async" draggable={false} />
      )}
      {chip && <span className="poster-chip">{chip}</span>}
      {/* No play disc: the card opens the notes, not the video. Audio has
          no picture, so its waveform stands in for one. */}
      {isAudio(run) && !run.thumbnail_url && <AudioLines className="poster-glyph" />}
      {badge && (
        <span className="poster-badge" data-kind={badge.kind}>
          {badge.text}
        </span>
      )}
    </span>
  );
}

function RemoveButton({ run, onDelete, onRemove }: Pick<RunCardProps, "run" | "onDelete" | "onRemove">) {
  if (!onDelete && !onRemove) return null;
  /* The bin deletes the account's copy; the cross only clears this
     browser's. */
  const Icon = onDelete ? Trash2 : X;
  return (
    <button
      type="button"
      className="poster-delete"
      data-action={onDelete ? undefined : "remove"}
      aria-label={
        onDelete ? `Delete ${posterTitle(run)} from your account` : `Remove ${posterTitle(run)} from this device`
      }
      onClick={onDelete ?? onRemove}
    >
      <span className="poster-delete__disc" aria-hidden="true">
        <Icon className="poster-delete__icon" />
      </span>
    </button>
  );
}

/** The last finished run, large: the picture, more of the summary, one action. The
 *  whole card presses that action (its ::after covers the card). */
function LatestRun({ run, now, onOpen, onDelete, onRemove, busy = false }: RunCardProps) {
  const titleId = useId();
  const summary = run.summary_snippet?.trim();
  return (
    <article className="latest-run" aria-labelledby={titleId}>
      <Thumb run={run} />
      <div className="latest-run__text">
        <p className="latest-run__date">
          {busy ? "Opening…" : `Your latest · ${posterDate(run.created_at, now)}`}
        </p>
        <h2 id={titleId} className="latest-run__title">
          {posterTitle(run)}
        </h2>
        {summary ? <p className="latest-run__summary">{summary}</p> : null}
        <button
          type="button"
          className="btn btn-primary latest-run__open"
          aria-describedby={titleId}
          aria-busy={busy || undefined}
          onClick={onOpen}
        >
          Open notes
        </button>
      </div>
      <RemoveButton run={run} onDelete={onDelete} onRemove={onRemove} />
    </article>
  );
}

function Poster({ run, now, onOpen, onDelete, onRemove, busy = false }: RunCardProps) {
  const list = useHistoryLayout() === "list";
  const badge = posterBadge(run);
  const date = posterDate(run.created_at, now);
  const summary = run.summary_snippet?.trim();
  const summaryId = useId();
  const when = date ? <span className="poster-date">{busy ? "Opening…" : date}</span> : null;

  return (
    <li
      className="poster-item"
      data-orientation={isLandscape(run) ? "landscape" : "portrait"}
      data-deletable={onDelete || onRemove ? "" : undefined}
    >
      <button
        type="button"
        className="poster"
        data-run-status={run.expired ? "expired" : run.status}
        aria-label={posterLabel(run, now)}
        aria-describedby={summary ? summaryId : undefined}
        aria-busy={busy || undefined}
        onClick={onOpen}
      >
        <Thumb run={run} />
        <span className="poster-title" data-fallback={run.title?.trim() ? undefined : ""}>
          {posterTitle(run)}
        </span>
        {summary && (
          <span id={summaryId} className="poster-summary">
            {summary}
          </span>
        )}
        {/* A list row has no room on its picture for the chips: the same facts
            are words of their own there. */}
        {list ? (
          <span className="run-facts">
            <span>{platformLabel(run)}</span>
            <span className="run-facts__state" data-kind={badge?.kind}>
              {badge?.text}
            </span>
            {when}
          </span>
        ) : (
          when
        )}
      </button>
      <RemoveButton run={run} onDelete={onDelete} onRemove={onRemove} />
    </li>
  );
}
