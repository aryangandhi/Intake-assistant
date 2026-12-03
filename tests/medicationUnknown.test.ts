// Unit tests for the "I don't know" medication option (DECISIONS.md, v4).
import { describe, expect, it } from "vitest";
import { getQuestion } from "@/config/intakeQuestions";
import { formatAnswer, isAnswered, type RawItem, type RepeatValue } from "@/lib/answers";
import { applyUnknownMedications, unknownMedicationOutcomes } from "@/lib/ai/unknownMedications";
import type { ModelSummary } from "@/lib/ai/schema";
import { missingDoseParts, stripMarkers } from "@/lib/medicationCheck";

const q = getQuestion("med_list")!;
const empty = (): ModelSummary => ({ paragraph: [], sections: [], flagged: [] });
const raw = (value: RepeatValue): RawItem[] => [
  { field_id: "med_list", section: "Current medications", question: q.label, answer: formatAnswer(q, value), incomplete: false },
];

describe("formatting a row with I don't know parts", () => {
  it("shows an unknown dose with a known frequency", () => {
    expect(formatAnswer(q, { items: [{ name: "Metformin", unknown_dose: "1", frequency: "twice a day" }] })).toBe(
      "Metformin, dose: I don't know, twice a day (patient does not know the dose)",
    );
  });
  it("shows both dose and unit when both are unknown", () => {
    const text = formatAnswer(q, { items: [{ name: "Metformin", unknown_dose: "1", unknown_unit: "1", frequency: "twice a day" }] });
    expect(stripMarkers(text)).toBe("Metformin, dose: I don't know, unit: I don't know, twice a day");
  });
  it("keeps a chosen unit when only the dose is unknown", () => {
    expect(stripMarkers(formatAnswer(q, { items: [{ name: "Metformin", unknown_dose: "1", unit: "mg" }] }))).toBe("Metformin, dose: I don't know, unit: mg");
  });
  it("shows a known dose with an unknown unit", () => {
    expect(stripMarkers(formatAnswer(q, { items: [{ name: "Metformin", dose: "500", unknown_unit: "1" }] }))).toBe("Metformin, 500 unit: I don't know");
  });
  it("the whole-list choice is its own answer, never none", () => {
    const v: RepeatValue = { unknown: true, items: [] };
    expect(isAnswered(q, v)).toBe(true);
    expect(formatAnswer(q, v)).toBe("I take medications but I don't know their names (patient selected this option)");
  });
  it("an unknown part is not a missing part", () => {
    expect(missingDoseParts({ name: "Metformin", unknown_dose: "1", unknown_unit: "1" })).toEqual({ dose: false, unit: false });
  });
});

describe("summary outcomes for I don't know answers", () => {
  it("names the medication and the unknown parts", () => {
    const [o] = unknownMedicationOutcomes(raw({ items: [{ name: "Metformin", unknown_dose: "1", unknown_unit: "1", frequency: "twice a day" }] }));
    expect(o.text).toBe("Patient takes Metformin but does not know the dose or unit. Please confirm at the visit against their medication list.");
  });
  it("says 'a medication' when no name was typed, never the dose text", () => {
    for (const items of [
      [{ unknown_dose: "1", frequency: "twice a day" }],
      [{ dose: "500", unit: "mg", unknown_frequency: "1" }],
      [{ unit: "mg", unknown_frequency: "1" }],
      [{ frequency: "daily", unknown_unit: "1" }],
      [{ unknown_name: "1", unknown_dose: "1" }],
    ]) {
      const [o] = unknownMedicationOutcomes(raw({ items }));
      expect(o.text).toMatch(/^Patient takes a medication but does not know /);
      expect(o.note).toMatch(/ for a medication\. /);
    }
  });
  it("lists three or more unknown parts with commas", () => {
    const [o] = unknownMedicationOutcomes(raw({ items: [{ unknown_name: "1", unknown_dose: "1", unknown_unit: "1", unknown_frequency: "1" }] }));
    expect(o.text).toContain("does not know the name, the dose or unit and how often they take it.");
  });
  it("adds one bullet and one flag per unknown row, and nothing for complete rows", () => {
    const s = applyUnknownMedications(empty(), raw({ items: [{ name: "Metformin", unknown_frequency: "1" }, { name: "Amlodipine", dose: "5", unit: "mg", frequency: "daily" }] }));
    expect(s.sections.find((x) => x.heading === "Current medications")?.bullets).toHaveLength(1);
    expect(s.flagged).toHaveLength(1);
  });
  it("the whole-list choice gets the pharmacy review wording", () => {
    const [o] = unknownMedicationOutcomes(raw({ unknown: true, items: [] }));
    expect(o.text).toMatch(/does not know their names/);
  });
});

describe("an unknown dose does not also ask for a unit", () => {
  it("no missing-unit flag when the dose is unknown", () => {
    expect(missingDoseParts({ name: "Metformin", unknown_dose: "1" })).toEqual({ dose: false, unit: false });
  });
  it("still asks for the dose when only the unit is unknown", () => {
    expect(missingDoseParts({ name: "Metformin", unknown_unit: "1" })).toEqual({ dose: true, unit: false });
  });
});
