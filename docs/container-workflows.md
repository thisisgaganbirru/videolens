# Container and environment workflows

VideoLens has three deliberately separate execution paths. Local development
uses Docker Compose; the `dev` branch validates and publishes dev artifacts;
the `main` branch validates and publishes production artifacts. A Compose file
is never reused as a hosted deployment manifest.

## Environment boundaries

| Scope | Entry point | Runs | Publishes or deploys |
| --- | --- | --- | --- |
| Local workspace | `scripts/workspace.ps1` and `docker-compose.yml` | Hardened frontend, API, worker, Redis, and MinIO on loopback/private networks | Nothing external |
| Dev | `.github/workflows/development-environment.yml`, PRs into `dev` only | Only what the PR touches: backend and/or frontend checks, the Android build when `frontend/` changed, and an **advisory** security scan | Nothing. Railway deploys `dev` from the push |
| Production | `.github/workflows/production-environment.yml`, PRs into `main` and pushes to `main` | PR: full application checks and an **enforced** security scan. Push: build once, scan that image (enforced), promote; Android build | amd64/arm64 images tagged `sha-<commit>` then `latest` in GHCR, plus the APK (release-signed, or debug-signed until the key exists) as a GitHub Release |
| Security | `.github/workflows/security-nightly-scan.yml`, nightly on `main` | Advisory scan of both images | A tracking issue while findings exist, closed after a clean run; a second one while an image could not be scanned, closed after a complete run |

Workflow filenames use lowercase kebab-case. Call-only building blocks follow
`reusable-<responsibility>.yml`; event-driven entry points follow
`<scope>-<purpose>.yml`. The environment workflows orchestrate reusable
application, security-scan and publication logic without duplication, and the
setup every job repeats lives in composite actions under `.github/actions/`.

## CI layout (since 2026-10-29)

Three independent lanes. Before this, one change ran the same application,
container and Android checks **four times** (PR into `dev`, push to `dev`,
promotion PR, push to `main`), built its images three times, and published a
`dev` image nothing consumed: roughly 60-65 billed minutes per change.

**Each check runs once, where it decides something.**

