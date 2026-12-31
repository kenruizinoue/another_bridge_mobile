# Changelog

All notable changes to this project are documented here. The format is
based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the
project adheres to [Semantic Versioning](https://semver.org/).

## [1.40.2] - 2026-12-31

### Fixed

- Ken's words were dropped when the voice ended by itself just as he cut in
  (ticket 91). The mic that heard them goes on now.

### Changed

- With echo cancelling on, two words cut in after 0.2 s, instead of three
  after 0.4 s.
- The timeline shows how loud the mic was in each second the phone talked
  (`talk.over-levels`).

## [1.40.1] - 2026-12-31

### Fixed

- A session with a command still running in the background (an install, a
  server) looked idle (ticket 90). Its card now keeps the light, and the chat
  says how many commands run. Messages still go in at once. Needs the bridge of
  the same day.
- Echo cancelling gave up 0.6 s into the talk (ticket 88): turning it on stops
  the mic once, and a new mic was made each time. The same one starts again now.

## [1.40.0] - 2026-12-31

### Changed

- Talk mode has one mic, open for the whole talk, in front and behind other
  apps (ticket 88). Before, the app opened a new one for every turn in front.
- With the sound on the iPhone's speaker or CarPlay, that mic takes the phone's
  own voice out, so Ken's words come through while it talks.

### Fixed

- He couldn't cut in behind Waze: the phone's voice covered his, and none of
  his words were written.
- A first wrong guess at the phone's own sentence was taken for his (ticket 89).
  While the phone talks, his words now have to stay for 0.4 s; "stop" still
  works at once.

## [1.39.1] - 2026-12-31

### Fixed

- Behind Waze only the first turn was heard (ticket 85): iOS refused the mic of
  every next one. One mic now stays open there and serves all of them, also to
  talk while Claude works.
- "I'm on it" still came back as "I'm almost" and was sent, over and over
  (ticket 84): Apple gives the same words again seconds later, and by then they
  counted as his.
- After an app switch while Claude worked, he couldn't cut in by voice until
  the next turn (ticket 87).
- After a long turn, the next one could begin with the words of the one before
  (since 1.38.0, ticket 86). Each turn's recording now has another name.

## [1.39.0] - 2026-12-31

### Added

- Talk mode goes on behind Waze, Maps or a locked screen (ticket 83). iOS opens
  no mic from the background, so a small native module holds one from the moment
  the app is left. Settings has a switch, and it ends after 30 minutes without
  a word.

### Fixed

- The phone sent its own voice as his message twice (ticket 84): a half written
  "stops" counted as his "stop", and "I'm on it" came back as "I'm almost".

## [1.38.0] - 2026-12-30

### Added

- Sixteen short first sentences ("Got it.", "Let me check.") have a ready sound
  (ticket 80), so the voice starts at once when Claude uses one.

### Changed

- In a long turn Parakeet keeps what it wrote up to a pause and only writes the
  rest (ticket 81). It used to write the whole recording again at every pause.
- The voice waits less for its second piece after a full sentence, and no
  longer looks at its files before every sentence.

### Fixed

- The first words came up to 7 s late when a long text was prepared before
  them (since 1.37.0, ticket 80).
- Words of his that the phone was about to say were taken for its own voice
  (ticket 82). Only what was really played counts now.

## [1.37.1] - 2026-12-30

### Fixed

- A long explanation was sent at the first full stop (ticket 79). After 15 s of
  talking, and while Claude works, the longer wait from Settings counts. A turn
  can last 10 minutes, not 3.

### Added

- The timeline says why each turn ended (`talk.end`).

## [1.37.0] - 2026-12-30

### Added

- Settings say how long to wait before sending (ticket 76): after a finished
  sentence, 1 s by default, and after a pause in the middle, 2.5 s.

### Changed

- Talking while Claude works adds to it and Claude goes on (ticket 77). It used
  to stop Claude. Only "stop", alone or as the first word, does that now.
- The voice starts sooner (ticket 78): in Synced on the first sentence while
  the rest is written (bridge ticket 55), and what comes next is made while
  the one before plays.
- The model that writes the words loads when the app opens.

## [1.36.1] - 2026-12-30

### Changed

- Ryan starts sooner (ticket 73): long pieces near the start of a reply are cut
  at a comma, so the first one isn't held back by a slow second one.

- Words are sent sooner (ticket 75): 1.2 s after a finished sentence instead of
  1.5 s, and 1.8 s instead of 2.5 s when Ken talks while Claude works.
- Taps are in the timeline: every round button, talk mode's buttons, and each
  answer to a question with what came of it (ticket 74).

### Fixed

- A question from the Mac is said once, not again and again, and never after it
  is gone (ticket 74, bridge ticket 54).
- While Parakeet loads, it isn't asked for early texts. Nine piled up and were
  written after the message had gone out.

## [1.36.0] - 2026-12-30

### Added

- Talk mode is never silent for long (ticket 71): after 9 s without a word the
  phone says it is being worked on, and then every 45 s how long it has been.

### Changed

- A finished sentence is sent after 1.5 s of silence instead of 2.5 s (ticket
  72). Parakeet, which writes in the pause, tells by the full stop; an open
  sentence still gets 2.5 s.
- The talk bar gives the words its whole width, in bigger letters, with about
  twice as many at once. The steps are a thin line, and icon, title, mic level
  and close share one row.

### Fixed

- In Synced, an answer that arrived while Ken was already talking was thrown
  away. It is said first now, and Claude isn't stopped for nothing.

## [1.35.1] - 2026-12-30

### Fixed

- The first message after an install waited 16 s for Parakeet, which was still
  loading (ticket 70). While an engine isn't ready the live words go out.

### Changed

- The neural voice is made on two cores instead of one, to start sooner.

## [1.35.0] - 2026-12-30

### Added

- The app writes down what it does and when, and sends it to the bridge
  (ticket 69, bridge ticket 52): requests, the chat's state, and in talk mode
  the words heard, each engine and its time, the echo check and the voice.
  With the bridge's own steps it makes one timeline on the Mac. When the Mac is
  away the last events are kept and sent later.

## [1.34.2] - 2026-12-30

### Fixed

- Talk mode could send a message when Ken said nothing (ticket 68). A noise
  ended the turn, the chosen engine rightly wrote nothing, and the next engine
  was asked and made something up ("[typing sounds]"). Nothing heard is now
  final, and described sounds or a hum are not sent.

## [1.34.1] - 2026-12-30

### Changed

- No more waiting at "Writing down what you said" with Parakeet (ticket 67).
  It writes the words while Ken pauses, and again if he goes on, so they are
  ready as his turn ends. Before, it began only after Apple's recognizer had
  closed.

## [1.34.0] - 2026-12-30

### Changed

- Talk mode answers sooner (ticket 66). With Whisper or Parakeet chosen, the
  words go out as soon as they are written, without the 2 s countdown, as with
  Apple. Parakeet loads when talk mode starts, not after the first message. The
  neural voice starts with a shorter first piece.

### Fixed

- The phone could take its own voice for Ken when the mic misheard it, and sent
  its own warning as his message. Words that sound like what it just said no
  longer count.

## [1.33.0] - 2026-12-29

### Fixed

- The home list kept showing chats as working on the Mac after they had
  finished, until one was opened. It now hears from the bridge when a tab
  starts or stops (bridge ticket 50): one request stays open while the list is
  on screen, none in the background. Coming back to the app reads the list
  again. Ticket 65.

## [1.32.0] - 2026-12-29

### Changed

- The whole app wears the neon of Anothertask: its dark palette, its blue and
  pink, and the same light, speed and blur. The light circles what is working
  now (a chat's card, a session on the Mac, the loaders, talk mode in the
  color of whose turn it is), what is picked or filled stays lit, and a touch
  lights the rest. With Reduce Motion on, the lights stand still. The light is
  the app's own native view (`modules/neon`), since React Native can't draw an
  angular gradient. Ticket 64.
- "On the Mac" has a new layout: how many sessions work, how many commands run
  and how many are open, then the working ones with their commands, then the
  others. Each session shows once.
- The keyboard, menus, alerts and the launch screen are dark.

## [1.31.1] - 2026-12-29

### Fixed

- After a compaction the chat showed nothing. The bridge now sends a line for
  it (bridge ticket 48), and the chats saved on the phone are read again once,
  since their turns moved. Ticket 63.

## [1.31.0] - 2026-12-29

### Added

- The chat shows when the Mac tab compacts the conversation, and for how
  long. Talk mode says it once. Needs bridge ticket 47. Ticket 62.

## [1.30.0] - 2026-12-29

### Added

- Music from another app keeps playing in talk mode, quieter. Off by default,
  in Settings: with the iPhone's mic (Bluetooth keeps its good sound) or with
  the headphones' mic. For headphones; from the speaker, lyrics count as
  words. Ticket 57.
- While Claude works it says short updates, in Phone mode too (bridge ticket
  46). Ticket 61.

## [1.29.0] - 2026-12-29

### Added

- Parakeet as a fourth transcription engine, on the phone and free. NVIDIA's
  Parakeet TDT v3 runs through FluidAudio (CoreML) in the app's own native
  module, `modules/parakeet`. English and Spanish among its 25 European
  languages, no Japanese; it finds the language by itself. One 480 MB
  download from Settings. When the chosen engine fails, Parakeet is tried
  first if its model is there. The app now needs iOS 17. Ticket 60.

### Fixed

- After a reply, talk mode said "Apple failed, so Whisper writes your words"
  and kept saying it until talk mode was closed and opened again. The mic
  that listens for an interruption closes late, and its "aborted" was taken
  for an error of the next mic and of Apple's file transcription. One bad
  start also turned Apple's live words off for the whole talk. Now the late
  signals are ignored, the live mic gets a second try, and the notice goes
  away as soon as Apple writes again. Ticket 59.

## [1.28.2] - 2026-12-29

### Fixed

- With a Neural voice chosen, words went missing from what Ken said. Loading
  the voice switched the iPhone to playback only, so the mic recorded silence.
  The library is patched after every npm install. Ticket 58.

## [1.28.1] - 2026-12-29

### Fixed

- The Neural voice said "Yes," and then went silent while the rest was being
  made. It starts once the rest will be ready in time, and pieces end at
  sentences or commas instead of anywhere. Ticket 56.

## [1.28.0] - 2026-12-29

### Added

- Talk mode shows which voice speaks and which engine writes, and says why
  when it isn't the chosen one ("Whisper isn't downloaded, so Apple writes
  your words"). Settings warns too. Ticket 55.

### Fixed

- A missing Whisper model or Neural voice offers its download, and a failed
  one says so. Progress survives closing Settings. Settings scrolls.
- With Whisper chosen but missing, the live words go out at once instead of
  being written by Apple a second time.

## [1.27.1] - 2026-12-29

### Fixed

- Going to another app in talk mode ended it with "Could not open the
  microphone". Now the mic closes when the app is left and opens again, with
  the chime, on the way back. What was said until then is sent, and a reply
  is still read aloud meanwhile. Ticket 54.

## [1.27.0] - 2026-12-29

### Added

- Talk mode's subtitles follow the voice: the word being said is marked,
  the ones before fade, and a long reply turns page by page. Exact with the
  iPhone's voices, about right with the others. Ticket 53.

## [1.26.1] - 2026-12-29

### Fixed

- Talk mode sometimes never sent what Ken said: background noise counted as
  talking. His turn now ends 2.5 seconds after his last new word. And a
  slow Whisper gets 8 seconds, then the live words are sent. Ticket 52.

## [1.26.0] - 2026-12-29

### Changed

- With Whisper or OpenAI chosen, talk mode also shows the words while Ken
  talks (Apple's recognizer, on the phone) and can be interrupted by voice.
  The chosen engine still writes the text that is sent. Ticket 51.

## [1.25.0] - 2026-12-28

### Added

- Better free voices on the iPhone itself: talk mode uses the best Apple
  voice installed (Premium, then Enhanced) instead of the basic one, and
  Settings lists them with a sample. They are downloaded in iOS Settings.
  Ticket 50.

## [1.24.0] - 2026-12-28

### Added

- Interrupt Claude in talk mode by voice or by button, while it speaks and
  while it works. Talking cuts the voice at once; when Claude was working,
  it stops as soon as the message is finished, and "Never mind" lets it go
  on. "Stop" alone just stops it. The mic goes by recognized words and
  leaves out the phone's own voice. Settings
  has a switch. Ticket 49.
- Big buttons: Stop and Add while Claude works, Interrupt while it speaks.

## [1.23.0] - 2026-12-28

### Added

- A mic button in talk mode while Claude works: say something more, and it
  goes into the running work without stopping it, like typing in the Mac
  tab. Claude answers everything together, or one after the other; each
  answer is read once. Ticket 48.

### Changed

- In Synced, talk mode reads the spoken part while Claude still writes the
  rest, instead of after the whole reply. Needs the bridge's ticket 44.
  Ticket 47.

## [1.22.0] - 2026-12-28

### Changed

- Talk mode follows the chat's mode. In Synced, what Ken says is typed into
  the chat's Mac tab with a microphone after it, so the Mac shows the same
  talk, and the reply's spoken part is read out once Claude finishes. Before,
  talk mode always ran in Phone. What the tab asks, and why a message waits,
  is said out loud. Needs the bridge's ticket 43. Ticket 46.

## [1.21.0] - 2026-12-28

### Added

- A big Send button in talk mode: what Ken said so far goes out at once. It
  also skips the countdown when there is one. Ticket 45.

### Changed

- Talk mode waits for 2.5 seconds of silence before it sends (was 1.2), so a
  pause to think doesn't end the turn.

## [1.20.0] - 2026-12-28

### Changed

- Talk mode writes the words down while Ken talks, shows them, and sends
  them as soon as he stops: about 1.2 seconds after the last word instead of
  more than 3. Apple's recognizer does it on the phone. The 2 second cancel
  countdown is gone there. If it can't run (another engine picked in
  settings, no on-device speech, an error) or wrote nothing, the recording
  is transcribed as before, with the countdown. Ticket 44.

## [1.19.1] - 2026-12-28

### Fixed

- Talk mode could stop with "Could not start listening." The audio library
  switches the phone's audio off 100 ms after any sound ends, which hit the
  mic opening right after the "your turn" chime. Audio now stays on while
  talk mode runs, and a mic that is busy is tried twice more. If it still
  fails, the message says what iOS reported.

## [1.19.0] - 2026-12-28

### Added

- Automatic mode, a switch per chat behind the mode label, off by default:
  what the Mac tab asks is answered without Ken, also with the app closed.
  The label says "Auto" while it is on, and the sheet lists what was
  answered. The bridge refuses commands that could wipe files or a disk and
  tells Claude to find a safer way. Needs the bridge with its ticket 42.
  Ticket 43.
- The question card always has a field for Ken's own words: Claude's own
  "Type something else", or on a permission a No with what to do instead.

## [1.18.0] - 2026-12-28

### Added

- What the Mac tab asks can be answered from the phone: "Trust this
  folder?" on a chat opened from here, a permission such as an rm, and
  Claude's own questions, with checkboxes and a typed answer. The card shows
  the whole question with its choices as buttons, in both chat modes. A tap
  on a question that has changed since is refused. Needs the bridge with its
  ticket 41. Ticket 42.

## [1.17.1] - 2026-12-28

### Fixed

- "Working in the Mac terminal" clears within about 3 seconds of the reply
  ending. In Phone mode the app checked as rarely as every 15 seconds; it
  now checks every 2.5 while the tab works. Needs the updated bridge, which
  no longer counts a finished tab as working for 20 more seconds, or a
  finished helper agent for 2 more minutes.
- One failed check in Phone mode no longer leaves that label stuck until the
  chat is opened again. The app keeps checking and says it can't reach the
  Mac meanwhile.
- With the chat open in a Mac tab, work started there shows within about 5
  seconds in both modes. Phone mode didn't notice it before.

## [1.17.0] - 2026-12-28

### Added

- Two chat modes, named on a label next to the model in the chat header.
  Tap it for what each one does and to switch; each chat remembers its own.
  - **Phone** (as before): replies appear word by word, and Claude runs
    apart from the iTerm tab on the Mac.
  - **Synced**: the message is typed into the chat's own iTerm tab, so the
    Mac shows the same chat. Replies appear in blocks. A chat with an open
    tab starts on Synced.
- In Synced, a message that can't go in yet says why: Claude is working,
  asks something (with what the tab shows), or the tab has unsent text.
  Nothing is typed over that text, and the mode never changes by itself.
- `/compact` and other slash commands run in the tab itself in Synced.
  Needs the bridge with its ticket 40; with an older one the label stays
  hidden. Ticket 41.

### Changed

- Phone mode leaves connectors (Gmail, Canva and the others) out, which
  saves tokens on every message. The switch is in the same sheet, per chat.

## [1.16.0] - 2026-12-26

### Added

- Photos and videos in Files pinch zoom up to 6 times (a double tap zooms
  in on a spot and back out), turn a quarter at a time with a button, and
  open full screen. A wide video or photo opens full screen sideways by
  itself, also with the iPhone's rotation lock on. Zoomed photos keep
  their detail. Ticket 40.

### Changed

- Videos use the app's own play bar (play, 10 seconds back and forward, a
  bar to drag, sound), because iOS's bar can't turn with the picture and
  its gestures fight the zoom. AirPlay, speed and picture in picture were
  part of the iOS bar and are gone from this screen; Share still opens the
  file elsewhere.

