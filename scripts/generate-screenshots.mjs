/**
 * Renders 4 Chrome Web Store screenshots at pixel-exact 1280x800 resolution
 * using real Google Chrome headless mode and the extension's actual CSS,
 * SVG HUD controls, and PNG icons.
 */
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');
const outDir = resolve(rootDir, 'store-assets');

const CHROME_CANDIDATES = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  join(process.env.LOCALAPPDATA || '', 'Google\\Chrome\\Application\\chrome.exe'),
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium-browser',
];

function findChrome() {
  for (const p of CHROME_CANDIDATES) {
    if (p && existsSync(p)) return p;
  }
  throw new Error('Could not locate Google Chrome executable.');
}

const icon48DataUri =
  'data:image/png;base64,' +
  readFileSync(resolve(rootDir, 'public/icons/icon-48.png')).toString('base64');
const icon128DataUri =
  'data:image/png;base64,' +
  readFileSync(resolve(rootDir, 'public/icons/icon-128.png')).toString('base64');
const extensionStyles = readFileSync(resolve(rootDir, 'src/ui/styles.css'), 'utf8');

const SVG_GRIP = `<svg width="10" height="14" viewBox="0 0 10 14" fill="currentColor"><circle cx="2.5" cy="2.5" r="1.2"/><circle cx="7.5" cy="2.5" r="1.2"/><circle cx="2.5" cy="7" r="1.2"/><circle cx="7.5" cy="7" r="1.2"/><circle cx="2.5" cy="11.5" r="1.2"/><circle cx="7.5" cy="11.5" r="1.2"/></svg>`;
const SVG_PAUSE = `<svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor"><rect x="2" y="1.5" width="2.8" height="9" rx="0.9"/><rect x="7.2" y="1.5" width="2.8" height="9" rx="0.9"/></svg>`;
const SVG_STOP = `<svg width="11" height="11" viewBox="0 0 11 11" fill="currentColor"><rect x="1.5" y="1.5" width="8" height="8" rx="1.6"/></svg>`;