| Event | Runs | Does not run, and why |
|---|---|---|
| PR into `dev` | `changes`, then only the touched parts: backend and/or frontend checks, Android if `frontend/` changed (the APK is kept as a 14-day artifact, built against the dev backend with the `.dev` application id; `dev_artifact` input), advisory scan of the touched images, `lint-workflows` (actionlint) if `.github/` changed, `hygiene` (no AI-tool attribution in the PR's commits or description) always; `dev-required` aggregates | — |
| Any PR event into `dev` or `main`, including `edited` | `commit-hygiene.yml`: the same hygiene job, reported as `pr-hygiene / Commit hygiene` (the lanes' copy is `hygiene / Commit hygiene`) | The lanes cannot listen for `edited` (see engineering-standards.md, "Commit hygiene"), so fixing a bad title or description re-runs only this copy; the lane's aggregate (`dev-required` / `production-required`) stays red until a push or a manual re-run. CI runs the base branch's script; both `dev` and `main` have it (`main` since the 2.3.0 promotion, PR #154, 2026-11-26), so the fallback to the PR's own copy with a `::warning::` no longer applies. |
| Push to `dev` | nothing | The PR just tested this exact tree (requires "up to date before merging"). Railway deploys. |
| PR into `main` (promotion from `dev`, or a `hotfix/*` branch) | `source-branch` (head must be `dev` or `hotfix/*` of this repository), full application checks, **enforced** scan of both images, `hygiene`; `production-required` aggregates | Android: `dev`'s PRs built this tree, and the push builds it again with the production URL. |
| Push to `main` | `publish` (build once, scan, promote), `android` (APK with the production URL), `release` | Application checks: the promotion PR tested this tree. |
| Nightly 06:17 UTC | advisory scan of `main`, tracking issue | — |

**Security is mandatory for production only.** The scan is one reusable
(`reusable-security-scan.yml`) with an `enforce` input. `production-environment.yml`
passes `true` on the promotion PR, and `reusable-container-publish.yml`
scans the pushed image with the same hard gate. `dev` and the nightly run pass
`false`: findings appear as a warning, a job-summary note and a
`security-findings-<service>` artifact, and the job stays **green**. The
nightly run also passes `build_failure_is_warning: true`: a failed Dockerfile
check or image build (a base-image pull, a package mirror) is a warning and a
green job, the scan is skipped, and a `<service>.incomplete` marker tells the
nightly `issue` job not to treat the run as clean. So that a build that keeps
failing is not just a nightly warning, the `issue` job also opens (or comments
on) a "the nightly scan of main could not run" issue for every incomplete or
failed scan and closes it after the next complete one. The dev lane leaves that
off, because its scan build is the only pre-merge proof that a Dockerfile
still builds.

That green matters more than it looks. Railway's Wait for CI skips a deploy
while *any* workflow on the commit is red, so an advisory scan that failed would
silently block the `dev` deploy, and a red nightly run (which attaches to
`main`'s head) would block production redeploys, including the one a variable
change triggers. For the same reason the nightly `issue` job is
`continue-on-error`.

**Build once, scan that image, promote it.** On push to `main`,
`reusable-container-publish.yml` pushes each multi-platform image under
`sha-<commit>` only, scans that pushed digest (the runner's linux/amd64 leg),
and only then copies the index to `latest` with `docker buildx imagetools
create`. The image behind `latest` is byte-for-byte the scanned one; before,
the publish job rebuilt an image separate from the one the check job scanned.
A failed scan leaves an unpromoted `sha-` tag, which nothing pulls.

**Required checks.** Each lane ends in one aggregate job that always reports
(`if: always()`): `dev-required` on the dev lane, `production-required` on the
production lane (both were `required` until 2026-11-26). The rulesets require exactly that check,
not the individual jobs: the `dev` lane skips jobs on purpose, and a required
check that never reports leaves a PR waiting forever. The `dev` gate treats
`skipped` as fine; the production gate demands every job `success`, since
nothing there is path-filtered. The names differ on purpose: a PR opened into
`dev` and then retargeted to `main` fires only `edited`, which neither lane
listens to, so with one shared name the dev lane's green `required` on the
same head commit satisfied `main`'s ruleset without the production lane (and
its enforced scan) ever running. Now `dev`'s ruleset requires `dev-required`
and `main`'s requires `production-required`, each reported by one lane only,
both next to `pr-hygiene / Commit hygiene`; a retargeted PR needs a push or a
close-and-reopen to run the right lane. Both lanes and both rulesets must
stay in step: renaming either job without its ruleset leaves that branch
waiting forever on a check nobody reports. The owner switched the rulesets
before #156 (the rename) merged; the order, and which PRs waited in between, is
in `engineering-standards.md`, "Branch protection". The switch-over is
complete: the first promotion (2.3.1, PR #162, 2026-11-26) moved `main`'s tree
to `production-required`, so hotfix PRs into `main` can merge again.

**Source branch.** `main` takes pull requests from `dev` (the promotion) and
from `hotfix/*` branches (owner decision, 2026-11-26), and only from branches
of this repository. The production lane's `source-branch` job checks the PR's
head repository and head ref (passed through `env:`, never interpolated into
the script) and fails with an `::error::` naming the offending branch; it
feeds `production-required`, so anything else cannot merge. Dependabot
targets `dev` and is rejected here. It is a guard against mistakes, not a
security boundary: like every job on `pull_request` it runs from the PR's own
tree, so a PR that edits `production-environment.yml` can change it (hence
owner review for `.github/`, as for commit hygiene), and it shares the
retarget blind spot above.

**Hotfixes and the post-release sync.** A production fix that cannot wait for
the next promotion goes on a `hotfix/<name>` branch cut from `main`, through a
PR into `main` (the full production lane runs on it), and is then merged back
with a `main` -> `dev` PR (precedent: #139 then #140). After every release,
hotfix or promotion, `main` is at least one merge commit ahead of `dev`, so a
`main` -> `dev` sync PR is a standard release step: open it from a branch
such as `chore/merge-main-into-dev` (the dev lane runs; the sync is usually a
no-op tree). With "up to date before merging" and no bypass, skipping it
leaves the next promotion PR behind `main` with no way to update it from the
PR page.

**Default branch.** `dev` since 2026-11-26 (an owner setting). New PRs
default to `dev`, and scheduled workflows run from `dev`'s copy of their
file, which is why `security-nightly-scan.yml` passes `ref: main` to the scan.
`target_commitish` on the release step matters again for the same reason (see
below).

**Workflow lint.** `lint-workflows` on the dev lane runs
[actionlint](https://github.com/rhysd/actionlint) (the `rhysd/actionlint`
image, SHA-pinned, which bundles shellcheck) over `.github/` whenever a PR
touches it. A broken workflow file otherwise surfaces only when it runs, and
for `production-environment.yml` that is the promotion into `main`. Findings
are fixed, not suppressed; the one inline `# shellcheck disable=` (SC2016 in
the nightly issue script) carries its reason beside it.

**Timeouts.** Every job carries `timeout-minutes`, so a hung step costs that
much and not GitHub's default of 360 minutes: 5 for `changes`, `dev-required`,
`production-required`, `source-branch`, Android `signing`,
`lint-workflows` and the nightly `issue`; 15 for `backend` and `frontend`; 20
for `scan`; 25 for `android`; 30 for `publish` (arm64 under QEMU); 10 for
`release`. Green runs take 2 to 5 minutes end to end, so these are generous.
Reusable-workflow jobs take the key inside the reusable file, not the caller.

**Shared setup.** `.github/actions/setup-backend` (Python from
`.python-version`, pip cache, hashed install), `setup-frontend` (Node from
`.nvmrc`, npm cache, `npm ci`) and `setup-android` (JDK 21, Gradle cache,
pinned SDK packages). They stay in this repo: one project does not justify a
separate actions repo, and an in-repo path cannot drift from the code it builds.

**Repository settings this design relies on** (not files; an administrator
sets them in GitHub; current state in `docs/engineering-standards.md`,
"Branch protection"):
- One ruleset per branch. `dev`: require `dev-required` and `pr-hygiene / Commit
  hygiene`. `main`: require `production-required` and `pr-hygiene / Commit
  hygiene`. Both: pull request required (0 approvals, conversation
  resolution, merge commits only), branches up to date before merging, no
  deletion, no force push, no bypass actors. Without "up to date", a push
  could merge a tree no workflow tested; without blocking direct pushes, a
  push to `dev` deploys with no checks at all (Railway's Wait for CI treats
  "no workflow runs" as a pass).
- The `production` GitHub environment (deployment branches: `main` only, no
  required reviewers by owner decision 2026-11-26) protects `publish`, the
  Android `signing` and `sign` jobs, and the four `ANDROID_*` signing secrets
  stored in it. No workflow uses the `dev` GitHub environment.
- Default branch `dev`.

Rough cost per change: one `dev` PR (about 4-10 minutes depending on what it
touches) plus a share of the promotion (about 10 for the PR, about 15 for the
push). Promotions batch many changes, so the per-change cost is well under half
of the old 60-65.

### Android gating

The Android build exists in exactly one place,
`.github/workflows/reusable-android-checks.yml` (Gradle wrapper validation,
Capacitor sync, then `gradlew assembleDebug testDebugUnitTest`, or
`assembleRelease testDebugUnitTest` when `upload_apk` is true and the release
key is configured). It is capped at `contents: read` and never creates a tag
or a release. Since 2026-11-20 it has three jobs, so the signing key never
shares a runner with npm or Gradle dependency code:

- `signing` (no checkout; only with `upload_apk`, in the GitHub environment
  named by the `environment` input, which `production-environment.yml` sets
  to `production`): its `Prepare release signing` step checks the
  `ANDROID_KEYSTORE_BASE64` / `ANDROID_KEYSTORE_PASSWORD` /
  `ANDROID_KEY_ALIAS` / `ANDROID_KEY_PASSWORD` secrets for emptiness (and
  that the keystore decodes, without writing it) and outputs the variant.
  Since 2026-11-26 they are `production` environment secrets, not repository
  secrets, and the caller passes nothing (no `secrets:` on either side): a
  job reads an environment's secrets only while it runs in that environment,
  and `production` admits `main` only, whereas a repository secret reaches
  any same-repository branch's workflow. On the dev lane (no `upload_apk`, no
  `environment`) the job is skipped rather than run with an empty
  `environment:`, so no dev-lane job names an environment; `android` then
  runs anyway (`!cancelled() && needs.signing.result != 'failure'`) and
  falls back to the debug variant. `upload_apk` without `environment` (or
  the reverse) fails `android`'s input validation. A side effect: every
  `main` push now records `production` deployments for these jobs, the debug
  fallback included.
- `android`: checkout, `gradle/actions/wrapper-validation`, `npm ci`, sync,
  Gradle. It receives no secret and runs in no environment. For `release` it
  builds an **unsigned** `assembleRelease` and uploads it as
  `<artifact>-unsigned` (1 day).
- `sign` (release only, in the same environment; no checkout, no npm, no Gradle): JDK, Android SDK
  build-tools 36.0.0, downloads the unsigned APK, `zipalign`, `apksigner sign`
  with the passwords read from the environment, `apksigner verify`, rejects a
  debug certificate, and uploads `<artifact>` (the name the release job
  downloads) with `version.json`.

All four set → `release`; none set → `debug` (`assembleDebug` with the
checked-in debug keystore and no `-PdevBuild`, i.e. what production shipped
before 2026-11-07, plus a `::warning::` and a step-summary line, built and
uploaded by `android` exactly as before, `sign` skipped); some set → the
`signing` job fails before Gradle. The release path has never run: it waits
for the release key (`DEPLOYMENT.md`, "Android release signing", says what
the first run does and how to check it). The variant drives the Gradle task, the `apk/<variant>/` output
directory, the artifact name suffix and the upload path; the tag,
`version.json`, `versionCode` and the release job are the same either way.
The debug fallback is temporary, to be removed once the key exists and the
first release-signed APK has shipped, leaving production release-signed
only. The release key is deferred, so production is currently on the debug
fallback; adding the secrets switches the next `main` release and forces a
one-time reinstall (`DEPLOYMENT.md`, "Android release signing"). The dev lane
keeps the debug variant with `-PdevBuild=true`. Version values reach Gradle through the
step environment rather than `${{ }}` interpolation into the command line,
so a `package.json` version string cannot inject shell. Two callers:

- `development-environment.yml` — pre-merge gate on PRs into `dev` that touch
  `frontend/` (which includes `frontend/android/`). Nobody builds Android
  locally, so this is the only thing that catches a broken Capacitor sync or
  Gradle build before it lands. The APK is discarded; nothing on `dev`
  reaches a device.
- `production-environment.yml` — on push to `main`, passes `upload_apk: true` and `environment: production`, so the reusable
  also writes `version.json` and uploads the APK as a workflow artifact. A
  separate `release` job in that workflow (the only job in the repository
  holding `contents: write`) downloads the artifact and publishes the release,
and since 2026-10-29 it also waits on `publish`, so an APK never ships for a
commit whose images failed the enforced scan.

#### The APK's build-time configuration (backend URL and sign-in)

`reusable-android-checks.yml` takes three string inputs and sets them on the
`npm run android:sync` step:

| Input | Becomes | Production lane | Dev lane |
|---|---|---|---|
| `api_base_url` | `NEXT_PUBLIC_API_BASE_URL` | `https://videolens-backend-production.up.railway.app` | `https://videolens-backend-dev.up.railway.app` |
| `supabase_url` | `NEXT_PUBLIC_SUPABASE_URL` | `https://lslepkhscayqxmsnckns.supabase.co` | `https://pjekwwiaocywdbwqgtgl.supabase.co` |
| `supabase_publishable_key` | `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | that project's `sb_publishable_...` key | that project's `sb_publishable_...` key |

This is **build-time, not runtime**: `android:sync` runs `build:mobile`, and
Next inlines every `NEXT_PUBLIC_*` value into the static export, so the
values are compiled into the APK and cannot be changed after the fact.
`inject-csp.mjs --export` reads the same environment, so the Supabase origin
lands in the export's meta CSP `connect-src` (`docs/frontend/security-headers.md`).

All three are **literal values in the caller** (`production-environment.yml`,
`development-environment.yml`), not GitHub Actions variables or secrets. They
are public (the publishable key is meant for the bundle), they change only
when the environment itself changes, and a literal keeps the whole lane
readable in one file and reviewable in the PR that changes it. Each Supabase
pair must be the project the same lane's backend trusts (`AUTH_*`), or the
backend reports `auth` as `off`/mismatched and the Account tab stays hidden.
Never a `sb_secret_...` or service_role key: the validation step rejects
any key that does not start with `sb_publishable_`.

The web Dockerfile also takes `NEXT_PUBLIC_SITE_URL` and
`NEXT_PUBLIC_NOINDEX`. The APK deliberately does not: they only feed
canonical links, `robots.txt` and the sitemap, none of which an APK serves.
There are no other `NEXT_PUBLIC_*` values (no Stripe one: Checkout and the
Portal are server-created redirects).

The plain gate (neither `upload_apk` nor `dev_artifact`) may omit all three.
For an APK that reaches a device (`upload_apk` or `dev_artifact`), two steps
fail the build loudly:

- **Validate build inputs** (before checkout): `api_base_url` non-empty,
  `supabase_url` of the form `https://<ref>.supabase.co`, the key
  `sb_publishable_...`.
- **Check sign-in is compiled into the export** (after `android:sync`): the
  Supabase host must appear in `out/_next/static/**/*.js` and its origin in
  `out/index.html` (the CSP meta). This catches a value that was set in the
  inputs but never reached the bundle.

Before 2026-11-26 only `api_base_url` was passed, so every CI-built APK
(including v2.3.0-build543) had sign-in off: no error anywhere, the
`NullAuthSession` was built, and the Account tab never appeared. Local builds
worked only because `.env.local` supplied the values.

The `api_base_url` guard mirrors the frontend-scoped check in
`reusable-container-publish.yml`. It exists because the failure it
prevents is **completely silent**: `infrastructure/apiBase.ts` falls back
to `http://localhost:8000` when the variable is unset, which is correct for
`next dev` and wrong for a phone — on a device `localhost` is the device, so
every request fails with "Can't reach the server", while CI stays green
because the APK builds perfectly. Every APK published before 2026-08-16
shipped this way.

The release step passes `target_commitish: ${{ github.sha }}`, pinning the tag
to the commit the APK was built from rather than to wherever the branch tip has
since moved. It mattered more when releases ran on `dev`, where GitHub would
otherwise create the tag on the default branch (`main`) and the tag would not
describe the artifact at all — observed on `dev-v1.1.0-build28`. Releases
run on `main`, and since 2026-11-26 the default branch is `dev`, so without
it the tag would land on `dev`'s tip again; a concurrent merge into `main` is
enough to separate them too. `workflow_dispatch` runs build and test only; the
release job is gated on `github.event_name == 'push'`.

### Tag scheme and versionCode

Releases are tagged `v<versionName>-build<versionCode>`; `versionName` is read
from `frontend/package.json` and `versionCode` is `git rev-list --count HEAD`.

`versionCode` used to be `github.run_number`. That is scoped to one workflow,
so moving publication from `android-development-build.yml` (at run 30) to
`production-environment.yml` (its own counter, near zero) would have made the
next release claim a **lower** code than the builds already installed — and a
code that goes backwards is not cosmetic. Android refuses to install an APK
below the installed code, and `updateCheck.ts` compares codes to decide a newer
build exists, so every device would have been stranded on build 30 with no way
forward. Commit count is a property of the history rather than of a workflow,
so it survived the move (181 at the time, against 30) and keeps climbing.

Two consequences worth knowing:

- The Android job checks out with `fetch-depth: 0`. At the default depth of 1,
  `git rev-list --count HEAD` returns 1 and every build claims to be version 1.
- `GithubReleaseCatalog._TAG` accepts an optional `dev-` prefix. Builds 1-30
  were published from `dev` as `dev-v<version>-build<code>` and are still the
  newest build on some devices; `latest` is the first *parseable* tag, so
  dropping the old form would have left those devices seeing no updates.

### Release notes

The release body comes from `generate_release_notes: true` — GitHub composes it
from the pull requests merged since the previous tag. This depends on
`target_commitish` being correct: the notes are generated by diffing against the
previous tag's history, so a tag created on the wrong branch would have produced
notes describing the wrong range. The two settings are coupled; do not remove one
without reconsidering the other.

`frontend/public/releases.json` remains a release *index* — name, tag, date, and
URL per entry, capped at 20 — not a changelog. It carries no `body` field, so the
in-app Releases panel links out to the GitHub release for the description rather
than rendering it inline. `softprops/action-gh-release` exposes only `url`, `id`,
`upload_url`, and `assets` as step outputs; the generated body is not among them,
and retrieving it would require a second authenticated API call against the
release `id`. That was judged not worth the coupling — a body field that is
sometimes empty would render blank sections in the panel.

### The release manifest is no longer committed at all

The release job used to write `releases.json` and `version.json` into
`frontend/public/` and commit them back to `dev`. Two successive fixes tried to
stop that commit from breaking things — first `[skip ci]`, then a
`paths-ignore` guard — and both treated a symptom.

The commit is gone. `GET /api/releases` reads GitHub server-side instead, so
nothing writes to git and none of the guards are needed. See
`backend/releases.md` for the endpoint and `railway-environments.md` for why a
bot commit was a deployment problem rather than merely CI noise.

`version.json` is still published as a release asset; only the repo commit was
removed.


## Local workspace

Create `backend/.env` from `backend/.env.example`, then use:

```powershell
.\scripts\workspace.ps1 check
.\scripts\workspace.ps1 up
.\scripts\workspace.ps1 verify
.\scripts\workspace.ps1 test
.\scripts\workspace.ps1 scan
.\scripts\workspace.ps1 down
```

`down` preserves named Redis and MinIO volumes. Compose credentials have
development-only defaults and all published ports bind to `127.0.0.1`.

`test` bind-mounts `backend/tests` into the running container read-only. That is
not a convenience — `backend/.dockerignore` excludes `tests/`, so the suite is
not in the image and `python -m unittest discover -s tests` would find nothing
without the mount. If that exclusion is ever removed, drop the mount too.

The application images run as fixed non-root users with all Linux capabilities
dropped, a read-only root filesystem, `no-new-privileges`, PID/resource limits,
health checks, and writable `tmpfs` only where required. Redis and MinIO use
pinned image digests and live only on the internal data network; only the MinIO
console has a loopback host port.

## Build and supply-chain controls

- Backend dependencies are compiled from `backend/requirements.in` into the
  hashed universal lock at `backend/requirements.txt`. Regenerate it with
  `uv pip compile backend/requirements.in --generate-hashes --python-version 3.13 --universal -o backend/requirements.txt`.
  The `--python-version` value is the resolution *floor*, so it must match the
  `python-version` pin in `reusable-application-checks.yml` and the
  `python:<major.minor>-slim` tag in `backend/Dockerfile`. Move all three
  together or the lock will refuse to install on the runtime that CI uses.
- Dockerfiles use pinned base-image digests and multi-stage builds. Runtime
  images exclude package managers and build tooling where possible.
  `frontend/Dockerfile` also uses a BuildKit cache mount for `npm ci`, with
  Railway's required `id=s/<real service id>-<target path>` format (see
  *Known issues* — Railway rejects plain `id=` and even `s/`-prefixed
  labels that aren't a real registered service ID). `backend/Dockerfile`
  has none: it is built by two different Railway services
  (`videolens-backend`, `videolens-worker`) under two different real
  service IDs, and Railway validates the mount's embedded ID against
  whichever service is actually building, so no single static ID in a
  shared Dockerfile can satisfy both — see *Known issues*.
- The security scan (`reusable-security-scan.yml`) runs Dockerfile validation,
  cached native builds, and Grype for fixable high or critical vulnerabilities;
  it fails on them when `enforce` is true (production) and reports them when
  false (`dev`, nightly).
- **The final stage is never restored from cache.** Both the check build and
  the publication build pass `no-cache-filters` with the image's last stage
  (`runtime` for backend, `runner` for frontend). That stage holds the
  OS-package upgrade (`apt-get upgrade` / `apk add --upgrade 'openssl>=...'`),
  whose cache key is only the base digest plus the command text; restored from
  the GHA cache it would never pick up a Debian/Alpine security release, so
  the scan would gate on a stale layer. Earlier stages (`wheels`, `deps`,
  `builder`) stay cached; only the final stage rebuilds. The value is the
  same expression in both workflows, so the image that ships is built the
  same way as the image that was scanned. Renaming either Dockerfile's final
  stage means updating both workflows: a filter naming a stage that does not
  exist is silently a no-op, which would bring the stale-layer problem back.
- Publications build `linux/amd64` and `linux/arm64`, attach maximum provenance
  and an SBOM, and publish a commit-addressable tag.
- **Images are deliberately not signed.** Keyless Cosign signing was removed: it
  writes a permanent, undeletable entry to Rekor, the public Sigstore
  transparency log, recording the repository identity, workflow ref, and image
  digest. An irreversible public emission does not fit this project's posture
  while it is still private. Keyless signing cannot be kept without that log —
  the short-lived Fulcio certificate is only verifiable through Rekor, so
  `--tlog-upload=false` would produce a signature nobody can verify. If signing
  is wanted later, it needs a self-managed key pair, not the keyless flow.
  Removing it also let `id-token: write` drop from all three publication-path
  workflows; Cosign was the only OIDC consumer (GHCR login uses
  `secrets.GITHUB_TOKEN`).
- `provenance: mode=max` and `sbom: true` are kept. They are BuildKit
  `--attest` shorthands: the resulting in-toto attestation manifests are pushed
  into the image index in GHCR alongside the image, and are not Sigstore-signed
  and not logged anywhere public. One caveat that follows from `mode=max`: it
  records build arguments and full build-step metadata into that attestation, so
  never pass a secret via `build-args` — use the `secrets` input instead. Today
  the only build arg is `NEXT_PUBLIC_API_BASE_URL`, which is compiled into
  client-side JS and therefore public by construction. The publish passes the
  production URL; the security scan passes the placeholder
  `https://scan-placeholder.invalid` (reserved TLD, never resolves) because
  `frontend/next.config.mjs` refuses a production build with a blank URL
  unless `CI=true`, and a Docker build does not inherit the runner's `CI`.
  The scanned image is discarded, so the placeholder never ships; see
  `railway-environments.md`, "Blank `NEXT_PUBLIC_API_BASE_URL` fails the build".
- Third-party GitHub Actions are pinned to commit SHAs. Dependabot monitors
  Docker, Actions, npm, and Python dependency sources. Every entry sets
  `target-branch: dev`, so bumps go through the dev lane like any other change
  instead of landing on `main` directly, and Actions, npm minor/patch and pip
  minor/patch are each grouped into one weekly PR. npm and pip majors stay
  separate PRs; Tailwind majors are ignored (staying on v3 deliberately).
- Dependabot's Docker ecosystem bumps base-image digests only; it never looks
  inside a `RUN` layer. Package constraints written there (`apk add`, `pip
  install`) must therefore be `>=` security floors, not exact pins — an exact
  pin breaks the build the moment the distro repository advances past it, and
  nothing will ever open a PR to fix it. Quote the constraint
  (`'openssl>=3.5.7-r0'`), or the shell reads `>` as redirection and drops it
  silently.

### The vulnerability gate and its exception list

The gate lives in `reusable-security-scan.yml` and, for the pushed production
image, in `reusable-container-publish.yml`: `severity-cutoff: high`,
`only-fixed: true`, `fail-build: true`. Advisory mode does not loosen these; it
only sets `continue-on-error` on the scan step. Exceptions
live in the repo-root **`.grype.yaml`**, never in those three settings.

**There are currently no exceptions**: `.grype.yaml` holds `ignore: []`.
The file is kept, empty, on purpose (see below).

**`.grype.yaml` is at the repo root because that is `$GITHUB_WORKSPACE`** —
where `actions/checkout` puts the tree, and therefore Grype's working
directory (the action runs Grype through `exec.exec` with no `cwd` override).
It is nonetheless passed **explicitly** via the action's `config:` input rather
than left to auto-detection. That is deliberate and worth keeping: Grype's
config loader (`anchore/fangs`) hard-errors — `file does not exist` — on a
missing file given via `-c`, but `continue`s silently past a file it merely
failed to auto-detect. Explicit wiring turns a renamed or deleted config into a
red job instead of a quietly widened gate that looks identical to a working
one. Setting `config:` disables auto-detection, which is fine — this is the
only Grype config in the repo. It also means **do not delete the file when the
list is empty**: the scan step would fail on the missing path.

**How to add an exception, if one is ever needed.** Only when there is no
shippable fix (e.g. the fix version is assigned but unreleased), never to make
a fixable finding go away. Scope it with `vulnerability` + `package.name` +
`package.type` (Grype ANDs every criterion, so that suppresses exactly one
CVE on one package of one type and cannot mask anything else) and leave
`include-aliases` at its default `false`. Record in the entry's comment the
date, the approver, why no fix can ship, measured risk (severity / EPSS /
Grype risk), and an explicit removal condition. **Do not weaken the gate
instead**: dropping `severity-cutoff` to `critical` silences one finding by
also silencing every future High across both images, permanently and
invisibly; flipping `only-fixed` off widens rather than narrows the gate.

**History: `CVE-2026-15308` (added 2026-08-16, removed 2026-10-02).** High,
`python` type `binary`, backend only (an `html.parser` CPU DoS). It was
ignored because Grype named 3.15.0 as the fix and `python:3.15-slim` did not
exist (Docker Hub 404 on 2026-08-16). It was removed once it stopped matching:
the base image moved to CPython 3.13.16 (PR #65), and the Grype DB (schema
v6.1.9, built 2026-10-02) carries the NVD range `>= 3.13.0, < 3.13.15` for
the 3.13 line, so 3.13.15 is the fix and 3.13.16 is outside the range. The
`containers / backend` job of run 37018815407 cataloged `python 3.13.16
binary` and never mentioned the CVE. Removed as dead config: a rule that
matches nothing still reads as a live exception (see *Known issues* for the
missing staleness check).

**Frontend findings are fixed, not ignored.** `frontend/package.json` pins
`sharp` through an exact `overrides` entry (it is a transitive of `next`), so
a `next` bump alone never moves it: when Grype flags `sharp`, the override
value itself has to change. On 2026-10-02 the frontend image failed the gate on
`next` 16.3.0 (GHSA-p293-qw3h-jr36, GHSA-2xp9-vwfh-vxw4, GHSA-vcvr-r3jv-pc5j,
all Critical; the last fixed only in 16.3.6) and `sharp` 0.35.3
(GHSA-rgj7-g3m4-5g8c, High). Fixed by moving `next`/`eslint-config-next` to
`^16.3.8` and the `sharp` override to `0.35.4`; no `.grype.yaml` entry was
involved or added.

On 2026-10-28 it happened again, on both images, all from advisories
published after `dev`'s last green run on 2026-10-02: `next` 16.3.8
(GHSA-2464-fhr4-w9xw, GHSA-673q-mjm6-r5xr Critical, GHSA-p3m5-59mp-jv5r High,
fixed in 16.4.1), `sharp` 0.35.4 (GHSA-wq5f-xc86-pv6w, High), Alpine `zlib`
1.3.2-r0 (CVE-2026-85091, High) and, on the backend, `certifi` 2026.7.22
(GHSA-6q48-6c7w-9gw2, Critical). Fixed by `next`/`eslint-config-next`
`^16.4.1` (resolved 16.4.3), the `sharp` override at `0.35.5`, a
`'zlib>=1.3.2-r1'` floor beside the openssl one in the frontend `runner`
stage, and `uv pip compile ... --upgrade-package certifi` (2026.10.23). Again
no `.grype.yaml` entry. Regenerate `frontend/package-lock.json` with npm 11
(the npm in `node:24`): npm 10 strips the `libc` fields from the `@img/sharp-*`
entries, which is what lets `npm ci` on Alpine skip the glibc builds.

On 2026-10-29 the frontend image failed again, this time on the Node binary in
the base image: `node` 24.20.0 (CVE-2026-111497, Critical and on CISA's KEV
list, plus CVE-2026-105482/105483/106069 High; fixed in 24.22.1). Fixed by
moving `NODE_IMAGE` to the current `node:24-alpine` digest
(`sha256:8a32c8cf...`, Node 24.22.2, built 2026-10-28; linux/amd64 and arm64
present). Docker Hub's anonymous quota was exhausted from the agent's egress
IP, so the digest was read from `mirror.gcr.io`, which serves official images
with identical digests; the image config's `NODE_VERSION` confirmed 24.22.2.

On 2026-12-03 the dev → main promotion (PR #173) failed `security / frontend`
on Alpine `busybox`, `busybox-binsh` and `ssl_client` 1.37.0-r31
(CVE-2026-140044, High, fixed in 1.37.0-r32; the advisory reached the Grype
DB built 2026-12-03). The three are split packages of the one `busybox`
source, so all three must move together. Fixed with
`'busybox>=1.37.0-r32' 'busybox-binsh>=1.37.0-r32' 'ssl_client>=1.37.0-r32'`
floors beside the openssl and zlib ones in the `runner` stage; the Alpine
3.24 `main` APKINDEX for both x86_64 and aarch64 served exactly r32 that day.
A base-digest bump was not used because no newer `node:24-alpine` digest
could be confirmed to carry r32. No `.grype.yaml` entry. The backend
(`python:3.13-slim`, Debian) has no busybox and was not affected.

On 2026-12-18 the nightly scan of `main` started failing the frontend image on
the Node binary in the base image (issue #196): `node` 24.22.3,
CVE-2026-143941, CVE-2026-143942, CVE-2026-143943 and CVE-2026-143948, all
High, fixed in 24.24.0. Fixed on 2026-12-26 by moving the `node:24-alpine`
digest to `sha256:deb5d667...` (built 2026-12-16; the image config's
`NODE_VERSION` reads 24.24.0 on linux/amd64 and arm64). No `.grype.yaml` entry.

### Runtime versions

**Policy: pin the newest LTS major, never `latest`.** Current: **Node 24**,
**Python 3.13**. Upgrades are manual and deliberate — nothing auto-bumps a
major, and nothing should.

Each runtime is declared in exactly **two** places, not eight:

| Runtime | Declaration | Holds |
|---|---|---|
| Node | `/.nvmrc` | the major (`24`) |
| Node | `frontend/Dockerfile` `FROM node:... AS base` | `node:24-alpine` + digest |
| Python | `/.python-version` | the major (`3.13`) |
| Python | `backend/Dockerfile` `FROM python:... AS base` | `python:3.13-slim` + digest |

Everything else reads from those. The workflows carry no version literal at
all: the composite actions `.github/actions/setup-backend` (`python-version-file:
.python-version`) and `.github/actions/setup-frontend` (`node-version-file:
.nvmrc`) read them, and every job that needs a runtime goes through those two.
Both inputs were verified present on the exact pinned action SHAs
(`actions/setup-node@49933ea5`; `actions/setup-python@5fda3b95` v7.0.0,
re-checked against that tag's `action.yml` on 2026-10-29) — if you ever
bump those pins, re-check, and never bump an action version just to get an
input. Inside the Dockerfiles the base image appears once, as a literal
digest-pinned `FROM image:tag@sha256:... AS base` stage that every other stage
inherits (`FROM base AS deps|builder|runner`, `FROM base AS wheels|runtime`),
so a digest bump is still a one-line edit, and because the literal sits on the
`FROM` line Dependabot's docker ecosystem sees it (see "Dependabot coverage"
below). From 2026-08-15 to 2026-11-06 the same thing was done with a global
`ARG` (`FROM ${PYTHON_IMAGE}`), which Dependabot does not resolve; the
restructure is what made the bumps automatic again.

Bonus: `.nvmrc` and `.python-version` are the same files `nvm` and `pyenv`
read, so a developer's local runtime and CI can no longer silently disagree.

#### Why the digest cannot live in `.nvmrc`

Two independent reasons, both of which have to be solved to collapse this to
one place — and neither can be:

1. A digest is a **content hash**. It cannot be derived from a version string,
   so `.nvmrc` (which must stay `nvm`-readable) cannot carry it.
2. The Docker **build context is the service subdirectory** (`./frontend`,
   `./backend`) in Compose, `reusable-security-scan.yml`, and
   `reusable-container-publish.yml` alike. A repo-root file is not in the
   build context at all, so the Dockerfile could not read it even if the
   format allowed.

#### The drift check

Because the major is necessarily written twice, CI enforces that the two
agree. Two shell steps in `reusable-application-checks.yml` (backend job and
frontend job) `sed` the major out of the `FROM python:` / `FROM node:` line of
the `base` stage and compare it against the version file, failing the build on mismatch. A few lines in an existing job,
deliberately not a new workflow.

The Python check covers a **third** copy of the minor version:
`backend/Dockerfile` deletes `ensurepip` by a hardcoded interpreter path
(`rm -rf /usr/local/lib/python3.13/ensurepip`). Left stale that `rm -rf`
silently succeeds while removing nothing, quietly undoing the attack-surface
reduction it exists for — it is the one failure here that would never surface
on its own.

#### Other couplings when bumping a major

- `frontend/Dockerfile`'s `'openssl>=3.5.7-r0'`, `'zlib>=1.3.2-r1'` and
  `busybox`/`busybox-binsh`/`ssl_client` `>=1.37.0-r32` floors depend on the Alpine
  release the Node image sits on, and that changes across Node majors:
  `node:20-alpine` was Alpine 3.23, `node:22-alpine` and `node:24-alpine` are
  both Alpine 3.24. Before bumping, confirm the target's `main/x86_64`
  APKINDEX still serves a version at or above the floor, or `apk add` fails
  and the build dies. Alpine 3.24 serves exactly `3.5.7-r0` — the floor is met
  on the nose, not exceeded, so raising it requires checking Alpine first.
- Node 24 is above a hard floor, not just a preference: `@capacitor/cli` v8
  refuses to run below 22 (`[fatal] The Capacitor CLI requires NodeJS
  >=22.0.0`). Android and the frontend image must move together.
- `backend/requirements.txt`'s `--python-version` is the resolution *floor*
  and must match `.python-version`; see the lock bullet above.
- `frontend/package.json` has no `engines` field, but `@types/node` should
  track the same major as `.nvmrc`.

Resolve digests from the registry, never from documentation or memory. A
useful check on the method: resolve the tag you are replacing at the same
time and confirm it returns the digest already pinned in the file.

#### Dependabot auto-merge and the overseer

Dependabot PRs into `dev` merge themselves when they are green. Two pieces do
this, chosen by the owner on 2026-11-07.

**`dependabot-auto-merge.yml`** runs when Dependabot opens (or rebases) a PR.
It reads the update type with `dependabot/fetch-metadata` and, for anything
that is not a semver-major, turns on GitHub auto-merge (`gh pr merge --auto
--merge`). GitHub then merges the moment branch protection is satisfied: the
`dev-required` check green and the branch up to date. A red PR stays open. Majors
are skipped; `update-type` is the highest change in the PR, so one major in a
group keeps the group out. Digest bumps carry no semver change and go through.
It needs the repository setting "Allow auto-merge" turned on.

**The overseer** is a daily scheduled task (11:23 UTC, "Dependabot PR overseer
(videolens dev)") that wakes the Claude Code session where the owner asked for
this. It has to be that session: a separate session treats a scheduled prompt
or another session's message as information, not as the owner's
authorization, and will only report. It covers what auto-merge cannot:

- **updates behind branches** (merge from `dev`, never a rebase), one PR at a
  time, because every merge puts the rest behind and GitHub auto-merge never
  updates a branch itself. Its update uses the owner's GitHub access, so CI
  re-runs and auto-merge completes; it checks back 20 minutes later;
- **reviews majors** against their release notes and merges them only when no
  breaking change touches this code in a way CI would miss;
- **holds** anything red, conflicted or doubtful, reads the failing log, and
  says why in its report. It never pushes to Dependabot's branch, comments,
  closes PRs, or touches `main`.

The auto-merge job holds `contents: write`, the second job in the repository
to do so after the release job. That was a deliberate exception by the owner;
it is scoped to Dependabot's own PRs, checks nothing out and runs no PR code.
To pause everything, disable the scheduled task and turn off "Allow
auto-merge"; to hold one PR, disable auto-merge on it and add a `hold` label.

#### Dependabot coverage

Dependabot's Dockerfile parser matches literal `FROM image:tag@sha256:...`
references and nothing else: it does not resolve an `ARG` default. The
`/backend` and `/frontend` docker entries in `.github/dependabot.yml` therefore
only work while the digest sits on the `FROM` line, which is why the base is
declared as `FROM ... AS base` and inherited rather than put behind an `ARG`.
Digest bumps within the pinned tag are automatic again; majors stay manual.

This was learned the hard way. From 2026-08-15 the base lived behind
`FROM ${PYTHON_IMAGE}` / `FROM ${NODE_IMAGE}`, the doc at the time hedged
that Dependabot "may or may not" resolve it, and in practice it never opened a
single base-image PR. The `python:3.13-slim` digest stayed on CPython 3.13.16
after 3.13.18 shipped with a fix for CVE-2026-115557 (Critical), and the gap
only showed up when the old `main` workflow's scan went red on Dependabot's
own pip PRs (run 41323927142). The 2026-11-06 hardening PR moved the digest to
3.13.18, bumped `pyasn1` 0.6.4 -> 0.6.5 (four Highs) and `pyjwt` 2.14.0 ->
2.15.1 with it, and restructured both Dockerfiles so the next such digest
arrives as a weekly PR instead.

The `/` docker-compose entry still covers `docker-compose.yml` (`redis`,
`minio/minio`, `minio/mc`); `github-actions`, `npm` and `pip` are untouched.

Since 2026-11-20 every entry has `cooldown: default-days: 7`: Dependabot
proposes a version or digest only once it has been out for a week, so a
freshly hijacked release is not auto-merged into `dev` (which deploys itself)
within days. Cooldown applies to version updates only; GitHub's docs say
security updates are not delayed by it.

**No `gradle` entry yet (open).** `frontend/android` (AGP, androidx,
google-services, the versions in `variables.gradle`) is not covered.
It was left out deliberately: `settings.gradle` includes the Capacitor
projects from `../node_modules/@capacitor/...`, which do not exist in
Dependabot's checkout, and whether Dependabot's Gradle parser tolerates that
is unverified. A failing Dependabot job is a red workflow that skips Railway
deploys (the docker-compose history above). To add it, append
`{package-ecosystem: gradle, directory: /frontend/android, target-branch: dev,
schedule: {interval: weekly}, cooldown: {default-days: 7}}` on a branch, watch
the first Dependabot run in the Insights > Dependency graph > Dependabot tab,
and remove it again if it errors. `gradle-wrapper.properties` also carries no
`distributionSha256Sum`; the wrapper jar itself is validated in CI.

## Dev and production hosting

Railway project `videolens` already has a populated `dev` environment. Its API,
worker, frontend, Redis, and object storage remain source-wired to the `dev`
branch; Railway performs the actual dev deployment. The GitHub dev workflow is
the independent validation and artifact-publication lane and compiles the
frontend against `https://videolens-backend-dev.up.railway.app`.

Railway `production` currently has no service instances. The production GitHub
workflow therefore publishes release-ready images but does **not** pretend to
deploy them. Provision and configure production API, worker, frontend, Redis,
and object storage first; then add an explicit deployment job as separate work.

### Railway service configuration gotchas (dashboard-only, not in git)

Two settings live only in the Railway dashboard — nothing in this repo
enforces or documents them by default, so they're easy to get wrong when a
service is (re)created and easy to forget when debugging a deploy failure
that has nothing to do with application code. Both were discovered the hard
way debugging the `dev` rollout after PR #12: three build-stage failures
(the cache-mount saga above), then two more failures *after* the build
started succeeding, from these two settings.

- **Config-as-Code file path.** Railway auto-detects a file literally named
  `railway.json` in a service's root directory. It does **not** discover
  `backend/railway.worker.json` automatically just because the repo has it —
  that filename has to be explicitly set per-service under *Settings →
  Config-as-code → Railway Config File*. Without it, `videolens-worker`
  silently fell back to reading `backend/railway.json` — the **backend's**
  config — which set `healthcheckPath: /api/health`. The worker runs
  `python -m arq app.worker.WorkerSettings` with no HTTP server at all, so
  that healthcheck could never succeed, and the deploy always failed with
  `1/1 replicas never became healthy!` even though the worker process itself
  started and connected to Redis cleanly every time (visible in `deploy`
  logs, invisible in the failure status). Fix: set the worker's Config File
  path to `/backend/railway.worker.json` in its Railway settings.
- **The `PORT` variable, not the domain's target port, drives healthchecks.**
  Per [Railway's healthcheck docs](https://docs.railway.com/deployments/healthchecks#configure-the-healthcheck-port):
  "Railway will inject a `PORT` environment variable that your application
  should listen on. This variable's value is **also used when performing
  health checks**... Not listening on the `PORT` variable or omitting it
  when using target ports can result in your health check returning a
  `service unavailable` error." `backend/Dockerfile` hardcoded
  `--port 8000` and never read `$PORT`, and no `PORT` variable was set on
  `videolens-backend` — so Railway's healthcheck probed a port nothing was
  listening on. The app itself logged a clean `Application startup
  complete` on every failed attempt, which is what made this hard to
  diagnose from logs alone: **`NETWORK_RX_GB` metrics stuck at exactly 0
  across every sample** was the actual proof the healthcheck requests never
  reached the container at all, as opposed to reaching it and being
  rejected. Two things were needed together: an explicit `PORT=8000`
  variable on the service (immediate fix), and `backend/Dockerfile`'s `CMD`
  changed to `["sh", "-c", "exec uvicorn app.main:app --host 0.0.0.0 --port
  ${PORT:-8000}"]` so the app honors `$PORT` itself and doesn't depend on
  the dashboard variable staying in sync (the `${PORT:-8000}` fallback keeps
  local/Compose runs, which don't set `PORT`, working unchanged). This
  mirrors what `frontend/Dockerfile` already did — `ENV PORT=3000`, read by
  Next.js's `server.js` — which is why the frontend's healthcheck never had
  this problem and worked on the very first successful build.
  - **Setting the target port on the public domain (Networking → Edit Port)
    does not fix this.** That setting is a red herring for healthcheck
    purposes specifically — it changes where the public domain routes
    *after* a deploy is already live, not what the deploy-time healthcheck
    probes. A misconfigured target port (this project's was `8080` against
    an actual `8000` listener) is a real bug worth fixing on its own, but
    fixing it alone left the healthcheck failing identically, because the
    healthcheck was never reading that setting in the first place.
- **A dashboard variable silently overrides the Dockerfile's `ENV`.** The dev
  backend and worker carried `TEMP_DIR` set to a Windows path
  (`C:/Users/.../AppData/Local/Temp/videolens`), which beat the
  `TEMP_DIR=/tmp/videolens` in `backend/Dockerfile`. Every declaration of it
  in the repo was correct, so nothing in code review, CI or tests could see
  it. It did not fail at boot either — `C:` is a legal directory name on
  Linux, so the startup `os.makedirs` succeeded and downloads landed in a
  junk relative directory; FFmpeg was the first thing strict enough to reject
  it, failing runs with `Protocol not found` at the normalize step. Fixed by
  deleting the variable from both services (the image already creates and
  chowns `/tmp/videolens` for the non-root user it runs as, so no override is
  wanted) and by a startup guard in `validate_temp_dir` that now refuses a
  non-absolute or unwritable path — see `docs/backend/media-validation.md`.

**The pattern across all three of these:** configuration that exists only in
the Railway dashboard, overrides what the repo declares, and is therefore
invisible to git, CI and code review. Each one surfaced as a symptom several
steps removed from its cause. When a deployed service misbehaves in a way the
repo cannot explain, check its dashboard variables and Config-as-Code path
before re-reading the code.

`PRODUCTION_API_BASE_URL` is required by the **frontend** publication leg only,
because only the frontend image compiles a backend URL in. If the GitHub
`production` environment does not define it, the frontend leg fails loudly at
its validation step while the backend leg still publishes — the matrix sets
`fail-fast: false`, and the requirement is scoped by `matrix.service`. A missing
production API base URL cannot block an image that has no use for it.

The GitHub `production` environment restricts deployment branches to `main`
and, by owner decision (2026-11-26), requires no reviewers: the gate is the
`main` ruleset and its `production-required` check. It holds
`PRODUCTION_API_BASE_URL` and, once created, the four `ANDROID_*` signing
secrets. The `dev` GitHub environment is used by no workflow. The rulesets
require the aggregate checks (`dev-required` on `dev`, `production-required` on
`main`) plus `pr-hygiene / Commit hygiene`, never the individual jobs.

## Files touched

- `backend/Dockerfile`, `frontend/Dockerfile`, and both `.dockerignore` files
- `/.nvmrc` and `/.python-version` (the runtime-major sources of truth)
- `.github/workflows/reusable-application-checks.yml` and
  `.github/workflows/reusable-android-checks.yml` (version-file inputs and the
  two drift-check steps)
- `/.grype.yaml` (the vulnerability-gate exception list)
- `docker-compose.yml` and `scripts/workspace.ps1`
- `backend/requirements.in` and `backend/requirements.txt`
- `backend/railway.json` and `frontend/railway.json`
- `frontend/package.json` / `frontend/package-lock.json` (`version`) and
  `videolens-backend`'s Railway dashboard settings (`PORT` variable,
  Config-as-Code path is `videolens-worker`'s, not committed to this repo)
- `.github/workflows/*.yml` and `.github/dependabot.yml`

## Known issues

- The Node 24 / Python 3.13 bump and the version-file centralization are in the
  tree but **unproven**. No image has been rebuilt, no Grype scan re-run, and
  `cap sync android` has not run against Node 24 — Docker and Gradle were
  unavailable to the agent that made the change. In particular the `FROM
  ${NODE_IMAGE}` / `FROM ${PYTHON_IMAGE}` indirection has never been through a
  real `docker build` or through `build-push-action`'s `call: check`. The
  backend side was exercised locally on CPython 3.13.13 (hashed install,
  `compileall`, 48 unit tests, import check — all pass), but on Windows rather
  than the Linux CI target. Treat PR #12 going green as the first real proof.
- Both architectures are configured in the publication workflow. Native amd64
  builds are verified locally; the optional local emulated arm64 verification
  was interrupted, so the first successful publication workflow remains the
  arm64 proof.
- GitHub environment protection and the branch rulesets are repository
  settings, not files, and must be configured by a repository administrator.
  The workflows and the rulesets must agree on the check names
  (`dev-required`, `production-required`, `pr-hygiene / Commit hygiene`); nothing
  in CI detects a mismatch, which shows only as a PR waiting forever.
- The Android `signing` / `sign` jobs read the signing secrets from the
  `production` environment without any `secrets:` declaration or
  passthrough. GitHub documents that a reusable workflow job with
  `environment:` uses that environment's secrets, and actionlint accepts it,
  but the path has not run with real secrets here; it is checked on the
  first release-signed build (`DEPLOYMENT.md`, "Android release signing").
- **Nothing detects a stale `.grype.yaml` rule.** Grype ignore rules are
  unconditional; once an upstream fix ships and the base image moves, a rule
  stops matching anything and becomes dead config that still reads as a live
  exception. Nothing fails, so nobody looks. That is exactly what happened to
  the `CVE-2026-15308` rule, which was dead from PR #65 (CPython 3.13.16)
  until it was removed by hand on 2026-10-02. A staleness check is possible:
  Grype's JSON output carries an `ignoredMatches` array, so a step could
  assert that every rule in `.grype.yaml` actually applied to something and
  fail when one does not. (`only-fixed` is itself implemented as ignore
  rules, so the log's "ignored N vulnerability matches" count is not evidence
  that a user-written rule matched.) Not built; see the cost note in
  `mem/20260816-grype-cve-exception.md`. Moot while the list is empty;
  revisit if an exception is ever added.
- **Resolved 2026-10-02: the cached `apt-get upgrade` layer hid OS security
  fixes.** `reusable-container-checks.yml` (now `reusable-security-scan.yml`) built with `cache-from: type=gha`,
  and that `RUN` layer's cache key is the base digest plus the command text.
  Neither changes when Debian publishes a fix, so the layer was restored
  `CACHED` and `apt-get upgrade` never ran again. Observed on PR #64 (run
  37012942486): `#12 [runtime 2/8] RUN apt-get update && apt-get upgrade ...
  CACHED`, then Grype failed on `openssl` / `libssl3t64` /
  `openssl-provider-legacy` `3.5.7-1~deb13u2` and `libpcre2-8-0`
  `10.46-1~deb13u2` while `deb13u3` of both was already in `trixie-security`.
  It was first cleared by bumping the `PYTHON_IMAGE` digest (which
  invalidates the layer), but that only lasts until the next Debian security
  release. **Fix:** both the check build and the publication build now pass
  `no-cache-filters` naming the final stage (`runtime` / `runner`), so that
  stage always rebuilds while `wheels` / `deps` / `builder` stay cached (see
  *Build and supply-chain controls*). The frontend's `runner` stage had the
  same latent issue for its `apk add --upgrade 'openssl>=...'` and gets the
  same treatment. The publication build had the identical cache config, so
  without the fix there the shipped image could have been older than the
  scanned one. Cost: every build reruns `apt-get install ffmpeg` and the
  offline wheel install (backend), under QEMU for the arm64 leg of a
  publication, which is the slowest part. **Only CI can prove it**: the next
  `containers / backend` log should show `[runtime 2/8] RUN apt-get update`
  executing rather than `CACHED`.
- Railway's source integration can begin a dev deploy independently of the
  GitHub validation lane. This was observed on PR #12 (2026-08), when merging
  to `dev` triggered an immediate Railway build of `backend/Dockerfile` and
  `frontend/Dockerfile` before any GitHub workflow had run against them, and
  that build failed (see below). Since the 2026-10-29 redesign a push to
  `dev` runs no workflow at all, so Wait for CI would have nothing to wait
  on there; the gate for `dev` is branch protection on the PR. Per
  `docs/railway-environments.md` ("Deploy triggers"), Wait for CI was off for
  `dev` and on for production when last read (2026-11-06). It is set in the
  Railway dashboard, which this repository cannot show, so re-check it there
  rather than trusting either doc.
- **Railway cache mount IDs must embed the real Railway service ID of the
  service actually building, and that ID cannot be templated** — this took
  four `dev` deploy failures in a row after PR #12 to fully characterize:
  1. No `id=` at all → `dockerfile invalid: ... is missing an id argument`.
  2. A bare descriptive `id=pip-cache` → `missing the cacheKey prefix from
     its id`.
  3. A descriptive `id=s/videolens-backend-pip` (matching the `s/` prefix
     shown in [Railway's Dockerfile
     docs](https://docs.railway.com/builds/dockerfiles#cache-mounts) but not
     a real service ID) → the identical `missing the cacheKey prefix from
     its id` error. Railway is not just checking for an `s/` prefix; it
     needs an actual registered Railway service ID after it.
  4. The literal ID of `videolens-backend`
     (`ffbdad16-bd3a-4561-90b3-0ad5c6a3e901`) in **both** the pip and apt
     mounts in `backend/Dockerfile` → `videolens-backend` and
     `videolens-frontend` (own ID, `c8f38ea2-9c6a-40fc-ba16-a249b3108561`)
     both built successfully, but `videolens-worker` — which builds the
     *same* `backend/Dockerfile` under its own real ID
     (`4d66df43-d4a1-41cb-9b36-0a6ef35b0720`) — failed with the same
     `missing the cacheKey prefix` error on a mount ID containing
     `videolens-backend`'s ID instead of its own. So the check validates
     the embedded ID against whichever service is *currently building*, not
     just "any real ID in this project". `RAILWAY_SERVICE_ID` can't fix
     this either — [Railway's own docs](https://docs.railway.com/builds/dockerfiles#cache-mounts)
     state environment variables are invalid syntax in a cache mount ID, so
     there is no way to parameterize a single static Dockerfile per
     building service.

  **Resolution:** `backend/Dockerfile` has no cache mounts at all — pip
  and apt installs are plain `RUN` with no `--mount=type=cache`, and the
  now-pointless `rm -f /etc/apt/apt.conf.d/docker-clean` (only needed to
  make an apt cache mount persist) was removed with them. This is the only
  structurally correct option for a Dockerfile built by two services with
  two different real IDs — there's no fix that preserves caching for both.
  `frontend/Dockerfile`, built by exactly one service, keeps its npm cache
  mount with `videolens-frontend`'s literal ID.

  This does couple `frontend/Dockerfile` to this specific Railway project's
  internal service ID — a real trade-off, not a style choice. If the
  project is recreated, forked, or the frontend service is deleted and
  re-added (new ID), that value goes stale; nothing currently detects it,
  since GitHub's container checks build with standard BuildKit and never
  see Railway's Metal-specific `s/` validation at all. If that happens,
  expect the same `missing the cacheKey prefix` error and re-resolve the ID
  from Railway rather than guessing.

## Changelog

- 2026-08-15 · main session · documented the hardened local stack and separate PR, dev, Android-dev, and production workflow lanes
- 2026-08-15 · main session · standardized workflow filenames to descriptive kebab-case without underscore sorting prefixes
- 2026-08-15 · ci-fixes agent · restored Android as a pre-merge/main gate via `reusable-android-checks.yml`, pinned the dev release tag to the built commit with `target_commitish`, scoped the production API-base-URL requirement to the frontend publish leg, and recorded the `workspace.ps1 test` bind-mount coupling plus the in-`RUN`-layer pinning rule Dependabot cannot reach
- 2026-08-15 · ci-fixes agent · removed keyless Cosign signing and its Rekor public-transparency-log emission, dropped the now-unused `id-token: write` from all three publication-path workflows, kept in-registry provenance/SBOM attestations with a `build-args` caveat, and enabled generated GitHub release notes (`releases.json` stays an index — the action exposes no body output)
- 2026-08-15 · runtime-bump agent · moved the runtimes to Node 24 (newest LTS) / Python 3.13 with registry-resolved digests and recompiled the hashed lock at `--python-version 3.13`; centralized each major to one place (`/.nvmrc`, `/.python-version` consumed via `node-version-file`/`python-version-file`; a single global `ARG` per Dockerfile feeding every `FROM`), added CI drift checks covering the `ARG` and the `ensurepip` path, and documented the LTS-not-`latest` policy, why the digest cannot live in the version file, and the Dependabot coverage traded away
- 2026-08-15 · git-commit agent · landed the runtime bump and the version-file centralization as two commits on `chore/ci-container-pipeline`; the Dockerfile digest and its `ARG` could not be split across the two, so both rode in the first
- 2026-08-16 · grype-exception agent · added the repo-root `.grype.yaml` with a single package-and-type-scoped ignore for `CVE-2026-15308` (fix 3.15.0 unreleased, `python:3.15-slim` 404) and wired it via the scan action's `config:` input so a missing config fails loudly; documented why the gate was not weakened, the removal condition, and the missing staleness check
- 2026-08-16 · git-commit agent · landed the Grype exception on `chore/ci-container-pipeline` as its own commit, separate from an unrelated `CLAUDE.md` correction; PR #12 into `dev` is the first real scan of the rule
- 2026-08-16 · main session · fixed Railway `dev` build failures (backend, worker, frontend) caused by anonymous BuildKit cache mounts that Railway's Metal builder rejects; added explicit `id=` to each `--mount=type=cache` in `backend/Dockerfile` and `frontend/Dockerfile`; documented the gap under Known issues since GitHub's container checks use standard BuildKit and would not have caught it — merged as PR #13, landed on `dev`
- 2026-08-16 · main session · plain `id=` was not enough: Railway rejected it as missing "the cacheKey prefix from its id" on the very next `dev` deploy. Switched all four cache mounts to Railway's required `id=s/<scope>` format per its Dockerfile docs, using descriptive scope names instead of a real Railway service ID since `backend/Dockerfile` is shared by two services; corrected the Known-issues entry above to match — merged as PR #14, landed on `dev`
- 2026-08-16 · main session · descriptive `s/`-prefixed scope names were also rejected with the identical "missing the cacheKey prefix" error — a third `dev` deploy failure. Railway needs the literal registered service UUID, not just the `s/` syntax; switched all four cache mounts to the real `videolens-backend` / `videolens-frontend` service IDs and documented the source/infra coupling this creates plus what breaks it (project recreation, service re-add) — merged as PR #15, landed on `dev`
- 2026-08-16 · main session · fixed the Android build never receiving `NEXT_PUBLIC_API_BASE_URL`: `npm run android:sync` ran with it unset, so every APK ever published compiled in `runsGateway.ts`'s `http://localhost:8000` fallback and could not reach the backend from a device ("Can't reach the server"), with CI green throughout because the APK builds fine. Added an `api_base_url` input to `reusable-android-checks.yml` wired into the sync step's env, passed the dev Railway URL from `android-development-build.yml`, and added a validation step that fails when `upload_apk: true` without it — the PR/`main` gate callers omit it deliberately since their APK is discarded. Note this is only the client half; the backend's `ALLOWED_ORIGINS` must also admit the Capacitor WebView origin (`https://localhost`), which is a Railway dashboard value, not a repo change
- 2026-08-16 · main session · PR #15 fixed `videolens-backend` and `videolens-frontend` but `videolens-worker` — which builds the same `backend/Dockerfile` under a different real service ID — failed the same way, proving the ID must match whichever service is actually building and can't be templated (env vars are invalid syntax in a cache mount ID per Railway's docs). Removed cache mounts from `backend/Dockerfile` entirely (plus the now-pointless `docker-clean` removal) since no single static ID can satisfy two different services; `frontend/Dockerfile`, built by one service, keeps its real-ID npm cache mount
- 2026-08-16 · main session · with builds fixed (PR #16 merged), Railway `dev` deploys hit two more failures unrelated to cache mounts. `videolens-worker` was reading the auto-detected `backend/railway.json` instead of `backend/railway.worker.json` (no per-service Config-as-Code path was ever set), inheriting a healthcheck path that can never succeed for a service with no HTTP server — fixed via the Railway dashboard, not a repo change. `videolens-backend`'s healthcheck failed even after the app logged a clean startup every time; a red herring (the public domain's target port, `8080` vs the actual `8000`) was found and fixed first but did not resolve it, since Railway's healthcheck reads the `PORT` variable, not the domain's target port — confirmed by `NETWORK_RX_GB` metrics stuck at exactly 0 across every failed attempt, proving the probe never reached the container. Fixed with a `PORT=8000` dashboard variable plus a durable code fix: `backend/Dockerfile`'s `CMD` now honors `${PORT:-8000}` via `sh -c exec`, matching the pattern `frontend/Dockerfile` already used (`ENV PORT=3000`, read by Next.js) — which is why the frontend never hit this. Documented both dashboard-only gotchas under a new *Railway service configuration gotchas* section since neither is enforced or visible from this repo. Bundled with retroactively bumping `frontend/package.json`/`package-lock.json` to `2.0.0` to reflect PR #12's CI/CD rewrite, which had shipped without a version bump
- 2026-08-29 · main session · replaced the manifest commit's `[skip ci]` with a `paths-ignore` guard; the marker was leaving `dev` with an unchecked head and made `dev` -> `main` permanently unmergeable
- 2026-08-29 · main session · removed the manifest commit and its `paths-ignore` guard; the release index is served by `GET /api/releases` now
- 2026-09-01 · main session · moved release publication from `dev` to `main`. Deleted `android-development-build.yml`; `production-environment.yml` now passes `upload_apk: true` with the production backend URL and owns the release job (and with it the repo's only `contents: write`), while `development-environment.yml` gained an Android gate so `dev` still validates the build without producing anything installable. Tags lose the `dev-` prefix and releases are no longer prereleases. The trap this hid: `versionCode` was `github.run_number`, which is per-workflow — publishing from a different workflow would have restarted it near zero, below the installed build 30, and Android refuses to install a lower code while `updateCheck.ts` compares codes to find a newer build, so every device would have been stranded with no way forward and CI green throughout. Switched `versionCode` to `git rev-list --count HEAD` (181 vs 30, monotonic, workflow-independent), which needs `fetch-depth: 0` or it reads 1. Also widened `GithubReleaseCatalog._TAG` to accept the optional `dev-` prefix so builds 1-30 stay parseable — `latest` is the first parseable tag, so dropping the old form would have broken the update check for exactly the devices that most need it
- 2026-10-02 · ci agent · fixed `android / Android` failing inside `android-actions/setup-android` v3.2.2 (its default `packages: tools platform-tools` asks sdkmanager for the `tools` package Google removed from the SDK repository in Sep 2026 → `Failed to find package 'tools'`, exit 1) by pinning v4.0.4 (`be39fa83`, defaults to `platform-tools` only, Node 24); and fixed `containers / backend` by bumping `PYTHON_IMAGE` to the current `python:3.13-slim` index digest (`bb298871`, CPython 3.13.16 — clears High `CVE-2026-82049` on the `python` binary, and re-runs the GHA-cached `apt-get upgrade` layer so `openssl`/`libpcre2` `deb13u3` from `trixie-security` land); documented the apt-layer cache trap under Known issues
- 2026-10-02 · frontend agent · cleared the frontend Grype gate failure (next 16.3.0 Criticals GHSA-p293-qw3h-jr36 / GHSA-2xp9-vwfh-vxw4 / GHSA-vcvr-r3jv-pc5j; sharp 0.35.3 High GHSA-rgj7-g3m4-5g8c): `next` + `eslint-config-next` to `^16.3.8`, `sharp` override `0.35.3` -> `0.35.4`; documented that the exact `sharp` override must be bumped by hand since a `next` bump cannot move it. `.grype.yaml` untouched (no frontend entries existed)
- 2026-10-02 · ci-cache agent · stopped the GHA cache restoring the final image stage (`no-cache-filters: runtime`/`runner`) in both `reusable-container-checks.yml` and `reusable-container-publish.yml` so OS-package upgrades always run and the shipped image matches the scanned one; resolved the apt-layer Known issue. Removed the dead `CVE-2026-15308` rule from `.grype.yaml` (now `ignore: []`; Grype DB v6.1.9 NVD range for 3.13 is `< 3.13.15`, image is 3.13.16) and rewrote the gate section as an exception list with that rule's history
- 2026-10-28 · claude (session ccr-ee9ca9d3) · cleared the 2026-10-28 Grype failures on both images (next 16.4.x, sharp 0.35.5, zlib floor, certifi 2026.10.23) and noted the npm 11 lockfile requirement
- 2026-10-29 · claude (session ccr-ee9ca9d3) · moved the frontend `NODE_IMAGE` digest to Node 24.22.2 for CVE-2026-111497 (KEV)
- 2026-10-29 · claude (session ccr-ee9ca9d3) · CI redesign: three independent lanes (dev PR-only and path-filtered, production with enforced security, nightly advisory scan), build-once/scan/promote publish, `required` aggregate checks, composite setup actions; dropped the `dev` GHCR publish and the duplicate push re-runs
- 2026-10-29 · claude (session ccr-ee9ca9d3) · bumped checkout v7.0.1, setup-buildx v4.3.0, setup-java v6.0.0, download-artifact v8.0.1, setup-python v7.0.0 (inputs re-verified per tag); Dependabot now targets `dev` with grouped updates and a Tailwind-major ignore
- 2026-11-06 · claude (ci-hardening session) · CI hardening: Python base to 3.13.18 (CVE-2026-115557), `pyasn1` 0.6.5 / `pyjwt` 2.15.1 in the hashed lock; both Dockerfiles restructured to a literal `FROM ... AS base` so Dependabot sees the digest (drift checks re-pointed at the FROM line); `timeout-minutes` on every job; `lint-workflows` (actionlint, SHA-pinned image) on the dev lane; stale `reusable-container-checks.yml` references fixed
- 2026-11-06 · claude (session ccr-ee9ca9d3) · Dependabot `ignore` for `node` and `python` majors in the two docker entries, after #93 proposed `node:25-alpine` against the LTS-only policy and failed the Node pin check
- 2026-11-06 · claude (session ccr-ee9ca9d3) · regenerated `backend/requirements.txt` with the documented uv `--universal` command after Dependabot #95 rewrote it without environment markers (same versions, markers back on cffi/pycparser/uvloop); backend job now fails if the uvloop marker is missing
- 2026-11-06 · claude (session ccr-ee9ca9d3) · dev lane keeps the Android APK as a 14-day workflow artifact (`dev_artifact` input on `reusable-android-checks.yml`: dev backend URL, `-PdevBuild=true` for the `.dev` application id suffix, never a release); CLAUDE.md now allows local mobile builds on a developer machine, still not in cloud sessions
- 2026-11-07 · claude (session ccr-ee9ca9d3) · cleared all 14 open frontend Dependabot alerts with `overrides` (@xmldom/xmldom 0.9.12, brace-expansion 1.1.21 and 5.0.12 per major line, minimatch 10.x -> 11.0.5, postcss-selector-parser 6.1.5, rimraf 6.1.4 (pulls glob 14), zod 4.6.7); all build-time only (`dev: true`), `npm audit` 0, lint unchanged at 4+1. Backend `pip-audit` clean. Dependabot docker-compose entry now ignores minio/minio and minio/mc, which Docker Hub no longer serves anonymously; replacing the local MinIO image is an open decision
- 2026-11-07 · security-check · production APK is `assembleRelease` signed from CI secrets (fails loudly without them; dev lane and local stay on the debug keystore); Android job passes version values via env, not command-line interpolation; `version.json` written by node from env
- 2026-11-07 · general-purpose subagent (dispatched by videolens-9f) · production Android signing is now conditional: all four `ANDROID_*` secrets → signed `assembleRelease`; none → debug-signed `assembleDebug` (checked-in keystore, no `-PdevBuild`) with a `::warning::` and step-summary line; some → fail. Artifact name and upload path follow the chosen variant; tag, `version.json`, `versionCode` and release job unchanged
- 2026-11-07 · general-purpose subagent (dispatched by videolens-9f) · marked the debug-signing fallback as temporary: it is removed after the first release-signed APK ships, leaving production release-signed only and failing without the secrets
- 2026-11-07 · claude (session 01FVkcsidCXWo1CtwAtdwVHV) · added the Dependabot overseer: a daily scheduled task wakes a standing Claude session that merges green, up-to-date Dependabot PRs into `dev`, updates behind ones one at a time, and holds the rest with a diagnosis
- 2026-11-07 · claude (session 01FVkcsidCXWo1CtwAtdwVHV) · added `dependabot-auto-merge.yml` (GitHub auto-merge for non-major Dependabot PRs into `dev`, fetch-metadata v3.1.0 pinned by SHA); the overseer now updates behind branches and reviews majors. Second `contents: write` job, by owner decision
- 2026-11-18 · claude (session 01FVkcsidCXWo1CtwAtdwVHV) · cleared the held Dependabot PRs: Python docker ignore now covers semver-minor too (3.13 -> 3.15 is a semver minor; #134 slipped through and auto-merge had queued it); fastapi 0.162.5, boto3 1.44.1 (#136) and google-genai 3.4.0 (#137) taken in one hand-regenerated, marker-preserving `requirements.txt`. Dependabot dropping the uv `--universal` markers is now three-for-three on pip PRs (#95, #136, #137); the CI guard catches it every time
- 2026-11-20 · claude (session 01FVkcsj3gS4EwsMRTnzy1pr) · added `reusable-commit-hygiene.yml` (`contents: read`, `pull-requests: read` to read the description live so a re-run sees an edited one), called by both lanes as `hygiene` and fed into `required`; rules in `scripts/commit-hygiene.sh`, shared with `.githooks/commit-msg`. See engineering-standards.md, "Commit hygiene"
- 2026-11-20 · Claude (CI agent) · Android signing split into `signing` / `android` (unsigned, no secrets, Gradle wrapper validation) / `sign` (apksigner, no checkout); nightly scan `build_failure_is_warning`; Dependabot 7-day cooldown and the open gradle entry; corrected the stale dev check-suite-waiting note against railway-environments.md
- 2026-11-20 · Claude (CI agent) · the security scan's frontend build passes `NEXT_PUBLIC_API_BASE_URL=https://scan-placeholder.invalid`; the new blank-URL guard in `next.config.mjs` failed it (Docker builds do not see `CI=true`)
- 2026-11-20 · Claude (CI agent) · hygiene check names made distinct (`pr-hygiene / Commit hygiene` from `commit-hygiene.yml`, `hygiene / Commit hygiene` in the lanes); the nightly `issue` job tracks scans that could not run in their own issue
- 2026-11-21 · Claude (CI agent) · hygiene row: fixing a title re-runs only `pr-hygiene` (the lane's `required` stays red until a push or re-run), and `main` has no `scripts/commit-hygiene.sh` until the first promotion carrying it merges, so that PR runs its own copy
- 2026-11-26 · ci-separation agent · main/dev separation: production aggregate renamed `production-required` (one ruleset per branch, kept in step); `source-branch` job (PRs into `main` only from `dev` or `hotfix/*` of this repo); Android signing secrets moved to the `production` environment (no `secrets:` passthrough; `signing`/`sign` run in the new `environment` input and are skipped on the dev lane); hotfix flow and post-release `main` -> `dev` sync documented; default branch `dev`, so the nightly scan pins `ref: main`; replaced the stale environments/reviewers paragraph
- 2026-11-26 · ci-separation agent · dev lane aggregate renamed `required` -> `dev-required` (owner decision); dev ruleset requires `dev-required`, main ruleset `production-required`, both with `pr-hygiene / Commit hygiene`; rulesets switched before #156 merges
- 2026-11-26 · deps agent · took Dependabot #151's eight pip bumps (fastapi 0.165.0, python-multipart 0.0.34, pydantic 2.14.4, pydantic-settings 2.16.3, google-genai 3.6.1, boto3 1.44.6, sqlalchemy 2.1.9, stripe 17.1.0; transitive botocore 1.44.12, pydantic-core 2.50.5) in a hand-regenerated, marker-preserving `requirements.txt` (uv `--universal`, exact versions via `-P`). Dependabot dropping the markers is now four-for-four on pip PRs (#95, #136, #137, #151)
- 2026-11-26 · Claude (apk-supabase-config agent) · APKs had sign-in off: the Android sync step passed only `NEXT_PUBLIC_API_BASE_URL`. `reusable-android-checks.yml` takes `supabase_url` and `supabase_publishable_key` (literal per lane in both callers, like `api_base_url`), validates them before checkout for `upload_apk`/`dev_artifact` (https `*.supabase.co`, `sb_publishable_` only) and checks after the sync that the host is in the export JS and the origin in `out/index.html`'s CSP; section renamed "The APK's build-time configuration"; stale "dev callers omit api_base_url" text corrected
- 2026-11-26 · Claude (docs agent) · Required checks: switch-over recorded as complete; the first promotion (2.3.1, PR #162) moved `main`'s tree to `production-required`, so hotfix PRs into `main` can merge again. Hygiene row: `main` has `scripts/commit-hygiene.sh` since the 2.3.0 promotion (PR #154), so the own-copy fallback note is resolved
- 2026-12-03 · infra agent · cleared the PR #173 `security / frontend` failure (CVE-2026-140044, High, busybox/busybox-binsh/ssl_client 1.37.0-r31) with `>=1.37.0-r32` floors for all three in the frontend `runner` stage beside openssl/zlib; Alpine 3.24 main serves r32 on x86_64 and aarch64; no `.grype.yaml` entry; backend (Debian slim) unaffected
- 2026-12-15 · claude (dependabot overseer session) · took the held Dependabot PRs in one branch: #186's pip group (fastapi 0.165.2, uvicorn 0.55.0, pydantic-settings 2.16.4, google-genai 3.7.0, yt-dlp 2026.12.6, boto3 1.44.19, sqlalchemy 2.1.10; transitive botocore 1.44.23) in a hand-regenerated, marker-preserving `requirements.txt` (uv `--universal`, exact versions via `-P`; five-for-five on pip PRs losing the markers), and Capacitor 9 (#190-#193, which could not install separately); `setup-android` now installs `platforms;android-37.0`. Android details in `frontend/app-shell-layout.md`, "Capacitor 9"
- 2026-12-29 · claude (dependabot overseer session) · same branch brought up to dev: the pip part now takes #220's group instead of #186's (fastapi 0.168.3, uvicorn 0.58.0, python-multipart 0.0.37, google-genai 3.12.0, yt-dlp 2026.12.12, boto3 1.45.5, stripe 17.2.0, pydantic-settings 2.16.4, sqlalchemy 2.1.10), markers kept; npm lock rebuilt from dev's with Capacitor 9.2.1 and #227's `@capacitor/filesystem` 9.0.0
- 2026-12-26 · Claude (error review thread) · moved the frontend `node:24-alpine` digest to Node 24.24.0, clearing the four High Node CVEs in issue #196 that would have blocked the next promotion
- 2026-12-27 · Claude (security check) · `mcp` job added to `reusable-application-checks.yml` (build, tests, `npm audit` at high: advisory into `dev`, enforced into `main`), an `mcp` path filter in the dev lane, and an npm Dependabot entry for `/mcp`
- 2026-12-27 · Claude (security check) · cleared the 14 frontend `npm audit` findings (1 critical, 8 high, 5 moderate, all build-time): `overrides` minimatch 11.0.28 and postcss-selector-parser 6.1.6; in the lock file cross-spawn 7.1.2, semver 6.3.2/7.8.6, glob 14.0.9, typescript-eslint 8.77.0, and `@capacitor/cli` 8.7.2, the first 8.x line on tar 8 (no tar 7 is fixed). Regenerate this lock with npm 11 (Node 24): npm 10 drops its `libc` fields
- 2026-12-27 · Claude (MCP online thread) · `mcp/Dockerfile` (the online MCP server): Node pin check in the `mcp` job and a Docker Dependabot entry; not in the Grype scan or the GHCR publish
