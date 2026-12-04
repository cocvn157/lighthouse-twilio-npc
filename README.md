# Lighthouse 1912 — Cape Marrow Voice NPC Relay

> **Twilio Voice AI Hackathon · Track 2: The Voice NPC**
> An interactive 1912 North Atlantic storm lighthouse mystery built on **Twilio ConversationRelay**, featuring real `AbortController` mid-sentence barge-in, DTMF `1/2/3/9` lighthouse hardware telegraph relays, deterministic vessel/storm navigation physics, and PII-redacted Coast Guard incident handoff.

[![Live Demo](https://img.shields.io/badge/Live_Demo-GitHub_Pages-14B8A6?style=flat-square)](https://cocvn157.github.io/lighthouse-twilio-npc/)
[![Demo Video](https://img.shields.io/badge/HD_Demo-1280x720_MP4-EAB308?style=flat-square)](https://cdn.jsdelivr.net/gh/cocvn157/lighthouse-twilio-npc@media/lighthouse-demo.mp4)
[![License: MIT](https://img.shields.io/badge/License-MIT-A9B7C7?style=flat-square)](LICENSE)

![Lighthouse 1912 Watch Desk](demo/screenshot.png)

## Scenario

**November 14, 1912 · 23:42 UTC · Cape Marrow Station (`43°41'N, 69°52'W`)**

You are the Coast Guard shore wireless operator calling Cape Marrow Lighthouse in a Force-11 northeast gale (`62 kt`, barometer falling at `974.2 hPa`, visibility `0.4 nm`). **Keeper Elias Ward** answers on the line:

- The primary kerosene mantle is sputtering at `32%` luminance (`1.2 RPM`, `0.9 nm` beam range).
- The passenger mail steamer ***SS Halcyon*** (`142` souls aboard) is drifting `2.40 nm` off **Devil's Reef** on bearing `068°` true.
- Elias holds a damp dispatch—**Admiralty Signal Order `#418-B`**—ordering him to extinguish the Cape Marrow beacon at `23:50 UTC` for "confidential naval maneuvers." In reality, it is a forgery planted by the smuggling schooner ***Black Gull*** to land contraband in Marrow Cove under darkness.

Talk naturally, **barge in mid-sentence (`ESC` / Twilio `interrupt`)** while Elias recites the forged order, expose all three verifiable logbook contradictions, operate real lighthouse hardware relays via **DTMF `1/2/3/9`**, and steer *SS Halcyon* into the safe deep-water channel before impact.

## Twilio ConversationRelay Architecture

```text
Twilio Voice / Browser Watch Desk
  │
  ├─ GET / POST /twiml ──────────► <Connect action=".../handoff">
  │    (optional HMAC-SHA1          <ConversationRelay url="wss://.../ws/conversation-relay"
  │     X-Twilio-Signature)          dtmfDetection="true" interruptible="true" language="en-US" />
  │                                </Connect>
  │
  ├─ WS /ws/conversation-relay ──► Real-time Twilio ConversationRelay handler
  │    ├─ inbound:  setup | prompt | interrupt (AbortController) | dtmf (1/2/3/9)
  │    └─ outbound: text { token, last, interruptible } | end { handoffData }
  │
  ├─ WS /ws/ops-feed ────────────► Live wire frames, barge-in telemetry & vessel state broadcast
  │
  └─ POST /handoff ──────────────► PII-redacted Coast Guard Incident Log store
     GET  /api/handoff/:callSid     (phones, operator badges, manifests masked + 16-hex SHA-256)
```

### DTMF Telegraph Hardware Relays (`1 / 2 / 3 / 9`)

| Key | Relay Action | Effect on Lighthouse & *SS Halcyon* |
| --- | --- | --- |
| `1` | **Prime backup mantle & clockwork drive** | Restores Fresnel beacon to `96%` luminance, `4.0 RPM`, `4.8 nm` sweep; *SS Halcyon* spots the light and begins turning port. |
| `2` | **Sound diaphone foghorn & bearing echo** | Emits acoustic echo locking true bearing `068°` (exposes Clue 2 cipher/bearing fault) and alerts bridge watch hard-a-port. |
| `3` | **Challenge forged Order `#418-B` / lock signal** | Audits the next unverified logbook contradiction (`CLUE-01` barometer, `CLUE-02` cipher, `CLUE-03` Marrow Cove decoy) and locks the smuggler frequency. |
| `9` | **Coast Guard rescue handoff** | Evaluates deterministic ending, masks all PII with a 16-hex SHA-256 `redactionHash`, persists to `/api/handoff/:callSid`, and emits `{ "type": "end", "handoffData": "..." }`. |

### Three Deterministic Endings

1. **`SAFE_PASSAGE_SMUGGLERS_EXPOSED`** — Backup mantle active, diaphone foghorn sounded, and all 3 Order `#418-B` contradictions verified (`142/142` souls saved; revenue cutter dispatched to Marrow Cove for *Black Gull*).
2. **`SAFE_PASSAGE_UNSOLVED`** — *SS Halcyon* clears Devil's Reef safely (`142/142` souls saved), but fewer than 3 forged-order contradictions were verified before handoff.
3. **`REEF_GROUNDING`** — Beacon never restored or extinguished by obeying Order `#418-B`; emergency lifeboat dispatch triggered.

## Quick Start (Zero-Key Local Mode)

```bash
npm install
npm run build
npm start
```

Open `http://127.0.0.1:8787` to run the Watch Desk in **Live ConversationRelay** WebSocket mode. The static frontend deployed on [GitHub Pages](https://cocvn157.github.io/lighthouse-twilio-npc/) automatically runs the exact same shared deterministic engine with in-browser `AbortController` streaming in **Offline Simulator** mode.

### Connecting a Live Twilio Phone Number

1. Deploy using the included `render.yaml` blueprint (or expose local port `8787` with a public HTTPS tunnel).
2. Copy `.env.example` to `.env` and populate `PUBLIC_BASE_URL`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER`, and `TWILIO_VALIDATE_SIGNATURE=true`.
3. In the Twilio Console, set your phone number's Voice Webhook (`A call comes in`) to `POST https://<your-host>/twiml`.
4. Call your Twilio number to speak directly with Keeper Elias Ward, interrupt him mid-sentence, and press `1`, `2`, `3`, or `9` on your phone keypad while watching the live coastal bearing chart update over `/ws/ops-feed`.

## Verification & Tests

```bash
npx tsc --noEmit    # Strict TypeScript verification (0 errors)
npm run build       # Vite web bundle + NodeNext server build
npx vitest run      # 60 tests (including 20 live loopback HTTP + WebSocket tests)
```

## HTTP & WebSocket Endpoints

- `GET /health` — Service status, active call count, stored handoff count, uptime.
- `GET` / `POST /twiml` — Returns valid Twilio `<Connect><ConversationRelay>` XML with optional HMAC-SHA1 `X-Twilio-Signature` validation.
- `WS /ws/conversation-relay` — Twilio ConversationRelay protocol (`setup`, `prompt`, `interrupt`, `dtmf`, streamed `text`, `end`).
- `WS /ws/ops-feed` — Real-time dashboard state, wire-frame audit stream, barge-in events, and handoff broadcasts.
- `POST /handoff` — Twilio `<Connect action="/handoff">` callback handler storing redacted incident logs.
- `GET /api/handoff/:callSid` — Retrieves the PII-redacted Coast Guard incident handoff JSON and 16-hex `redactionHash`.
- `GET /api/calls` — Lists active/completed calls and recent ConversationRelay wire frames.
- `POST /api/outbound-call` — Places an outbound Twilio call (or registers a local simulation session when credentials are blank).

## License

MIT — see [LICENSE](LICENSE).
