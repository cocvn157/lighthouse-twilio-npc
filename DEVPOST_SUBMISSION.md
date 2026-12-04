# Devpost Submission — Lighthouse 1912

## Project Title
**Lighthouse 1912**

## Elevator Pitch
An interactive 1912 North Atlantic storm lighthouse mystery on Twilio ConversationRelay: barge in mid-sentence on Keeper Elias Ward, operate Fresnel & foghorn DTMF relays (`1/2/3/9`), expose a forged Admiralty blackout order, and guide *SS Halcyon* clear of Devil's Reef.

## Track
**Track 2: The Voice NPC** (Twilio Voice AI Hackathon)

## Links
- **Live Interactive Demo:** https://cocvn157.github.io/lighthouse-twilio-npc/
- **GitHub Repository:** https://github.com/cocvn157/lighthouse-twilio-npc
- **HD Demo Video (1280×720 H.264):** https://cdn.jsdelivr.net/gh/cocvn157/lighthouse-twilio-npc@media/lighthouse-demo.mp4

## Inspiration
Most voice bots treat a phone call like a turn-based FAQ form. Real emergencies—and real dramatic encounters—are messy: people talk over each other, interrupt bad orders mid-sentence, and flip physical switches while still on the line. **Lighthouse 1912** turns Twilio ConversationRelay into a tense maritime watch desk where mid-sentence **barge-in (`interrupt`)** and **DTMF hardware relays (`1/2/3/9`)** are core gameplay mechanics rather than afterthoughts.

## What It Does
Set on **November 14, 1912 at Cape Marrow Lighthouse (`43°41'N, 69°52'W`)** during a Force-11 northeast gale (`62 kt`, `974.2 hPa`, `0.4 nm` visibility):
- **Voice NPC Keeper Elias Ward:** Streams atmospheric 1912 radio dialogue token-by-token over `WS /ws/conversation-relay` and starts reading a suspicious **Forged Admiralty Signal Order `#418-B`** demanding a beacon blackout at `23:50 UTC`.
- **Real `AbortController` Mid-Sentence Barge-In:** Interrupting Elias (speaking over him on a live Twilio call or pressing `ESC` in the Watch Desk) sends an authentic ConversationRelay `interrupt` frame that immediately aborts active token streaming, records the exact token cutoff index, and forces Elias to confront discrepancies in the dispatch.
- **Brass Telegraph DTMF Relays (`1 / 2 / 3 / 9`):**
  - `1` primes the backup incandescent mantle and clockwork drive (`32% / 1.2 RPM` -> `96% / 4.0 RPM / 4.8 nm` sweep).
  - `2` sounds the diaphone foghorn, returning an acoustic hull echo at `068°` true that disproves the forged telegram's `140°` plot and turns *SS Halcyon* hard-a-port.
  - `3` audits Order `#418-B` against Cape Marrow's watch log, uncovering 3 contradictions (`CLUE-01` barometer `974.2` vs `1012 hPa`, `CLUE-02` expired `TH-09` vs `CG-12` cipher & bearing, `CLUE-03` green shutter-lamp in Marrow Cove for smuggling schooner *Black Gull*).
  - `9` closes ConversationRelay with `{ "type": "end", "handoffData": "..." }`, evaluating one of 3 deterministic endings (`SAFE_PASSAGE_SMUGGLERS_EXPOSED`, `SAFE_PASSAGE_UNSOLVED`, `REEF_GROUNDING`).
- **Interactive SVG Coastal Bearing Chart & Protocol Inspector:** Live rotating Fresnel beam sector, Devil's Reef shoal arc, *SS Halcyon* plotted port avoidance track, Marrow Cove decoy indicator, plus live TwiML, ConversationRelay wire frames, and PII-redacted Coast Guard Incident Log viewer.
- **Strict PII Redaction & Integrity Hash:** Caller phone numbers, Coast Guard operator badges, vessel manifest IDs, and emails are scrubbed before persistence (`POST /handoff`, `GET /api/handoff/:callSid`) and sealed with a deterministic 16-hex SHA-256 `redactionHash`.

## How We Built It
- **Backend (`src/server/` + `src/shared/`):** Zero-framework Node.js HTTP + `ws` dual WebSocket server (`/ws/conversation-relay` and `/ws/ops-feed`), official Twilio HMAC-SHA1 `X-Twilio-Signature` validator (`src/server/twilioSignature.ts`), `AbortController` token streamer (`src/server/llmAdapter.ts`), deterministic maritime physics & NPC engine (`src/shared/lighthouseEngine.ts`), and isomorphic pure-TypeScript SHA-256 PII redactor (`src/shared/redaction.ts`).
- **Frontend (`src/web/`):** React 19 + Vite nautical brass-and-slate watch desk styled with bundled `@fontsource/ibm-plex-sans` and `@fontsource/ibm-plex-mono` (`tabular-nums`), custom SVG hydrographic bearing chart (`CoastalChartSvg.tsx`), and dual-mode client (`useLighthouseClient.ts`) that connects directly to live WebSockets locally/on Render and seamlessly runs the exact same shared engine in Offline Simulator mode on GitHub Pages.
- **Verification:** `60` passing Vitest tests (including `20` live loopback HTTP + WebSocket tests verifying streaming, mid-sentence `AbortController` cancellation, DTMF `1/2/3/9`, signature validation, all 3 endings, and PII-redacted handoffs), strict `tsc --noEmit`, plus Playwright Chrome QA at `1280×720` and `390×844` with zero console/page errors and zero horizontal overflow.

## Challenges We Ran Into
- Designing mid-sentence barge-in so it is genuinely verifiable both in automated tests and in live UI required wiring real `AbortController` token cancellation on the WebSocket stream and keeping the server's emitted token counter synchronized with Twilio's `utteranceUntilInterrupt` payload.
- Making the exact same interactive experience work seamlessly on static GitHub Pages without a backend required keeping the physics engine, TwiML generator, and SHA-256 PII redactor 100% isomorphic across Node.js and browser bundles.

## Accomplishments That We're Proud Of
- Authentic end-to-end Twilio ConversationRelay protocol compliance (`GET/POST /twiml`, HMAC-SHA1 `X-Twilio-Signature`, `setup`/`prompt`/`interrupt`/`dtmf`/`text`/`end`, `POST /handoff`, `GET /api/handoff/:callSid`) verified by 20 live loopback integration tests.
- Bespoke 1912 nautical watch desk UI with an animated SVG coastal radar bearing chart that responds instantaneously to Fresnel RPM, foghorn acoustic pulses, vessel track physics, and Marrow Cove clue discovery.

## What's Next for Lighthouse 1912
- Optional multi-caller Coast Guard conference dispatch where a second caller plays the captain of *SS Halcyon* receiving live bearing relays.
- Additional North Atlantic storm scenarios and regional maritime accent voice profiles via ConversationRelay TTS providers.
