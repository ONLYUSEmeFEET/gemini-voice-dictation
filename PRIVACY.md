# Privacy Policy – Voice Dictation for Gemini

**Last updated:** December 2, 2026

**Voice Dictation for Gemini** is an independent, open-source Bring-Your-Own-Key (BYOK) Chrome extension. We take your privacy seriously and operate **zero backend servers**.

## 1. Data We Collect

**None.** The developer of Voice Dictation for Gemini does not collect, receive, store, analyze, or sell any personal data, microphone audio, transcriptions, browsing history, or API keys.

## 2. How Audio & Text Are Processed

- **Microphone Audio:** Audio is captured only when you explicitly start dictation (via keyboard shortcut, Push-to-Talk hotkey, toolbar popup, context menu, or Side Panel). Audio is converted locally in Chrome to 16 kHz PCM and streamed **directly from your browser** to Google's Gemini API (`wss://generativelanguage.googleapis.com`) using your own Gemini API key.
- **Transcriptions:** Returned text is inserted directly into the web text box or document you have focused (or into the extension Side Panel / practice box). Transcriptions are not logged or stored by the extension after your dictation session ends.
- **Password Fields Excluded:** Password input fields (`<input type="password">`) are intentionally excluded and never targeted by dictation.
- **Third-Party Service:** Because audio is sent directly to the Google Gemini API using your API key, Google's processing of that audio is governed by the [Gemini API Terms of Service](https://ai.google.dev/gemini-api/terms) and [Google Privacy Policy](https://policies.google.com/privacy).

## 3. Local Storage

Your settings and Gemini API key are stored locally inside your browser via Chrome's `chrome.storage.local` API:
- **API Key (`gemini_dictation_secrets_v1`):** Stored separately from general preferences and read only by the extension's privileged background, offscreen, and options pages – never read by web-page content scripts or exposed to websites.
- **Preferences (`gemini_dictation_prefs_v1`):** Stores your transcription mode, language hint, custom vocabulary list, microphone choice, VAD pause timing, Push-to-Talk hotkey, and floating pill position locally on your device.

You can delete all stored data at any time by clearing your API key in Settings or uninstalling the extension.

## 4. Permissions

The extension requests only the permissions required to capture microphone audio and insert dictated text into web pages and documents:
- `storage`: Save your local settings and API key.
- `offscreen`: Capture microphone audio and maintain the live WebSocket stream across tabs without per-site microphone prompts.
- `contextMenus`: Provide a right-click menu shortcut to toggle dictation.
- `scripting` and `https://*/*`, `http://*/*` host access: Inject the dictation adapter and floating status pill into web pages so you can dictate inline into any text field or document.
- `sidePanel`: Provide a live dictation and Google Search scratchpad on restricted Chrome pages (such as `chrome://newtab`).

## 5. Contact

If you have privacy questions or security reports, please open an issue on the public repository:
https://github.com/ONLYUSEmeFEET/gemini-voice-dictation/issues
