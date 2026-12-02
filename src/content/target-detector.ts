import type { TargetKind } from '../shared/types';

// Intentionally excludes 'password' so spoken passwords are never streamed to the cloud API
const TEXT_INPUT_TYPES = new Set([
  'text',
  'search',
  'url',
  'tel',
  'email',
  '',
]);

const elementIds = new WeakMap<Element, string>();
let nextElementId = 1;

export interface DetectedTarget {
  element: Element | null;
  targetId: string | null;
  kind: TargetKind;
  prefersFloatingPreview: boolean;
}

export function getOrCreateTargetId(el: Element): string {
  let id = elementIds.get(el);
  if (!id) {
    id = `t-${nextElementId++}`;
    elementIds.set(el, id);
  }
  return id;
}

/**
 * Traverses `document.activeElement` recursively through open Shadow DOM roots
 * to find the actual focused interactive element.
 */
export function getDeepActiveElement(root: Document | ShadowRoot = document): Element | null {
  let active: Element | null = root.activeElement;
  while (active && active.shadowRoot && active.shadowRoot.activeElement) {
    active = active.shadowRoot.activeElement;
  }
  return active;
}

export function isGoogleDocsPage(loc: Location = window.location): boolean {
  return (
    loc.hostname === 'docs.google.com' &&
    (loc.pathname.startsWith('/document/') || loc.pathname.startsWith('/presentation/'))
  );
}

export function isGoogleSearchPage(loc: Location = window.location): boolean {
  return /^(?:www\.)?google\.[a-z.]+$/i.test(loc.hostname);
}

function isVisibleElement(el: Element): boolean {
  if (!(el instanceof HTMLElement)) return true;
  if (el.hidden) return false;
  const style = window.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden') return false;
  return true;
}

/**
 * Finds the primary search bar on Google Search pages when no input is currently focused.
 */
export function findGoogleSearchInput(
  doc: Document = document,
  loc: Location = window.location
): HTMLInputElement | HTMLTextAreaElement | null {
  if (!isGoogleSearchPage(loc)) return null;

  const candidates = doc.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
    'textarea[name="q"], input[name="q"]'
  );
  for (const el of candidates) {
    if (isTextInputElement(el) && isVisibleElement(el)) {
      return el;
    }
  }
  return null;
}

export function isTextInputElement(
  el: Element | null
): el is HTMLInputElement | HTMLTextAreaElement {
  if (!el) return false;
  if (el instanceof HTMLTextAreaElement) {
    return !el.disabled && !el.readOnly;
  }
  if (el instanceof HTMLInputElement) {
    if (el.disabled || el.readOnly) return false;
    return TEXT_INPUT_TYPES.has((el.type || 'text').toLowerCase());
  }
  return false;
}

export function isContentEditableElement(el: Element | null): el is HTMLElement {
  if (!el || !(el instanceof HTMLElement)) return false;
  return el.isContentEditable;
}

/**
 * Identifies heavily virtualized or canvas-backed editors where programmatic
 * backward-range replacement for interim text is known to conflict with internal state.
 */
function shouldPreferFloatingPreviewForEditable(el: HTMLElement): boolean {
  if (
    el.closest('.monaco-editor') ||
    el.closest('.cm-editor') ||
    el.closest('.CodeMirror') ||
    el.closest('.ace_editor') ||
    el.closest('.docs-texteventtarget-iframe')
  ) {
    return true;
  }
  // Microsoft Word Online / Office Online canvas frame
  if (window.location.hostname.endsWith('.officeapps.live.com')) {
    return true;
  }
  return false;
}

export function detectActiveTarget(
  doc: Document = document,
  loc: Location = window.location,
  fallbackElement: Element | null = null
): DetectedTarget {
  // Check Google Docs canvas editor first
  if (isGoogleDocsPage(loc)) {
    const docsIframe = doc.querySelector<HTMLIFrameElement>('.docs-texteventtarget-iframe');
    if (docsIframe) {
      return {
        element: docsIframe,
        targetId: getOrCreateTargetId(docsIframe),
        kind: 'google-docs',
        prefersFloatingPreview: true,
      };
    }
  }

  const active = getDeepActiveElement(doc);

  if (isTextInputElement(active)) {
    return {
      element: active,
      targetId: getOrCreateTargetId(active),
      kind: 'input-textarea',
      prefersFloatingPreview: false,
    };
  }

  if (isContentEditableElement(active)) {
    return {
      element: active,
      targetId: getOrCreateTargetId(active),
      kind: 'contenteditable',
      prefersFloatingPreview: shouldPreferFloatingPreviewForEditable(active),
    };
  }

  // Restore last focused editable element (e.g. when toolbar popup blurred the page)
  if (fallbackElement && fallbackElement.isConnected && isVisibleElement(fallbackElement)) {
    if (isTextInputElement(fallbackElement)) {
      return {
        element: fallbackElement,
        targetId: getOrCreateTargetId(fallbackElement),
        kind: 'input-textarea',
        prefersFloatingPreview: false,
      };
    }
    if (isContentEditableElement(fallbackElement)) {
      return {
        element: fallbackElement,
        targetId: getOrCreateTargetId(fallbackElement),
        kind: 'contenteditable',
        prefersFloatingPreview: shouldPreferFloatingPreviewForEditable(fallbackElement),
      };
    }
  }

  // On google.com, auto-target the main search box even if the user hasn't clicked it yet
  const googleSearchBox = findGoogleSearchInput(doc, loc);
  if (googleSearchBox) {
    return {
      element: googleSearchBox,
      targetId: getOrCreateTargetId(googleSearchBox),
      kind: 'input-textarea',
      prefersFloatingPreview: false,
    };
  }

  return {
    element: null,
    targetId: null,
    kind: 'none',
    prefersFloatingPreview: true,
  };
}
