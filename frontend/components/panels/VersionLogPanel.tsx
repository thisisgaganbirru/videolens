"use client";

import type { VersionLogEntry } from "@/domain/ports";
import { useVersionLog } from "@/application/useVersionLog";
import AppBackLink from "@/components/AppBackLink";
import { formatDay } from "@/components/format";
import { RELEASE_NOTES } from "@/components/releaseNotes";
import { compareVersions, listVersions, releaseVersion } from "@/components/releases";

/* Hallmark · theme: editorial · page: Releases
 * states: loading · error + retry · empty · list · row hover · row focus
 *
 * One line per version (owner, 2026-12-27: option D, "Occam's razor"): the
 * version in serif, what changed in one plain line, the date. The whole row is
 * the link to that version's notes on GitHub. The lines come from
 * `releaseNotes.ts`, because `/api/releases` carries no release text.
 *
 * Which rows show and in what order is decided in `releases.ts`, not trusted
 * from the wire: one row per version, newest first. */

/* Baked in at build time from package.json by next.config.mjs, the same
   number Android's versionName reads. Absent (an unusual build), the page
   shows no version sentence rather than guessing one. */
const APP_VERSION = process.env.NEXT_PUBLIC_APP_VERSION;

/* The installed app can be behind the newest release, and a local or dev build
   ahead of it, so "latest" is only said when it is true. */
function versionSentence(latest: string | null): string | null {
  if (!APP_VERSION) return null;
  if (latest === APP_VERSION) return `You’re on the latest version, ${APP_VERSION}.`;
  if (latest && compareVersions(APP_VERSION, latest) < 0)
    return `You’re on version ${APP_VERSION}. The latest is ${latest}.`;
  return `You’re on version ${APP_VERSION}.`;
}

export default function VersionLogPanel() {
  const log = useVersionLog();
  const versions = log.entries ? listVersions(log.entries) : null;
  const latest = versions?.length ? releaseVersion(versions[0]) : null;
  const sentence = versionSentence(latest);

  return (
    <div className="releases">
      <AppBackLink everywhere />
      <header className="view-head">
        <h1 className="view-title">Releases</h1>
        {sentence ? <p className="view-lede">{sentence}</p> : null}
      </header>
      <ReleaseList versions={versions} error={log.error} retrying={log.retrying} retry={log.retry} />
    </div>
  );
}

type ReleaseListProps = Pick<ReturnType<typeof useVersionLog>, "error" | "retrying" | "retry"> & {
  versions: VersionLogEntry[] | null;
};

function ReleaseList({ versions, error, retrying, retry }: ReleaseListProps) {
  /* .error-inline: a panel-scoped failure with a retry, the same object
     HistoryPanel renders for the same fetch-on-mount failure (the release
     fetch fails when the device is offline, and offline ends). `role=alert`
     because there is something to act on. */
  if (error)
    return (
      <div role="alert" className="error-inline view-state">
        <p>{error}</p>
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
  if (versions === null)
    return (
      <p role="status" className="pending-note view-state">
        Loading releases…
      </p>
    );
  if (versions.length === 0)
    return <p className="pending-note view-state">No releases published yet.</p>;

  return (
    <ol className="release-list">
      {versions.map((entry) => (
        <li key={entry.tag || entry.url}>
          <ReleaseRow entry={entry} />
        </li>
      ))}
    </ol>
  );
}

function ReleaseRow({ entry }: { entry: VersionLogEntry }) {
  const version = releaseVersion(entry);
  /* A release this build has no line for: one newer than an installed app, or
     one whose line was forgotten. */
  const note = (version && RELEASE_NOTES[version]) || "See what changed on GitHub.";
  const row = (
    <>
      <span className="release-version">{version ?? entry.name}</span>
      <span className="release-note">{note}</span>
      {entry.publishedAt ? (
        <time className="release-date" dateTime={entry.publishedAt}>
          {formatDay(entry.publishedAt)}
        </time>
      ) : null}
    </>
  );

  if (!entry.url) return <div className="release-row">{row}</div>;
  return (
    <a href={entry.url} target="_blank" rel="noopener noreferrer" className="release-row">
      {row}
      <span className="sr-only"> (notes on GitHub, opens in a new tab)</span>
    </a>
  );
}
