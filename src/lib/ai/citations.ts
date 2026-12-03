import type { InlinePart } from "./schema";

/**
 * The model writes each citation inside its sentence as [[field_id]], directly after the fact it
 * supports, so the EMR can show the numbered chip there instead of at the end of the sentence.
 */
const MARKER_RE = /\[\[([A-Za-z0-9_]+)\]\]/g;

/** The statement as plain text, with the citation markers taken out. */
export function stripCiteMarkers(text: string): string {
  return text.replace(MARKER_RE, "");
}

/** The field ids cited inline in `text`, in the order they appear. */
export function citedFieldIds(text: string): string[] {
  return Array.from(text.matchAll(MARKER_RE), (m) => m[1]);
}

/** Split a statement into the text runs and citation runs to render, in order. */
export function splitCitedText(text: string): InlinePart[] {
  const parts: InlinePart[] = [];
  let last = 0;
  for (const m of text.matchAll(MARKER_RE)) {
    const start = m.index ?? 0;
    if (start > last) parts.push({ text: text.slice(last, start) });
    parts.push({ cite: m[1] });
    last = start + m[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last) });
  return parts.length ? parts : [{ text }];
}
