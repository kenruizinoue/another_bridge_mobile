# another_bridge_mobile: project plan

## Next up (order agreed with Ken, 2026-11-08)

1. Keys out of the app: ticket 3 (Connect screen, key in the Keychain) and
   ticket 4 (OpenAI through the bridge, bridge ticket 14). Checked
   2026-11-07: the built app holds both the phone key and the OpenAI key
   as plain text.
2. Ticket 28: Face ID lock.
3. The rest of the security, UI and code health tickets.
4. Later: a private web chat served by the bridge could replace this app
   (bridge `docs/ANOTHERTASK_LINK_IDEA.txt`, phase D).

The sections below started as the v1.4.0 security, UI and quality pass
(2026-10-23) and grew with every phase since.

## Goal

Keep the app a thin, pleasant client for another_bridge, with no secrets in
the bundle. After this pass:

- No key ships inside the app. The bridge URL and key are entered once on a
  Connect screen and kept in the iPhone Keychain. OpenAI calls go through the
  bridge, so the OpenAI key stays on the Mac.
- Only secure connections are allowed, streams never get stuck, and
  hands-free mode is hard to start by accident.
- Claude's replies read well: tables, code blocks, quotes and links render
  properly, tool steps are folded, and the app is dark from launch to
  keyboard.
- Every screen has loading, empty and error states with a way to retry, and
  every icon button has a VoiceOver label.

## Decisions (confirmed by Ken, 2026-10-23)

1. Keep ngrok for now. Tailscale is optional, for later.
   (Replaced by decision 12 on 2026-11-07.)
2. Connect screen, key and URL in the Keychain, then the key is rotated.
3. The phone gets its own key, separate from AnotherAgent's (server side).
4. AnotherAgent routes off by default (server side).
5. Resumes only run inside the home folder (server side).
6. Barge-in off by default, long press to start hands-free mode.
7. New E2E flows are planned but only built after Ken approves. The existing
   Detox suite keeps running as is.
8. No changes to the AnotherAgent repos.
9. Worth adding on top (Ken: "improve the things worth adding"): session
   search, folded tool steps, message times with a jump-to-latest button, and
   speed on long chats.