const SHARED_FRAME_CSS = `
* { box-sizing: border-box; }
html, body {
  margin: 0;
  padding: 0;
  width: 1280px;
  height: 800px;
  overflow: hidden;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
  -webkit-font-smoothing: antialiased;
}
.canvas-bg {
  width: 1280px;
  height: 800px;
  background: radial-gradient(circle at 18% 12%, #1e3a8a 0%, #0f172a 48%, #020617 100%);
  padding: 34px 44px 36px;
  display: flex;
  flex-direction: column;
  gap: 20px;
}
.hero-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  color: #f8fafc;
}
.hero-left {
  display: flex;
  align-items: center;
  gap: 14px;
}
.hero-left img {
  width: 40px;
  height: 40px;
  border-radius: 10px;
  box-shadow: 0 6px 18px rgba(37, 99, 235, 0.45);
}
.hero-title {
  font-size: 24px;
  font-weight: 700;
  letter-spacing: -0.02em;
  line-height: 1.15;
}
.hero-sub {
  font-size: 13.5px;
  color: #93c5fd;
  margin-top: 2px;
}
.hero-pill {
  background: rgba(59, 130, 246, 0.18);
  border: 1px solid rgba(96, 165, 250, 0.35);
  color: #bfdbfe;
  font-size: 12.5px;
  font-weight: 600;
  padding: 7px 14px;
  border-radius: 999px;
}
.browser {
  flex: 1;
  background: #ffffff;
  border-radius: 16px;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  box-shadow: 0 28px 65px rgba(2, 6, 23, 0.65), 0 0 0 1px rgba(148, 163, 184, 0.2);
}
.chrome-top {
  height: 42px;
  background: #e2e8f0;
  display: flex;
  align-items: center;
  padding: 0 14px;
  gap: 12px;
  border-bottom: 1px solid #cbd5e1;
  flex-shrink: 0;
}
.traffic {
  display: flex;
  gap: 7px;
}
.traffic span {
  width: 11px;
  height: 11px;
  border-radius: 50%;
}
.tab-chip {
  background: #ffffff;
  color: #0f172a;
  font-size: 12px;
  font-weight: 600;
  padding: 6px 14px;
  border-radius: 9px 9px 0 0;
  margin-top: 8px;
  display: flex;
  align-items: center;
  gap: 8px;
}
.omnibox {
  flex: 1;
  max-width: 540px;
  height: 28px;
  background: #f8fafc;
  border-radius: 999px;
  border: 1px solid #cbd5e1;
  display: flex;
  align-items: center;
  padding: 0 14px;
  font-size: 12px;
  color: #475569;
  margin-left: auto;
}
.ext-icon-wrap {
  position: relative;
  display: flex;
  align-items: center;
  margin-left: 8px;
}
.ext-icon-wrap img {
  width: 22px;
  height: 22px;
  border-radius: 5px;
}
.ext-badge {
  position: absolute;
  right: -6px;
  bottom: -4px;
  background: #ef4444;
  color: #fff;
  font-size: 8.5px;
  font-weight: 800;
  padding: 1px 4px;
  border-radius: 4px;
}
.viewport {
  flex: 1;
  position: relative;
  overflow: hidden;
  display: flex;
}
/* Real Floating Shadow DOM HUD Pill styling */
.hud-wrap {
  position: absolute;
  left: 50%;
  bottom: 24px;
  transform: translateX(-50%);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 9px;
  z-index: 50;
}
.hud-preview {
  width: 470px;
  background: rgba(15, 23, 42, 0.94);
  border: 1px solid rgba(148, 163, 184, 0.26);
  border-radius: 14px;
  padding: 12px 15px;
  box-shadow: 0 16px 38px rgba(2, 6, 23, 0.45);
  color: #f8fafc;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.hud-preview-hd {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 11px;
  color: #94a3b8;
}
.hud-copy {
  border: 1px solid rgba(148, 163, 184, 0.3);
  background: rgba(30, 41, 59, 0.9);
  color: #e2e8f0;
  font-size: 11px;
  font-weight: 600;
  border-radius: 6px;
  padding: 2px 9px;
}
.hud-preview-body {
  font-size: 13.5px;
  line-height: 1.48;
  color: #f8fafc;
}
.hud-interim {
  color: #93c5fd;
  font-style: italic;
}
.hud-pill {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  height: 44px;
  padding: 0 11px 0 10px;
  border-radius: 9999px;
  background: rgba(15, 23, 42, 0.95);
  border: 1px solid rgba(96, 165, 250, 0.6);
  box-shadow: 0 14px 34px rgba(2, 6, 23, 0.48), 0 0 18px rgba(59, 130, 246, 0.28);
  color: #f8fafc;
}
.hud-grip { display: inline-flex; color: rgba(148, 163, 184, 0.65); }
.hud-dot {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: #ef4444;
  box-shadow: 0 0 0 3px rgba(239, 68, 68, 0.28);
}
.hud-bars {
  display: inline-flex;
  align-items: center;
  gap: 2.5px;
  height: 18px;
}
.hud-bar {
  width: 3px;
  border-radius: 99px;
  background: linear-gradient(180deg, #60a5fa 0%, #38bdf8 100%);
}
.hud-status { font-size: 12.5px; font-weight: 600; color: #e2e8f0; }
.hud-mode {
  border: 1px solid rgba(96, 165, 250, 0.38);
  background: rgba(37, 99, 235, 0.24);
  color: #bfdbfe;
  font-size: 11px;
  font-weight: 700;
  border-radius: 999px;
  padding: 3px 10px;
}
.hud-btn {
  width: 26px;
  height: 26px;
  border-radius: 50%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: rgba(51, 65, 85, 0.6);
  color: #e2e8f0;
}
.hud-btn.stop {
  background: rgba(239, 68, 68, 0.25);
  color: #fca5a5;
}
`;

function renderHudPillHtml(previewHtml = '') {
  return `
    <div class="hud-wrap">
      ${previewHtml}
      <div class="hud-pill">
        <span class="hud-grip">${SVG_GRIP}</span>
        <span class="hud-dot"></span>
        <span class="hud-bars">
          <span class="hud-bar" style="height: 8px;"></span>
          <span class="hud-bar" style="height: 15px;"></span>
          <span class="hud-bar" style="height: 18px;"></span>
          <span class="hud-bar" style="height: 13px;"></span>
          <span class="hud-bar" style="height: 7px;"></span>
        </span>
        <span class="hud-status">Listening</span>
        <span class="hud-mode">Smart</span>
        <span class="hud-btn">${SVG_PAUSE}</span>
        <span class="hud-btn stop">${SVG_STOP}</span>
      </div>
    </div>
  `;
}