## [1.15.0] - 2026-12-24

### Added

- The chat header shows the model the session runs on. Tap it to pick
  another for the next messages (queued, talk mode and voice too); until a
  reply has used it the chip reads "Opus 5.6 → Sonnet 5.5". New sessions
  have the same picker. The list comes from the bridge. Ticket 39.

### Changed

- Talk mode speaks a short answer written to be heard, not the whole
  reply. The app marks the turn `spoken` and the bridge asks Claude to
  open its final answer with a "SPEECH:" paragraph (one to three
  sentences, no code, formulas, paths or tables); the phone reads only
  that, as it streams. Without one it says the reply's first plain
  sentences and "the rest is on screen". Ken's message is no longer sent
  with the old "[voice mode: ...]" note, and old messages show without it.
  Ticket 38.
- The talk bar shows where the loop is: a You, Claude, Reply track, a
  colored icon and title per step, the mic level while Ken talks, what he
  said with a send countdown and Cancel, what Claude is doing and for how
  long, and the words being spoken. The spoken part shows in the chat as
  its own row.
- Sounds and taps for each step: a chime when it's Ken's turn, a note
  when the message goes out, a faint tick every 12 seconds while Claude
  works, and a falling pair on an error.

### Fixed

- Talk mode often stayed silent. The mic stayed open while Claude
  thought, so road or room noise counted as Ken talking and cancelled the
  reply's voice; leaving talk mode mid-reply also muted the next reply.
  Now the mic is closed while Claude works, barge-in is off by default
  (tap the bar to interrupt), and every turn starts with a fresh reader.
