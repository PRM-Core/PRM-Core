import { describe, expect, test } from "bun:test";
import { caseTitle, classifyMessage, isAlarm, isFollowUp, topicsOf } from "./classify";
import { leakedContact, smsSegments, unfamiliarTerms } from "./checks";
import { parseDoctorReply, patientLabel } from "./doctor-replies";
import { DEFAULT_CASE_SETTINGS, normalizeCaseSettings } from "./settings";

const opts = { hasRecommendations: false, simpleMaxChars: 240 };

describe("what a patient's message is", () => {
  test("an alarm, whatever else it says", () => {
    for (const text of [
      "Dzień dobry, od rana mam silny ból w klatce piersiowej, czy mogę przyjść jutro?",
      "Mąż stracił przytomność",
      "I have chest pain and need to reschedule",
      "Nie mogę oddychać",
    ]) {
      expect({ text, c: classifyMessage(text, opts).category }).toEqual({ text, c: "alarm" });
    }
    expect(isAlarm("O której jesteście otwarci?")).toEqual([]);
  });

  test("medical goes to a doctor, even when it also names a date", () => {
    const c = classifyMessage(
      "Czy mogę zdjąć opatrunek dzień później, bo w piątek nie dam rady?",
      opts,
    );
    expect(c.category).toBe("medical");
    expect(c.reason).toContain("opatrun");
  });

  test("a question about the doctor's recommendations — only when there are some", () => {
    const text = "Jak długo mam stosować maść, którą lekarz zalecił?";
    expect(classifyMessage(text, { ...opts, hasRecommendations: true }).category).toBe(
      "from_recommendations",
    );
    expect(classifyMessage(text, opts).category).toBe("medical");
  });

  test("organizational: one topic is simple, two are a person's job", () => {
    const hours = classifyMessage("Do której jesteście dziś otwarci?", opts);
    expect(hours).toMatchObject({ category: "organizational", topic: "hours", complex: false });
    const two = classifyMessage("Gdzie jest parking i ile kosztuje wizyta?", opts);
    expect(two.category).toBe("organizational");
    expect(two.complex).toBe(true);
    const odd = classifyMessage(
      "Czy mogłabym przyjść z córką i jednocześnie zapisać mamę na wizytę u innego lekarza tego samego dnia?",
      opts,
    );
    expect(odd.complex).toBe(true);
    expect(topicsOf("Chciałabym przełożyć wizytę")).toEqual(["reschedule"]);
  });

  test("short follow-ups continue a conversation", () => {
    for (const s of ["Dziękuję!", "ok", "Tak", "Super, dzięki", "Thank you"])
      expect({ s, f: isFollowUp(s) }).toEqual({ s, f: true });
    expect(isFollowUp("Czy mogę przyjść jutro rano zamiast w piątek?")).toBe(false);
  });

  test("a title: the topic, or the patient's first sentence without the greeting", () => {
    expect(
      caseTitle("Do której jesteście otwarci?", { category: "organizational", topic: "hours" }),
    ).toBe("Godziny otwarcia");
    const title = caseTitle(
      "Dzień dobry, czy mogę zdjąć opatrunek po zabiegu kolana dzień później niż mówił lekarz? Pozdrawiam",
      { category: "medical", topic: "other" },
    );
    expect(title.length).toBeLessThanOrEqual(61);
    expect(title.startsWith("Czy mogę zdjąć opatrunek")).toBe(true);
    expect(title.toLowerCase()).not.toContain("dzień dobry");
  });
});