// ---------------------------------------------------------------------------
// Screenshot 1: Inline Live Dictation in Web Email Composer + Smart Cleanup
// ---------------------------------------------------------------------------
const shot1Html = `<!DOCTYPE html>
<html><head><meta charset="UTF-8"><style>
${SHARED_FRAME_CSS}
.mail-shell { flex: 1; display: flex; background: #f8fafc; }
.mail-sidebar {
  width: 210px;
  background: #f1f5f9;
  border-right: 1px solid #e2e8f0;
  padding: 18px 14px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.compose-btn {
  background: #2563eb;
  color: #fff;
  font-weight: 600;
  font-size: 13px;
  padding: 10px 16px;
  border-radius: 12px;
  margin-bottom: 10px;
  text-align: center;
}
.nav-item {
  font-size: 13px;
  color: #475569;
  padding: 7px 12px;
  border-radius: 8px;
  display: flex;
  justify-content: space-between;
}
.nav-item.active { background: #dbeafe; color: #1d4ed8; font-weight: 600; }
.mail-main {
  flex: 1;
  padding: 26px 34px;
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.composer {
  background: #ffffff;
  border: 1px solid #cbd5e1;
  border-radius: 14px;
  box-shadow: 0 8px 24px rgba(15, 23, 42, 0.06);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  flex: 1;
}
.composer-hd {
  background: #f8fafc;
  padding: 12px 18px;
  border-bottom: 1px solid #e2e8f0;
  font-size: 13.5px;
  font-weight: 700;
  color: #0f172a;
}
.composer-row {
  padding: 9px 18px;
  border-bottom: 1px solid #f1f5f9;
  font-size: 13px;
  color: #64748b;
  display: flex;
  gap: 10px;
}
.composer-row strong { color: #0f172a; font-weight: 600; }
.composer-body {
  padding: 20px 22px;
  font-size: 15.5px;
  line-height: 1.7;
  color: #0f172a;
  flex: 1;
}
.caret {
  display: inline-block;
  width: 2px;
  height: 18px;
  background: #2563eb;
  vertical-align: -3px;
  margin-left: 1px;
}
.live-span {
  background: rgba(59, 130, 246, 0.12);
  border-bottom: 2px solid #3b82f6;
  border-radius: 3px;
  padding: 1px 3px;
  color: #1e40af;
}
.callout {
  position: absolute;
  right: 36px;
  top: 26px;
  width: 315px;
  background: #0f172a;
  color: #f8fafc;
  border: 1px solid rgba(96, 165, 250, 0.4);
  border-radius: 13px;
  padding: 13px 15px;
  box-shadow: 0 12px 28px rgba(2, 6, 23, 0.25);
  font-size: 12.5px;
  line-height: 1.45;
}
.callout-tag {
  display: inline-block;
  font-size: 10.5px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: #60a5fa;
  margin-bottom: 5px;
}
.callout-spoken { color: #94a3b8; font-style: italic; margin-bottom: 6px; }
.callout-clean { color: #86efac; font-weight: 600; }
</style></head>
<body>
<div class="canvas-bg">
  <div class="hero-bar">
    <div class="hero-left">
      <img src="${icon128DataUri}" alt="icon" />
      <div>
        <div class="hero-title">Real-Time Inline Dictation Across Any Text Box</div>
        <div class="hero-sub">Smart Mode removes filler words, fixes self-corrections, and punctuates live as you speak</div>
      </div>
    </div>
    <div class="hero-pill">Alt+Shift+D or Push-to-Talk</div>
  </div>

  <div class="browser">
    <div class="chrome-top">
      <div class="traffic">
        <span style="background:#ef4444;"></span>
        <span style="background:#f59e0b;"></span>
        <span style="background:#22c55e;"></span>
      </div>
      <div class="tab-chip">Inbox – Team Mail</div>
      <div class="omnibox">https://mail.google.com/mail/u/0/#inbox?compose=new</div>
      <div class="ext-icon-wrap">
        <img src="${icon48DataUri}" alt="ext" />
        <span class="ext-badge">ON</span>
      </div>
    </div>
    <div class="viewport">
      <div class="mail-shell">
        <aside class="mail-sidebar">
          <div class="compose-btn">Compose</div>
          <div class="nav-item active"><span>Inbox</span><span>12</span></div>
          <div class="nav-item"><span>Starred</span><span>3</span></div>
          <div class="nav-item"><span>Sent</span><span></span></div>
          <div class="nav-item"><span>Drafts</span><span>2</span></div>
        </aside>
        <section class="mail-main">
          <div class="composer">
            <div class="composer-hd">New Message</div>
            <div class="composer-row"><span>To</span><strong>sarah.chen@company.com</strong></div>
            <div class="composer-row"><span>Subject</span><strong>Q4 Launch Timeline &amp; Design Review</strong></div>
            <div class="composer-body">
              <p style="margin:0 0 14px;">Hi Sarah,</p>
              <p style="margin:0 0 14px;">Thanks for sending over the Q4 launch timeline. Everything looks on track for the beta rollout next week.</p>
              <p style="margin:0;">Let's move the design review to Wednesday at 3:00 PM <span class="live-span">and loop in the mobile engineering team</span><span class="caret"></span></p>
            </div>
          </div>
        </section>
      </div>

      <div class="callout">
        <div class="callout-tag">Smart Mode Live Cleanup</div>
        <div class="callout-spoken">Spoken: "Um, let's move the design review to Tuesday, actually make that Wednesday at three..."</div>
        <div class="callout-clean">Inserted: "Let's move the design review to Wednesday at 3:00 PM..."</div>
      </div>

      ${renderHudPillHtml()}
    </div>
  </div>
</div>
</body></html>`;

