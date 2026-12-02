# Voice Dictation for Gemini (Chrome Extension)

Real-time streaming voice dictation across any text box and web document in Google Chrome, powered by **`gemini-3.5-transcribe-live`** over WebSockets.

> **Disclaimer:** Voice Dictation for Gemini is an independent, open-source Chrome extension powered by the Gemini API – not affiliated with or endorsed by Google.

## Features

- **Real-time streaming dictation**: Live interim words and finalized punctuation powered by `gemini-3.5-transcribe-live`.
- **Smart & Verbatim modes**: `SMART` mode removes filler words, resolves inline self-corrections, and formats text naturally; switch to `VERBATIM` anytime (with optional spoken `"new line"` / `"new paragraph"` formatting).
- **Broad editor compatibility**:
  - Inline live insertion inside `<input>`, `<textarea>` (React/Vue/Angular compatible), open Shadow DOM inputs, `google.com` search bars (with automatic focus recovery and search-bar auto-targeting), and standard `contenteditable` editors (Gmail, Notion, Slack, ProseMirror, TipTap, etc.).
  - Automatic fallback to the **Floating Preview HUD** for Google Docs (committing finalized text through `.docs-texteventtarget-iframe`), Monaco/CodeMirror/Office Online, and locked canvases/PDF viewers (with one-click Copy).
  - **Chrome Side Panel fallback for New Tab & restricted pages**: Pressing your shortcut or clicking Start on `chrome://newtab` (or other `chrome://` / Web Store pages) automatically opens the extension Side Panel where speech streams live, with `Enter` or one-click **Search Google** directly in the active tab.
- **Push-to-Talk (Hold to Dictate)**: Configure either a dedicated single key (`Right Ctrl`, `Right Alt`, `F9`) or a modifier combo (`Ctrl+Space`, `Alt+V`) in Settings. Releasing the key gracefully flushes buffered audio (`Finalizing...`) so short utterances are never cut off, with optional subtle audio cues.
- **Guided First-Run Onboarding**: Installing the extension opens a 3-step setup flow with API key testing, one-time microphone permission, and an embedded live practice dictation box.
- **Privacy & Security (BYOK)**: Zero backend servers. Your Gemini API key is stored locally in an isolated `chrome.storage.local` key never read by content scripts, and `<input type="password">` fields are automatically excluded. See [PRIVACY.md](PRIVACY.md).
- **70+ Languages & Custom Vocabulary**: Auto-detects languages by default, supports BCP-47 language hints, and biases up to 1,000 custom names/acronyms via `customVocabulary`.

## Development

```powershell
npm.cmd install
npm.cmd run typecheck
npm.cmd test
npm.cmd run build
```

## Packaging for the Chrome Web Store

```powershell
npm.cmd run build:promo
npm.cmd run zip
```

- `npm.cmd run zip` builds `dist/` and creates `release/voice-dictation-for-gemini-v1.0.0.zip` ready for upload in the Chrome Web Store Developer Dashboard.
- See [STORE_LISTING.md](STORE_LISTING.md) for ready-to-paste Store descriptions, permission justifications, and Data Usage form answers, and [PRIVACY.md](PRIVACY.md) for the Privacy Policy.

## Loading Unpacked in Google Chrome

1. Run `npm.cmd run build` to generate the `dist/` folder.
2. Open `chrome://extensions` in Chrome and toggle **Developer mode** on.
3. Click **Load unpacked** and select the `dist/` directory.
4. Complete the 3-step Quick Setup page (paste your Gemini API key, click **Test Connection**, click **Allow Mic**, and test dictation right in the practice box).
5. Focus any text box or Google Doc and press `Alt+Shift+D` (or your configured Push-to-Talk key) to dictate.
