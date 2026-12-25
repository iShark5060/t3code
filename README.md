> **DAL Code is not affiliated with T3 Tools Inc., Pingdotgg, or T3 Code.**
>
> This project is an unofficial fork. It is not sponsored, endorsed, or maintained by T3 Tools Inc. or Pingdotgg. T3 Code, T3 Connect, and related names and logos belong to T3 Tools Inc.

<h1 align="center">DAL Code</h1>

<p align="center">A control plane for coding agents, maintained by <a href="https://darkavianlabs.com">Dark Avian Labs</a>.</p>

<p align="center">
  <a href="./docs/README.md">Docs</a> ·
  <a href="./docs/operations/00_development.md">Build from source</a> ·
  <a href="./docs/operations/03_release.md">Releases</a>
</p>

DAL Code runs the coding agents on your machine and gives them one interface. Start a thread at your desk, then approve the next step from another client.

It works with Claude Code, Codex, OpenCode, Grok Build, Antigravity, Kiro, Pi, Muse Code, fx, and any [ACP](./docs/user/providers-acp.md) agent. If an agent is set up on your computer, DAL Code can control it.

This repository is derived from the MIT-licensed T3 Code source. The product name, branding, and distribution here are DAL Code's. Official T3 Code downloads, app store listings, and `t3.codes` belong to the upstream project, not this fork.

## What you get

- **Your subscriptions.** DAL Code does not resell tokens. It drives the agents you are already signed in to.
- **Every agent in one place.** Change models in the middle of a thread. Let Claude hand a task to Codex.
- **Desktop, web, and phone.** One server, and every client shows the same threads.
- **Remote ready.** Run agents on any machine. Connect over your local network or Tailscale.
- **Git built in.** Each thread can work in its own worktree. Review the diff, then commit, push, and open a pull request.
- **Open.** Source code is MIT licensed.

## Install

This fork does not publish through the upstream T3 Code channels (`t3.codes`, Homebrew `t3-code`, WinGet `T3Tools.T3Code`, the App Store, or Google Play). Those install official T3 Code.

Build from source with the [development runbook](./docs/operations/00_development.md#first-checkout). Tagged builds are a manual Forgejo workflow, described in the [release runbook](./docs/operations/03_release.md).

### Sign in to an agent

DAL Code needs one agent that is installed and signed in. For example, install [Claude Code](https://claude.com/product/claude-code) and run `claude auth login`, or install [Codex CLI](https://developers.openai.com/codex/cli) and run `codex login`.

[Provider setup](./docs/user/install.md#providers) has the steps for each agent.

## Documentation

- [Install and first run](./docs/user/install.md)
- [Remote access from a phone or another machine](./docs/user/remote-access.md)
- [Permission modes](./docs/user/permission-modes.md)
- [Source control](./docs/user/source-control.md)
- [Connect outside agents over MCP](./docs/user/outside-agents.md)
- [FAQ](./docs/user/faq.md)

[All docs](./docs/README.md) has the full list.

## Building this fork

Build from source with the [development runbook](./docs/operations/00_development.md#first-checkout). Releases are a manual Forgejo workflow, described in the [release runbook](./docs/operations/03_release.md).

## License

The source code in this repository is licensed under the [MIT License](./LICENSE).

Copyright remains with T3 Tools Inc. for the upstream work. Fork changes are also copyright Lutz Schwemer Panchez, [https://darkavianlabs.com](https://darkavianlabs.com).

## Trademarks

T3 Code, T3 Connect, T3 Tools, the T3 wordmark, logos, and application icons are trademarks of T3 Tools Inc. This fork is not allowed to present itself as official T3 Code.

See [TRADEMARK.md](./TRADEMARK.md) for the upstream trademark policy.
