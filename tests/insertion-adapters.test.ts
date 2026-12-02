// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ClipboardFallbackAdapter } from '../src/content/adapters/clipboard-fallback-adapter';
import { GoogleDocsAdapter } from '../src/content/adapters/google-docs-adapter';
import { InputTextareaAdapter } from '../src/content/adapters/input-textarea-adapter';
import { detectActiveTarget } from '../src/content/target-detector';

describe('InputTextareaAdapter', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('streams inline interim text and applies SMART cumulative self-corrections cleanly', () => {
    const textarea = document.createElement('textarea');
    textarea.value = 'Notes: ';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.setSelectionRange(7, 7);

    const inputEvents: Event[] = [];
    textarea.addEventListener('input', (e) => inputEvents.push(e));

    const adapter = new InputTextareaAdapter(textarea, true);

    // Turn 1 interim + final
    adapter.applyInterim('let us meet Tuesday', 'SMART');
    expect(textarea.value).toBe('Notes: let us meet Tuesday');

    adapter.applyFinal("Let's meet Tuesday.", 'SMART', true);
    expect(textarea.value).toBe("Notes: Let's meet Tuesday.");

    // Turn 2 interim + cumulative SMART revision replacing Tuesday -> Wednesday
    adapter.applyInterim('actually Wednesday', 'SMART');
    expect(textarea.value).toBe("Notes: Let's meet Tuesday. actually Wednesday");

    adapter.applyFinal("Let's meet Wednesday.", 'SMART', true);
    expect(textarea.value).toBe("Notes: Let's meet Wednesday.");
    expect(inputEvents.length).toBeGreaterThanOrEqual(4);
  });

  it('appends VERBATIM segments with spoken formatting and smart spacing', () => {
    const textarea = document.createElement('textarea');
    document.body.appendChild(textarea);
    textarea.focus();

    const adapter = new InputTextareaAdapter(textarea, true);

    adapter.applyInterim('hello', 'VERBATIM');
    expect(textarea.value).toBe('hello');

    adapter.applyFinal('Hello world', 'VERBATIM', true);
    expect(textarea.value).toBe('Hello world');

    adapter.applyFinal('new paragraph Second paragraph', 'VERBATIM', true);
    expect(textarea.value).toBe('Hello world\n\nSecond paragraph');
  });

  it('checkpoints anchor if user manually edits the field mid-session', () => {
    const input = document.createElement('input');
    input.type = 'text';
    document.body.appendChild(input);
    input.focus();

    const adapter = new InputTextareaAdapter(input, true);
    adapter.applyFinal('Hello', 'SMART', true);
    expect(input.value).toBe('Hello');

    // User manually types " there!"
    input.value = 'Hello there!';
    input.setSelectionRange(input.value.length, input.value.length);

    // Subsequent dictation appends at the new cursor without clobbering manual edit
    adapter.applyFinal('How are you?', 'SMART', true);
    expect(input.value).toBe('Hello there! How are you?');
  });
});

describe('TargetDetector', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('detects standard inputs, read-only inputs, and open Shadow DOM inputs', () => {
    const input = document.createElement('input');
    input.type = 'search';
    document.body.appendChild(input);
    input.focus();
    expect(detectActiveTarget(document).kind).toBe('input-textarea');

    input.readOnly = true;
    expect(detectActiveTarget(document).kind).toBe('none');

    // Open Shadow DOM input
    const host = document.createElement('div');
    const shadow = host.attachShadow({ mode: 'open' });
    const shadowTextarea = document.createElement('textarea');
    shadow.appendChild(shadowTextarea);
    document.body.appendChild(host);
    shadowTextarea.focus();

    const detected = detectActiveTarget(document);
    expect(detected.kind).toBe('input-textarea');
    expect(detected.element).toBe(shadowTextarea);
  });

  it('restores last-focused editable element when page loses focus (e.g. popup click)', () => {
    const input = document.createElement('input');
    input.type = 'text';
    document.body.appendChild(input);
    // Simulate blurred page (document.activeElement === document.body) with saved fallback
    input.blur();

    const detected = detectActiveTarget(document, window.location, input);
    expect(detected.kind).toBe('input-textarea');
    expect(detected.element).toBe(input);
  });

  it('auto-targets Google Search textarea[name="q"] on google.com even when unfocused', () => {
    const searchBox = document.createElement('textarea');
    searchBox.name = 'q';
    document.body.appendChild(searchBox);

    const fakeGoogleLoc = {
      hostname: 'www.google.com',
      pathname: '/',
    } as Location;

    const detected = detectActiveTarget(document, fakeGoogleLoc, null);
    expect(detected.kind).toBe('input-textarea');
    expect(detected.element).toBe(searchBox);
  });

  it('excludes password inputs so spoken passwords are never streamed to the cloud API', () => {
    const pwd = document.createElement('input');
    pwd.type = 'password';
    document.body.appendChild(pwd);
    pwd.focus();

    const detected = detectActiveTarget(document);
    expect(detected.kind).toBe('none');
    expect(detected.element).toBeNull();
  });
});

describe('GoogleDocsAdapter', () => {
  it('streams interim in floating preview and extracts clean SMART append deltas', () => {
    const iframe = document.createElement('iframe');
    iframe.className = 'docs-texteventtarget-iframe';
    document.body.appendChild(iframe);

    const editable = iframe.contentDocument!.createElement('div');
    editable.setAttribute('contenteditable', 'true');
    iframe.contentDocument!.body.appendChild(editable);

    const dispatched: Event[] = [];
    editable.addEventListener('paste', (e) => dispatched.push(e));

    // Stub DataTransfer & ClipboardEvent in jsdom
    const origDataTransfer = globalThis.DataTransfer;
    const origClipboardEvent = globalThis.ClipboardEvent;
    const pastedTexts: string[] = [];

    class FakeDataTransfer {
      setData(_type: string, data: string): void {
        pastedTexts.push(data);
      }
    }
    class FakeClipboardEvent extends Event {
      clipboardData: unknown;
      constructor(type: string, init?: { bubbles?: boolean; cancelable?: boolean; clipboardData?: unknown }) {
        super(type, init);
        this.clipboardData = init?.clipboardData;
      }
    }

    vi.stubGlobal('DataTransfer', FakeDataTransfer);
    vi.stubGlobal('ClipboardEvent', FakeClipboardEvent);

    try {
      const adapter = new GoogleDocsAdapter(iframe);
      expect(adapter.strategy).toBe('floating-preview');

      const interim = adapter.applyInterim('Drafting doc', 'SMART');
      expect(interim.previewInterim).toBe('Drafting doc');

      adapter.applyFinal('First sentence.', 'SMART', true);
      adapter.applyFinal('First sentence. Second sentence.', 'SMART', true);

      expect(dispatched).toHaveLength(2);
      expect(pastedTexts).toEqual(['First sentence.', ' Second sentence.']);
    } finally {
      vi.stubGlobal('DataTransfer', origDataTransfer);
      vi.stubGlobal('ClipboardEvent', origClipboardEvent);
    }
  });
});

describe('ClipboardFallbackAdapter', () => {
  it('accumulates finalized text in preview when no text box is focused', () => {
    const adapter = new ClipboardFallbackAdapter();
    expect(adapter.strategy).toBe('clipboard-fallback');

    adapter.applyFinal('First line.', 'VERBATIM', true);
    const res = adapter.applyFinal('Second line.', 'VERBATIM', true);
    expect(res.previewFinal).toBe('First line. Second line.');
    expect(adapter.getCommittedText()).toBe('First line. Second line.');
  });
});
