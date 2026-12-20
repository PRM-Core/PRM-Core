import { Link, useRouteContext } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  addPatientRecommendation,
  getContactCases,
  removePatientRecommendation,
} from "@/lib/api/cases.functions";
import type { CaseListItem, CaseMessageView } from "@/lib/cases/views.server";
import type { PatientRecommendationRow } from "@/lib/db/schema";
import { isReadOnlyRole } from "@/lib/auth/roles";
import { intlLocale, localized, t } from "@/lib/i18n";

const STATUS = localized(() => ({
  new: t("Nowa"),
  agent_answered: t("Odpowiedział agent"),
  pending_approval: t("Czeka na rejestrację"),
  doctor_offered: t("U lekarza — czeka na 1/2/3"),
  doctor_accepted: t("Lekarz odpisuje"),
  closed: t("Zamknięta"),
}));
const AUTHOR = localized(() => ({
  patient: t("Pacjent"),
  agent: t("Agent"),
  staff: t("Rejestracja"),
  doctor: t("Lekarz"),
}));

const when = (ms: number) =>
  new Date(ms).toLocaleString(intlLocale(), {
    timeZone: "Europe/Warsaw",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

/**
 * The patient card's cases: every case of the patient with what was said in
 * it and who said it, and the doctor's recommendations the agent may quote
 * (questions "from the recommendations" get a draft built on them).
 */
export function PatientCases({ contactId }: { contactId: string }) {
  const { user } = useRouteContext({ from: "__root__" });
  const readOnly = isReadOnlyRole(user?.role);
  const [cases, setCases] = useState<(CaseListItem & { messages: CaseMessageView[] })[] | null>(
    null,
  );
  const [recs, setRecs] = useState<PatientRecommendationRow[]>([]);
  const [body, setBody] = useState("");
  const [doctor, setDoctor] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    getContactCases({ data: { contactId } })
      .then((r) => {
        setCases(r.cases);
        setRecs(r.recommendations);
      })
      .catch(() => setCases([]));
  }, [contactId]);
  useEffect(load, [load]);

  async function add() {
    setBusy(true);
    try {
      await addPatientRecommendation({
        data: { contactId, body: body.trim(), doctor: doctor.trim() },
      });
      setBody("");
      load();
      toast.success(t("Zalecenie zapisane."));
    } catch (err) {
      toast.error(t("Nie udało się zapisać"), { description: String(err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="border-border/60 shadow-sm">
      <CardHeader>
        <CardTitle className="text-base">{t("Sprawy i zalecenia")}</CardTitle>
        <p className="text-xs text-muted-foreground mt-0.5">
          {t(
            "Każda wiadomość pacjenta to sprawa: kto odpowiedział (agent, rejestracja, lekarz) i kiedy. Zalecenia lekarza wpisane tutaj agent cytuje w szkicach — sam nie udziela porad.",
          )}
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        {cases === null ? null : cases.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("Pacjent nie ma jeszcze spraw.")}</p>
        ) : (
          <div className="space-y-3">
            {cases.map((c) => (
              <div key={c.id} className="rounded-lg border p-3 space-y-2">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <Link
                    to="/cases"
                    search={{ id: c.id }}
                    className="font-mono text-xs text-primary hover:underline"
                  >
                    #{c.number}
                  </Link>
                  <span className="font-medium">{c.title}</span>
                  <Badge variant={c.status === "pending_approval" ? "default" : "outline"}>
                    {STATUS[c.status]}
                  </Badge>
                  <span className="text-[11px] text-muted-foreground">{when(c.createdAt)}</span>
                </div>
                {c.messages.map((m) => (
                  <div key={m.id} className="text-xs">
                    <span className="text-muted-foreground">
                      {when(m.createdAt)} · {AUTHOR[m.authorType]}
                      {m.party === "doctor" ? ` → ${t("lekarz")}` : ""}
                      {m.authorType === "doctor" && m.authorName ? ` (${m.authorName})` : ""}:{" "}
                    </span>
                    <span className="whitespace-pre-wrap">{m.body}</span>
                  </div>
                ))}
              </div>
            ))}
          </div>
        )}

        <div className="space-y-2 border-t pt-3">
          <h3 className="text-sm font-semibold">{t("Zalecenia lekarza")}</h3>
          {recs.length === 0 && (
            <p className="text-xs text-muted-foreground">{t("Brak wpisanych zaleceń.")}</p>
          )}
          {recs.map((r) => (
            <div
              key={r.id}
              className="flex items-start justify-between gap-2 text-sm rounded-md border p-2"
            >
              <div>
                <div className="text-[11px] text-muted-foreground">
                  {when(r.createdAt)}
                  {r.doctor ? ` · ${r.doctor}` : ""}
                </div>
                <p className="whitespace-pre-wrap">{r.body}</p>
              </div>
              {!readOnly && (
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={t("Usuń")}
                  onClick={() => removePatientRecommendation({ data: { id: r.id } }).then(load)}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              )}
            </div>
          ))}
          {!readOnly && (
            <div className="space-y-2">
              <Textarea
                rows={2}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                placeholder={t("Np. Opatrunek zmieniać co 2 dni, po 5 dniach można go zdjąć.")}
              />
              <div className="flex gap-2">
                <Input
                  value={doctor}
                  onChange={(e) => setDoctor(e.target.value)}
                  placeholder={t("Lekarz (opcjonalnie)")}
                  className="max-w-xs"
                />
                <Button size="sm" disabled={busy || !body.trim()} onClick={add}>
                  {t("Dodaj zalecenie")}
                </Button>
              </div>
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
