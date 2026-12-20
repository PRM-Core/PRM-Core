import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { CalendarClock } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { getVisitConsents, setVisitConsent } from "@/lib/api/slots.functions";
import { intlLocale, t } from "@/lib/i18n";

/**
 * The two earlier-slot consents on the patient's card, one pair per upcoming
 * visit — where the reception records the answers given on the phone, and
 * takes them back when the patient asks. The consent is about handling the
 * visit, not marketing, which is why it lives here and not among the
 * marketing consents.
 */

type Row = Awaited<ReturnType<typeof getVisitConsents>>[number];

const when = (ms: number | null) =>
  ms
    ? new Date(ms).toLocaleString(intlLocale(), {
        timeZone: "Europe/Warsaw",
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "—";

function sourceLabel(source: string): string {
  switch (source) {
    case "online":
      return t("z formularza rezerwacji");
    case "phone":
      return t("zapisane przez rejestrację (telefon)");
    case "sms_followup":
      return t("odpowiedź SMS-em");
    case "staff":
      return t("zmienione przez rejestrację");
    default:
      return t("pacjenta jeszcze nie zapytano");
  }
}

export function EarlierSlotConsent({
  contactId,
  readOnly = false,
}: {
  contactId: string;
  readOnly?: boolean;
}) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [saving, setSaving] = useState<string | null>(null);

  const load = useCallback(() => {
    getVisitConsents({ data: { contactId } })
      .then(setRows)
      .catch(() => setRows([]));
  }, [contactId]);
  useEffect(load, [load]);

  async function save(row: Row, earlier: boolean, sameDay: boolean) {
    setSaving(row.visitId);
    try {
      // A consent the reception takes back is the reception's change; one it
      // records was heard on the phone.
      const source = earlier ? "phone" : "staff";
      await setVisitConsent({ data: { visitId: row.visitId, earlier, sameDay, source } });
      load();
    } catch (err) {
      toast.error(t("Nie udało się zapisać zgody"), { description: String(err) });
    } finally {
      setSaving(null);
    }
  }

  if (!rows || rows.length === 0) return null;

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base flex items-center gap-2">
          <CalendarClock className="h-4 w-4" /> {t("Wcześniejszy termin")}
        </CardTitle>
        <p className="text-xs text-muted-foreground">
          {t(
            "Zgoda dotyczy konkretnej wizyty i obsługi tej wizyty, nie marketingu. Wygasa, gdy wizyta się odbędzie albo pacjent przyjmie wcześniejszy termin.",
          )}
        </p>
      </CardHeader>
      <CardContent className="space-y-3">
        {rows.map((row) => (
          <div key={row.visitId} className="rounded-lg border border-border p-3 space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="font-medium">{when(row.startsAt)}</span>
              <span className="text-muted-foreground">
                {[row.title, row.doctor].filter(Boolean).join(" · ")}
              </span>
              {row.asked && <Badge variant="secondary">{t("Zapytany SMS-em, czeka")}</Badge>}
            </div>
            <label className="flex items-start gap-2 text-sm">
              <Checkbox
                checked={row.earlier}
                disabled={readOnly || saving === row.visitId}
                onCheckedChange={(v) => save(row, v === true, v === true && row.sameDay)}
              />
              <span>
                {t("Poinformować, jeśli zwolni się wcześniejszy termin")}
                <span className="block text-xs text-muted-foreground">
                  {t(
                    "Pytanie do pacjenta: „Czy poinformować Panią/Pana, jeśli zwolni się wcześniejszy termin?”",
                  )}
                </span>
              </span>
            </label>
            <label className="flex items-start gap-2 text-sm">
              <Checkbox
                checked={row.sameDay}
                // The second answer means nothing without the first.
                disabled={readOnly || !row.earlier || saving === row.visitId}
                onCheckedChange={(v) => save(row, row.earlier, v === true)}
              />
              <span>
                {t("Można zadzwonić także w dniu wizyty")}
                <span className="block text-xs text-muted-foreground">
                  {t("Pytanie do pacjenta: „Czy możemy zadzwonić także w dniu wizyty?”")}
                </span>
              </span>
            </label>
            <p className="text-[11px] text-muted-foreground">
              {t("Źródło: {source}", { source: sourceLabel(row.source) })}
              {row.offersWithoutResponse > 0
                ? ` · ${t("oferty bez reakcji: {n}", { n: row.offersWithoutResponse })}`
                : ""}
            </p>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
