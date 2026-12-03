import type { RawItem } from "@/lib/answers";
import { getQuestion } from "@/config/intakeQuestions";
import { UNKNOWN_MARKERS, UNKNOWN_TEXT, stripMarkers } from "@/lib/medicationCheck";
import type { ModelSummary } from "./schema";

type UnknownOutcome = { row: string; text: string; note: string };

const CHECK = "Please confirm at the visit against their medication list.";

/** "a", "a and b", "a, b and c". */
const joinList = (parts: string[]) => (parts.length < 3 ? parts.join(" and ") : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`);

/** A formatted row starts with the name only when one was typed; otherwise it starts with "dose: …", a dose number, "unit: …", a unit or "how often: …". */
const UNITS = getQuestion("med_list")?.repeatFields?.find((f) => f.id === "unit")?.options || [];
const isUnnamedStart = (first: string) => /^(dose:|unit:|how often:|\d)/i.test(first) || UNITS.includes(first);

/** Medication rows, or the whole list, answered "I don't know". */
export function unknownMedicationOutcomes(items: RawItem[]): UnknownOutcome[] {
  const med = items.find((i) => i.field_id === "med_list");
  if (!med?.answer) return [];

  // Whole list: "I take medications but I don't know their names".
  if (/don't know their names/i.test(med.answer)) {
    return [
      {
        row: "",
        text: "Patient reports taking medications but does not know their names. Please review with the patient and their pharmacy.",
        note: "Patient does not know the names of their medications. Please review with the patient and their pharmacy.",
      },
    ];
  }

  const out: UnknownOutcome[] = [];
  for (const raw of med.answer.split("; ")) {
    if (!raw.includes(UNKNOWN_TEXT)) continue;
    const parts: string[] = [];
    if (raw.includes(UNKNOWN_MARKERS.name)) parts.push("the name");
    const dose = raw.includes(UNKNOWN_MARKERS.dose);
    const unit = raw.includes(UNKNOWN_MARKERS.unit);
    if (dose && unit) parts.push("the dose or unit");
    else if (dose) parts.push("the dose");
    else if (unit) parts.push("the unit");
    if (raw.includes(UNKNOWN_MARKERS.frequency)) parts.push("how often they take it");
    if (!parts.length) continue;

    const row = stripMarkers(raw);
    const typedName = row.split(", ")[0].trim();
    const who = !typedName || typedName === UNKNOWN_TEXT || isUnnamedStart(typedName) ? "a medication" : typedName;
    const what = joinList(parts);
    out.push({
      row,
      text: `Patient takes ${who} but does not know ${what}. ${CHECK}`,
      note: `Patient does not know ${what} for ${who}. Please confirm at the visit.`,
    });
  }
  return out;
}

/**
 * Adds a "Current medications" bullet and a flagged item for each "I don't know" medication answer.
 * Done in code (not by the model) so the oncologist always sees it, and the model is never asked to guess.
 */
export function applyUnknownMedications<T extends ModelSummary>(summary: T, items: RawItem[]): T {
  const outcomes = unknownMedicationOutcomes(items);
  if (!outcomes.length) return summary;
  const heading = "Current medications";
  let section = summary.sections.find((s) => s.heading === heading);
  if (!section) {
    section = { heading, bullets: [] };
    summary.sections.push(section);
  }
  for (const o of outcomes) {
    if (!section.bullets.some((b) => b.text === o.text)) section.bullets.push({ text: o.text, citations: ["med_list"] });
    if (!summary.flagged.some((f) => f.note === o.note)) summary.flagged.push({ field_id: "med_list", note: o.note });
  }
  return summary;
}
