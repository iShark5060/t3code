# DAL Code

This fork builds two artifacts. A Windows x64 desktop installer, and a Linux x86_64 CLI archive that runs the server with no Node installed on the host. The web UI is inside both. Mobile, marketing, and the T3 Connect relay stay in the tree so upstream cherry-picks still apply. Do not build them.

Origin is Forgejo at `git.darkavianlabs.com/Dark-Avian-Labs/code`. CI lives in `.forgejo/workflows`. Pull requests run format, lint, typecheck, and the server, web, desktop, and package tests. A release is a manual dispatch of `release.yml` on the `build-t3` runner. It publishes one Forgejo release containing the Linux archive and the Windows installer.

## Terminology

- **you** = the agent reading this file. **user** = the person driving this fork. **agent** = a coding agent running inside DAL Code.
- Domain terms live in [00_glossary.md](docs/internals/00_glossary.md).

## The three ways to hurt yourself

1. **Killing by pattern.** Never `pkill -f`, `pgrep | kill`, or `kill` a PID you found by matching a name, path, or worktree string. Your own agent process has this worktree's path in its argv, and this machine runs several other dev servers at once. Kill only a PID you captured at spawn, or the owner of your port from `ss -H -ltnp` after confirming `/proc/<pid>/cwd` is your worktree.
2. **Writing to the live install.** `~/.t3/userdata` is the live DAL Code database. Reading or copying from it is fine. Never start a server against it, never open it read-write, never clean it up.
3. **Baking in origins.** Never set `VITE_HTTP_URL` or `VITE_WS_URL` for dev. Dev is single-origin and Vite proxies `/api`, `/ws`, `/oauth`, and `/.well-known`. Setting them bakes localhost into the bundle and breaks every remote browser.

## Where code lives

- `apps/server` is the WebSocket server and the `t3` CLI. Read [02_effect-services.md](docs/internals/02_effect-services.md).
- `apps/web` is the React UI. `apps/desktop` is the Electron shell around that UI and the server.
- `packages/contracts` holds the wire contracts. `packages/shared` and `packages/client-runtime` hold shared runtime code.
- `.repos/` is a vendored read-only reference. Never edit or import from it.

Read the matching page under [docs/internals](docs/internals) before changing that area.

## Dev servers

See [00_development.md](docs/operations/00_development.md).

- Wait while `.t3/setup-running` names a live PID. Do not run `vp i` concurrently. If no `.t3/setup-*` marker exists, run `vp i` yourself.
- Start dev servers from your own shell so they exit with your session. Stop them with your harness's own stop. `vp` does not forward SIGTERM to child Vite or server processes.
- Test data is a copy of `statev2.sqlite`, never a symlink, and never `state.sqlite`.

## Verifying

- `vp run check` formats, lints, and typechecks. Plain `vp lint` and `vp check` miss the Effect rules.
- Iterate with `vp test run <files>`. Add `-t "<name>"` for a large file.
- Before a push, `vp run check:changed` is enough. Do not run the whole test suite unless asked.
- User-visible web or desktop changes need one pass in a real client. Use the `test-t3-app` skill.

## Taste

- Complexity belongs at the adapter boundary. Orchestration stays pure. UI stays dumb.
- Server features are Effect services using `Effect.fn("Service.operation")` with thin transport handlers.
- Client mutations go through the RPC command helpers. The server stays authoritative.
- Inferred types over annotations.
- Default to no comment. Write one only for a constraint the code cannot show.
- React effects are only for synchronizing with external systems.
- No continuously repainting animations.