describe("before anything goes out", () => {
  test("no doctor's number or address in a message to a patient, in any format", () => {
    const doctor = { phones: ["+48 600 111 222"], emails: ["dr.kowalski@example.test"] };
    expect(leakedContact("Proszę dzwonić: 600-111-222", doctor)).toBe("phone");
    expect(leakedContact("tel. 0048600111222", doctor)).toBe("phone");
    expect(leakedContact("Pisz na DR.KOWALSKI@example.test", doctor)).toBe("email");
    expect(leakedContact("Wizyta 12.12.2026 o 14:30, sala 600", doctor)).toBeNull();
  });

  test("a medicine the case never mentions is flagged; the one it does is not", () => {
    const context =
      "Po zabiegu kolana. Zalecenia: Altacet okłady 2x dziennie, opatrunek zmieniać co 2 dni.";
    expect(
      unfamiliarTerms("Proszę stosować Altacet jeszcze 3 dni.", context, "Anna", ["Anna", "Jan"]),
    ).toEqual([]);
    expect(
      unfamiliarTerms("Proszę brać Ketonal 100 mg 2x dziennie.", context, "Anna", ["Anna"]),
    ).toEqual(["Ketonal"]);
    // "Use" and "stosować" take anything: only a brand name after them counts.
    expect(unfamiliarTerms("Proszę stosować zimne okłady.", context, "Anna", [])).toEqual([]);
    expect(unfamiliarTerms("Please use cold packs and take care.", "", "Anna", [])).toEqual([]);
    expect(unfamiliarTerms("Please use Voltaren gel twice a day.", "", "Anna", [])).toEqual([
      "Voltaren",
    ]);
    expect(unfamiliarTerms("Ibuprom 200 mg w razie bólu.", context, "Anna", [])).toEqual([
      "Ibuprom",
    ]);
  });

  test("another patient's first name is flagged; the patient's own, declined, is not", () => {
    const names = ["Anna", "Jan", "Ewa", "Piotr"];
    expect(unfamiliarTerms("Pani Anno, można zdjąć opatrunek.", "", "Anna", names)).toEqual([]);
    expect(unfamiliarTerms("Panie Piotrze, można zdjąć opatrunek.", "", "Anna", names)).toEqual([
      "Piotrze",
    ]);
  });

  test("SMS parts: Polish letters cost more", () => {
    expect(smsSegments("Hello")).toEqual({ parts: 1, unicode: false });
    expect(smsSegments("Zażółć")).toEqual({ parts: 1, unicode: true });
    expect(smsSegments("ą".repeat(71)).parts).toBe(2);
    expect(smsSegments("a".repeat(161)).parts).toBe(2);
  });
});

describe("a doctor's reply", () => {
  test("1 / 2 / 3, OK, TAK, own text — with or without the case number", () => {
    expect(parseDoctorReply("1")).toMatchObject({ kind: "accept", caseNumber: null });
    expect(parseDoctorReply("2841 OK")).toMatchObject({ kind: "ok", caseNumber: 2841 });
    expect(parseDoctorReply("#2841 2")).toMatchObject({ kind: "decline", caseNumber: 2841 });
    expect(parseDoctorReply("3.")).toMatchObject({ kind: "to_desk" });
    expect(parseDoctorReply("Tak")).toMatchObject({ kind: "yes" });
    expect(parseDoctorReply("Sprawa 2841: Można zdjąć jutro.")).toMatchObject({
      kind: "text",
      caseNumber: 2841,
      text: "Można zdjąć jutro.",
    });
  });

  test("the doctor sees the first name and the initial, nothing more", () => {
    expect(patientLabel("Anna", "Kowalska")).toBe("Anna K.");
    expect(patientLabel("Anna", "")).toBe("Anna");
  });
});

test("settings are normalised", () => {
  expect(normalizeCaseSettings(undefined)).toEqual(DEFAULT_CASE_SETTINGS);
  const s = normalizeCaseSettings({
    enabled: true,
    staffMinutes: -5,
    autoAnswerTopics: ["hours", "nonsense"],
    skipHandshakeAboveConfidence: 2,
  });
  expect(s.enabled).toBe(true);
  expect(s.staffMinutes).toBe(1);
  expect(s.autoAnswerTopics).toEqual(["hours"]);
  expect(s.skipHandshakeAboveConfidence).toBe(1);
});

test("asking to do other than recommended goes to the doctor, not to a quote", () => {
  const opts = { hasRecommendations: true, simpleMaxChars: 240 };
  expect(
    classifyMessage("Czy mogę zdjąć opatrunek dzień później niż było zalecone?", opts).category,
  ).toBe("medical");
  expect(
    classifyMessage("Can I take the dressing off a day later than recommended?", opts).category,
  ).toBe("medical");
  expect(classifyMessage("Jak długo mam nosić opatrunek według zaleceń?", opts).category).toBe(
    "from_recommendations",
  );
});
