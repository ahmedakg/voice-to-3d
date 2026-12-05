# voice-to-3d · Idea Buddy

Speak freely. Your words become a colorful 3D map of ideas, a friendly answer that reads itself back to you, one clarifying question, and an outline you can take away.

Built for the messy first minute of thinking: disfluency is treated as structure, not noise.

## Run it

```bash
npm install
npm run dev      # http://localhost:3000
```

```bash
npm test         # compiler, outline and speech-retry unit tests
npm run build    # type-check + production bundle into dist/
npm run preview  # serve the production build
```

Requires Node 18+. The app is a static Vite + React + Three.js bundle with no server.

## Use it

1. Press **Start** and talk, or type into the transcript box. Editing the transcript is always allowed.
2. Pause for a moment — the transcript compiles on pauses, not on every word, so the map stays calm.
3. The 3D map shows ideas as nodes: a main thread, supporting points, and tangents that sit further out.
4. Answer the single clarifying question ("is this the same idea?") with a click or by voice. Attach or merge, and the map updates.
5. Hover or click a node to focus it. Use the card controls to hide an idea, and **Undo** (or the restore bar) if you change your mind.
6. Open **Outline** to copy or download the markdown summary.

Sessions autosave locally. When you come back, you are offered the previous session instead of having it loaded silently, so you can start fresh.

## Voice support

Live transcription uses the browser's Speech Recognition API. It is available in Chrome, Edge and other Chromium-based browsers; Firefox and some private/embedded contexts do not expose it, and the app falls back to typing. Microphone access needs a secure context (`https://` or `localhost`). If permission is blocked or no microphone is found, the app says so and keeps your words.

## Privacy

Everything runs on the device. There is no account, no backend and no analytics. The transcript, graph and your edits live in IndexedDB (with a localStorage fallback) and never leave the browser. The only network activity is loading the app itself.

## How it works

- `src/lib/compiler.ts` — a deterministic heuristic compiler that turns transcript spans into an idea graph, repairs it, and re-applies your edits. `compileThoughts(transcript, previous, { restoredSpans })` is the seam where a model-backed compiler could be dropped in later.
- `src/lib/validate.ts` — invariants (schema-valid, unique ids, no dangling or self edges, spans present, at least one anchor, label length, retracted nodes excluded) used as the test oracle.
- `src/lib/outline.ts` — cycle-safe markdown export; tangents are always parked in a "Parking lot" section.
- `src/lib/kidAnswer.ts` — turns the map back into a short, child-sized answer (big idea, helpers, worries, one next step) and reads it aloud with the browser's speech synthesis.
- `src/components/GraphViewer.tsx` — a thin custom Three.js renderer with a hand-written 3D force layout and CSS2D labels.
- `src/lib/store.ts` — IndexedDB session persistence with a localStorage fallback.
- `src/lib/speech.ts` — speech error classification and the retry policy.

## Limits

- Voice input is only exercised in a real browser with a microphone; the retry policy is unit-tested, the recognizer itself can't be tested headlessly.
- The graph is intentionally capped (60 nodes) and labels are trimmed to 48 characters, so very long monologues condense rather than grow without bound.
- `sites-deploy.json` + `sites/worker.js` are an optional static-assets deployment manifest for Freebuff Sites; they are not needed to run or build the app.
