import type { TargetKind } from '../shared/types';

const TEXT_INPUT_TYPES = new Set([
  'text',
  'search',
  'url',
  'tel',
  'email',
  'password',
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

export function detectActiveTarget(doc: Document = document): DetectedTarget {
  // Check Google Docs canvas editor first
  if (isGoogleDocsPage()) {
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

  return {
    element: null,
    targetId: null,
    kind: 'none',
    prefersFloatingPreview: true,
  };
}
