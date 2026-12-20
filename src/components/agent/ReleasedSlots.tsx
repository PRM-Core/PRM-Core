import { useCallback, useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";
import { Loader2, Pause, Phone, Play, Settings2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  confirmSlotMove,
  failSlotMove,
  getSlotPanel,
  getSlotQueueReport,
  getSlotQueueSettings,
  pauseSlotRelease,
  recordSlotCall,
  saveSlotQueueSettings,
  sendSlotOffer,
  takeSlotManually,
} from "@/lib/api/slots.functions";
import type { OfferView, ReleaseView, SlotPanel } from "@/lib/slots/panel.server";
import type { QueueReport } from "@/lib/slots/report";
import { FAST_PASS_BENCHMARK } from "@/lib/slots/report";
import type { SlotQueueSettings } from "@/lib/slots/settings";
import { intlLocale, t } from "@/lib/i18n";

/**
 * "Zwolnione terminy" — the reception's view of the earlier-slot queue: every
 * freed slot still on offer, who was asked and what they answered, the calls
 * waiting for a person, the report and (for the administrator) the settings.
 * Refreshes itself, so an answer that came in a moment ago is on the screen.
 */

const REFRESH_MS = 15_000;

const zloty = (grosze: number) => `${Math.round(grosze / 100).toLocaleString(intlLocale())} zł`;
const percent = (v: number | null) => (v === null ? "—" : `${Math.round(v * 100)}%`);

function when(ms: number | null, withTime = true): string {
  if (!ms) return "—";
  return new Date(ms).toLocaleString(intlLocale(), {
    timeZone: "Europe/Warsaw",
    weekday: withTime ? "short" : undefined,
    day: "2-digit",
    month: "2-digit",
    ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}),
  });
}

function lead(minutes: number): string {
  if (minutes <= 0) return t("termin minął");
  if (minutes < 120) return t("za {n} min", { n: minutes });
  if (minutes < 48 * 60) return t("za {n} godz.", { n: Math.round(minutes / 60) });
  return t("za {n} dni", { n: Math.round(minutes / (24 * 60)) });
}

function windowLabel(w: ReleaseView["window"]): string {
  if (w === "A") return t("Okno A — SMS w falach");
  if (w === "B") return t("Okno B — telefon dziś");
  if (w === "C") return t("Okno C — za późno");
  return "";
}

function statusLabel(r: ReleaseView): string {
  switch (r.status) {
    case "open":
      return r.paused ? t("Automat zatrzymany") : t("W ofercie");
    case "pending_move":
      return t("Przyjęty — do przeniesienia");
    case "filled":
      return r.filledVia === "outside"
        ? t("Zajęty poza kolejką")
        : r.filledVia === "manual"
          ? t("Zajęty ręcznie")
          : t("Zapełniony");
    case "lost":
      return t("Stracony");
    default:
      return t("Wygasł");
  }
}

function lostLabel(reason: string): string {
  if (reason === "late_cancel") return t("odwołany za późno");
  if (reason === "no_candidates") return t("brak kandydatów");
  if (reason === "no_acceptance") return t("nikt nie przyjął oferty");
  return "";
}

function reasonLabel(reason: string): string {
  if (reason === "rescheduled_earlier") return t("pacjent przeszedł na wcześniejszy termin");
  if (reason === "staff") return t("dodany przez rejestrację");
  return t("wizyta odwołana");
}

function channelLabel(channel: string): string {
  if (channel === "voicebot") return t("Automat głosowy");
  if (channel === "staff_call") return t("Telefon z rejestracji");
  return "SMS";
}

function offerStatus(o: OfferView): string {
  switch (o.status) {
    case "sent":
      return o.channel === "staff_call"
        ? t("Do zadzwonienia")
        : o.channel === "voicebot"
          ? t("Dzwoni…")
          : t("Wysłana, ważna do {time}", {
              time: new Date(o.expiresAt).toLocaleTimeString(intlLocale(), {
                timeZone: "Europe/Warsaw",
                hour: "2-digit",
                minute: "2-digit",
              }),
            });
    case "accepted":
      return t("Przyjęta");
    case "declined":
      return t("Odmowa");
    case "expired":
      return t("Bez odpowiedzi");
    case "taken_by_other":
      return t("Termin wziął ktoś inny");
    default:
      return t("Nie odebrano");
  }
}