- The screen stays awake in talk mode, so an auto-lock can't suspend the
  app mid-reply, and audio keeps going if the screen is locked by hand.
- A failed send is said out loud ("I can't reach the Mac...") and the
  mic opens again, instead of "Thinking" forever. A message held behind a
  busy Mac tab says so once.
- Speech detection measures the room first, so a noisy car or cafe no
  longer keeps the mic open until the 3 minute cap; a retry after only
  noise stays quiet instead of chiming again.

## [1.14.2] - 2026-12-16

### Fixed

- Code blocks in replies keep each line whole: a line wider than the
  screen scrolls sideways inside the box instead of wrapping, so trailing
  comments stay lined up. Ticket 37.

## [1.14.1] - 2026-12-05

### Fixed

- Tables in Claude's replies show as a real grid instead of raw `|` and
  `---` lines. Columns line up, a header row stands out, and a table
  wider than the screen scrolls sideways. Ticket 36.
- A reply renders as markdown while it streams in, not only once it ends,
  so no raw `**` or pipes flash by.
- More of what Claude writes now renders: horizontal rules (`---`), block
  quotes, nested and task lists (`- [x]`), links (`[text](url)`, web
  links open in Safari and file links in Files), strikethrough, `__bold__`
  and `_italic_` (snake_case names stay as they are), bold and italic
  together, code inside bold, and `~~~` or indented code fences.