// ---------------------------------------------------------------------------
// Screenshot 2: Google Docs Canvas Editor + Floating Preview HUD Drawer
// ---------------------------------------------------------------------------
const shot2Html = `<!DOCTYPE html>
<html><head><meta charset="UTF-8"><style>
${SHARED_FRAME_CSS}
.docs-shell { flex: 1; display: flex; flex-direction: column; background: #edf2f7; }
.docs-header {
  background: #ffffff;
  border-bottom: 1px solid #e2e8f0;
  padding: 10px 22px;
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.docs-title { font-size: 15px; font-weight: 700; color: #0f172a; }
.docs-toolbar {
  background: #f8fafc;
  margin: 10px 22px 0;
  border: 1px solid #e2e8f0;
  border-radius: 999px;
  padding: 6px 18px;
  font-size: 12px;
  color: #475569;
  display: flex;
  gap: 18px;
}
.docs-canvas {
  flex: 1;
  display: flex;
  justify-content: center;
  padding: 18px 24px 0;
  overflow: hidden;
}
.docs-page {
  width: 780px;
  background: #ffffff;
  border: 1px solid #cbd5e1;
  box-shadow: 0 6px 20px rgba(15, 23, 42, 0.08);
  padding: 40px 64px;
  color: #1e293b;
}
.docs-page h1 {
  margin: 0 0 14px;
  font-size: 24px;
  color: #0f172a;
}
.docs-page p {
  margin: 0 0 14px;
  font-size: 14.5px;
  line-height: 1.72;
}
.docs-page ul {
  margin: 0 0 14px;
  padding-left: 22px;
  font-size: 14.5px;
  line-height: 1.75;
}
.caret {
  display: inline-block;
  width: 2px;
  height: 17px;
  background: #0f172a;
  vertical-align: -3px;
}
</style></head>
<body>
<div class="canvas-bg">
  <div class="hero-bar">
    <div class="hero-left">
      <img src="${icon128DataUri}" alt="icon" />
      <div>
        <div class="hero-title">Seamless Dictation in Google Docs &amp; Rich Documents</div>
        <div class="hero-sub">Automatic Floating Preview HUD streams interim words live and commits cleanly into Docs</div>
      </div>
    </div>
    <div class="hero-pill">Google Docs &amp; Canvas Support</div>
  </div>

  <div class="browser">
    <div class="chrome-top">
      <div class="traffic">
        <span style="background:#ef4444;"></span>
        <span style="background:#f59e0b;"></span>
        <span style="background:#22c55e;"></span>
      </div>
      <div class="tab-chip">Product Roadmap Q4 – Google Docs</div>
      <div class="omnibox">https://docs.google.com/document/d/1x9aB2...</div>
      <div class="ext-icon-wrap">
        <img src="${icon48DataUri}" alt="ext" />
        <span class="ext-badge">ON</span>
      </div>
    </div>
    <div class="viewport">
      <div class="docs-shell">
        <div class="docs-header">
          <div class="docs-title">Product Roadmap – Q4 Release Notes</div>
          <div style="font-size: 12px; color: #64748b;">Saved to Drive</div>
        </div>
        <div class="docs-toolbar">
          <span>Normal text</span><span>Inter</span><span>11</span><strong>B</strong><em>I</em><u>U</u><span>Bullets</span><span>Align</span>
        </div>
        <div class="docs-canvas">
          <div class="docs-page">
            <h1>Q4 Voice Workflow Highlights</h1>
            <p>Our goal for Q4 is to eliminate context switching during long-form writing, code reviews, and meeting notes. Key deliverables finalized this sprint include:</p>
            <ul>
              <li>Low-latency WebSocket streaming with Hybrid VAD pause detection.</li>
              <li>Custom vocabulary biasing for internal product names and technical acronyms.</li>
              <li>Seamless cross-tab follow-focus without repeating microphone prompts.<span class="caret"></span></li>
            </ul>
          </div>
        </div>
      </div>

      ${renderHudPillHtml(`
        <div class="hud-preview">
          <div class="hud-preview-hd">
            <span>Live preview – Google Docs</span>
            <span class="hud-copy">Copy</span>
          </div>
          <div class="hud-preview-body">
            <span>Seamless cross-tab follow-focus without repeating microphone prompts. </span>
            <span class="hud-interim">Next week we will begin rolling out...</span>
          </div>
        </div>
      `)}
    </div>
  </div>
</div>
</body></html>`;

