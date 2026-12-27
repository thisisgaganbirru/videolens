import type { VersionLogEntry } from "@/domain/ports";

/* Pure helpers for the Releases page — no React, no fetch.
 *
 * Tags follow the scheme the backend parses for update checks
 * (`v2.1.1-build412`, optionally `dev-` prefixed); a bare `v2.1.1` or a name
 * like "VideoLens 2.1.1" also yields a version. Anything else has no version
 * and its row falls back to the release name. */

const VERSION = /(\d+)\.(\d+)\.(\d+)/;

export function releaseVersion(entry: VersionLogEntry): string | null {
  const fromTag = /^(?:dev-)?v?(\d+\.\d+\.\d+)/.exec(entry.tag ?? "");
  if (fromTag) return fromTag[1];
  const fromName = VERSION.exec(entry.name ?? "");
  return fromName ? fromName[0] : null;
}

function versionParts(entry: VersionLogEntry): [number, number, number] | null {
  const v = releaseVersion(entry);
  if (!v) return null;
  const [a, b, c] = v.split(".").map(Number);
  return [a, b, c];
}

function time(entry: VersionLogEntry): number {
  const t = Date.parse(entry.publishedAt);
  return Number.isFinite(t) ? t : Number.NEGATIVE_INFINITY;
}

/** Newest first: publish date, then version, then the order the API gave. */
export function orderReleases(entries: VersionLogEntry[]): VersionLogEntry[] {
  return entries
    .map((entry, index) => ({ entry, index }))
    .sort((x, y) => {
      const tx = time(x.entry);
      const ty = time(y.entry);
      if (tx !== ty) return ty > tx ? 1 : -1; // undated rows sink
      const vx = versionParts(x.entry);
      const vy = versionParts(y.entry);
      if (vx && vy) {
        for (let i = 0; i < 3; i += 1) if (vx[i] !== vy[i]) return vy[i] - vx[i];
      }
      return x.index - y.index;
    })
    .map(({ entry }) => entry);
}

/** The page's rows, newest first: one per version. A version is published
 *  several times (one GitHub release per build): the row links to its newest
 *  build and carries the date of its first, the day the version came out, so
 *  a rebuild never moves it. Builds published from the dev branch (`dev-`
 *  tags, up to 2.1.0) are not releases and are left out. A release with no
 *  version keeps its own row. */
export function listVersions(entries: VersionLogEntry[]): VersionLogEntry[] {
  const rows: VersionLogEntry[] = [];
  const rowOf = new Map<string, number>();
  for (const entry of orderReleases(entries.filter((each) => !each.tag?.startsWith("dev-")))) {
    const version = releaseVersion(entry);
    const row = version ? rowOf.get(version) : undefined;
    if (row === undefined) {
      if (version) rowOf.set(version, rows.length);
      rows.push(entry);
    } else if (Number.isFinite(time(entry))) {
      /* newest first, so the last dated build seen is the first one made */
      rows[row] = { ...rows[row], publishedAt: entry.publishedAt };
    }
  }
  return orderReleases(rows);
}

/** Below zero when `a` is the older version, zero when they are the same. */
export function compareVersions(a: string, b: string): number {
  const x = a.split(".").map(Number);
  const y = b.split(".").map(Number);
  for (let i = 0; i < 3; i += 1) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
}