function staffReason(code: string): string {
  return code
    .split(",")
    .map((c) => {
      switch (c) {
        case "age65":
          return t("65 lat lub więcej");
        case "first_visit":
          return t("pierwsza wizyta");
        case "priority_service":
          return t("usługa priorytetowa lub droga");
        case "hung_up_before":
          return t("wcześniej rozłączył się z automatem");
        case "asked_for_reception":
          return t("poprosił o rozmowę z rejestracją");
        case "no_voicebot":
          return t("placówka nie ma automatu głosowego");
        default:
          return "";
      }
    })
    .filter(Boolean)
    .join(", ");
}

export function ReleasedSlots({ isAdmin }: { isAdmin: boolean }) {
  const [panel, setPanel] = useState<SlotPanel | null>(null);
  const [report, setReport] = useState<QueueReport | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [showSettings, setShowSettings] = useState(false);

  const load = useCallback(() => {
    getSlotPanel()
      .then(setPanel)
      .catch(() => setPanel((p) => p ?? null));
    getSlotQueueReport({ data: { days: 30 } })
      .then(setReport)
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    load();
    const timer = setInterval(load, REFRESH_MS);
    return () => clearInterval(timer);
  }, [load]);

  async function act(key: string, run: () => Promise<unknown>, done: string) {
    setBusy(key);
    try {
      await run();
      toast.success(done);
      load();
    } catch (err) {
      toast.error(t("Nie udało się wykonać czynności"), { description: String(err) });
    } finally {
      setBusy(null);
    }
  }

  if (!panel) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground py-8">
        <Loader2 className="h-4 w-4 animate-spin" /> {t("Wczytywanie…")}
      </div>
    );
  }

  const live = panel.releases.filter((r) => r.status === "open" || r.status === "pending_move");
  const closed = panel.releases.filter((r) => r.status !== "open" && r.status !== "pending_move");

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1 max-w-3xl">
          <p className="text-sm text-muted-foreground">
            {t(
              "Gdy pacjent odwołuje wizytę, zwolniony termin dostają w ofercie pacjenci, którzy mają późniejszą wizytę tego samego typu i zgodzili się na wcześniejszy termin. Wygrywa pierwsza osoba, która potwierdzi. Oferty wychodzą automatycznie — wyłącznie do pacjentów, którzy się na nie zgodzili.",
            )}
          </p>
          <div className="flex flex-wrap gap-1.5">
            <Badge variant={panel.enabled ? "default" : "secondary"}>
              {panel.enabled ? t("Kolejka włączona") : t("Kolejka wyłączona")}
            </Badge>
            <Badge variant="outline">
              {panel.schedule === "local"
                ? panel.requireStaffApproval
                  ? t("Przeniesienie zatwierdza rejestracja")
                  : t("Wizyty przenoszą się same")
                : t("Wizytę przenosi rejestracja w systemie rezerwacji")}
            </Badge>
            <Badge variant="outline">
              {panel.voicebot
                ? t("Terminy na dziś: automat głosowy i rejestracja")
                : t("Terminy na dziś: telefon z rejestracji")}
            </Badge>
          </div>
        </div>
        {isAdmin && (
          <Button variant="outline" size="sm" onClick={() => setShowSettings((v) => !v)}>
            <Settings2 className="h-3.5 w-3.5 mr-1.5" /> {t("Ustawienia kolejki")}
          </Button>
        )}
      </div>

      {showSettings && isAdmin && <SettingsCard onSaved={load} />}
      {report && <ReportCard report={report} />}

      {live.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border p-6 text-sm text-muted-foreground">
          {panel.enabled
            ? t("Żaden zwolniony termin nie czeka teraz na pacjenta.")
            : t(
                "Kolejka jest wyłączona — zwolnione terminy nie są nikomu oferowane. Włącza ją administrator w ustawieniach kolejki.",
              )}
        </div>
      ) : (
        live.map((r) => (
          <ReleaseCard key={r.id} release={r} busy={busy} act={act} schedule={panel.schedule} />
        ))
      )}

      {closed.length > 0 && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">{t("Ostatnie 7 dni")}</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="rounded-lg border border-border overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("Termin")}</TableHead>
                    <TableHead>{t("Lekarz")}</TableHead>
                    <TableHead>{t("Wynik")}</TableHead>
                    <TableHead>{t("Kto przyjął")}</TableHead>
                    <TableHead className="text-right">{t("Oferty")}</TableHead>
                    <TableHead className="text-right">{t("Wartość")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {closed.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell className="whitespace-nowrap">{when(r.startsAt)}</TableCell>
                      <TableCell>
                        {r.doctor}
                        <div className="text-[11px] text-muted-foreground">{r.service}</div>
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={
                            r.status === "filled"
                              ? "default"
                              : r.status === "lost"
                                ? "destructive"
                                : "secondary"
                          }
                        >
                          {statusLabel(r)}
                        </Badge>
                        <div className="text-[11px] text-muted-foreground mt-0.5">
                          {r.status === "lost"
                            ? lostLabel(r.lostReason)
                            : r.status === "filled" && r.daysEarlier
                              ? t("{channel}, wizyta wcześniej o {n} dni", {
                                  channel: channelLabel(r.filledVia),
                                  n: r.daysEarlier,
                                })
                              : ""}
                        </div>
                      </TableCell>
                      <TableCell>{r.filledBy || "—"}</TableCell>
                      <TableCell className="text-right">{r.offers.length}</TableCell>
                      <TableCell className="text-right whitespace-nowrap">
                        {r.valueGrosze ? zloty(r.valueGrosze) : "—"}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function ReleaseCard({
  release: r,
  busy,
  act,
  schedule,
}: {
  release: ReleaseView;
  busy: string | null;
  act: (key: string, run: () => Promise<unknown>, done: string) => Promise<void>;
  schedule: string;
}) {
  const calls = r.offers.filter((o) => o.channel === "staff_call" && o.status === "sent");
  const others = r.offers.filter((o) => !(o.channel === "staff_call" && o.status === "sent"));
  const accepted = r.offers.find((o) => o.status === "accepted");
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base flex flex-wrap items-center gap-2">
          <span>{when(r.startsAt)}</span>
          <span className="text-muted-foreground font-normal">· {r.doctor}</span>
          <Badge variant={r.status === "pending_move" ? "default" : "secondary"}>
            {statusLabel(r)}
          </Badge>
          {r.window && <Badge variant="outline">{windowLabel(r.window)}</Badge>}
          <Badge variant="outline">{lead(r.leadMinutes)}</Badge>
          {r.valueGrosze ? <Badge variant="outline">{zloty(r.valueGrosze)}</Badge> : null}
        </CardTitle>
        <p className="text-sm text-muted-foreground">
          {[r.title, r.location, reasonLabel(r.reason), r.releasedBy].filter(Boolean).join(" · ")}
        </p>
      </CardHeader>
      <CardContent className="space-y-3">
        {r.status === "pending_move" && accepted && (
          <div className="rounded-lg border border-primary/40 bg-primary/5 p-3 space-y-2">
            <p className="text-sm">
              {schedule === "local"
                ? t(
                    "{name} przyjął(-ęła) ten termin. Zatwierdź przeniesienie wizyty z {own} — pacjent dostanie SMS z potwierdzeniem.",
                    { name: accepted.name, own: when(accepted.ownVisitAt) },
                  )
                : t(
                    "{name} przyjął(-ęła) ten termin. Przenieś wizytę z {own} w systemie rezerwacji, a potem potwierdź tutaj — pacjent dostanie SMS.",
                    { name: accepted.name, own: when(accepted.ownVisitAt) },
                  )}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                disabled={busy !== null}
                onClick={() =>
                  act(
                    `confirm:${r.id}`,
                    () => confirmSlotMove({ data: { id: r.id } }),
                    t("Wizyta przeniesiona, pacjent dostał potwierdzenie."),
                  )
                }
              >
                {t("Wizyta przeniesiona")}
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={busy !== null}
                onClick={() =>
                  act(
                    `fail:${r.id}`,
                    () => failSlotMove({ data: { id: r.id } }),
                    t("Termin wrócił do oferty, pacjent został poinformowany."),
                  )
                }
              >
                {t("Nie udało się przenieść")}
              </Button>
            </div>
          </div>
        )}

        {calls.length > 0 && (
          <div className="rounded-lg border border-border overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>
                    <span className="inline-flex items-center gap-1.5">
                      <Phone className="h-3.5 w-3.5" /> {t("Zadzwoń")}
                    </span>
                  </TableHead>
                  <TableHead>{t("Telefon")}</TableHead>
                  <TableHead>{t("Dlaczego rejestracja")}</TableHead>
                  <TableHead>{t("Jak się skończyło")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {calls.map((o) => (
                  <TableRow key={o.id}>
                    <TableCell>
                      <Link
                        to="/contacts/$id"
                        params={{ id: o.contactId }}
                        className="font-medium text-primary hover:underline"
                      >
                        {o.name}
                      </Link>
                      <div className="text-[11px] text-muted-foreground">
                        {t("Ma wizytę {own} — byłaby wcześniej o {n} dni", {
                          own: when(o.ownVisitAt, false),
                          n: o.daysEarlier,
                        })}
                      </div>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">{o.phone || "—"}</TableCell>
                    <TableCell className="text-xs text-muted-foreground max-w-[260px]">
                      {staffReason(o.staffReason)}
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-1.5">
                        {(
                          [
                            ["accepted", t("Zgodził się")],
                            ["declined", t("Odmówił")],
                            ["no_answer", t("Nie odebrał")],
                          ] as const
                        ).map(([outcome, label]) => (
                          <Button
                            key={outcome}
                            size="sm"
                            variant={outcome === "accepted" ? "default" : "outline"}
                            disabled={busy !== null}
                            onClick={() =>
                              act(
                                `call:${o.id}`,
                                () => recordSlotCall({ data: { offerId: o.id, outcome } }),
                                outcome === "accepted"
                                  ? t("Zapisane — pacjent dostanie SMS z potwierdzeniem.")
                                  : t("Zapisane."),
                              )
                            }
                          >
                            {label}
                          </Button>
                        ))}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}

        {others.length > 0 && (
          <div className="rounded-lg border border-border overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("Kto dostał ofertę")}</TableHead>
                  <TableHead>{t("Kanał")}</TableHead>
                  <TableHead>{t("Fala")}</TableHead>
                  <TableHead>{t("Stan")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {others.map((o) => (
                  <TableRow key={o.id}>
                    <TableCell>
                      <Link
                        to="/contacts/$id"
                        params={{ id: o.contactId }}
                        className="font-medium text-primary hover:underline"
                      >
                        {o.name}
                      </Link>
                      <div className="text-[11px] text-muted-foreground">
                        {t("Ma wizytę {own}", { own: when(o.ownVisitAt, false) })}
                      </div>
                    </TableCell>
                    <TableCell>{channelLabel(o.channel)}</TableCell>
                    <TableCell>{o.waveNo}</TableCell>
                    <TableCell>
                      <Badge
                        variant={
                          o.status === "accepted"
                            ? "default"
                            : o.status === "sent"
                              ? "secondary"
                              : "outline"
                        }
                      >
                        {offerStatus(o)}
                      </Badge>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}

        {r.status === "open" && r.offers.length === 0 && r.next.length === 0 && (
          <p className="text-sm text-muted-foreground">
            {t(
              "Nikt nie dostał jeszcze oferty: nie ma teraz pacjenta ze zgodą i późniejszą wizytą tego typu albo trwa przerwa w wysyłce (godziny SMS i telefonów).",
            )}
          </p>
        )}

        {r.status === "open" && r.next.length > 0 && (
          <div className="text-sm">
            <p className="text-muted-foreground mb-1.5">{t("Następni w kolejce:")}</p>
            <ul className="space-y-1">
              {r.next.map((c) => (
                <li key={c.visitId} className="flex flex-wrap items-center gap-2">
                  <Link
                    to="/contacts/$id"
                    params={{ id: c.contactId }}
                    className="text-primary hover:underline"
                  >
                    {c.name}
                  </Link>
                  <span className="text-xs text-muted-foreground">
                    {t("wizyta {own}, wcześniej o {n} dni", {
                      own: when(c.ownVisitAt, false),
                      n: c.daysEarlier,
                    })}
                  </span>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 px-2"
                    disabled={busy !== null}
                    onClick={() =>
                      act(
                        `offer:${c.visitId}`,
                        async () => {
                          const out = await sendSlotOffer({
                            data: { id: r.id, visitId: c.visitId },
                          });
                          if (out.result !== "sent") throw new Error(t("Oferta nie wyszła."));
                        },
                        t("Oferta SMS wysłana."),
                      )
                    }
                  >
                    {t("Wyślij ofertę teraz")}
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {r.status === "open" && (
          <div className="flex flex-wrap gap-2 pt-1">
            <Button
              size="sm"
              variant="outline"
              disabled={busy !== null}
              onClick={() =>
                act(
                  `pause:${r.id}`,
                  () => pauseSlotRelease({ data: { id: r.id, paused: !r.paused } }),
                  r.paused ? t("Automat wznowiony.") : t("Automat zatrzymany dla tego terminu."),
                )
              }
            >
              {r.paused ? (
                <Play className="h-3.5 w-3.5 mr-1.5" />
              ) : (
                <Pause className="h-3.5 w-3.5 mr-1.5" />
              )}
              {r.paused ? t("Wznów automat") : t("Zatrzymaj automat")}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={busy !== null}
              onClick={() =>
                act(
                  `take:${r.id}`,
                  () => takeSlotManually({ data: { id: r.id } }),
                  t("Termin oznaczony jako zajęty ręcznie."),
                )
              }
            >
              {t("Termin zajęty ręcznie")}
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function Tile({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-lg border border-border p-3">
      <div className="text-[11px] uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className="text-xl font-semibold mt-0.5">{value}</div>
      {hint && <div className="text-[11px] text-muted-foreground mt-0.5">{hint}</div>}
    </div>
  );
}

function ReportCard({ report }: { report: QueueReport }) {
  const tot = report.totals;
  const minutes = tot.medianMinutesToFill;
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base">{t("Raport kolejki — ostatnie 30 dni")}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
          <Tile
            label={t("Zwolnione terminy")}
            value={String(tot.released)}
            hint={tot.inProgress > 0 ? t("w toku: {n}", { n: tot.inProgress }) : undefined}
          />
          <Tile
            label={t("Zapełnione przez kolejkę")}
            value={`${tot.filledByQueue} · ${percent(tot.fillRate)}`}
            hint={t("okno A: {a}, okno B: {b}", {
              a: percent(tot.fillRateA),
              b: percent(tot.fillRateB),
            })}
          />
          <Tile
            label={t("Stracone")}
            value={String(tot.lost)}
            hint={t("za późno: {a}, bez kandydatów: {b}, nikt nie przyjął: {c}", {
              a: tot.lostByReason.late_cancel,
              b: tot.lostByReason.no_candidates,
              c: tot.lostByReason.no_acceptance,
            })}
          />
          <Tile
            label={t("Wartość odzyskana / stracona")}
            value={`${zloty(tot.valueRecoveredGrosze)} / ${zloty(tot.valueLostGrosze)}`}
          />
          <Tile
            label={t("Czas do zapełnienia (mediana)")}
            value={minutes === null ? "—" : t("{n} min", { n: Math.round(minutes) })}
          />
          <Tile
            label={t("Przyspieszenie wizyty (mediana)")}
            value={
              tot.medianDaysEarlier === null
                ? "—"
                : t("{n} dni", { n: Math.round(tot.medianDaysEarlier) })
            }
            hint={t("Fast Pass (Epic): ok. {a}–{b} dni", {
              a: FAST_PASS_BENCHMARK.medianDaysEarlier[0],
              b: FAST_PASS_BENCHMARK.medianDaysEarlier[1],
            })}
          />
          <Tile
            label={t("Przyjęte oferty SMS")}
            value={`${report.channels.sms.accepted} / ${report.channels.sms.offers} · ${percent(report.channels.sms.conversion)}`}
            hint={t("Fast Pass (UCSF): {p} ofert przyjętych", {
              p: percent(FAST_PASS_BENCHMARK.ucsfOfferAcceptance),
            })}
          />
          <Tile
            label={t("Telefony rejestracji")}
            value={String(report.staffCallsMade)}
            hint={t("przyjęte: {p}", { p: percent(report.channels.staff_call.conversion) })}
          />
        </div>
        {report.byDoctor.length > 1 && (
          <div className="rounded-lg border border-border overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("Lekarz")}</TableHead>
                  <TableHead className="text-right">{t("Zwolnione")}</TableHead>
                  <TableHead className="text-right">{t("Zapełnione przez kolejkę")}</TableHead>
                  <TableHead className="text-right">{t("Stracone")}</TableHead>
                  <TableHead className="text-right">{t("Odzyskana wartość")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {report.byDoctor.slice(0, 8).map((d) => (
                  <TableRow key={d.name}>
                    <TableCell>{d.name}</TableCell>
                    <TableCell className="text-right">{d.totals.released}</TableCell>
                    <TableCell className="text-right">
                      {d.totals.filledByQueue} · {percent(d.totals.fillRate)}
                    </TableCell>
                    <TableCell className="text-right">{d.totals.lost}</TableCell>
                    <TableCell className="text-right whitespace-nowrap">
                      {zloty(d.totals.valueRecoveredGrosze)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function NumberField({
  label,
  value,
  onChange,
  min,
  max,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  min: number;
  max: number;
}) {
  return (
    <div className="space-y-1">
      <Label className="text-xs">{label}</Label>
      <Input
        type="number"
        min={min}
        max={max}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </div>
  );
}

function SettingsCard({ onSaved }: { onSaved: () => void }) {
  const [s, setS] = useState<SlotQueueSettings | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    getSlotQueueSettings()
      .then(setS)
      .catch(() => undefined);
  }, []);
  if (!s) return null;
  const set = (patch: Partial<SlotQueueSettings>) => setS({ ...s, ...patch });

  async function save() {
    if (!s) return;
    setSaving(true);
    try {
      const saved = await saveSlotQueueSettings({
        data: {
          enabled: s.enabled,
          lostThresholdMinutes: s.lostThresholdMinutes,
          waveSize: s.waveSize,
          offerExpiryMinutes: s.offerExpiryMinutes,
          maxOffersWithoutResponse: s.maxOffersWithoutResponse,
          smsSendHours: s.smsSendHours,
          callHours: s.callHours,
          matchBy: s.matchBy,
          routeToStaff: s.routeToStaff,
          requireStaffApproval: s.requireStaffApproval,
          askConsentBySms: s.askConsentBySms,
          notifyOthersWhenTaken: s.notifyOthersWhenTaken,
        },
      });
      setS(saved);
      toast.success(t("Ustawienia kolejki zapisane."));
      onSaved();
    } catch (err) {
      toast.error(t("Nie udało się zapisać ustawień"), { description: String(err) });
    } finally {
      setSaving(false);
    }
  }

  const toggle = (
    label: string,
    hint: string,
    checked: boolean,
    onChange: (v: boolean) => void,
  ) => (
    <label className="flex items-start gap-3 rounded-lg border border-border p-3">
      <Switch checked={checked} onCheckedChange={onChange} />
      <span>
        <span className="text-sm font-medium block">{label}</span>
        <span className="text-xs text-muted-foreground">{hint}</span>
      </span>
    </label>
  );

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base">{t("Ustawienia kolejki")}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid md:grid-cols-2 gap-2">
          {toggle(
            t("Kolejka włączona"),
            t("Po włączeniu pacjenci ze zgodą dostają SMS-y z ofertą zwolnionych terminów."),
            s.enabled,
            (v) => set({ enabled: v }),
          )}
          {toggle(
            t("Pytaj o zgodę SMS-em"),
            t(
              "Pacjent zapisany kanałem, który nie pyta o zgodę (portal, import), dostaje pytanie w SMS-ie z potwierdzeniem wizyty.",
            ),
            s.askConsentBySms,
            (v) => set({ askConsentBySms: v }),
          )}
          {toggle(
            t("Rejestracja zatwierdza przeniesienie"),
            t("Wyłączone: wizyta przenosi się sama po odpowiedzi TAK."),
            s.requireStaffApproval,
            (v) => set({ requireStaffApproval: v }),
          )}
          {toggle(
            t("Od razu informuj pozostałych, że termin zajęty"),
            t("Wyłączone: SMS „termin zajęty” dostaje tylko ten, kto odpisze po czasie."),
            s.notifyOthersWhenTaken === "all",
            (v) => set({ notifyOthersWhenTaken: v ? "all" : "on_reply" }),
          )}
        </div>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <NumberField
            label={t("Próg „za późno” (min przed wizytą)")}
            value={s.lostThresholdMinutes}
            min={0}
            max={1440}
            onChange={(v) => set({ lostThresholdMinutes: v })}
          />
          <NumberField
            label={t("Osób w jednej fali SMS")}
            value={s.waveSize}
            min={1}
            max={20}
            onChange={(v) => set({ waveSize: v })}
          />
          <NumberField
            label={t("Czas na odpowiedź, 2 dni i więcej (min)")}
            value={s.offerExpiryMinutes.far}
            min={5}
            max={1440}
            onChange={(v) => set({ offerExpiryMinutes: { ...s.offerExpiryMinutes, far: v } })}
          />
          <NumberField
            label={t("Czas na odpowiedź, 24–48 h (min)")}
            value={s.offerExpiryMinutes.near}
            min={5}
            max={1440}
            onChange={(v) => set({ offerExpiryMinutes: { ...s.offerExpiryMinutes, near: v } })}
          />
          <NumberField
            label={t("Czas na odpowiedź, termin jutro (min)")}
            value={s.offerExpiryMinutes.tomorrow}
            min={5}
            max={1440}
            onChange={(v) => set({ offerExpiryMinutes: { ...s.offerExpiryMinutes, tomorrow: v } })}
          />
          <NumberField
            label={t("Ofert bez reakcji do wygaśnięcia zgody")}
            value={s.maxOffersWithoutResponse}
            min={1}
            max={100}
            onChange={(v) => set({ maxOffersWithoutResponse: v })}
          />
          <div className="space-y-1">
            <Label className="text-xs">{t("SMS-y w godzinach")}</Label>
            <div className="flex items-center gap-1">
              <Input
                type="time"
                value={s.smsSendHours.from}
                onChange={(e) => set({ smsSendHours: { ...s.smsSendHours, from: e.target.value } })}
              />
              <Input
                type="time"
                value={s.smsSendHours.to}
                onChange={(e) => set({ smsSendHours: { ...s.smsSendHours, to: e.target.value } })}
              />
            </div>
          </div>
          <div className="space-y-1">
            <Label className="text-xs">{t("Telefony w godzinach rejestracji")}</Label>
            <div className="flex items-center gap-1">
              <Input
                type="time"
                value={s.callHours.from}
                onChange={(e) => set({ callHours: { ...s.callHours, from: e.target.value } })}
              />
              <Input
                type="time"
                value={s.callHours.to}
                onChange={(e) => set({ callHours: { ...s.callHours, to: e.target.value } })}
              />
            </div>
          </div>
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs">{t("Kogo dopasować do zwolnionego terminu")}</Label>
          <div className="flex flex-wrap gap-2">
            {(
              [
                ["provider", t("Ten sam lekarz")],
                ["service", t("Ta sama usługa")],
                ["both", t("Ten sam lekarz i usługa")],
              ] as const
            ).map(([value, label]) => (
              <Button
                key={value}
                size="sm"
                variant={s.matchBy === value ? "default" : "outline"}
                onClick={() => set({ matchBy: value })}
              >
                {label}
              </Button>
            ))}
          </div>
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs">
            {t("Do kogo dzwoni rejestracja zamiast automatu (termin na dziś)")}
          </Label>
          <div className="grid md:grid-cols-2 gap-2">
            {toggle(t("65 lat lub więcej"), "", s.routeToStaff.age65, (v) =>
              set({ routeToStaff: { ...s.routeToStaff, age65: v } }),
            )}
            {toggle(t("Pierwsza wizyta"), "", s.routeToStaff.firstVisit, (v) =>
              set({ routeToStaff: { ...s.routeToStaff, firstVisit: v } }),
            )}
          </div>
        </div>
        <Button onClick={save} disabled={saving}>
          {saving && <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />}
          {t("Zapisz ustawienia")}
        </Button>
      </CardContent>
    </Card>
  );
}
