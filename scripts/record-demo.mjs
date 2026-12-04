import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { createLighthouseServer } from '../dist/server/server/app.js';

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const DEMO_DIR = path.resolve(process.cwd(), 'demo');
const OUT_MP4 = path.join(DEMO_DIR, 'lighthouse-demo.mp4');

async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function run() {
  fs.mkdirSync(DEMO_DIR, { recursive: true });
  const tmpVideoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lighthouse-demo-'));

  const server = createLighthouseServer({
    tokenDelayMs: 52,
    staticDir: path.resolve(process.cwd(), 'dist', 'web'),
  });
  const { baseUrl } = await server.listen(0, '127.0.0.1');
  console.log(`[VIDEO] Live server started at ${baseUrl}`);

  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
    args: ['--no-sandbox'],
  });

  let rawWebmPath = '';

  try {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      recordVideo: {
        dir: tmpVideoDir,
        size: { width: 1280, height: 720 },
      },
    });

    const page = await context.newPage();
    const video = page.video();

    // Scene 1 (0-3.2s): Open live watch desk, Keeper Ward streaming Forged Order 418-B
    await page.goto(baseUrl, { waitUntil: 'networkidle' });
    await page.waitForSelector('[data-testid="barge-in-btn"]:not([disabled])', { timeout: 6000 });
    await sleep(2400);

    // Scene 2 (3.2-5.4s): Mid-sentence Barge-In via ESC key -> real AbortController abort
    await page.keyboard.press('Escape');
    await sleep(2000);

    // Scene 3 (5.4-8.8s): DTMF 1 -> Prime Backup Incandescent Mantle (beam widens to 4.8 nm, 96%)
    await page.click('[data-testid="dtmf-1"]');
    await sleep(3100);

    // Scene 4 (8.8-12.3s): DTMF 2 -> Sound Diaphone Foghorn Echo (068 deg, Clue 2, ripple animation)
    await page.click('[data-testid="dtmf-2"]');
    await sleep(3200);

    // Scene 5 (12.3-15.6s): Voice prompt -> Check barometer vs Order 418-B (Clue 1 verified)
    await page.click('[data-testid="quick-prompt-0"]');
    await sleep(3000);

    // Scene 6 (15.6-18.8s): DTMF 3 -> Challenge Order 418-B (Clue 3 Marrow Cove decoy exposed, 3/3)
    await page.click('[data-testid="dtmf-3"]');
    await sleep(3000);

    // Scene 7 (18.8-22.2s): DTMF 9 -> Coast Guard Rescue Beacon & Redacted Handoff
    await page.click('[data-testid="dtmf-9"]');
    await page.waitForSelector('[data-testid="ending-banner"]', { timeout: 12000 });
    await sleep(2400);

    // Scene 8 (22.2-25.8s): Smooth scroll to Protocol Inspector -> Redacted Handoff & TwiML
    await page.click('[data-testid="tab-handoff"]');
    await page.locator('[data-testid="handoff-viewer"]').scrollIntoViewIfNeeded();
    await sleep(2100);

    await page.click('[data-testid="tab-twiml"]');
    await sleep(1600);

    await context.close();
    rawWebmPath = await video.path();
    console.log(`[VIDEO] Captured raw WebM at ${rawWebmPath}`);
  } finally {
    await browser.close();
    await server.close();
  }

  // Transcode to crisp 1280x720 30fps H.264 +faststart MP4
  execFileSync(
    'ffmpeg',
    [
      '-y',
      '-i',
      rawWebmPath,
      '-vf',
      'scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2,fps=30',
      '-c:v',
      'libx264',
      '-preset',
      'medium',
      '-crf',
      '20',
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      '+faststart',
      '-an',
      OUT_MP4,
    ],
    { stdio: 'inherit' }
  );

  const probe = execFileSync(
    'ffprobe',
    [
      '-v',
      'error',
      '-select_streams',
      'v:0',
      '-show_entries',
      'stream=codec_name,width,height,r_frame_rate:format=duration,size',
      '-of',
      'json',
      OUT_MP4,
    ],
    { encoding: 'utf8' }
  );
  console.log('[VIDEO] ffprobe verification:', probe);

  try {
    fs.rmSync(tmpVideoDir, { recursive: true, force: true });
  } catch {
    // ignore cleanup error
  }
}

run().catch((err) => {
  console.error('[VIDEO] FAILED:', err);
  process.exit(1);
});