10. Files from the phone (Ken, 2026-10-24: "add a new ui button like
    folders besides the refresh button so we can see the specified
    folder"). A folder button beside refresh opens the folders the bridge
    shares, read only, starting with `~/agent_outputs`. The bridge decides
    which folders are shared, so the app never holds a Mac path and a new
    folder needs no app change. The phone got its own key the same day;
    the Connect screen (ticket 3) still replaces the baked-in key later.
11. Phone sync (Ken, 2026-10-26: "i get this when going outside the chat
    after asking a thing ... audit how the mac syncing is ... to improve
    this experience"). Coming back to a running turn shows it streaming
    live instead of "reconnecting" with 30 s polls.

12. Tailscale instead of ngrok (Ken, 2026-11-07): the app talks to the
    bridge at its private ts.net address (ticket 33).
13. Face ID lock design (Ken, 2026-11-08: "each time i open the app it asks
    for my face id (possible to turn off from config)"): see ticket 28.

## Contract with the bridge (v0.4.0)

- Auth header stays `X-Coder-Key`, with the phone key as its value.
- Errors: HTTP error bodies are `{"detail": "<safe message>", "code":
  "<snake_case>"}`. SSE `error` events carry `{"message": "...", "code":
  "..."}`. A busy session on the stream route returns HTTP 409 before the
  stream starts.
- `POST /transcribe` with JSON `{"audio": "<base64>", "mime_type":
  "audio/m4a", "language": "en"}` returns `{"text": "..."}`. 25 MB audio cap.
  503 when the bridge has no OpenAI key.
- `POST /tts` gains `"engine": "kokoro" | "openai"` (default `kokoro`). The
  OpenAI engine returns `audio/mpeg`.
- Too many requests return 429; oversize bodies return 413.
- Files: `GET /files/roots`, `/files/list?root&path`, `/files/raw?root&path`
  (Range support) and `/files/locate?path`, all with the phone key. See the
  bridge plan, ticket 19, for the shapes. Errors are 403 `not_shared` and
  404 `not_found`.
- Re-attach: `GET /sessions/{id}/resume/attach` streams the rest of a
  running turn (`text`, `tool`, `done`) after the phone fetched
  `/messages`. See the bridge plan, ticket 20. A 404 (an older bridge)
  falls back to polling.
- Terminal copies (bridge ticket 21): `terminal` on cards and on
  `/resume/status`, `held` on `/resume/status`, a `queued` SSE event on a
  held send, and `POST /sessions/{id}/resume/queue/release` for Send
  anyway. Older bridges leave the fields out, and the app treats that as no
  terminal and no hold.
- Catch-up (bridge ticket 35): `GET /sessions/{id}/messages?after=N`
  returns only the turns with `index > N`, newest-first, capped at
  `limit` (the newest kept), and echoes `after`. `before` and `after`
  together are a 422. Older bridges ignore `after` and send the latest
  page without the echo; the app merges that page by index instead.

## Status

| Ticket | Name | Status |
|---|---|---|
| 1 | CI hygiene and ESLint | Todo |
| 2 | Domain gateways and adapters | Todo |
| 3 | Connect screen, Keychain, HTTPS only | Todo |
| 4 | OpenAI through the bridge | Todo |
| 5 | Voice safety | Todo |
| 6 | Streams that never get stuck | Done (2026-10-26) |
| 7 | Hardening: downloads, audio files, errors, attachments | Todo |
| 8 | Phase 1 audit | Todo |
| 9 | Markdown tables | Todo |
| 10 | Code blocks, quotes, nested styles, links | Todo |
| 11 | Settings sheet that always closes | Todo |
| 12 | Shared loading, empty and error states with Retry | Todo |
| 13 | Dark from launch to keyboard | Todo |
| 14 | Contrast, text sizes, theme tokens | Todo |
| 15 | VoiceOver labels | Todo |
| 16 | Folded tool steps | Todo |
| 17 | Session list: search, cleaner cards, live dot | Todo |
| 18 | Chat polish: your turns, times, jump to latest | Todo |
| 19 | Speed on long chats | Todo |
| 20 | Phase 2 audit | Todo |
| 21 | Logic out of screens and the settings sheet | Todo |
| 22 | Dependency hygiene | Todo |
| 23 | Final audit and release notes | Todo |
| 24 | Files view | Done (2026-10-24) |
| 25 | Terminal tabs, held messages, Send anyway | Done (2026-10-27) |
| 26 | PDF viewer in Files | Done (2026-10-27) |
| 27 | New session from the phone, Open on Mac | Done (2026-11-05) |
| 28 | Face ID lock mode | Todo |
| 29 | Talk to a running turn, queue actions | Done (2026-11-05) |
| 30 | Delete a session, long-press actions | Done (2026-11-05) |
| 31 | What runs on the Mac | Done (2026-11-05) |
| 32 | Stop a session wherever it runs | Done (2026-11-05) |
| 33 | Bridge over Tailscale | Done (2026-11-30) |
| 34 | Fast long chats: memoized rows, merge by index, local cache | Done (2026-11-30) |
| 35 | Light file lists and one request per check | Done (2026-11-30) |
| 36 | Tables and full markdown in replies, also while streaming | Done (2026-12-05) |
| 37 | Code blocks scroll sideways instead of wrapping | Done (2026-12-16) |
| 38 | Talk mode: spoken answers, clear steps, never silent | Done (2026-12-24), installed 2026-12-25 |
| 39 | See and pick the model | Done (2026-12-25), installed 2026-12-25 |
| 40 | Zoom, turn and full screen for photos and videos | Done (2026-12-26) |
| 41 | Phone and Synced chat modes (1.17.0); the Mac tab label clears in seconds and never sticks (1.17.1) | Done (2026-12-28), installed 2026-12-28 |
| 42 | Answer the Mac tab's questions from the phone (1.18.0) | Done (2026-12-28) |
| 43 | Automatic mode, and a field for a custom answer (1.19.0) | Done (2026-12-28) |
| 44 | Talk mode: words written while talking, sent at once (1.20.0) | Done (2026-12-28), installed 2026-12-28 |
| 45 | Talk mode: 2.5 s of silence before sending, and a Send button (1.21.0) | Done (2026-12-28), installed 2026-12-28 |
| 46 | Talk mode in Synced (1.22.0) | Done (2026-12-28), installed 2026-12-28 |
| 47 | Talk mode in Synced reads the spoken part early (1.23.0) | Built (2026-12-28), to be tried on the phone |
| 48 | Talk mode: add a message while Claude works (1.23.0) | Built (2026-12-28), to be tried on the phone |
| 49 | Interrupt Claude by voice or button, while it works or speaks (1.24.0) | Built (2026-12-28), to be tried on the phone |
| 50 | Best installed Apple voice, with a picker (1.25.0) | Built (2026-12-28), to be tried on the phone |
| 51 | Live words and voice interruption with any engine (1.26.0) | Built (2026-12-29), to be tried on the phone |
| 52 | A turn ends by the words, not the loudness (1.26.1) | Built (2026-12-29), to be tried on the phone |
| 53 | Subtitles that follow the voice (1.27.0) | Built (2026-12-29), to be tried on the phone |
| 54 | Talk mode survives leaving the app and coming back (1.27.1) | Built (2026-12-29), to be tried on the phone |
| 55 | Show the voice and engine really in use, honest downloads (1.28.0) | Built (2026-12-29), to be tried on the phone |
| 56 | No gaps in the Neural voice (1.28.1) | Built (2026-12-29), to be tried on the phone |
| 57 | Music (Spotify) keeps playing in talk mode, lowered for the whole talk; Settings picks the iPhone's or the headphones' mic (1.30.0) | Built (2026-12-29), to be tried on the phone with headphones |
| 58 | Loading a Neural voice must not turn the mic off (1.28.2) | Built (2026-12-29), to be tried on the phone |
| 59 | "Apple failed" after a reply must not stick (1.29.0) | Built (2026-12-29), to be tried on the phone |
| 60 | Parakeet v3 on the phone as a fourth transcription engine (1.29.0) | Works on the phone (2026-12-29) |
| 61 | Read Claude's updates aloud while it works, with bridge ticket 46 (1.30.0) | Built (2026-12-29), to be tried on the phone |
| 62 | Show and say that the Mac tab is compacting the conversation (1.31.0) | Built (2026-12-29), to be tried on the phone |
| 63 | A line in the chat where the conversation was compacted (1.31.1) | Built (2026-12-29), to be tried on the phone |
| 64 | The neon of Anothertask on the whole app, and a new "On the Mac" screen (1.32.0) | Built (2026-12-29), to be tried on the phone |
| 65 | The home list shows at once when a Mac tab starts or stops working (1.33.0) | Built (2026-12-29), to be tried on the phone |
| 66 | Talk mode answers sooner, and never hears itself (1.34.0) | Built (2026-12-30), to be tried on the phone |
| 67 | Parakeet writes during the pause, so nothing waits after it (1.34.1) | Built (2026-12-30), to be tried on the phone |
| 68 | Talk mode sends nothing when nothing was said (1.34.2) | Built (2026-12-30), to be tried on the phone |
| 69 | The app sends its events for one timeline on the Mac (1.35.0) | Built (2026-12-30), to be tried on the phone |
| 70 | Words never wait for a loading engine; the voice uses two cores (1.35.1) | Built (2026-12-30), to be tried on the phone |
| 71 | Talk mode: unheard answers are kept, long waits are spoken, words use the whole bar (1.36.0) | Built (2026-12-30), to be tried on the phone |
| 72 | A finished sentence is sent after 1.5 s of silence (1.36.0) | Built (2026-12-30), to be tried on the phone |
| 73 | Ryan starts sooner, no early texts while Parakeet loads (1.36.1) | Built (2026-12-30), to be tried on the phone |
| 74 | A question is said once, never when it is gone; taps are in the timeline (1.36.1) | Built (2026-12-30), to be tried on the phone |
| 75 | Shorter silences before sending: 1.2 s, and 1.8 s over Claude (1.36.1) | Built (2026-12-30), to be tried on the phone |
| 76 | Settings for the wait before sending (1.37.0) | Built (2026-12-30), to be tried on the phone |
| 77 | Talking while Claude works adds, only "stop" stops (1.37.0) | Built (2026-12-30), to be tried on the phone |
| 78 | The voice is prepared ahead; Parakeet loads with the app (1.37.0) | Built (2026-12-30), to be tried on the phone |
| 79 | A long explanation is not sent at the first full stop; why a turn ended is traced (1.37.1) | Built (2026-12-30), to be tried on the phone |
| 80 | Ready sounds for short first sentences, and the voice makes first what is said first (1.38.0) | Built (2026-12-30), to be tried on the phone |
| 81 | Parakeet writes a long turn in parts (1.38.0) | Built (2026-12-30), to be tried on the phone |
| 82 | Only sound that was played counts as an echo (1.38.0) | Built (2026-12-30), to be tried on the phone |
| 83 | Talk mode goes on behind Waze, Maps or a locked screen (1.39.0) | Built (2026-12-31), to be tried on the phone |
| 84 | Half written and misheard short echoes are not Ken (1.39.0) | Built (2026-12-31), to be tried on the phone |
| 85 | One mic serves every turn behind another app (1.39.1) | Built (2026-12-31), to be tried on the phone |
| 86 | A new turn never keeps words of the one before (1.39.1) | Built (2026-12-31), to be tried on the phone |
| 87 | Cutting in works again after an app switch (1.39.1) | Built (2026-12-31), to be tried on the phone |
| 88 | One mic for the whole talk, with echo cancelling on a speaker (1.40.0) | Built (2026-12-31), to be tried on the phone |
| 89 | A first wrong guess at the phone's voice is not Ken (1.40.0) | Built (2026-12-31), to be tried on the phone |
| 90 | Commands left running in a Mac tab show on the card and in the chat (1.40.1) | Built (2026-12-31), to be tried on the phone |
| 91 | Cutting in as the voice ends keeps his words, and needs two words on a clean mic (1.40.2) | Built (2026-12-31), to be tried on the phone |

## Phase 1: no secrets, safe by default

### Ticket 1 - CI hygiene and ESLint

Objective:

- Lint runs locally and in CI, and the workflow follows the hygiene rules.

TDD work:

- No product code. Add `eslint-config-expo`, an ESLint config and a `lint`
  script; fix what it reports.

Edge cases:

- Generated folders (`ios/`, `coverage/`) are not linted.

Acceptance criteria:

- `.github/workflows/test.yml` has `permissions: contents: read`, a
  concurrency group with cancel-in-progress, `timeout-minutes`, npm caching,
  and runs lint, `tsc --noEmit` and jest on push and PR to `master`.
- `npm run lint`, `npm run typecheck` and `npm test` pass.

### Ticket 2 - Domain gateways and adapters

Objective:

- Screens and hooks talk to interfaces, not to `fetch`.

TDD work:

- Add `src/lib/domain` (types, a `BridgeGateway` and a `KeyStore`
  interface) and move `src/api` into `src/lib/adapters` as the HTTP
  implementation. Hook tests inject a fake gateway. The existing tests are
  the safety net; add tests for the fake injection path.

Edge cases:

- The OpenAI and TTS calls that bypassed the client go through the gateway
  too.

Acceptance criteria:

- No `fetch` or `XMLHttpRequest` outside `src/lib/adapters`. All tests pass.

### Ticket 3 - Connect screen, Keychain, HTTPS only

Objective:

- The URL and key are entered once and stored in the Keychain; nothing
  secret is in the bundle.

TDD work:

- Failing tests: with an empty store the app opens on the Connect screen;
  a valid URL and key are checked against `/auth/verify`, saved with
  `expo-secure-store` (when unlocked, this device only), and the session list
  opens; an `http://` URL is rejected unless the host is `localhost`,
  `127.0.0.1`, a `100.x` Tailscale address or ends in `.ts.net`; a wrong key
  shows a clear message; Settings has "Change connection" and "Forget".
  Pure URL rules live in `src/lib/utils` with unit tests.
- Then remove `EXPO_PUBLIC_BRIDGE_URL` and `EXPO_PUBLIC_CODER_KEY` from the
  code and `.env.example`.

Edge cases:

- Pasted values with spaces or a trailing slash. Key paste from Universal
  Clipboard. Keychain read failure.

Acceptance criteria:

- `expo export` output contains no key and no bridge URL (checked by a test
  script in CI on a dummy `.env`).

### Ticket 4 - OpenAI through the bridge

Objective:

- The OpenAI engines keep working with no OpenAI key on the phone.

TDD work:

- Failing tests with a fake gateway: OpenAI transcription posts base64 audio
  to `/transcribe` and returns its text; OpenAI speech posts to `/tts` with
  `engine: "openai"`; a 503 shows "OpenAI is not set up on the bridge" and
  falls back to the next engine.
- Then remove `EXPO_PUBLIC_OPENAI_API_KEY` from the code and `.env.example`.

Edge cases:

- Recordings over the 25 MB cap are refused before upload.

Acceptance criteria:

- No direct call to `api.openai.com` remains in the app.

### Ticket 5 - Voice safety

Objective:

- Hands-free mode never starts by accident and never hears itself.

TDD work:

- Failing tests: barge-in defaults to off; hands-free starts only on a long
  press, is disabled while the chat is loading, and has a look distinct from
  the mic.
- Then the code; fix the comment that disagreed with the default.

Edge cases:

- A user who had turned barge-in on keeps that choice.

Acceptance criteria:

- The CHANGELOG states the defaults.

### Ticket 6 - Streams that never get stuck

Objective:

- A dropped stream or a failed poll always recovers.

TDD work:

- Failing tests with fake timers: leaving the chat aborts the stream and
  stops polling; a stream with no data for 60 s switches to catch-up; a failed
  poll retries with backoff instead of stopping; refresh during a turn
  restarts catch-up; catch-up keeps older loaded pages; `loadOlder` can never
  append the same page twice.
- Added with Ken's sync audit (2026-10-26): a running turn is followed live
  through `/resume/attach` (bridge ticket 20) instead of polled; a stream
  that drops after the bridge answered is an interruption, never a failed
  send that hands the message back; coming back to the foreground drops a
  text send's frozen stream and attaches fresh; the bar says "claude is
  working on the Mac" while the Mac works and "reconnecting" only when the
  bridge can't be reached.
- Then the code.

Edge cases:

- App backgrounded mid-turn, then resumed after the turn finished.

Acceptance criteria:

- No "syncing" state lasts after the bridge reports the turn as done.

### Ticket 7 - Hardening: downloads, audio files, errors, attachments

Objective:

- Small leaks and weak spots closed.

TDD work:

- Failing tests: model downloads go to a `.part` file, are checked by size
  and SHA-256 from a pinned URL, then moved, and are excluded from backup;
  recordings and reply audio are deleted after use; error messages never show
  the bridge URL; the bridge's `code` and `detail` are shown when present;
  session ids are URL-encoded; the SSE parser (now a pure util) handles CRLF
  and reports bad frames; attachments have a 40 MB total cap.
- Then the code.

Edge cases:

- A download interrupted halfway, then retried.

Acceptance criteria:

- All tests pass.

### Ticket 8 - Phase 1 audit

Objective:

- Close phase 1.

TDD work:

- List the inputs, states and error paths tickets 1 to 7 left untested, add
  tests for the real gaps, fix what they expose.

Edge cases:

- First launch with no network.

Acceptance criteria:

- All checks green locally and in CI.

## Phase 2: UI

### Ticket 9 - Markdown tables

Objective:

- Tables in replies render as tables.

TDD work:

- Failing parser tests: `|` rows with a separator line become a table block
  with header and cells; alignment colons are respected; a lone `|` in a
  sentence stays text. Then a monospace grid component in a horizontal
  ScrollView.

Edge cases:

- Uneven column counts, inline code and bold inside cells, very wide tables.

Acceptance criteria:

- The tables from the audit screenshots render correctly on device.

### Ticket 10 - Code blocks, quotes, nested styles, links

Objective:

- The rest of Claude's markdown renders correctly.

TDD work:

- Failing parser tests: code blocks keep indentation and scroll sideways
  instead of wrapping; `>` quotes become quote blocks; code inside bold
  renders as code; `[text](url)` and bare URLs become tappable links opened
  with the system browser. Then the renderer.

Edge cases:

- Unclosed code fences while a reply is still streaming.

Acceptance criteria:

- Long-press on a code block copies it.

### Ticket 11 - Settings sheet that always closes

Objective:

- The settings sheet can always be scrolled and closed.

TDD work:

- Failing tests: the backdrop and a swipe down close it; content scrolls;
  safe-area insets are used instead of fixed padding.
- Then the change (a native page sheet, or a capped ScrollView with a
  tappable backdrop).

Edge cases:

- The largest accessibility text size with Neural voices expanded.

Acceptance criteria:

- No setting is out of reach at any text size.

### Ticket 12 - Shared loading, empty and error states with Retry

Objective:

- One set of state components used by every async screen.

TDD work:

- Failing tests: list and chat errors show a Retry button that reloads and
  clears the error; an empty session shows an empty state; the list error no
  longer promises a pull-to-refresh it lacks (or gets one).
- Then shared components replace the copy-pasted blocks.

Edge cases:

- Retry while a retry is already running.

Acceptance criteria:

- No duplicated loading or error markup remains.

### Ticket 13 - Dark from launch to keyboard

Objective:

- No light system UI on a dark app.

TDD work:

- Snapshot-free tests where possible: the composer sets
  `keyboardAppearance="dark"`; config tests check `userInterfaceStyle` is
  dark and the splash color matches the theme.

Edge cases:

- The + attach menu and system alerts.

Acceptance criteria:

- No white flash on launch, checked on device.

### Ticket 14 - Contrast, text sizes, theme tokens

Objective:

- Readable text and one source for colors.

TDD work:

- A unit test checks the contrast ratio of each text color against its
  background is at least 4.5:1. Move all hex and rgba values into
  `theme.ts`, raise the smallest text to 12 pt, keep the list header on one
  line that shrinks to fit, let card details wrap.

Edge cases:

- Accessibility text sizes on the list header.

Acceptance criteria:

- No color literal outside `theme.ts`.

### Ticket 15 - VoiceOver labels

Objective:

- Every control is usable with VoiceOver.

TDD work:

- Failing tests: icon buttons require an `accessibilityLabel` (type level and
  test level); tabs announce their selected state; tap targets are at least
  44 pt.

Edge cases:

- Buttons whose label changes with state (mic recording, send while busy).

Acceptance criteria:

- Every button in the audit list has a label.

### Ticket 16 - Folded tool steps

Objective:

- Runs of tool steps take one quiet row.

TDD work:

- Failing tests: consecutive tool steps fold into one row such as "9 steps"
  with the totals, which expands on tap; a single step shows as is.

Edge cases:

- A turn that is only tool steps. Steps arriving while streaming.

Acceptance criteria:

- The audit's noisy transcripts show one row per run of steps.

### Ticket 17 - Session list: search, cleaner cards, live dot

Objective:

- Finding a session is fast.

TDD work:

- Failing tests: a search field filters by title and project through the
  bridge's `q` parameter with a short debounce; an empty result shows an
  empty state; the folder line is hidden when it is the home folder; sessions
  active in the last few minutes show a live dot.

Edge cases:

- Search while offline; clearing the search restores the list position.

Acceptance criteria:

- About twice as many cards fit on screen as before.

### Ticket 18 - Chat polish: your turns, times, jump to latest

Objective:

- Long transcripts are easy to scan.

TDD work:

- Failing tests: your turns have a tinted left edge; repeated "claude" labels
  merge; turns show their time; a jump-to-latest button appears when
  scrolled up, not only while streaming; the title wraps to two lines;
  dragging the transcript dismisses the keyboard; the header count matches
  the list.

Edge cases:

- Turns without timestamps in old transcripts.

Acceptance criteria:

- Checked on device against the audit screenshots.

### Ticket 19 - Speed on long chats

Objective:

- Streaming stays smooth in long transcripts.

TDD work:

- Failing tests: rows and markdown are memoized so a new chunk re-renders only
  the streaming turn (render counter in the test); parsed markdown is cached
  per message.
- Done in ticket 34 (1.13.0): memoized rows and markdown, the render
  counter test, batched streaming. What is left here is the check on the
  phone with the largest session.

Edge cases:

- A 7,000-message session.

Acceptance criteria:

- No visible stutter while a reply streams in the largest session.

### Ticket 20 - Phase 2 audit

Objective:

- Close phase 2.

TDD work:

- List what tickets 9 to 19 left untested, add the tests, fix what they
  expose. Re-take the audit screenshots and compare.

Edge cases:

- Largest text size on every screen.

Acceptance criteria:

- All checks green; Ken reviews on his iPhone.

## Phase 3: code health

### Ticket 21 - Logic out of screens and the settings sheet

Objective:

- Screens and the settings sheet only compose hooks and components.

TDD work:

- Move the session list loading into a `useSessions` hook and the settings
  work into a `useSettings` hook, with hook tests on fake gateways. Move
  `prettySize` and similar helpers into `src/lib/utils` with tests.

Edge cases:

- None new; behavior stays the same.

Acceptance criteria:

- `SettingsSheet.tsx` under 250 lines; no data loading in screens.

### Ticket 22 - Dependency hygiene

Objective:

- Dependencies are declared and current within SDK 57.

TDD work:

- Declare `expo-asset` and `expo-constants` as runtime dependencies, apply
  `npx expo install --check` patch updates, and strip the dev tools the
  sherpa TTS package lists as runtime dependencies with npm `overrides`
  where safe. Full suite plus a device build after.

Edge cases:

- The neural voice engine still works on device.

Acceptance criteria:

- `npm audit --omit=dev` critical count drops, or each remaining one is
  explained in the CHANGELOG.

### Ticket 23 - Final audit and release notes

Objective:

- Ready for Ken's review and a PR into `master`.

TDD work:

- Run everything (lint, typecheck, jest, Detox if available), review against
  the standards, fix or list what a reviewer could flag. Bump to 1.4.0,
  update README and CHANGELOG.

Edge cases:

- An install of the old build still works until the key is rotated.

Acceptance criteria:

- All checks green; app installed on Ken's iPhone and connected with the new
  key.

## Phase 4: files from the phone

### Ticket 24 - Files view

Objective:

- See, play, save and share the files the bridge shares, from a folder
  button beside refresh in the chat header (and in the list header), and by
  tapping a file path in Claude's replies.

TDD work:

- Failing tests: the hook opens the only root at once and shows a roots
  list when there are several; back closes the viewer, then goes up a
  folder, then to the roots list, then closes; a tapped chat path opens in
  the viewer or explains it is not shared; listing errors offer Retry; the
  viewer plays video, previews text and copies it, refuses to download
  big text, and reports share errors; paths in replies become links only
  when a handler is given.
- Then `api/files.ts`, `hooks/useFileBrowser.ts`, `FilesScreen`,
  `FileRow`, `FileViewer`, `lib/filePaths.ts` and
  `lib/files/fileActions.ts` (the only file touching native modules).

Edge cases:

- Auth goes in headers for images, video and downloads, never in a URL.
- Text over 1 MB is not previewed; Share still works.
- Saving to Photos asks for add-only access.

Acceptance criteria:

- New native modules: expo-video, expo-media-library, expo-sharing,
  expo-clipboard, mocked at the boundary in `jest.setup.js`.
- Checked by hand once on the iPhone: a reel plays, its cover shows, Save
  to Photos works, and the caption copies.

### Ticket 26 - PDF viewer in Files

Objective:

- PDFs open in place in the Files view (Ken, 2026-10-27: "i want pdf
  viewer for the files feature"), not only through Share.

TDD work:

- Failing tests: a PDF downloads to the cache and shows from the local
  copy; a failed download shows why and retries; a web view error offers
  Retry; a PDF over 100 MB is not downloaded; Share still works; other
  files still offer Share only.
- Then `PdfPane` in `FileViewer`, using the existing cached download.

Edge cases:

- The key goes in the download's headers, never in a URL, and the web
  view may load only the local `file://` copy.

Acceptance criteria:

- react-native-webview added with `npx expo install`; the link check shows
  0 missing; 313 tests pass. Version 1.7.0.

## Phase 5: one copy of a session

### Ticket 25 - Terminal tabs, held messages, Send anyway

Objective:

- Never start a second copy of a session that is working in a terminal tab
  on the Mac (2026-10-27, Ken: "it got duplicated agents"). Show that the
  tab is working, so Ken doesn't need to ask "still waiting?", keep its
  replies coming in, and offer Send anyway.

TDD work:

- Failing tests: opening a session whose terminal tab works keeps polling
  its transcript and stops when the tab is done; a send while it works goes
  to the bridge's queue, never a stream; a `queued` event moves the message
  from the chat to the queue with its reason; Send anyway calls the release
  endpoint and syncs again, and shows its error; the status bar says why a
  queue waits and offers Send anyway only then; the bar and the session
  card show "working in the Mac terminal" with running agents.
- Then the code in `api/sessions.ts`, `useChatSession`, `ChatStatusBar`,
  `SessionCard` and `ChatScreen`.

Edge cases:

- An older bridge sends no `terminal` or `held`: nothing changes.
- A tab that is open but quiet shows nothing, and a send streams as usual.

Acceptance criteria:

- 308 tests pass and the typecheck is clean. Version 1.6.0. Installed only
  when Ken says so, together with the bridge restart.

## Phase 6: sessions between the phone and the Mac

### Ticket 27 - New session from the phone, Open on Mac

Objective:

- Ken starts a session from the phone and continues it on the Mac, and
  opens any session in a new Mac terminal tab from the phone (bridge
  ticket 25).

TDD work:

- `src/lib/macSessions.ts`: the message for each Open on Mac result and
  the card for a session the phone just started.
- `useNewSession`: starts `/sessions/new/stream`, hands a card over on the
  `session` event and closes the stream (the first turn keeps running and
  the chat attaches to it), shows errors and gives the message back, one
  start at a time, closes on unmount.
- `useOpenOnMac`: calls `/open-on-mac` and says what happened in an alert.
- Screens: the + menu (New session, Resume on Mac), the pick banner and
  Cancel, the chat header button, the new-session form.

Edge cases:

- A tap while a phone turn runs answers `waiting`; the tab opens when the
  turn ends.
- The first tap may need macOS to allow the bridge to control iTerm; the
  alert shows osascript's message until then.

Acceptance criteria:

- 341 tests pass and `tsc` is clean. 1.8.0 installed 2026-11-05; 1.8.1
  the same day reworked the New session screen into a top-aligned form
  (the composer floated to mid-screen with the keyboard) and split the
  list header into a toolbar row and a large title.

### Ticket 28 - Face ID lock mode

Objective:

- Design agreed with Ken on 2026-11-08: the app asks for Face ID when it
  opens, and again when it comes back after 5 minutes or more away (a
  quick app switch doesn't ask). The iPhone passcode is the fallback.
- On by default, with a switch in Settings. Turning it off asks for Face
  ID first, so someone holding the unlocked phone can't switch it off.
- The app switcher shows a blank screen instead of the chats.

TDD work:

- `expo-local-authentication` at the SDK 57 version (`npx expo install
  --check`, then `scripts/ios_link_check.py`), `NSFaceIDUsageDescription`
  in app.json, the lock state in a hook with the module mocked in tests:
  locked at launch, unlocked after success, locked again after 5 minutes
  in the background, not after 1 minute, the switch needs Face ID to go
  off, a failed or cancelled check stays locked.

Edge cases:

- No paid Apple account or entitlement is needed; it is a native module,
  so it needs a rebuild and a new version.
- It protects the screens, not the key built into the app (ticket 3 does).
- A phone without Face ID or passcode set up: show why and stay usable.

Acceptance criteria:

- Order: after ticket 33 and tickets 3 and 4 (see "Next up").

### Ticket 29 - Talk to a running turn, queue actions

Objective:

- Two ways to send while Claude works, Now (into the running turn) and
  After this turn (the queue), plus Stop and Send now, Delete, Edit for
  queued messages (bridge ticket 26).

TDD work:

- `useChatSession`: "now" calls `/resume/inject` and shows the message
  as sent; a refused inject falls back to the queue with a notice;
  "after" always queues; `mergeSteers`; stop, send now, delete and undo,
  edit; a failed action keeps its error after the re-sync (a catch-up
  used to clear it at once).
- `Composer`: the switch only while busy with something typed, Now off
  with its reason, the clock icon for After, Stop while empty.
- `QueueTray`: Send now, Delete, long-press Edit, Send all now from two,
  the paused bar with Run queue, Undo, the sent-message states.

Acceptance criteria:

- 359 tests pass and `tsc` is clean. Installed as 1.9.0.

### Ticket 30 - Delete a session, long-press actions

Objective:

- Long-press a card for Open on Mac and Delete session (bridge ticket
  28), with two checks before anything is deleted.

TDD work:

- `isDeleteConfirmed`: DELETE in any case, trimmed; nothing else.
- The list: long-press shows the actions with Delete as destructive;
  the warning, then typing DELETE, calls the bridge and removes the
  card; a wrong word deletes nothing and says so.

Acceptance criteria:

- 363 tests pass and `tsc` is clean. Installed as 1.10.0.

### Ticket 31 - What runs on the Mac

Objective:

- A full-screen "On the Mac" view from the list toolbar with the running
  Bash commands per session (Stop asks first) and every open Claude
  process (bridge ticket 29).

TDD work:

- `formatDuration`; the screen lists commands with their meta and the
  Claude processes, says when nothing runs, stops only after the
  confirmation, and refreshes every 3 s while open.

Acceptance criteria:

- 368 tests pass and `tsc` is clean. Installed as 1.11.0.

### Ticket 32 - Stop a session wherever it runs

Objective:

- A Stop per working session in "On the Mac" (its turn, or its turn and
  all its commands), and the chat's Stop for a session working in a Mac
  tab (bridge ticket 30).

TDD work:

- The view's Stop offers both choices and reports what stopped
  (`describeStop`); a working session without commands still shows;
  the chat hook calls the session stop when a Mac tab works and the
  phone turn stop otherwise.

Acceptance criteria:

- 372 tests pass and `tsc` is clean. Installed as 1.12.0.

### Ticket 33 - Bridge over Tailscale

Status: Done (2026-11-30), in 1.14.0. Ken installed Tailscale on the Mac
and the iPhone on 2026-11-30 and chose Tailscale only, no ngrok fallback:
with NordVPN on, the app shows it can't reach the bridge.

Objective:

- The app reaches the bridge at its tailnet address (bridge ticket 31),
  so only Ken's own devices can talk to the Mac.

Work:

- `EXPO_PUBLIC_BRIDGE_URL` in `.env.local` becomes
  `https://<mac>.<tailnet>.ts.net`.
- The "can't reach the bridge" message says to check that Tailscale is
  on and no other VPN is (`UNREACHABLE_HINT` in `src/api/client.ts`).
  There is no Connect screen yet (ticket 3).

Acceptance criteria:

- Works on cellular with Tailscale on, shows offline with it off.
- Installed with a new minor version.

Installed as 1.14.0 on 2026-11-30. Phone turns reached the bridge over
Tailscale on home Wi-Fi with ngrok off; cellular not tried yet.

## Phase 7: speed

### Ticket 34 - Fast long chats: memoized rows, merge by index, local cache

Status: Done (2026-11-30). Bridge side: another_bridge ticket 35.

Objective:

- The app stays quick as chats grow (Ken, 2026-11-30: it feels slow).
  Measured causes: rows were not memoized and every streamed chunk redrew
  every loaded row; every catch-up poll replaced all ~50 turn objects even
  when nothing changed; opening the app or a chat always waited on the Mac
  behind a spinner.

Work:

- Rows: `TurnRow`, `Markdown`, `ToolLines` and `StreamingTurn` are
  memoized, and markdown is parsed once per text (a bounded cache). The
  chat list's props stay the same between renders, and the live reply
  reaches its header row through a context, so a chunk redraws only that
  row.
- Merge by index (`lib/turnList.ts`): a fetch keeps the Turn objects
  already on screen, adds new ones, and returns the same list when
  nothing changed, so the hook skips setState. Older pages from loadOlder
  stay and the paging cursor stays right.
- Catch-up sends `after` = the newest index on screen. Empty: no change.
  Contiguous: merged. A hole (more than a page arrived): the page replaces
  the list and paging resets. No `after` echo (older bridge): the full
  page merges by index.
- Streamed text is batched to about 10 updates a second
  (`lib/streamThrottle.ts`) and flushed at once on done, a drop and Stop.
- Local cache (`lib/localCache.ts`, AsyncStorage): per chat the newest 50
  turns plus paging, for the 20 most recently opened chats, and the last
  session list. Opening shows it at once and refreshes in the background;
  the spinner only shows without it. Corrupt or old-format entries are
  ignored and removed. Deleting a session removes its kept chat. Session
  list state moved into `hooks/useSessionList.ts`.

TDD work:

- Merge by index: identity kept, no-op when unchanged, contiguous add,
  gap replace, older-bridge page, optimistic row, overlapping older page.
- Cache: store, read back from storage, eviction at 20, corrupt and
  old-format entries ignored, delete, storage failures.
- Stream throttle: batching, flush, cancel; in the hook, done shows the
  whole reply before the transcript swaps in.
- Catch-up sends `after`; a quiet poll leaves the list untouched; a
  screen-level render counter shows that chunks and quiet polls redraw no
  row.

Edge cases:

- A send made while the kept chat is still being read keeps its row.
- A late (stale) page never drops newer turns already on screen.
- The chat kept on the phone is only overwritten when a fetch changed
  the list, so a quiet poll writes nothing.

Acceptance criteria:

- 431 tests pass and `tsc` is clean. Version 1.13.0.


### Ticket 35 - Light file lists and one request per check

Status: Done (2026-11-30), in 1.14.0. Bridge side: another_bridge ticket 36.

Objective:

- Each 44-point thumbnail in the Files view downloaded the whole image
  (typical 175 KB, up to 6 MB) on every visit, and a catch-up check made
  two requests (status, then messages), each 0.4 to 0.6 s through ngrok.

Work:

- `thumbSource` (`src/api/files.ts`) points rows and folder covers at
  `/files/thumb`, with the file's mtime as `v` (a folder cover uses
  `preview_modified`) and `cache: 'force-cache'`, so iOS keeps the
  thumbnail until the file changes. Without a known mtime (a path opened
  from a chat) there is no `v` and no forced cache.
- The image viewer shows the thumbnail at once and the full image over it;
  the thumbnail goes when the full image has loaded.
- The catch-up check asks `fetchMessages(..., after, withStatus)` and uses
  the `status` in the page; an older bridge leaves it out and the status
  is asked for separately.

Tests: `src/api/__tests__/files.test.ts` (URLs, versions, cache only with
a version, plain video source), `FileViewer` (thumbnail first, then the
full image; no cache without a version), `FilesScreen` (folder cover is a
versioned thumbnail), `useChatSession.sync` (one request with the status,
a running status keeps the chat busy, the older-bridge fallback), and
`sessions` (`with_status=true`).

Acceptance criteria:

- 442 tests pass and the typecheck is clean.

### Ticket 36 - Tables and full markdown in replies, also while streaming

Status: Done (2026-12-05), in 1.14.1. Ken: "Streamed AI Reply Markdown not
Rendering Properly or tables built with | and - _ kinda not shown
properly on mobile fix it".

Objective:

- Tables showed as raw `|` and `---` text folded into one paragraph. The
  live reply was plain text, so `**` and pipes showed until the turn
  ended. Rules, quotes, links, nested and task lists, `_` emphasis and
  `~~~` fences were not parsed either.

Work:

- `src/lib/markdown.ts`: GitHub-style tables (alignment, optional outer
  pipes, `\|`, pipes inside code kept, short rows padded, `<br>` as a line
  break), rules, block quotes (parsed again inside), list indent and task
  boxes, list continuation lines, links, strikethrough, `_` and `__`
  emphasis with word-boundary rules (snake_case and paths stay text),
  `***`, escapes, `~~~` and longer fences, indented fences, closing `#`s
  on headings. Inline parsing is now a small scanner instead of one regex.
  `displayWidth` and `columnChars` size table columns in monospace
  characters (CJK and emoji count two). No `\p{...}` regex classes, which
  Hermes may not support.
- `src/components/Markdown.tsx`: a table is a grid of fixed-width columns
  (longest cell, at most 28 characters, longer cells wrap) inside a
  sideways ScrollView; links open in Safari or, for a file path, in Files.
  Bold and italic text is parsed again, so code inside bold draws as code.
- `StreamingTurn` renders `<Markdown live />`, which parses each new text
  without filling the parse cache with drafts.

Tests: `markdown.test.ts` (tables, rows, rules, quotes, lists, tasks,
inline marks, fences, widths), `Markdown.test.tsx` (grid with no pipes
left, rule and quote, task boxes and nesting, code in bold, links),
`StreamingTurn.test.tsx` (a half-sent table while streaming), and the
render-count test now counts saved turns only.

Checked on 206 real replies with tables from Ken's transcripts: 211 tables
found, none left as raw text, 19 ms to parse them all.

Acceptance criteria:

- 463 tests pass and the typecheck is clean.

### Ticket 37 - Code blocks scroll sideways instead of wrapping

Status: Done (2026-12-16), in 1.14.2. Ken: "when showing code, show in a
scrollable horizontal container instead of breaking the lines into
multiple one".

Objective:

- A code line wider than the screen wrapped onto the next line, so
  trailing comments broke away from their code and lost their alignment.

Work:

- `src/components/Markdown.tsx`: a code block is a sideways ScrollView
  with the box styles; the padding sits on the scrolled content so a long
  line's end scrolls fully into view. Chat replies, the live streaming
  reply and markdown files in Files all use it.

Tests: `Markdown.test.tsx` (a long code line sits in a sideways scroll,
unchanged).

Acceptance criteria:

- 464 tests pass and the typecheck is clean.

### Ticket 38 - Talk mode: spoken answers, clear steps, never silent

Status: Done (2026-12-24) in 1.15.0, with bridge ticket 38; installed
2026-12-25. Ken: "the talkback experience is too bad ... only talk worth things
replied (no formula ... code or math) ... add ui ux that signals where you
are, if listening, sending, replying" and "talkback mode not replying on
phone".

Objective:

- Talk mode says a short spoken answer and shows the rest; it never goes
  quiet without saying why; the screen always says which step it is on.

Audit (what was wrong):

- The reader spoke every sentence of the streaming reply outside code
  fences, so lists, formulas and paths were read out, and the SPEECH
  summary was then skipped because something had been spoken.
- Barge-in was on by default and the mic stayed open while Claude
  thought. Claude did write SPEECH lines (seen in the transcripts, Ken
  using it in the car), but any noise above -35 dB moved the loop to
  listening, so the reply was never spoken.
- Leaving talk mode mid-reply left the reader cancelled, muting the next
  reply. A failed send left the bar on "Thinking" forever. Auto-lock
  suspended the app mid-turn. A fixed -35 dB threshold kept the mic open
  in a car until the 3 minute cap.
- The "[voice mode: ...]" note was appended to Ken's message, so it showed
  in the chat and in the Mac session.

Work:

- `spoken: true` on `/resume/stream` and `/resume/queue` (bridge adds the
  spoken-reply note to the system prompt); the suffix is gone and
  `stripVoiceSuffix` hides it on old turns.
- `lib/voice/speechReply.ts`: SPEECH paragraphs (multi-line, incomplete
  while streaming), a plain-sentence fallback, spoken send errors.
  `streamReader.ts` reads only SPEECH sentences, waits on a trailing "3.",
  flushes the tail at the end, and queues announcements.
- `useVoiceConversation.ts`: no mic while thinking, barge-in only while
  speaking (default off), cues, keep-awake, mic level, caption, `fail`,
  `announce`, fresh reader per send, background-capable audio session.
- `silenceDetector.ts`: optional calibration (450 ms) sets the bar 10 dB
  over the room's quietest level, never below -35 dB.
- `ConversationPill.tsx`: the step track and per-step detail;
  `Markdown.tsx` shows the SPEECH paragraph as its own row.
- `lib/voice/cues.ts` with four generated WAV cues in `assets/earcons/`,
  plus `expo-haptics` and `expo-keep-awake` as direct dependencies.

Check on the phone: talk in the car and at home; the reply is spoken
(only the short part); the bar shows each step; a lock by hand keeps
working; turning on barge-in in Settings doesn't cut the reply by itself.

### Ticket 39 - See and pick the model

Status: Done (2026-12-25) in 1.15.0, with bridge ticket 39; installed
2026-12-25. Ken: "add a way to select models and current model used by the phone".

Work:

- `components/ModelPicker.tsx`: the chip and its sheet, used in the chat
  header and on the new-session form. The list loads when the sheet opens.
- `useChatSession`: `model` (from `/resume/status`) and `pickModel`. An
  older bridge sends no model, and the chip stays hidden.
- `newSessionStream` sends `model` only after a pick.

### Ticket 40 - Zoom, turn and full screen for photos and videos

Status: Done (2026-12-26) in 1.16.0. App only, no bridge change. Ken: "so
i can zoom and rotate image or video when seeing them, i want horizontal
mode for video since many 1080p".

Work:

- `lib/media/rotation.ts`: which way to open, sizes and safe edges when
  turned.
- `components/ZoomArea.tsx`: iOS's own scroll view zoom, plus double tap.
- `components/MediaViewer.tsx`: the stage, its Rotate and Full screen
  buttons. Full screen grows the same view (`FilesScreen` hides its header)
  instead of opening a second one, where a paused video stayed black.
- `components/VideoControls.tsx`: the play bar.

Decision: the app stays locked to portrait and the viewer turns its own
content. Real landscape needs a new native module and every other screen
locked by hand, and would not work with the rotation lock on. The cost:
tilting the phone does nothing by itself; the button and the automatic
turn for wide media do the work.

### Ticket 41 - Phone and Synced chat modes

Status: Built (2026-12-28) in 1.17.0, with bridge ticket 40. Ken: "i prefer
typing into iTerm so when i go to the mac i can see in the actual session
typed my things", then "phone vs synced, add explanation to each mode".

Work:

- `lib/chatMode.ts`: the choice per chat, kept on the phone. Not picked =
  Synced when a tab is open, else Phone. The first Synced message pins it,
  so closing the tab on the Mac doesn't change the mode.
- `components/ChatModePicker.tsx`: the label, the two explanations and the
  connectors switch.
- `useChatSession`: a Synced message always goes to the bridge's queue
  with `synced`, never to a stream. "Now" while the tab works sends
  `force`. The transcript is read every 2.5 s while the tab works or a
  message waits, every 10 s while it is quiet. A message sent before the
  first status waits for it, so it can't take the wrong way.
- `ChatStatusBar`: one line per reason a message waits, plus the tab's
  screen for a question.
- The model sheet is read only in Synced: the tab has its own model.

Decision: talk mode always uses Phone, since it speaks the reply while it
streams. Answering a question in the tab from the phone is not built.

### Ticket 59 - "Apple failed" after a reply must not stick

Objective:

- Ken, 2026-12-29: after a reply, the next turn said "Apple failed, so
  Whisper writes your words". Closing and opening talk mode fixed it.

Cause, read in the code and in expo-speech-recognition 56.0.1 (not
measured on the phone, there is no log there):

- Every listener hears every recognition. `abort()` sends an "aborted"
  error and later an "end". The mic that listens for an interruption is
  aborted when Ken's turn starts, and its signals can arrive while the next
  recognition opens.
- `liveCapture` took that "aborted" for its own error and refused to open.
  `appleTranscriber` took the late "end" or "aborted" for the end of its
  file and returned nothing, so the router went on to Whisper.
- One refused start set `liveOff` for the whole talk, and "Apple failed"
  stayed until the engines were checked again (talk mode opened).

TDD work:

- `liveCapture`: an "aborted" while opening is ignored.
- `appleTranscriber`: only an "end" or a result after its own "start"
  counts; "aborted" never ends it. New test file.
- `useVoiceConversation`: two bad starts in a row (`LIVE_TRIES`) before the
  recorder takes the rest of the talk; a turn sent from live words resets
  the count.
- `engineStatus`: "X failed" is dropped when X writes again
  (`reportWriting`), or when Apple's live words were sent
  (`reportLiveWrote`). "isn't downloaded" and "no key" stay.

Edge cases:

- A real error while opening (audio-capture, not-allowed) still refuses.
- The opening timeout still refuses, and counts as one bad start.

Acceptance criteria:

- After several replies in a row the pill never shows "Apple failed" by
  itself, and Apple's live words keep going out. To be tried on the phone.

### Ticket 60 - Parakeet v3 on the phone

Objective:

- A free, on-device engine more accurate than Whisper small for Ken's
  English and Spanish. iPhone 12 Pro Max (A14, 6 GB).

Design:

- `modules/parakeet`: a local Expo module (Swift). It depends on the
  FluidAudio pod 0.7.x, which on iOS ships speech recognition only, so no
  second espeak beside the Neural voices. `isDownloaded`, `download` (with
  `progress` events counted from the bytes on disk, since FluidAudio
  reports none), `transcribe(uri)`, `remove`. The model lives in the app's
  Application Support folder.
- FluidAudio needs iOS 17: `expo-build-properties` sets
  `ios.deploymentTarget` 17.0. In the existing `ios/` folder (not
  prebuilt again) `Podfile.properties.json` and the project's
  `IPHONEOS_DEPLOYMENT_TARGET` were changed by hand, then `pod install`.
- `lib/transcription/parakeetModel.ts` and `parakeetTranscriber.ts` follow
  the Whisper pair. The engine type, preference, router, engine status,
  downloads and Settings know `parakeet`. Fallback order: parakeet,
  whisper, apple, openai.
- The official React Native wrapper (@fluidinference/react-native-fluidaudio
  0.1.0) was not used: old bridge architecture only, and it brings
  diarization and voices the app doesn't need.

TDD work:

- Model: ready without download, download with progress, failed download,
  no native module, remove.
- Transcriber: writes, skipped without the model, null on error or empty.
- Router order, preference round trip, engine status, Settings tab and
  download states.

Edge cases:

- A build without the native module: the tab says so and Apple writes.
- Parakeet has no Japanese and takes no language setting or word list.
- In talk mode Apple still shows the live words; Parakeet writes the final
  text within `FINAL_TEXT_MS`, else the live words go out.

Acceptance criteria:

- Settings shows Parakeet, downloads the model with progress, and a turn
  is written by it. To be tried on the phone: speed on the A14 and the
  first load of the model.

## Optional, not scheduled

- QR code pairing from the Mac.
- New E2E flows, only after Ken approves.

## Verification commands

```bash
npm install
npm run lint
npm run typecheck
npm test
npx expo run:ios --device <udid> --configuration Release
```
