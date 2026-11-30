# Gemini Voice Dictation (Chrome Extension)

Real-time streaming voice dictation across any text box and web document in Google Chrome, powered by **`gemini-3.5-transcribe-live`** over WebSockets.

## Features

- **Real-time streaming dictation**: Live interim words and finalized punctuation powered by `gemini-3.5-transcribe-live`.
- **Smart & Verbatim modes**: `SMART` mode removes filler words, resolves inline self-corrections, and formats text naturally; switch to `VERBATIM` anytime (with optional spoken `"new line"` / `"new paragraph"` formatting).
- **Broad editor compatibility**:
  - Inline live insertion inside `<input>`, `<textarea>` (React/Vue/Angular compatible), open Shadow DOM inputs, `google.com` search bars (with automatic focus recovery and search-bar auto-targeting), and standard `contenteditable` editors (Gmail, Notion, Slack, ProseMirror, TipTap, etc.).
  - Automatic fallback to the **Floating Preview HUD** for Google Docs (committing finalized text through `.docs-texteventtarget-iframe`), Monaco/CodeMirror/Office Online, and locked canvases/PDF viewers (with one-click Copy).
  - **Chrome Side Panel fallback for New Tab & restricted pages**: Pressing `Alt+Shift+D` or clicking Start on `chrome://newtab` (or other `chrome://` / Web Store pages) automatically opens the extension Side Panel where speech streams live, with `Enter` or one-click **Search Google** directly in the active tab.
- **Push-to-Talk (Hold to Dictate)**: Configure either a dedicated single key (`Right Ctrl`, `Right Alt`, `F9`) or a modifier combo (`Ctrl+Space`, `Alt+V`) in Settings. Releasing the key gracefully flushes buffered audio (`Finalizing...`) so short utterances are never cut off, with optional subtle audio cues. Note: Chrome blocks extensions from capturing keystrokes on `chrome://newtab` – use the Side Panel (`Alt+Shift+D`, where Push-to-Talk works) or open `https://www.google.com` (via Chrome's Home button, Startup page, or bookmark) for hands-free Push-to-Talk directly in Google Search.
- **Continuous cross-tab sessions**: Audio capture (`AudioWorklet` -> 16 kHz PCM + client-side Hybrid VAD) and the Gemini Live WebSocket run in an isolated Manifest V3 Offscreen Document. Dictation continues across natural pauses and follows focus across text boxes and tabs.
- **Standalone BYOK privacy**: Your Gemini API key is stored locally in `chrome.storage.local` and used only inside the extension's offscreen document – never exposed to web pages.
- **Language & Custom Vocabulary**: Auto-detects 70+ languages by default, supports BCP-47 language hints, and biases up to 1,000 custom names/acronyms via `customVocabulary`.

## Development

```powershell
npm.cmd install
npm.cmd run typecheck
npm.cmd test
npm.cmd run build
```

## Loading in Google Chrome

1. Run `npm.cmd run build` to generate the `dist/` folder.
2. Open `chrome://extensions` in Chrome and toggle **Developer mode** on.
3. Click **Load unpacked** and select the `dist/` directory.
4. Open the extension **Settings**, paste your Gemini API key (click **Test Connection**), and grant one-time microphone access.
5. Focus any text box or Google Doc and press `Alt+Shift+D` (or click the toolbar icon / right-click menu) to dictate.