// ---------------------------------------------------------------------------
// Screenshot 3: New Tab + Chrome Side Panel Voice Search
// ---------------------------------------------------------------------------
const shot3Html = `<!DOCTYPE html>
<html><head><meta charset="UTF-8"><style>
${SHARED_FRAME_CSS}
${extensionStyles}
.ntp-layout { flex: 1; display: flex; }
.ntp-main {
  flex: 1;
  background: #ffffff;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 26px;
  padding: 36px;
}
.google-wordmark {
  font-size: 64px;
  font-weight: 700;
  letter-spacing: -0.04em;
  line-height: 1;
}
.ntp-search-bar {
  width: 520px;
  height: 46px;
  border-radius: 999px;
  border: 1px solid #cbd5e1;
  box-shadow: 0 3px 12px rgba(15, 23, 42, 0.08);
  display: flex;
  align-items: center;
  padding: 0 20px;
  color: #64748b;
  font-size: 14px;
}
.ntp-shortcuts {
  display: flex;
  gap: 24px;
}
.ntp-tile {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  color: #475569;
}
.ntp-circle {
  width: 44px;
  height: 44px;
  border-radius: 50%;
  background: #f1f5f9;
  display: flex;
  align-items: center;
  justify-content: center;
  font-weight: 700;
  color: #2563eb;
}
.sidepanel-pane {
  width: 380px;
  background: #0b1120;
  color: #f8fafc;
  border-left: 1px solid rgba(148, 163, 184, 0.24);
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 13px;
}
</style></head>
<body>
<div class="canvas-bg">
  <div class="hero-bar">
    <div class="hero-left">
      <img src="${icon128DataUri}" alt="icon" />
      <div>
        <div class="hero-title">New Tab Side Panel &amp; Instant Voice Google Search</div>
        <div class="hero-sub">Press Alt+Shift+D on Chrome's New Tab to dictate live and hit Enter to search Google</div>
      </div>
    </div>
    <div class="hero-pill">Side Panel + Enter to Search</div>
  </div>

  <div class="browser">
    <div class="chrome-top">
      <div class="traffic">
        <span style="background:#ef4444;"></span>
        <span style="background:#f59e0b;"></span>
        <span style="background:#22c55e;"></span>
      </div>
      <div class="tab-chip">New Tab</div>
      <div class="omnibox">Search Google or type a URL</div>
      <div class="ext-icon-wrap">
        <img src="${icon48DataUri}" alt="ext" />
        <span class="ext-badge">ON</span>
      </div>
    </div>
    <div class="viewport">
      <div class="ntp-layout">
        <div class="ntp-main">
          <div class="google-wordmark">
            <span style="color:#4285f4;">G</span><span style="color:#ea4335;">o</span><span style="color:#fbbc05;">o</span><span style="color:#4285f4;">g</span><span style="color:#34a853;">l</span><span style="color:#ea4335;">e</span>
          </div>
          <div class="ntp-search-bar">Search Google or type a URL</div>
          <div class="ntp-shortcuts">
            <div class="ntp-tile"><div class="ntp-circle">M</div><span>Mail</span></div>
            <div class="ntp-tile"><div class="ntp-circle">D</div><span>Docs</span></div>
            <div class="ntp-tile"><div class="ntp-circle">G</div><span>GitHub</span></div>
            <div class="ntp-tile"><div class="ntp-circle">N</div><span>Notion</span></div>
          </div>
        </div>

        <aside class="sidepanel-pane">
          <div class="popup-header">
            <div class="brand">
              <img src="${icon48DataUri}" alt="icon" />
              <div>
                <div class="brand-title" style="color:#f8fafc;">Voice Dictation for Gemini</div>
                <div class="brand-sub">New Tab &amp; Scratchpad Panel</div>
              </div>
            </div>
            <span class="badge live">Listening</span>
          </div>

          <div class="row">
            <button type="button" class="btn btn-danger" style="flex:1;">Stop Dictation</button>
            <button type="button" class="btn btn-secondary">Pause</button>
          </div>

          <div class="meter-track">
            <div class="meter-fill" style="width: 68%;"></div>
          </div>

          <div class="segmented">
            <button type="button" class="active">Smart</button>
            <button type="button">Verbatim</button>
          </div>

          <div class="field" style="flex:1; display:flex; flex-direction:column;">
            <label class="field-label">
              <span>Dictated Text / Search Query</span>
              <span class="field-hint">Enter = Search Google</span>
            </label>
            <textarea class="textarea" style="flex:1; font-family:inherit; font-size:14.5px; line-height:1.5;">best USB condenser microphones for desk voice dictation under 150 dollars</textarea>
          </div>

          <div class="row">
            <button type="button" class="btn btn-primary" style="flex:1;">Search Google</button>
            <button type="button" class="btn btn-secondary">Copy</button>
            <button type="button" class="btn btn-secondary">Clear</button>
          </div>

          <div class="card" style="padding:11px 13px; display:flex; flex-direction:column; gap:8px;">
            <div class="field-hint" style="margin:0; color:#cbd5e1;">
              <strong>Push-to-Talk works here too</strong> – or open <code>google.com</code> for direct in-page dictation.
            </div>
            <button type="button" class="btn btn-secondary" style="width:100%; padding:7px 12px; font-size:12px;">
              Open google.com in Active Tab
            </button>
          </div>
        </aside>
      </div>
    </div>
  </div>
</div>
</body></html>`;

