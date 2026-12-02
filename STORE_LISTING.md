# Chrome Web Store Listing & Review Submission Kit

Use the copy below when submitting **Voice Dictation for Gemini** in the [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole).

---

## 1. Store Listing Copy

- **Title:** `Voice Dictation for Gemini`
- **Short Description (127 / 132 chars):**
  `Real-time voice dictation across any text box, Gmail, Notion, Slack, and Google Docs powered by the Gemini Live Transcribe API.`
- **Category:** `Productivity`
- **Language:** `English`
- **Privacy Policy URL:**
  `https://onlyusemefeet.github.io/gemini-voice-dictation/privacy.html`
- **Homepage / Support URL:**
  `https://onlyusemefeet.github.io/gemini-voice-dictation/`

### Full Store Description

```text
Dictate naturally into any text box or document in Chrome with low-latency, real-time speech-to-text powered by Google's Gemini Live Transcribe API (gemini-3.5-transcribe-live).

KEY FEATURES
- Real-time streaming dictation: Watch words appear live as you speak inside inputs, textareas, Gmail, Notion, Slack, Google Search, and Google Docs.
- Smart & Verbatim modes: Smart mode automatically removes filler words ("um", "uh"), resolves inline self-corrections ("meet Tuesday, actually make that Wednesday"), and adds clean punctuation. Switch to Verbatim anytime (with spoken "new line" and "new paragraph").
- Works across complex editors: Inline live insertion for standard inputs and contenteditable editors, automatic Floating Preview HUD for Google Docs and canvas editors, plus a Side Panel with Enter-to-Search Google on Chrome's New Tab page.
- Toggle or Push-to-Talk: Activate with Alt+Shift+D (customizable), toolbar icon, right-click menu, or an optional Push-to-Talk key/combo (e.g. Right Ctrl, F9, or Ctrl+Space) with graceful release finalization.
- Cross-tab continuous sessions: Grant microphone permission once to the extension – no per-website prompts – and move freely between text boxes or tabs while dictating.
- 70+ languages & Custom Vocabulary: Auto-detects languages by default, supports BCP-47 language hints, and lets you bias up to 1,000 custom names, acronyms, or technical terms.
- 100% Free & Private (Bring Your Own Key): Zero developer servers, zero accounts, zero tracking. Uses your own Gemini API key (Google AI Studio offers a free tier) stored locally in Chrome and isolated from web pages.

GETTING STARTED
1. Install the extension (a quick 3-step setup page opens automatically).
2. Paste your Gemini API key from Google AI Studio and click Test Connection.
3. Click Allow Mic once, test dictation in the built-in practice box, and start dictating anywhere in Chrome!

DISCLAIMER
Voice Dictation for Gemini is an independent open-source extension powered by the Gemini API. It is not affiliated with, endorsed by, or sponsored by Google.
```

---

## 2. Single Purpose Statement (Privacy Practices Tab)

```text
Voice Dictation for Gemini provides real-time voice-to-text dictation into any web text input, rich-text editor, Google Doc, or browser Side Panel using the user's own Gemini API key.
```

---

## 3. Permission Justifications (Privacy Practices Tab)

- **`storage`**:
  `Stores the user's local preferences (transcription mode, language hint, custom vocabulary, Push-to-Talk hotkey, VAD timing) and Gemini API key locally in chrome.storage.local. The API key is stored under an isolated key never read by content scripts.`
- **`offscreen`**:
  `Captures microphone audio via AudioWorklet (16 kHz PCM), plays subtle optional start/finish chimes, and maintains the Gemini Live WebSocket session in an isolated extension document so users grant microphone permission once rather than per website and sessions persist smoothly across tab switches.`
- **`contextMenus`**:
  `Adds a "Toggle Voice Dictation for Gemini" item to the right-click context menu on editable fields and pages so users can start or stop dictation with a mouse click.`
- **`scripting`**:
  `Dynamically injects content.js into tabs that were already open before the extension was installed or updated when the user activates dictation.`
- **`sidePanel`**:
  `Opens a live dictation and Google Search scratchpad panel when the user activates dictation on restricted Chrome pages (such as chrome://newtab) where Chrome forbids content scripts.`
- **Host permissions (`https://*/*`, `http://*/*`)**:
  `Allows the extension's content script to detect focused text inputs, listen for the optional user-configured Push-to-Talk hotkey, render the floating active-recording pill, and insert dictated text into any website or web document (including Gmail, Notion, Slack, Google Search, and Google Docs) chosen by the user.`

---

## 4. Data Usage Disclosures (Privacy Practices Tab)

- **Checked categories:**
  - `Personal communications` (spoken microphone audio for dictated messages/emails is streamed directly to Google's Gemini API for transcription)
  - `Website content` (content script locally reads characters around the caret inside focused text inputs for spacing and inline live edits – never transmitted off-device)
  - `Authentication information` (stores the user's Gemini API key locally in `chrome.storage.local` and sends it to Google's Gemini API to authenticate WebSocket requests)
- **Unchecked categories:** Personally identifiable information, Health information, Financial and payment information, Location, Web history, User activity.
- **Certifications (all 3 checkboxes):**
  - I do not sell or transfer user data to third parties, outside of the approved use cases. (Checked)
  - I do not use or transfer user data for purposes that are unrelated to the item's single purpose. (Checked)
  - I do not use or transfer user data to determine creditworthiness or for lending purposes. (Checked)

---

## 5. Store Graphics Checklist

- **Extension Icon:** `public/icons/icon-128.png` (128×128 PNG – generated)
- **Small Promotional Tile:** `store-assets/promo-small-440x280.png` (440×280 PNG – generated via `npm.cmd run build:promo`)
- **Screenshots (1280×800 PNG – generated via `npm.cmd run build:screenshots`):**
  1. `store-assets/screenshot-1-inline-dictation.png` – Inline live dictation in web email with Smart Cleanup callout & floating Shadow DOM HUD pill.
  2. `store-assets/screenshot-2-google-docs-preview.png` – Google Docs dictation showing the Floating Preview HUD drawer committing cleanly.
  3. `store-assets/screenshot-3-newtab-sidepanel.png` – Chrome New Tab page with the Side Panel streaming a voice search query ready for Enter-to-Search Google.
  4. `store-assets/screenshot-4-settings-onboarding.png` – 3-Step Quick Setup, Custom Vocabulary, Push-to-Talk, and BYOK privacy settings.
- **Upload Archive:** Run `npm.cmd run zip` -> upload `release/voice-dictation-for-gemini-v1.0.0.zip`.
