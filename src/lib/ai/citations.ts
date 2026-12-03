import type { InlinePart } from "./schema";

/**
 * The model writes each citation inside its sentence as [[field_id]], directly after the fact it
 * supports, so the EMR can show the numbered chip there instead of at the end of the sentence.
 * Spaces inside the brackets are tolerated ("[[ pt_age ]]").
 */
const MARKER_RE = /\[\[\s*([A-Za-z0-9_]+)\s*\]\]/g;
/** Anything else in double square brackets is a malformed marker: never shown, never copied. */
const LEFTOVER_RE = /\[\[[^\]]*\]\]/g;

/** Collapse repeated spaces and drop the space a removed marker leaves before punctuation. */
const tidy = (text: string) => text.replace(/[ \t]{2,}/g, " ").replace(/[ \t]+([.,;:!?])/g, "$1");

/** The statement as plain text, with the citation markers (and any malformed ones) taken out. */
export function stripCiteMarkers(text: string): string {
  return text.replace(MARKER_RE, "").replace(LEFTOVER_RE, "");
}

/** The field ids cited inline in `text`, in the order they appear. */
export function citedFieldIds(text: string): string[] {
  return Array.from(text.matchAll(MARKER_RE), (m) => m[1]);
}

/**
 * Split a statement into the text runs and citation runs to render, in order.
 * `keep` decides which citations become chips; a rejected one is removed like a malformed marker,
 * so the reader never sees a chip the validator dropped.
 */
export function splitCitedText(text: string, keep: (fieldId: string) => boolean = () => true): InlinePart[] {
  const parts: InlinePart[] = [];
  const pushText = (t: string) => {
    const clean = t.replace(LEFTOVER_RE, "");
    if (!clean) return;
    const prev = parts[parts.length - 1];
    if (prev && "text" in prev) prev.text += clean;
    else parts.push({ text: clean });
  };
  let last = 0;
  for (const m of text.matchAll(MARKER_RE)) {
    const start = m.index ?? 0;
    pushText(text.slice(last, start));
    if (keep(m[1])) {
      // The same chip twice in a row ("75[[pt_age]] [[pt_age]]") is shown once.
      const prev = parts[parts.length - 1];
      const before = parts[parts.length - 2];
      const sameAsPrev = prev && "cite" in prev && prev.cite === m[1];
      const sameAcrossSpace = prev && "text" in prev && !prev.text.trim() && before && "cite" in before && before.cite === m[1];
      if (sameAcrossSpace) parts.pop();
      else if (!sameAsPrev) parts.push({ cite: m[1] });
    }
    last = start + m[0].length;
  }
  pushText(text.slice(last));
  const out = parts.map((p) => ("text" in p ? { text: tidy(p.text) } : p)).filter((p) => !("text" in p) || p.text !== "");
  if (out.length && "text" in out[0]) out[0] = { text: out[0].text.trimStart() };
  const end = out[out.length - 1];
  if (end && "text" in end) out[out.length - 1] = { text: end.text.trimEnd() };
  return out.length ? out : [{ text: tidy(stripCiteMarkers(text)).trim() }];
}
