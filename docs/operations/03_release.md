# Release

Dispatch **Release** in Forgejo. The workflow is `.forgejo/workflows/release.yml`. It runs on the Linux `build-t3` runner and publishes one release, tag `v<version>`, with two assets:

- `t3-<version>-linux-x64.tar.gz`, the headless CLI archive. It runs without Node on the host.
- `DAL-Code-<version>-x64.exe`, the unsigned Windows installer. It is cross-compiled on Linux and embeds that CLI archive as the WSL runtime.

`SHA256SUMS` is uploaded next to them. The desktop app does not check for updates. Point an external script at the Forgejo release list.

Leave `draft` on if you want to look at the assets before they are public. `prerelease` marks the release as a pre-release. The version input is `1.2.3` or `1.2.3-preview.1`. The workflow does not push a version bump back to the branch. The tag points at the commit you dispatched from.

Clerk, T3 Connect, signing, npm, and the hosted sites are not part of this release. A missing signing secret leaves the installer unsigned on purpose.

The Linux archive is smoke-tested on the runner. The Windows installer is not launched there. There is no Windows runner.

`apps/server/src/policy/fixtures/v*.json` are frozen policy snapshots from shipped releases. Do not edit or delete their keys on schema changes. On each stable release, copy `apps/server/src/policy/fixtures/current.json` to `vX.Y.Z.json` and freeze any new Windows Group Policy names in `apps/server/src/policy/policyTemplates.test.ts`.
