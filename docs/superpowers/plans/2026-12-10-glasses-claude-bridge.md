# Glasses → Claude Code Bridge Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** From the Ray-Ban Display glasses, send prompts to Claude Code running on the Windows laptop, read its replies, and Allow/Deny each tool use.

**Architecture:** A small Node server on the laptop (`bridge/`) runs Claude Code through the Claude Agent SDK and serves a 600×600 web page from the same origin. Tailscale Funnel gives that server a stable public HTTPS URL, which goes into the Meta AI app's Connect Web App setting once. The page polls the server for state. Access requires a secret in the URL path, and every tool use waits for a tap on Allow.

**Tech Stack:** Node 26 (ESM `.mjs`, no build step), `@anthropic-ai/claude-agent-sdk`, `node:http`, `node:test`, plain HTML/CSS/JS, Tailscale Funnel.

**Spec:** No separate spec. The design was settled in chat on 2026-12-10 and is recorded in the sections above and below. Sources: Agent SDK TypeScript reference (https://code.claude.com/docs/en/agent-sdk/typescript) and Web Apps input docs (https://wearables.developer.meta.com/docs/develop/webapps/build/input-and-navigation/).

## Global Constraints

- The repo is **public** and served by GitHub Pages: no secret may be committed. `bridge/.token` and `bridge/node_modules/` go in `.gitignore`.
- The server listens on `127.0.0.1` only (default port `8787`). Only Tailscale Funnel exposes it.
- Every route lives under `/<token>/`. Any other path, or a wrong token, returns a bare `404` with no body that hints the server exists. Compare tokens with `crypto.timingSafeEqual`.
- Token: 32 random bytes as base64url (`crypto.randomBytes(32).toString('base64url')`), created on first run, saved in `bridge/.token`. Delete the file to rotate it.
- Agent SDK options: `permissionMode: 'default'` (never `bypassPermissions` or `acceptEdits`), `cwd` from the `--cwd` CLI arg (required; exit with a usage message if missing), `resume: <last session_id>` after the first turn, `abortController` per turn. Don't set `model`; use the CLI default.
- Every response sets `Referrer-Policy: no-referrer` and `Cache-Control: no-store`.
- No WebSocket/SSE: the glasses docs don't document them. The page polls `GET state` every 1500 ms.
- Glasses UI: black background, `<meta name="viewport" content="width=device-width, initial-scale=1">`, real `<button>`s and a `<textarea>` (opens the system composer: keyboard, handwriting, dictation), no page scroll, visible focus ring.

## Security model (what "only you" means)

1. **Secret URL.** The full URL is `https://<laptop>.<tailnet>.ts.net/<token>/`. Paste it into the Meta AI app once. 256 random bits can't be guessed. Anyone who *sees* the URL gets in, so keep it out of screenshots and chats. If it leaks, delete `bridge/.token` and restart to rotate it.
2. **Second gate on every action.** Even with the URL, nothing touches the laptop without a tap on Allow. Edits, commands and other tool uses all wait for it. Pending requests auto-deny after 5 minutes.
3. **Off by default.** The bridge only answers while `npm start` and `tailscale funnel` are running. Stop either one and the URL goes dead.
4. **Narrow scope.** Claude works only in the `--cwd` folder you start it with. The server binds to localhost, so other devices on your Wi-Fi can't reach it directly.

What it does **not** protect against: someone who has both the URL *and* your glasses or phone. Meta's app also stores the URL. Upgrade path if that matters later: add a PIN screen, or put the bridge behind Tailscale only (no Funnel), if the glasses ever join a tailnet.

## Review Focus

1. **Approval with nobody watching.** The glasses sleep while Claude waits on Allow. Expect auto-deny after 5 min, not a hang (Task 2 test `pending approval times out to deny`).
2. **Second prompt while busy.** Dictation fires Send twice. Expect `409` and no second turn (Task 2 `rejects prompt while busy`, Task 3 `prompt while busy → 409`).
3. **Stop mid-turn.** Expect any pending approval denied, `busy` false, and an `error`-kind event saying "Stopped" (Task 2 `stop aborts and clears pending`).
4. **Token probing.** A wrong token, a missing token, the token as a prefix (`/<token>x/`), or `..` paths all get `404` (Task 3 `rejects bad tokens`).
5. **Long output on 600×600.** A huge tool input or reply mustn't overflow the screen. Tool summaries are capped at 200 characters and the event buffer at 200 entries (Task 2 `summarizes and caps tool input`, `caps event buffer`).

---

### Task 0: Tailscale Funnel (manual, the user does this)

- [ ] Install Tailscale for Windows from https://tailscale.com/download and sign in.
- [ ] In the Tailscale admin console, enable HTTPS certificates and Funnel for this machine (the first `tailscale funnel` run prints a link if they're off).
- [ ] Check: `tailscale funnel 8787` prints `https://<laptop>.<tailnet>.ts.net/` → `proxy http://127.0.0.1:8787`. Ctrl+C to stop for now.

### Task 1: Project skeleton and token

**Files:**
- Create: `bridge/package.json`, `bridge/token.mjs`, `bridge/test/token.test.mjs`
- Modify: `.gitignore` (create if absent)

**Interfaces:**
- Produces: `loadOrCreateToken(path: string): string`, `tokenMatches(expected: string, given: string): boolean`

- [ ] **Step 1: `bridge/package.json`** with `"type": "module"`, `"scripts": {"start": "node server.mjs", "test": "node --test"}`, and the dependency from `npm install @anthropic-ai/claude-agent-sdk` (run in `bridge/`). Add to `.gitignore`: `bridge/.token` and `bridge/node_modules/`.
- [ ] **Step 2: Write the failing tests** in `bridge/test/token.test.mjs`:
  - `creates a 43-char base64url token once`: call twice on a temp path, expect the same value both times, `/^[A-Za-z0-9_-]{43}$/`.
  - `tokenMatches`: `true` for equal; `false` for different, different length, empty string, `undefined`.
- [ ] **Step 3:** `cd bridge && npm test`. Expected: FAIL (module not found).
- [ ] **Step 4: Implement `bridge/token.mjs`.** `tokenMatches` returns false on length mismatch before calling `timingSafeEqual` (it throws on unequal lengths).
- [ ] **Step 5:** `npm test`. Expected: PASS. Also `git status` must not show `.token`.
- [ ] **Step 6: Commit** `feat(bridge): add package and secret token`.

### Task 2: Session manager (Agent SDK wrapper)

**Files:**
- Create: `bridge/session.mjs`, `bridge/test/session.test.mjs`

**Interfaces:**
- Consumes: `query` from `@anthropic-ai/claude-agent-sdk`, injected so tests can pass a fake.
- Produces: `createSession({ cwd: string, queryFn = query, approvalTimeoutMs = 300_000 })` returning:
  - `state(since: number) → { busy: boolean, events: Event[], pending: {id: string, tool: string, summary: string} | null }`, where `events` are those with `id > since`
  - `prompt(text: string): void`: throws `Error('busy')` if busy; otherwise starts the turn without awaiting it
  - `decide(id: string, allow: boolean): boolean`: false if `id` isn't the pending one
  - `stop(): void`
  - `Event = { id: number, kind: 'you'|'text'|'tool'|'result'|'error', text: string }`, with `id` increasing from 1

- [ ] **Step 1: Write failing tests** with a fake `queryFn` (an async generator that yields SDK-shaped messages and calls `options.canUseTool` when scripted):
  - `records init session_id and resumes it next turn`: first turn yields `{type:'system',subtype:'init',session_id:'s1'}`; second `prompt` call's `options.resume === 's1'`; first call has no `resume`.
  - `turns assistant text and results into events`: yields `{type:'assistant',message:{content:[{type:'text',text:'hi'}]}}` then `{type:'result',subtype:'success',result:'done',session_id:'s1'}`. Events: `you`, `text 'hi'`, `result 'done'`; `busy` false after.
  - `tool_use blocks become tool events`: an assistant `content` block `{type:'tool_use',name:'Bash',input:{command:'ls'}}` adds the event `tool 'Bash: ls'`.
  - `error result becomes error event`: `{type:'result',subtype:'error_during_execution',errors:['boom']}` → `error 'boom'`.
  - `rejects prompt while busy`: second `prompt` while the first is waiting throws `'busy'`.
  - `approval allow/deny`: `canUseTool('Bash',{command:'ls'},{signal,toolUseID:'t1',requestId:'r1'})` makes `pending = {tool:'Bash', summary:'ls'}`. `decide(id,true)` resolves `{behavior:'allow', updatedInput:{command:'ls'}}`; `decide(id,false)` resolves `{behavior:'deny', message:'Denied from glasses'}`. `pending` is null after.
  - `pending approval times out to deny`: `approvalTimeoutMs: 20`, expect `behavior:'deny'` with message `'No answer within timeout'`.
  - `stop aborts and clears pending`: `stop()` aborts the turn's `abortController.signal`, denies any pending approval, adds `error 'Stopped'`, sets `busy` false.
  - `summarizes and caps tool input`: Bash → `input.command`; Edit/Write/Read → `input.file_path`; anything else → `JSON.stringify(input)`; all cut to 200 chars.
  - `caps event buffer`: after 250 events, `state(0).events.length === 200` and ids keep increasing.
- [ ] **Step 2:** `npm test`. Expected: FAIL.
- [ ] **Step 3: Implement `bridge/session.mjs`.** Per turn, call `queryFn({ prompt: text, options: { cwd, resume, permissionMode: 'default', canUseTool, abortController } })` and `for await` the messages. Only one approval is ever pending (the SDK asks one at a time per turn). Also deny if the callback's `options.signal` aborts. Wrap the loop in try/finally so `busy` always resets and a thrown error becomes an `error` event.
- [ ] **Step 4:** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(bridge): add Agent SDK session manager with approvals`.

### Task 3: HTTP server

**Files:**
- Create: `bridge/server.mjs`, `bridge/test/server.test.mjs`

**Interfaces:**
- Consumes: `loadOrCreateToken`, `tokenMatches` (Task 1); `createSession` (Task 2).
- Produces: `createServer({ token: string, session, publicDir: string }) → http.Server` (exported for tests). When run directly: parse `--cwd` (required) and `--port` (default 8787), listen on `127.0.0.1`, print `Open https://<your-funnel-host>/<token>/ (run: tailscale funnel <port>)`.

Routes (all under `/<token>`):
| Method | Path | Body | Response |
|---|---|---|---|
| GET | `/` | none | `public/index.html` |
| GET | `/state?since=N` | none | `200` JSON from `session.state(N)` |
| POST | `/prompt` | `{text}` (1–4000 chars after trim) | `202`; `400` bad text; `409` busy |
| POST | `/decide` | `{id, allow: boolean}` | `200`; `404` if not the pending id |
| POST | `/stop` | none | `200` |
| anything else | | | `404` |

- [ ] **Step 1: Write failing tests** (start on port 0 with a stub session):
  - `rejects bad tokens`: `/`, `/wrong/`, `/<token>x/`, `/<token>/../x` all → `404`, empty body.
  - `serves page and state`: `GET /<token>/` → `200` with `text/html`; `GET /<token>/state?since=0` → JSON. Both carry `Referrer-Policy: no-referrer` and `Cache-Control: no-store`.
  - `prompt validation`: empty text → `400`; 4001 chars → `400`; bodies over 64 KB → `413`; non-JSON → `400`.
  - `prompt while busy → 409`.
  - `decide unknown id → 404`.
- [ ] **Step 2:** `npm test`. Expected: FAIL.
- [ ] **Step 3: Implement `bridge/server.mjs`.** Split the path on `/`; segment 1 must pass `tokenMatches`. Serve only the single file `public/index.html`: no generic static handler, so no path traversal.
- [ ] **Step 4:** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(bridge): add token-gated HTTP server`.

### Task 4: Glasses page

**Files:**
- Create: `bridge/public/index.html`

**Interfaces:**
- Consumes: the Task 3 routes, using relative URLs (`state`, `prompt`, `decide`, `stop`), so the token in the page URL carries through.

Layout (fits 600×600, no scroll; reuse the starter's styles from the root `index.html`):
- Top: status line (`Ready` / `Working…` / `Offline`). Show `Offline` after 3 failed polls.
- Middle: the last events that fit, newest at bottom, `overflow: hidden`. `you` dimmed, `tool` in a bounded card, `error` in a warning color.
- Bottom, idle: `<textarea id="msg">` + **Send** button. Send clears the textarea, and is disabled while busy.
- Bottom, busy: **Stop** button.
- Approval overlay when `pending` is set: tool name + summary, **Allow** and **Deny** buttons, with focus moved to **Deny** (the safe default under directional nav).

- [ ] **Step 1: Write the page.** Poll with `setTimeout` after each response (not `setInterval`), passing `since`.
- [ ] **Step 2: Desktop check.** `npm start -- --cwd "C:\claude\scratch-bridge-test"` (an empty folder). Open `http://127.0.0.1:8787/<token>/` in Chrome DevTools at 600×600. Then:
  - Send "create hello.txt containing hi". Expected: an Allow overlay appears for Write; Allow creates the file and a result event shows.
  - Run it again and press Deny. Expected: the deny shows and no file changes.
  - Press Stop mid-turn. Expected: `Stopped` shows.
  - Arrow keys + Enter (Chrome with `--enable-spatial-navigation`) reach every button.
- [ ] **Step 3: Commit** `feat(bridge): add glasses UI`.

### Task 5: On-glasses run and docs

**Files:**
- Create: `bridge/README.md`
- Modify: `ONBOARDING_CHECKLIST.md` (add a "Claude Code bridge" section pointing to `bridge/README.md`)

- [ ] **Step 1: `bridge/README.md`.** Cover setup (Task 0, `npm install`), start (`npm start -- --cwd <project>` + `tailscale funnel 8787`), connect (paste the printed URL into Meta AI app → Connect Web App), stop (Ctrl+C both), rotate (delete `.token`), and the security model section from this plan.
- [ ] **Step 2: Live check on the glasses.** Run both commands and connect the URL. Dictate a prompt into the textarea, then Allow one tool and Deny one. Expected: both behave as in Task 4. Note anything the polling or composer does differently on device.
- [ ] **Step 3:** `curl -s -o /dev/null -w "%{http_code}" https://<host>/wrongtoken/`. Expected: `404`.
- [ ] **Step 4: Commit** `docs(bridge): add README and checklist entry`.
