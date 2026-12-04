import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { createLighthouseServer } from '../dist/server/server/app.js';

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const DEMO_DIR = path.resolve(process.cwd(), 'demo');

async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function run() {
  fs.mkdirSync(DEMO_DIR, { recursive: true });
  const server = createLighthouseServer({
    tokenDelayMs: 55,
    staticDir: path.resolve(process.cwd(), 'dist', 'web'),
  });
  const { baseUrl } = await server.listen(0, '127.0.0.1');
  console.log(`[QA] Server running at ${baseUrl}`);

  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
    args: ['--no-sandbox', '--disable-gpu'],
  });

  try {
    // 1. Desktop 1280x720 QA + Hero Screenshot
    const desktopCtx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const page = await desktopCtx.newPage();
    const consoleErrors = [];
    const pageErrors = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => pageErrors.push(String(err)));

    await page.goto(baseUrl, { waitUntil: 'networkidle' });
    await page.waitForSelector('[data-testid="relay-mode"]');
    await sleep(900);

    const modeText = await page.textContent('[data-testid="relay-mode"]');
    if (!modeText || !modeText.includes('Live ConversationRelay')) {
      throw new Error(`Expected Live ConversationRelay mode, got: ${modeText}`);
    }

    // Verify zero horizontal overflow on desktop
    const desktopOverflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    if (desktopOverflow.scrollWidth > desktopOverflow.innerWidth) {
      throw new Error(`Desktop horizontal overflow: ${JSON.stringify(desktopOverflow)}`);
    }

    // Trigger real mid-sentence barge-in while Keeper Elias Ward streams Order 418-B
    await page.waitForSelector('[data-testid="barge-in-btn"]:not([disabled])', { timeout: 4000 });
    await page.click('[data-testid="barge-in-btn"]');
    await sleep(450);

    // Prime backup mantle (DTMF 1)
    await page.click('[data-testid="dtmf-1"]');
    await sleep(650);

    // Sound diaphone foghorn (DTMF 2) -> uncovers CLUE-02 + widens chart track
    await page.click('[data-testid="dtmf-2"]');
    await sleep(650);

    // Check barometer via quick prompt -> uncovers CLUE-01
    await page.click('[data-testid="quick-prompt-0"]');
    await sleep(650);

    // Challenge Order 418-B (DTMF 3) -> uncovers CLUE-03 & lights Marrow Cove decoy on SVG chart!
    await page.click('[data-testid="dtmf-3"]');
    await sleep(1650);

    // Scroll to top and take crisp 1280x720 screenshot of active rescued watch desk
    await page.evaluate(() => window.scrollTo(0, 0));
    await sleep(250);
    const screenshotPath = path.join(DEMO_DIR, 'screenshot.png');
    await page.screenshot({ path: screenshotPath, fullPage: false });
    console.log(`[QA] Saved desktop screenshot to ${screenshotPath}`);

    // Finish call via DTMF 9 and verify ending banner + redacted handoff
    await page.click('[data-testid="dtmf-9"]');
    await page.waitForSelector('[data-testid="ending-banner"]', { timeout: 10000 });
    const hashText = await page.textContent('[data-testid="redaction-hash"]');
    if (!hashText || !/[0-9a-f]{16}/.test(hashText)) {
      throw new Error(`Missing 16-hex redaction hash in banner: ${hashText}`);
    }

    await page.click('[data-testid="tab-handoff"]');
    await sleep(200);
    const handoffJson = await page.textContent('[data-testid="handoff-viewer"]');
    if (!handoffJson || !handoffJson.includes('SAFE_PASSAGE_SMUGGLERS_EXPOSED')) {
      throw new Error(`Expected SAFE_PASSAGE_SMUGGLERS_EXPOSED in handoff tab`);
    }
    if (handoffJson.includes('207-555-0194') || handoffJson.includes('CG-OP-4821')) {
      throw new Error('Raw PII detected in handoff UI viewer!');
    }

    if (consoleErrors.length > 0 || pageErrors.length > 0) {
      throw new Error(`Desktop errors: console=${JSON.stringify(consoleErrors)} page=${JSON.stringify(pageErrors)}`);
    }
    console.log('[QA] Desktop 1280x720 passed: 0 console errors, 0 page errors, 0 overflow.');
    await desktopCtx.close();

    // 2. Mobile 390x844 QA
    const mobileCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const mPage = await mobileCtx.newPage();
    const mConsoleErrors = [];
    const mPageErrors = [];
    mPage.on('console', (msg) => {
      if (msg.type() === 'error') mConsoleErrors.push(msg.text());
    });
    mPage.on('pageerror', (err) => mPageErrors.push(String(err)));

    await mPage.goto(baseUrl, { waitUntil: 'networkidle' });
    await mPage.waitForSelector('[data-testid="dtmf-1"]');
    await sleep(600);

    const mobileOverflow = await mPage.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    if (mobileOverflow.scrollWidth > mobileOverflow.innerWidth) {
      throw new Error(`Mobile 390x844 horizontal overflow: ${JSON.stringify(mobileOverflow)}`);
    }

    await mPage.click('[data-testid="dtmf-1"]');
    await sleep(400);

    if (mConsoleErrors.length > 0 || mPageErrors.length > 0) {
      throw new Error(`Mobile errors: console=${JSON.stringify(mConsoleErrors)} page=${JSON.stringify(mPageErrors)}`);
    }
    console.log('[QA] Mobile 390x844 passed: 0 console errors, 0 page errors, 0 overflow.');
    await mobileCtx.close();
  } finally {
    await browser.close();
    await server.close();
  }
}

run().catch((err) => {
  console.error('[QA] FAILED:', err);
  process.exit(1);
});
