# another_bridge_mobile

A terminal-styled iOS client (Expo / React Native) for [another_bridge](https://github.com/kenruizinoue/another_bridge). Browse the Claude Code sessions on your Mac from your phone, read any conversation, and continue it: your message runs `claude --resume` on the Mac and the reply streams back token by token, with image and file attachments supported.

Attachments work two ways: images are sent inline so Claude sees them, while files (PDF, txt, csv, md, json, code) are saved on the Mac and Claude reads them with its own Read tool. That means a 15MB CSV never inflates the prompt, and the file stays available for follow-up turns. Requires another_bridge 0.2.0 or newer.

Voice input: the mic button dictates into the composer (the transcript is never auto-sent, you review it first). Four engines with automatic fallback, picked in the in-app settings: Apple on-device speech (default, free, offline), on-device multilingual Whisper small (one-time 466MB model download), on-device Parakeet v3 (one-time 480MB model download, English and Spanish, no Japanese; the app's own native module in `modules/parakeet`, needs iOS 17), or the OpenAI cloud API if you set `EXPO_PUBLIC_OPENAI_API_KEY` in `.env.local`. The dictation language (English or Spanish) is also a setting and is passed explicitly to every engine, so accuracy doesn't depend on auto-detection.

Built for one person and one Mac. No accounts, no backend of its own. The only server is the bridge you run yourself.

## How it works

The app is a thin client over the bridge's session API (all requests authenticated with the `X-Coder-Key` header):

- `GET /sessions` lists session cards (title, project, message count)
- `GET /sessions/{id}/messages` pages through a transcript, newest first; catch-up passes `after` to get only the newer turns (needs a bridge with ticket 35; older bridges send the latest page)
- `POST /sessions/{id}/resume/stream` continues a session, streaming the reply as SSE
- `POST /sessions/{id}/resume/queue` queues a message server-side while a turn is already running
- `GET /sessions/{id}/resume/status` tells a reconnecting client whether a turn is still running
- `GET /sessions/{id}/resume/attach` streams the rest of a running turn to a client that came back (needs a bridge with ticket 20)

The Mac's transcript is the source of truth. If the stream drops (phone locked, network change, app killed, chat left), the app never re-sends: it re-syncs from the transcript and attaches to the rest of the turn, so the reply keeps streaming. With an older bridge it polls the status endpoint until the reply lands.

The phone keeps the last view of each chat (newest 50 turns, 20 most recently opened chats) and of the session list in AsyncStorage, so opening shows it at once while the Mac refreshes it in the background. Fetched turns merge by index, so rows already on screen never redraw.

## Setup

1. Run [another_bridge](https://github.com/kenruizinoue/another_bridge) on your Mac and note its URL and `ANOTHER_CODER_API_KEY`.
2. Clone this repo and install:

   ```bash
   npm install
   ```

3. Configure the environment:

   ```bash
   cp .env.example .env.local
   # set EXPO_PUBLIC_BRIDGE_URL and EXPO_PUBLIC_CODER_KEY
   ```

4. Run it:

   ```bash
   npx expo run:ios                 # iOS simulator (bridge URL: http://localhost:8000)
   npx expo run:ios --device        # a real iPhone (bridge URL: your Mac's LAN or Tailscale IP)
   ```

That's it. The session list should show your Claude Code conversations; tap one to read or continue it.

## Security notes

- `EXPO_PUBLIC_*` vars are inlined into the JS bundle at build time. Anyone with the built app binary can extract the key, so treat it as low-secret: fine for a personal tool on your own phone, not for distribution.
- Point `EXPO_PUBLIC_BRIDGE_URL` at the Mac's Tailscale address (`https://<mac>.<tailnet>.ts.net`, served by `tailscale serve`; bridge ticket 31), never plain HTTP over the open internet. Tailscale must be on in the phone, and iOS runs one VPN at a time. The key travels in a header on every request.
- Read the bridge's [threat model](https://github.com/kenruizinoue/another_bridge/blob/main/docs/SECURITY.md) before exposing it beyond localhost.

## Architecture

```
App.tsx                     two screens, one bit of state (no navigation lib)
src/
  api/
    client.ts               fetch wrapper + XHR-based SSE reader, auth header, error mapping
    sessions.ts             typed endpoint wrappers
    types.ts                wire types, mirror the bridge's dataclasses
  hooks/
    useChatSession.ts       conversation state machine: paging, streaming, queue, catch-up
    useSessionList.ts       the session list: kept list first, then the Mac's
    useAttachments.ts       image picking + downscale/JPEG-compress to base64
  screens/
    SessionListScreen.tsx   the card list
    ChatScreen.tsx          layout + wiring only; logic lives in the hooks
  components/               presentational: Composer, ChatStatusBar, StreamingTurn,
                            TurnRow, Markdown, ToolLines, SessionCard, GlassIconButton
  lib/
    markdown.ts             dependency-free markdown subset parser (pure, testable)
    turnList.ts             merge fetched turns by index, paging (pure)
    streamThrottle.ts       batches streamed text to about 10 updates a second
    localCache.ts           chats and session list kept on the phone
    time.ts                 relative timestamps
  theme.ts                  design tokens (terminal palette, mono font, spacing)
```

Conventions: screens hold no business logic, API calls only happen in `src/api`, and rendering stays dependency-free (the markdown renderer is a small hand-rolled subset, not a library).

## Testing

```bash
npm run typecheck    # tsc --noEmit
npm test             # unit + integration (jest-expo + Testing Library)
```

Unit tests cover the pure layers (markdown parser, relative time, the SSE frame parser, stream event dispatch). Integration tests exercise the real `useChatSession` state machine and both screens with the API module mocked at the seam: live streaming, the busy-queue path, and send rollback.

E2E runs with Detox against a mocked bridge server (`e2e/mockBridge.js`), so no real bridge, Claude, or network is involved:

```bash
brew tap wix/brew && brew install applesimutils   # one-time
npm run e2e:build    # Release simulator build, mock URL baked in
npm run e2e:test     # list → open → send → streamed reply → back
```

Note: Detox 20.x officially supports React Native up to 0.84; this project is on 0.86, where it works but is not officially covered yet.

CI (`.github/workflows/test.yml`) runs typecheck + unit/integration tests on every push and PR.

## License

MIT, see [LICENSE](LICENSE).
