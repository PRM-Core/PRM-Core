import { fold } from "../agent/triage";

/**
 * A doctor's SMS or e-mail reply — pure.
 *
 * The reply may start with a case number ("2841 OK", "#2841 1"); then comes
 * the decision (1 / 2 / 3), the approval (OK, TAK) or the doctor's own text.
 * What it means depends on what the case waits for; this module only reads.
 */

export interface DoctorReply {
  /** The case number the doctor named, if any. */
  caseNumber: number | null;
  /** The reply without the number. */
  text: string;
  kind: "accept" | "decline" | "to_desk" | "ok" | "yes" | "text" | "empty";
}

const OK_WORDS = new Set(["ok", "okej", "okay", "wyslij", "send", "zatwierdzam", "akceptuje"]);
const YES_WORDS = new Set(["tak", "yes", "potwierdzam", "confirm"]);

export function parseDoctorReply(raw: string): DoctorReply {
  let text = raw.replace(/\s+/g, " ").trim();
  let caseNumber: number | null = null;
  const m = /^(?:sprawa\s*|case\s*)?#?\s*(\d{3,7})\b[\s:,.-]*/i.exec(text);
  if (m) {
    caseNumber = Number(m[1]);
    text = text.slice(m[0].length).trim();
  }
  const f = fold(text)
    .replace(/[.!,]+$/g, "")
    .trim();
  if (!f) return { caseNumber, text, kind: "empty" };
  if (f === "1") return { caseNumber, text, kind: "accept" };
  if (f === "2") return { caseNumber, text, kind: "decline" };
  if (f === "3") return { caseNumber, text, kind: "to_desk" };
  if (OK_WORDS.has(f)) return { caseNumber, text, kind: "ok" };
  if (YES_WORDS.has(f)) return { caseNumber, text, kind: "yes" };
  return { caseNumber, text, kind: "text" };
}

/** "Anna K." — the most a doctor's message says about who asked. */
export function patientLabel(firstName: string, lastName: string): string {
  const initial = lastName.trim().charAt(0).toUpperCase();
  const first = firstName.trim();
  if (!first) return initial ? `${initial}.` : "";
  return initial ? `${first} ${initial}.` : first;
}