- Long list items that wrap onto a second line stay in the item instead
  of becoming a separate paragraph.

## [1.14.0] - 2026-11-30

### Changed

- The app reaches the Mac over Tailscale instead of a public ngrok URL
  (bridge ticket 31). Tailscale must be on in the phone; iOS runs one VPN
  at a time, so the "can't reach the bridge" message now says to check
  Tailscale and turn another VPN off.
- Light file lists: folder and image thumbnails are small copies the
  bridge makes (about 15 KB instead of the whole image, up to 6 MB), and
  the phone keeps them until the file changes. 40 covers went from 24 MB
  to 0.6 MB. An image opens on its thumbnail at once and sharpens when
  the full file arrives. Bridge ticket 36.
- A catch-up check during a live turn is one request instead of two: the
  turn status comes with the new messages. Bridge ticket 36.

## [1.13.0] - 2026-11-30

### Added

- The phone keeps the last view of each chat (its newest 50 turns, for
  the 20 most recently opened chats) and of the session list. Opening the
  app or a chat shows it at once and the Mac refreshes it in the
  background; the loading spinner only shows when nothing is kept. A
  chat that can't reach the Mac keeps showing its kept turns with the
  error in the status bar, and a session list that can't refresh keeps
  the last list with a note. Deleting a session also drops what the phone kept of it.

