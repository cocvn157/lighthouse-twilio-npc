import { createLighthouseServer } from './app.js';

const port = Number(process.env.PORT ?? 8787);
const host = process.env.HOST ?? '0.0.0.0';
const validateSignature = String(process.env.TWILIO_VALIDATE_SIGNATURE ?? 'false').toLowerCase() === 'true';

const server = createLighthouseServer({
  port,
  host,
  publicBaseUrl: process.env.PUBLIC_BASE_URL,
  twilioAccountSid: process.env.TWILIO_ACCOUNT_SID,
  twilioAuthToken: process.env.TWILIO_AUTH_TOKEN,
  twilioPhoneNumber: process.env.TWILIO_PHONE_NUMBER,
  validateSignature,
  tokenDelayMs: Number(process.env.TOKEN_DELAY_MS ?? 42),
});

server
  .listen(port, host)
  .then(({ port: boundPort, host: boundHost }) => {
    console.log(`[Lighthouse 1912] Cape Marrow Voice Relay listening on http://${boundHost}:${boundPort}`);
    console.log(`[Lighthouse 1912] TwiML webhook:   /twiml`);
    console.log(`[Lighthouse 1912] Relay WS:        /ws/conversation-relay`);
    console.log(`[Lighthouse 1912] Ops telemetry:   /ws/ops-feed`);
  })
  .catch((err) => {
    console.error('[Lighthouse 1912] Failed to start server:', err);
    process.exit(1);
  });