// ---------------------------------------------------------------------------
// Screenshot 4: 3-Step Quick Setup, Custom Vocabulary & Push-to-Talk Settings
// ---------------------------------------------------------------------------
const shot4Html = `<!DOCTYPE html>
<html><head><meta charset="UTF-8"><style>
${SHARED_FRAME_CSS}
${extensionStyles}
.settings-viewport {
  flex: 1;
  background: #0b1120;
  padding: 22px 28px;
  display: grid;
  grid-template-columns: 1.05fr 0.95fr;
  gap: 18px;
  overflow: hidden;
}
.col-stack {
  display: flex;
  flex-direction: column;
  gap: 14px;
}
</style></head>
<body>
<div class="canvas-bg">
  <div class="hero-bar">
    <div class="hero-left">
      <img src="${icon128DataUri}" alt="icon" />
      <div>
        <div class="hero-title">1-Minute Setup, Custom Vocabulary &amp; Push-to-Talk</div>
        <div class="hero-sub">100% Free BYOK – zero developer servers, isolated API key storage, 70+ languages</div>
      </div>
    </div>
    <div class="hero-pill">Private &amp; Local BYOK</div>
  </div>

  <div class="browser" style="background:#0b1120;">
    <div class="chrome-top" style="background:#1e293b; border-bottom-color:rgba(148,163,184,0.2);">
      <div class="traffic">
        <span style="background:#ef4444;"></span>
        <span style="background:#f59e0b;"></span>
        <span style="background:#22c55e;"></span>
      </div>
      <div class="tab-chip" style="background:#0b1120; color:#f8fafc;">Voice Dictation for Gemini – Settings</div>
      <div class="omnibox" style="background:#0f172a; border-color:rgba(148,163,184,0.25); color:#94a3b8;">chrome-extension://.../options.html?welcome=1</div>
    </div>
    <div class="settings-viewport">
      <!-- Left Column: 3-Step Quick Setup -->
      <div class="col-stack">
        <section class="card onboarding-card" style="padding:16px 18px;">
          <div class="row" style="justify-content:space-between; margin-bottom:10px;">
            <div>
              <h2 class="section-title" style="margin:0; font-size:15px;">Quick Setup (Under 1 Minute)</h2>
              <span class="field-hint">Complete these three steps to start dictating anywhere.</span>
            </div>
            <span class="badge ok">All Set!</span>
          </div>

          <div class="step-list" style="gap:10px;">
            <div class="step-item done" style="padding:10px 12px;">
              <span class="step-num">1</span>
              <div class="step-content">
                <div class="row" style="justify-content:space-between;">
                  <strong style="font-size:13px;">Add your Gemini API key</strong>
                  <span class="badge ok">Verified</span>
                </div>
                <span class="field-hint">Stored locally in an isolated key never read by web pages.</span>
              </div>
            </div>

            <div class="step-item done" style="padding:10px 12px;">
              <span class="step-num">2</span>
              <div class="step-content">
                <div class="row" style="justify-content:space-between;">
                  <strong style="font-size:13px;">Allow one-time microphone access</strong>
                  <span class="badge ok">Allowed</span>
                </div>
                <span class="field-hint">Works across all websites with zero per-site permission popups.</span>
              </div>
            </div>

            <div class="step-item done" style="padding:10px 12px;">
              <span class="step-num">3</span>
              <div class="step-content">
                <div class="row" style="justify-content:space-between;">
                  <strong style="font-size:13px;">Try dictating right here</strong>
                  <span class="badge ok">Working!</span>
                </div>
                <textarea class="textarea" style="min-height:68px; font-family:inherit; font-size:13px;">Let's meet Wednesday at 3:00 PM to review the Kubernetes deployment and BigQuery metrics.</textarea>
                <div class="meter-track"><div class="meter-fill" style="width:54%;"></div></div>
                <div class="row">
                  <button type="button" class="btn btn-primary" style="padding:6px 12px; font-size:12px;">Start Practice Dictation</button>
                  <button type="button" class="btn btn-ghost" style="font-size:12px;">Clear</button>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section class="card" style="padding:14px 18px;">
          <div class="row" style="justify-content:space-between; margin-bottom:8px;">
            <strong style="font-size:14px;">Gemini API Key (BYOK)</strong>
            <span class="badge ok">Connected</span>
          </div>
          <div class="row">
            <input class="input" type="password" value="AIzaSyDemoKeyValueForScreenshot123456" style="padding:7px 10px;" />
            <button type="button" class="btn btn-primary" style="padding:7px 14px; font-size:12.5px; white-space:nowrap; flex-shrink:0;">Test Connection</button>
          </div>
        </section>
      </div>

      <!-- Right Column: Vocabulary, Language & Push-to-Talk -->
      <div class="col-stack">
        <section class="card" style="padding:16px 18px; display:flex; flex-direction:column; gap:12px;">
          <h2 class="section-title" style="margin:0; font-size:15px;">Language &amp; Custom Vocabulary</h2>
          <div class="grid-2">
            <div class="field">
              <span class="field-label">Default Mode</span>
              <div class="segmented">
                <button type="button" class="active">Smart</button>
                <button type="button">Verbatim</button>
              </div>
            </div>
            <div class="field">
              <span class="field-label">Language Hint</span>
              <select class="select" style="padding:7px 10px;"><option>Auto-detect (70+ languages)</option></select>
            </div>
          </div>

          <div class="field">
            <div class="field-label">
              <span>Custom Vocabulary Biasing</span>
              <span class="badge">4 / 1,000</span>
            </div>
            <textarea class="textarea" style="min-height:96px; overflow:hidden;">Antigravity
Kubernetes
BigQuery
TypeScript</textarea>
            <span class="field-hint">Bias up to 1,000 proper nouns, acronyms, and domain terms natively.</span>
          </div>
        </section>

        <section class="card" style="padding:16px 18px; display:flex; flex-direction:column; gap:12px;">
          <h2 class="section-title" style="margin:0; font-size:15px;">Insertion &amp; Push-to-Talk</h2>

          <div class="switch-row">
            <div>
              <div class="field-label">Inline live insertion everywhere possible</div>
              <div class="field-hint">Auto-fallback to Floating Preview on Google Docs.</div>
            </div>
            <label class="switch"><input type="checkbox" checked /><span class="slider"></span></label>
          </div>

          <div class="switch-row">
            <div>
              <div class="field-label">Subtle audio cues</div>
              <div class="field-hint">Soft chime when mic goes live &amp; finishes finalizing.</div>
            </div>
            <label class="switch"><input type="checkbox" checked /><span class="slider"></span></label>
          </div>

          <div class="field">
            <span class="field-label">Push-to-Talk Key (Hold to Dictate)</span>
            <div class="row">
              <input class="input" type="text" readonly value="Ctrl + Space" style="padding:7px 10px;" />
              <button type="button" class="btn btn-secondary" style="padding:7px 12px; font-size:12.5px;">Clear</button>
            </div>
            <span class="field-hint">Gracefully flushes trailing words on key release.</span>
          </div>
        </section>
      </div>
    </div>
  </div>
</div>
</body></html>`;