### Changed

- Faster long chats. Rows draw once: a streamed chunk redraws only the
  live reply, and a catch-up keeps every turn already on screen instead
  of replacing all of them, so a quiet poll redraws nothing. Replies are
  formatted once per text.
- The live reply updates about 10 times a second instead of once per
  chunk, and shows every word at once when the turn ends, drops or is
  stopped.
- Catch-up asks the Mac only for the turns after the newest one on
  screen. More than a page of new turns starts the list over from the
  newest page. Older bridges still work: the app merges their full page
  the same way.
- Needs another_bridge ticket 35 for the smaller catch-up (`after` on
  `/sessions/{id}/messages`); everything else works with older bridges.

## [1.12.1] - 2026-11-07

### Changed

- A message sent into the running turn shows "Claude got it" for 3
  seconds, then leaves the tray. Before, every row stayed until the turn
  ended.

## [1.12.0] - 2026-11-05

### Added

- Stop a session wherever it runs. In "On the Mac", each working session
  has a Stop button: Stop Claude's turn, or Stop the turn and all its
  commands. A phone turn is interrupted; a session working in a Mac tab
  gets Esc pressed in its iTerm tab, the key that stops Claude at the
  keyboard. The chat's Stop button now also shows, and works, while the
  session is working in a Mac tab.
