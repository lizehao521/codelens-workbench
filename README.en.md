# CodeLens — A Local Agent Workbench You Can Actually See

[![CI](https://github.com/lizehao521/codelens-workbench/actions/workflows/ci.yml/badge.svg)](https://github.com/lizehao521/codelens-workbench/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Node](https://img.shields.io/badge/Node-%E2%89%A5%2022.5-green)](https://nodejs.org)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-blue)](https://www.typescriptlang.org)

> Describe a task in natural language; the agent decides which tools to call (files / code / system / HTTP / MCP) and loops until it answers. **Every call is visible, human-approved when risky, and traceable after the fact.** BYOK — your own API keys, your own cost. Single user, self-hosted.

[中文文档](./README.md)

## What it is

- A **local-first** agent workbench: web (Express) + desktop (Electron) + terminal CLI, all behind one entrypoint
- Not another chat box: every tool call is visualized — name, arguments, status, duration, result — with sessions and calls persisted server-side
- Not a multi-tenant SaaS: single user, self-hosted

## Features

- **Unified entrypoint**: one port, three frontends — `/` main workbench, `/evo/` evolution workbench, `/rsi` RSI dashboard — plus a full-featured `codelens` CLI
- **Transparent tool calls**: native function calling / ReAct dual channel; tools visible; timeline rendering with 7 states
- **Four-tier approval**: none / soft / hard / two_step, signed approval channel; high-risk tools (e.g. `sys.exec`) ask by default
- **BYOK security boundary**: keys live only in browser localStorage — never stored or logged server-side, relayed per request
- **MCP connectors**: stdio server lifecycle (heartbeat / reconnect / capability discovery / conflict detection); invisible to the model while disconnected (AC-12)
- **Sandboxed execution**: file tools confined to a sandbox root with symlink interception
- **RSI self-evolution (internal R&D bypass)**: cross-generation verdicts, evidence logging, plan-admission loop — see boundary note below

## Quick start

```bash
# Terminal 1: backend
cd server && npm install && npx tsx src/app.ts
# Terminal 2: frontend (do NOT use npm run dev — tsx watch's isMainModule check double-starts)
cd client && npm install && npm run dev
```

```bash
# Docker
docker build -t codelens .
docker run -d -p 8080:8080 codelens
```

```bash
# Tests
cd server && npm test
cd client && npm test
cd client && npm run test:e2e
```

CI (GitHub Actions): two jobs — `server` (typecheck + acceptance + krsi) and `client` (tsc + vitest + ui-static + browser e2e).

## Unified entrypoint & CLI

```bash
sh run.sh start|stop|status|restart   # main service :8789 + evolution backend :5174
```

```bash
codelens status
codelens start | stop | restart
codelens health [--json]
codelens sessions [list|show|new|rm|use]
codelens ask "list the data directory"   # streaming agent run in terminal (CODELENS_API_KEY=... or --key)
codelens config [show|set k=v]           # ~/.config/codelens/cli.json (no key on disk)
```

## Long-running (autostart)

For an always-on machine (Node ≥ 22.5, localhost use only):

- **Linux (systemd)**: `sudo sh deploy/systemd/install-autostart.sh --build`
- **Windows (Task Scheduler)**: run `deploy\windows\install-autostart.ps1 -Build` as Administrator

Both install dependencies, build, generate `server/.env`, and register autostart (main + evolution backend + 2-minute watchdog).

## Architecture

| Layer | Stack |
|---|---|
| Frontend | React 19.3.1 + Vite 8.3.4 + TS 5.9 + Tailwind 4.3.3 |
| Backend | Node 22+ + Express 5.3.0 + zod 4.6.7 + node:sqlite |
| Desktop | Electron 45 |
| Tests | vitest + Playwright |
| Deploy | single container (CI → GHCR → blue-green; see [release workflow](.github/workflows/release.yml)) |

Version of record: `version.json` (currently 2.86.6). The four `package.json` files and lock versions are **generated** (`npm run version:sync`); CI asserts `git diff` is empty after generation, and `check:version-ssot` keeps hand-written definition points at exactly one.

## Security & privacy

- **BYOK, four boundaries**: keys only in browser localStorage; server stores nothing; server logs nothing; relayed by the frontend per request
- **Localhost by default**: `HOST=127.0.0.1`. The service ships high-risk tools and a recovery-code endpoint — exposing it beyond localhost is on you
- **Write boundaries**: confirm-before-overwrite (AC-04); connector tokens are read-only; repo writes need the user's PAT
- Full env table: `docs/agent/CODELENS-MANUAL.md`

## RSI self-evolution (internal R&D bypass · wording boundary)

> Per `docs/design/产品宪法补丁.md` §5: "self-evolution / closed loop / landed" below describes **internal R&D bypass** progress on judging criteria engineering. It is **not** a promise that the product has a complete "self-improving loop".

- Landed: cross-generation verdicts, consistency-shadow bypass (audit-only), failure evidence tables, diff 乙/丁, long-task decomposition kernel, plan-admission loop (`fs.write` carries `planItemId` through the write gate), skill library behind `SKILL_LIBRARY_ENABLED`
- Honest boundaries: RSI scheduler is wired but its real success rate is low (36 historical runs re-judged: infra 34 / failed 2 / ok 0 — **not** "fully self-healing"); CHECKPOINT_ENABLED defaults off; MCP is stdio-only; no pre-write backup on overwrite
- Details and gate readings: `docs/agent/spec.md`, `docs/agent/CODELENS-MANUAL.md`

## Docs map

| Doc | Purpose |
|---|---|
| [docs/agent/spec.md](docs/agent/spec.md) | **Single source of truth** (v2.0) |
| [docs/agent/CODELENS-MANUAL.md](docs/agent/CODELENS-MANUAL.md) | Runtime manual: tools, sandbox, skill library, gates, known boundaries |
| [docs/agent/openapi.yaml](docs/agent/openapi.yaml) | OpenAPI v2.0 contract |
| [docs/decisions/](docs/decisions/) + [agent-decisions/](agent-decisions/) | ADR-001~025 |
| [docs/devops/DEPLOY-RUNBOOK.md](docs/devops/DEPLOY-RUNBOOK.md) | Deploy & blue-green runbook |
| [docs/README.md](docs/README.md) | Full documentation index (344 docs) |
| [docs/prompt-book/](docs/prompt-book/) | Prompt content book (提示词内容书) |
| [AGENTS.md](AGENTS.md) | Repo operating rules (agents read first) |
| [CHANGELOG.md](CHANGELOG.md) | Changelog |

## Contributing / security

See [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE).
