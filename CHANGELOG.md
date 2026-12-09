# Changelog

All notable public releases are documented here. GitHub Releases carry the
commit-by-commit notes, signed hosted-build source assets, and the exact npm
tarball when npm publishing is enabled.

## [0.4.2-beta.10] - 2026-12-08

### Changed

- New self-host deployments use OpenClaw 2026.12.5, Hermes 1.0.0, Open WebUI
  0.14.0, and Tailscale 1.106.4. The Hermes setup uses the pinned source
  commit and keeps Telegram tool progress enabled.
- The CLI requires Node.js 22 or newer and provisions with OpenTofu 1.13.11
  and updated DigitalOcean and random providers. Signed release verification
  uses Cosign 3.
- Updated the reference dashboard, Python, QMD, and PostgreSQL dependencies.
  Copying the dashboard files with their runtime ownership saves 35–38 MB
  per image.

## [0.4.2-beta.9] - 2026-09-10

### Fixed

- Hermes boot verification now survives GitHub asset-CDN throttling by using
  independently checksum-pinned API representations of the same source commit
  as a fallback. Trusted `main` jobs use a read-only repository token, pull
  requests remain credential-free, and unverified bytes are never executed.
- Corrected the previous release notes to reflect the repository's
  solo-maintainer approval policy.

## [0.4.2-beta.8] - 2026-09-10

### Added

- Public contributions now pass a deny-by-default publication guard that scans
  candidate commits, reachable history, commit metadata, file types, archive
  signatures, and credential patterns without printing detected secrets.
- Contributors can install the same guard locally as a content-addressed Git
  hook, so reviewing an untrusted branch cannot replace the code the hook runs.

### Changed

- Changes to workflows or publication controls need no human approval or
  break-glass label in this solo-maintainer repository. Base-owned publication
  scans and the remaining branch protections continue to run automatically.
- Release and continuous-integration jobs run the trusted publication scan
  before building or publishing public artifacts.

### Fixed

- Updated both reference dashboard dependency locks to patched releases and
  removed the stale URI override, restoring zero high-severity production audit
  findings.
- Made deterministic base-release scripts insensitive to a caller's `CDPATH`
  while preserving byte-for-byte archive and checksum verification.

## [0.4.2-beta.7] - 2026-08-28

### Changed

- The command builder now uses the same design as aideploy.co, with Inter
  self-hosted so adopting it costs the page no external request.
- The region list is pinned to the CLI's offline fallback catalog. `tor1` was
  offered but is not in that list, so choosing Toronto could produce a command
  the CLI rejects when DigitalOcean's catalog API is unreachable.

### Fixed

- The page now refuses to display a copyable command when it is framed by
  another site, which stops a surrounding page from overlaying its own copy
  button to hand you a different command.
- With JavaScript disabled the page previously showed a command frozen at the
  defaults while the controls still moved. It now hides the command instead of
  showing one that does not match the selections.
- Corrected the claim that the page stores nothing: the four choices (never a
  credential) are mirrored into the query string so links are shareable.

## [0.4.2-beta.6] - 2026-08-28

### Added

- Added a zero-secret static command builder for GitHub Pages. It exposes only
  supported public CLI choices, generates a working verified-source command,
  labels the unpublished npm form honestly, and links users directly to each
  credential setup page without accepting or transmitting credentials.
- The published page now executes only first-party code. The one vendored
  third-party bundle was measured, found to have no observable effect, and
  removed; CI now fails if any third-party, inline, or remote script returns.

### Fixed

- Replaced a provider-shaped Tailscale test fixture with an explicit non-secret
  value and a regression assertion, preventing false credential alerts.
- Restored the 166-commit audited public-only development history to `main`
  without rewriting the signed beta release commits, and added a CI ancestry
  guard so the filtered and clean-launch lineages cannot be dropped again.
- Moved the commit-pinned Node and OpenTofu setup actions to verified,
  Node 24-native releases before GitHub removes Node 20 runner support.

## [0.4.2-beta.5] - 2026-08-25

### Fixed

- The deprecated dashboard reference packages now use patched Next.js, PostCSS,
  and transitive dependencies, with their test, lint, build, and audit checks
  enforced in public CI.
- The dashboard images now bind the standalone server predictably and probe an
  authentication-safe health endpoint, so Docker can report their real status.
- The deprecated Python agent reference no longer installs the unused
  `cryptography` package, and its shipped image now runs its unit tests in CI.
- Python agent model timestamps now use timezone-aware UTC defaults instead of
  the deprecated naive `datetime.utcnow()` API.

## [0.4.2-beta.4] - 2026-08-25

### Fixed

- `aideploy up` and `aideploy down` now handle terminal `Ctrl-C` and `SIGTERM`
  gracefully, allow state-mutating OpenTofu commands to finish reconciliation,
  and preserve private recovery state with conventional exit codes 130 and 143.
- Recovery guidance now requires the printed deployment ID, preventing an
  interrupted retry from accidentally creating a second billable VM.
- Runtime readiness polling keeps its five-second request timeout while also
  honoring the outer CLI interruption signal, cancels pending retry timers,
  and cannot let telemetry mask an interrupt.
- The CLI now fails closed on unsupported operating systems before accepting a
  system OpenTofu binary; safe interrupt recovery is supported on macOS/Linux.
- Unsupported-cloud guidance now describes Azure as retained compatibility
  validation rather than a new-deployment path.

### For contributors

- Packed `npx aideploy` tests now exercise real terminal behavior, including
  npm signal forwarding, readline prompts, and child process isolation; the
  recovery suite also covers stalled-command escalation and interrupted state.

## [0.4.2-beta.3] - 2026-08-24

### Fixed

- The public repository now starts from a source-only root commit, keeping its
  history limited to the open-source distribution.

## [0.4.2-beta.2] - 2026-08-24

### Added

- Deterministic, checksum-bound public-base archives with keyless Sigstore
  provenance for hosted consumers.

### Fixed

- OpenClaw boot-smoke cleanup now handles root-owned Linux bind-mount state without re-entering an expired function-local EXIT trap.
- Hermes boot smoke downloads resume across bounded network retry windows and
  dependency retries cannot reuse a partially downloaded wheel.
- CLI development dependencies now pin patched `brace-expansion` and `js-yaml` releases so a clean install has no known npm audit findings.

## [0.4.2-beta.1] - 2026-07-19

- Public-repository extraction with retained history and final layered scans.
- Canonical source, package, image, and signature metadata for `belongnet/aideploy`.
- Resume safety bound to the original DigitalOcean account, plus one-off Tailscale enrollment keys erased from VM config after joining.
- `npx aideploy` golden path for DigitalOcean + Telegram.
- First-class OpenClaw and Hermes runtime bootstrap contracts.