- Needs another_bridge ticket 30.

## [1.11.0] - 2026-11-05

### Added

- "On the Mac" (the pulse button on the list): every Bash command Claude
  is running right now, grouped by session, with its running time, CPU
  and how many processes it started, and a Stop button that asks first.
  Below, every Claude process that is open, Mac tab or phone turn,
  working or idle. Refreshes every 3 seconds; keys and passwords in
  commands are hidden by the bridge.
- Needs another_bridge ticket 29.

## [1.10.0] - 2026-11-05

### Added

- Long-press a conversation for its actions: Open on Mac, and Delete
  session. Delete asks twice: a warning with a red Delete button, then
  typing DELETE. The bridge moves the session to its trash folder, so it
  can still be recovered on the Mac. It refuses while a turn runs, while
  messages wait, or while a Mac tab has the session open.
- Needs another_bridge ticket 28.

## [1.9.0] - 2026-11-05

### Added

- While Claude works, typing shows a Send switch: **Now** puts the
  message into the running turn (Claude reads it at its next step, to
  update or take back what you asked), **After this turn** queues it as
  before, with a clock on the send button. It goes back to Now after
  each send. When the turn can't take messages (a Mac tab is working,
  the queue is stopped), Now is greyed out with the reason.
- Messages sent into the turn show above the composer as "sending",
  "sent into this turn", then "Claude got it".
- A Stop button replaces send while Claude works and the input is
  empty. Queued messages then wait, with Run queue.
- Queued messages are a tray with Send now and Delete on each (long-press
  to edit), Send all now for two or more, and Undo for 5 seconds after a
  delete. Send now past a working Mac tab asks first. This replaces Send
  anyway.
- Needs another_bridge ticket 26.

## [1.8.1] - 2026-11-05

### Changed

- The New session screen is a top-aligned form: the first message is the
  main field (focused on open), with labeled Photos, Files and Dictate
  buttons under it, then the optional name. Start sits in the header, so
  it stays reachable above the keyboard. In 1.8.0 the chat composer sat
  at the bottom and floated to the middle of the screen with the
  keyboard, with a bare + button and a "continues this session" hint.
- The conversation list header has two rows: Settings, version, Files and
  a filled + on top, the large "Conversations" title below, so nothing is
  squeezed on a 428-point wide phone.
- The photo and file strip is one shared component (`AttachmentStrip`)
  for the composer and the new-session form.

## [1.8.0] - 2026-11-05

### Added