function readPngDimensions(filePath) {
  const buf = readFileSync(filePath);
  // PNG signature is 8 bytes, IHDR length 4 bytes, 'IHDR' 4 bytes, width UInt32BE @16, height UInt32BE @20
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  return { width, height, bytes: buf.length };
}

function main() {
  const chromePath = findChrome();
  mkdirSync(outDir, { recursive: true });
  const tempDir = mkdtempSync(join(tmpdir(), 'vdg-shots-'));

  const jobs = [
    { name: 'screenshot-1-inline-dictation.png', html: shot1Html },
    { name: 'screenshot-2-google-docs-preview.png', html: shot2Html },
    { name: 'screenshot-3-newtab-sidepanel.png', html: shot3Html },
    { name: 'screenshot-4-settings-onboarding.png', html: shot4Html },
  ];

  try {
    for (const job of jobs) {
      const htmlPath = join(tempDir, `${job.name}.html`);
      const outPath = resolve(outDir, job.name);
      writeFileSync(htmlPath, job.html, 'utf8');

      const fileUrl = pathToFileURL(htmlPath).href;
      execFileSync(
        chromePath,
        [
          '--headless=new',
          '--disable-gpu',
          '--hide-scrollbars',
          '--force-device-scale-factor=1',
          '--window-size=1280,800',
          '--virtual-time-budget=2000',
          `--screenshot=${outPath}`,
          fileUrl,
        ],
        { stdio: 'pipe' }
      );

      const dims = readPngDimensions(outPath);
      if (dims.width !== 1280 || dims.height !== 800) {
        throw new Error(
          `Expected 1280x800 for ${job.name}, got ${dims.width}x${dims.height}`
        );
      }
      console.log(
        `Captured ${job.name} (${dims.width}x${dims.height}, ${(dims.bytes / 1024).toFixed(1)} kB)`
      );
    }
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
}

main();