- A + button on the conversation list with two choices. "New session"
  opens a form for an optional name and the first message (text,
  dictation, photos or files). Once the session exists on the Mac the
  chat opens and shows the first reply streaming in. "Resume on Mac"
  turns the list into a picker: tap a session and it opens in a new
  iTerm tab on the Mac (a Terminal window when iTerm isn't installed).
- An Open on Mac button in the chat header does the same for the open
  chat. If a phone turn is still running in the session, the tab opens
  when that turn ends, so two copies never write the same session.
- Needs another_bridge with tickets 22 to 25 (`/sessions/new/stream`,
  `/sessions/{id}/open-on-mac`).

### Fixed

- Card times now say when the session was last really used, and the
  list is ordered by it (bridge ticket 22). Sessions open in a Mac tab no
  longer show "15 min ago" days after their last message.
- Cards show names set with `/rename` or `claude --name` (bridge ticket
  23).

## [1.7.2] - 2026-10-30

### Changed

- Same code as 1.7.1, rebuilt and reinstalled because the free signing
  profile expired and the app stopped opening.

## [1.7.1] - 2026-10-27

### Added

- Unsent text in the composer is saved per session on the phone, so
  leaving the chat, closing the app or installing a new build keeps it.
  Sending clears it. Each session has its own draft.

### Changed

- The chat title has its own row at the top, up to 2 lines. The back,
  refresh and Files buttons sit on the row below it, with the folder and
  message count between them.

### Fixed

- Chats Ken had just used in a terminal tab (even a /compact or
  /sync-mobile) showed the queue for 2 minutes after that turn ended, so
  the queue seemed to follow him from chat to chat. The bridge now holds a
  finished terminal turn's session for 20 seconds, not 120. Needs the
  matching another_bridge change.

## [1.7.0] - 2026-10-27

### Added

- PDFs open in the Files view instead of only through Share: the app
  downloads the file (key in headers, never in a URL) and iOS shows it,
  with scrolling and pinch to zoom. Retry on a failed download, and PDFs
  over 100 MB still go through Share. New native module:
  react-native-webview 13.16.1.

### Changed

- A message held by the bridge's turn cap names the sessions it waits
  for ("1 queued, waiting for AnotherSystems Marketing to finish…")
  instead of "other phone turns are running", which read as if nothing
  was there. The bridge's cap went from 2 to 3 at the same time.

## [1.6.0] - 2026-10-27

### Added

- A session that is working in a terminal tab on the Mac says so, in the
  chat ("working in the Mac terminal, 2 agents running") and on its card
  in the list. The chat keeps pulling the tab's replies while it works.
- A message sent while that tab works waits in the bridge's queue ("1
  queued until the Mac terminal is done"), instead of starting a second
  copy of the session that would redo the same work. The same happens when
  2 phone turns already run ("other phone turns are running").
- Send anyway, next to that line, runs the held messages now.
- Needs another_bridge with ticket 21; an older bridge behaves as before.

## [1.5.2] - 2026-10-26

### Fixed

- "Couldn't load" on the conversations screen said "Pull down to retry"
  but sat on a plain view, so nothing could be pulled and only killing the
  app recovered it (seen when the ngrok tunnel was down). The error now
  sits on a pullable view with a Retry button, retries by itself when the
  app comes back to the foreground, and stays up until a retry succeeds
  instead of flashing an empty list. An empty list can be pulled too.

## [1.5.1] - 2026-10-26

### Changed

- Same code as 1.5.0. Rebuilt under a new version, because from now on
  every install on the phone gets one, so the header shows the update.
  `package-lock.json` now carries the app version too (it said 1.4.0).

## [1.5.0] - 2026-10-26

### Added

- Leaving a chat mid-turn and coming back (or reopening the app) shows
  the reply streaming in live again, through the bridge's new
  `/resume/attach`. Before, the chat showed "reconnecting, syncing from
  the Mac" and only pulled the transcript every 30 s. Needs another_bridge
  with `/resume/attach`; an older bridge falls back to polling.

### Changed

- The bar reads "claude is working on the Mac" while the Mac works.
  "Reconnecting to the Mac" now only shows when the bridge can't be
  reached.
- Refresh during a turn re-syncs and attaches again, and keeps the older
  pages you scrolled up to.

### Fixed

- A failed catch-up (offline, ngrok reconnecting) stopped retrying, so the
  bar could spin forever. It now retries with backoff.
- A stream that dropped after the bridge accepted the message (iOS froze
  the app) was treated as a failed send: the message went back into the
  composer while the Mac kept working on it.
- Coming back to the app with a frozen stream now drops it and attaches
  fresh; a stream silent for 60 s is treated as dropped.
- Leaving the chat now closes its stream and stops its polling (before,
  a catch-up in flight kept polling after the chat closed).
- `loadOlder` can no longer append the same page twice.

## [1.4.0] - 2026-10-24

### Added

- Files view. A folder button beside refresh in the chat header (and in
  the conversations header) opens the folders the bridge shares, newest
  first, with cover thumbnails. Videos play, images and text show in
  place, and every file has Share; videos and images also have Save to
  Photos, and text has Copy (for post captions). Needs another_bridge with
  `ANOTHER_BRIDGE_FILE_ROOTS` set.
- File paths in Claude's replies are tappable and open in the Files view
  when the folder is shared.
- VoiceOver labels on the header buttons.

### Changed

- The app now uses its own phone key (`ANOTHER_BRIDGE_PHONE_KEY` on the
  bridge). Builds with the old shared key get 401 on the phone routes.
- Expo SDK 57 packages moved to the patch versions the SDK expects (expo
  57.0.31, react-native 0.86.3, jest-expo 57.0.6 and the other expo
  modules).

### Fixed

- The first 1.4.0 build crashed at launch: expo-media-library 57.0.5
  needs a newer expo-modules-core than expo 57.0.1 shipped ("Symbol not
  found ... BaseModule willDestroy").
- The second crashed too: a fresh install hoisted expo-font 58 (SDK 58)
  as the peer of `@expo/vector-icons`. `expo-font` is now a direct
  dependency at ~57.0.4. `scripts/ios_link_check.py <app>` checks that
  every symbol a bundled framework imports exists before installing.
- The Files header sat under the status bar (clock and battery over the
  back and close buttons): SafeAreaView gets no insets inside a Modal, so
  the screen now pads itself with the app's safe area insets.
- Save to Photos retries once when Photos answers "operation interrupted"
  (PHPhotosErrorDomain 3301, seen on iOS 27.0.1 with a valid H.264 reel),
  then says to use Share, then Save Video, instead of the raw error.

## [1.3.0] - 2026-07-29

### Added

- Voice conversation mode: a waveform button beside the mic starts a
  hands-free, turn-based conversation with the session. The app listens,
  cuts your turn on about a second of silence, auto-sends after a 2
  second cancel window, and speaks the reply, then reopens the mic.
  Tapping while it speaks interrupts instantly. The composer is replaced
  by a state pill (listening / thinking / speaking) while active.
- Energy-based silence detection (`src/lib/voice/silenceDetector.ts`) fed
  by recorder metering, with a tunable silence window, and a pure
  conversation state machine (`conversationMachine.ts`) whose effects the
  `useVoiceConversation` hook executes — no React or native access in the
  logic itself.
- Schema-guaranteed spoken replies: voice turns ask the bridge to run
  claude under a `{reply, speech}` JSON schema, so the model itself
  decides the short, code-free line to speak. A `SPEECH:` marker parser
  and a canned status line remain as fallbacks (queued turns have no SSE
  speech event). Requires another_bridge >= 0.3.0.
- Four text-to-speech backends behind one router with automatic
  fallback to the device voice: on-device Piper neural voices
  (react-native-sherpa-onnx-offline-tts, 6-voice catalog downloaded on
  demand), the Mac's Kokoro server via the bridge's `/tts`, OpenAI
  gpt-4o-mini-tts, and expo-speech.
- Optional barge-in: a monitor capture stays open while speaking so
  talking over the reply cuts it off. Default OFF, device validation
  pending.
- Settings for the TTS engine, voice, silence window, and barge-in. The
  dictation language now flows to every speaker and pins the spoken
  summary to the same language.

### Changed

- OpenAI transcription upgraded to gpt-4o-transcribe.

## [1.2.0] - 2026-07-14

### Added

- Voice input: a mic button next to + dictates into the composer,
  WhatsApp-style. The transcript lands in the text box for review; it is
  never auto-sent.
- Three transcription engines with automatic fallback: Apple on-device
  speech (default, free, offline), on-device Whisper small multilingual
  (one-time 466MB model download), and the OpenAI cloud API via an
  optional EXPO_PUBLIC_OPENAI_API_KEY.
- Language setting (English / Español) passed explicitly to every engine
  so nothing auto-detects (fixes Whisper hearing Spanish as Portuguese).
- Settings sheet, opened from a gear button on the session list header:
  pick the transcription engine (same Apple / Whisper / OpenAI tabs as
  another_interviewer) and the dictation language, watch the Whisper
  model download (with a keep-the-app-open warning), and see the app
  version.
- OpenAI engine tab shows a warning banner when no
  EXPO_PUBLIC_OPENAI_API_KEY is baked into the build.
- Reading while streaming: the chat list anchors your scroll position
  while a reply streams in, and a floating "new reply" pill jumps back
  to the live reply when you're scrolled up in history.

### Changed

- Composer redesigned as a two-row rounded card: the text input gets the
  full top row (smaller mono font, grows to 7 lines before scrolling)
  with the +, mic, and send buttons on the row below.

## [1.1.0] - 2026-07-02

### Added

- File attachments: the composer's + button opens an attach menu (Photo
  Library or Files). PDF, txt, md, csv, json, code files, and other
  text-readable formats are uploaded to the Mac, where Claude reads them
  with its own Read tool. Max 5 files, 20MB each; images keep the
  existing inline pipeline (max 10, compressed).
- File chips in the attachment strip with name, size, and per-chip
  remove.
- The app version is shown in the session list header.
- Requires another_bridge >= 0.2.0 for the files field.

### Changed

- The image-only attach button was replaced by the single + attach menu.

## [1.0.0] - 2026-07-01

### Added

- Initial release: session browser, terminal-styled chat view with
  markdown, streaming resume over SSE, image attachments, server-side
  send queue, reconnection catch-up, 97 Jest tests, Detox E2E against a
  mocked bridge, GitHub Actions CI.
