import { createFileRoute, Link, useRouteContext } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
  AlertTriangle,
  Bot,
  CheckCheck,
  Hand,
  Loader2,
  Send,
  Settings2,
  Stethoscope,
  UserRound,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  approveCaseDraft,
  assignCaseToPatient,
  closeCaseFn,
  forwardCaseToDoctor,
  getCase,
  getCaseDoctors,
  getCases,
  getCaseSettingsFn,
  getDoctorContacts,
  replyInCase,
  saveCaseSettingsFn,
  saveDoctorContactFn,
  getVisitConfirmSettings,
  saveVisitConfirmSettings,
  cancelCaseVisit,
  takeOverCase,
} from "@/lib/api/cases.functions";
import { getContactsPage } from "@/lib/api/contacts.functions";
import type {
  CaseDetail,
  CaseListItem,
  CaseMessageView,
  DoctorContactView,
} from "@/lib/cases/views.server";
import type { ConfirmSettings } from "@/lib/visits/confirm";
import type { CaseSettings } from "@/lib/cases/settings";
import { AUTO_TOPICS } from "@/lib/cases/settings";
import { smsSegments } from "@/lib/cases/checks";
import { isReadOnlyRole } from "@/lib/auth/roles";
import { intlLocale, localized, t } from "@/lib/i18n";

export const Route = createFileRoute("/cases")({
  head: () => ({ meta: [{ title: t("Sprawy — PRM Core") }] }),
  validateSearch: (search: Record<string, unknown>): { id?: string } => ({
    id: typeof search.id === "string" && search.id ? search.id : undefined,
  }),
  component: CasesPage,
});

const REFRESH_MS = 10_000;

export const STATUS_LABELS = localized(() => ({
  new: t("Nowa"),
  agent_answered: t("Odpowiedział agent"),
  pending_approval: t("Czeka na rejestrację"),
  doctor_offered: t("U lekarza — czeka na 1/2/3"),
  doctor_accepted: t("Lekarz odpisuje"),
  closed: t("Zamknięta"),
}));

export const CATEGORY_LABELS = localized(() => ({
  organizational: t("Organizacyjna"),
  from_recommendations: t("Z zaleceń lekarza"),
  medical: t("Medyczna"),
  alarm: t("Alarm"),
  unknown_sender: t("Nierozpoznany nadawca"),
}));

const AUTHOR_LABELS = localized(() => ({
  patient: t("Pacjent"),
  agent: t("Agent"),
  staff: t("Rejestracja"),
  doctor: t("Lekarz"),
}));

const TOPIC_LABELS = localized(() => ({
  hours: t("godziny otwarcia"),
  address: t("adres"),
  directions: t("dojazd i parking"),
  preparation: t("przygotowanie do wizyty"),
  payment: t("płatności"),
  confirm: t("potwierdzenie wizyty"),
  reschedule: t("zmiana terminu"),
}));

function when(ms: number | null): string {
  if (!ms) return "—";
  return new Date(ms).toLocaleString(intlLocale(), {
    timeZone: "Europe/Warsaw",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function dueLabel(due: number | null, now: number): string {
  if (!due) return "";
  const min = Math.round((due - now) / 60000);
  if (min < 0) return t("po terminie {n} min", { n: -min });
  if (min < 120) return t("{n} min do terminu", { n: min });
  return t("{n} godz. do terminu", { n: Math.round(min / 60) });
}

function statusVariant(
  s: CaseListItem["status"],
): "default" | "secondary" | "destructive" | "outline" {
  if (s === "pending_approval") return "default";
  if (s === "closed") return "outline";
  return "secondary";
}

function assigneeLabel(c: CaseListItem): string {
  if (c.assigneeType === "doctor") return t("Lekarz: {name}", { name: c.assignee || "—" });
  if (c.assigneeType === "staff")
    return c.assignee ? t("Rejestracja: {name}", { name: c.assignee }) : t("Rejestracja");
  return t("Agent");
}

function playChime() {
  try {
    const AC =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = 880;
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.4);
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.4);
  } catch {
    // No sound is no reason to fail.
  }
}

function CasesPage() {
  const { user } = useRouteContext({ from: "__root__" });
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const readOnly = isReadOnlyRole(user?.role);
  const isAdmin = user?.role === "admin";
  const [status, setStatus] = useState<string>("open");
  const [assigneeType, setAssigneeType] = useState<string>("");
  const [category, setCategory] = useState<string>("");
  const [agentOnly, setAgentOnly] = useState(false);
  const [list, setList] = useState<CaseListItem[] | null>(null);
  const [settings, setSettings] = useState<CaseSettings | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [now, setNow] = useState(Date.now());
  const pendingRef = useRef<number | null>(null);

  const load = useCallback(() => {
    getCases({
      data: {
        status: status as never,
        assigneeType: assigneeType as never,
        category: category as never,
        agentOnly,
      },
    })
      .then((rows) => {
        setList(rows);
        setNow(Date.now());
        const pending = rows.filter((r) => r.status === "pending_approval").length;
        if (pendingRef.current !== null && pending > pendingRef.current) playChime();
        pendingRef.current = pending;
      })
      .catch(() => setList((l) => l ?? []));
  }, [status, assigneeType, category, agentOnly]);

  useEffect(() => {
    load();
    const timer = setInterval(load, REFRESH_MS);
    return () => clearInterval(timer);
  }, [load]);
  useEffect(() => {
    getCaseSettingsFn()
      .then(setSettings)
      .catch(() => undefined);
  }, []);

  const select = (id: string | undefined) => navigate({ search: id ? { id } : {} });

  return (
    <div className="p-6 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1 max-w-3xl">
          <h1 className="text-2xl font-semibold">{t("Sprawy")}</h1>
          <p className="text-sm text-muted-foreground">
            {t(
              "Każda wiadomość pacjenta to sprawa. Agent odpowiada sam na proste pytania organizacyjne z bazy wiedzy, na resztę przygotowuje szkic dla rejestracji, a pytania medyczne przekazuje lekarzowi SMS-em lub e-mailem. Pacjent i lekarz nie widzą swoich numerów ani adresów.",
            )}
          </p>
          {settings && !settings.enabled && (
            <Badge variant="secondary">{t("Sprawy są wyłączone — włącza je administrator.")}</Badge>
          )}
        </div>
        {isAdmin && (
          <Button variant="outline" size="sm" onClick={() => setShowSettings((v) => !v)}>
            <Settings2 className="h-3.5 w-3.5 mr-1.5" /> {t("Ustawienia spraw")}
          </Button>
        )}
      </div>

      {showSettings && isAdmin && (
        <>
          <CaseSettingsCard
            onSaved={(s) => {
              setSettings(s);
              load();
            }}
          />
          <ConfirmSettingsCard />
        </>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <FilterSelect
          value={status}
          onChange={setStatus}
          options={[
            ["open", t("Otwarte sprawy")],
            ["", t("Wszystkie")],
            ...Object.entries(STATUS_LABELS),
          ]}
        />
        <FilterSelect
          value={assigneeType}
          onChange={setAssigneeType}
          options={[
            ["", t("Każda osoba")],
            ["agent", t("Agent")],
            ["staff", t("Rejestracja")],
            ["doctor", t("Lekarz")],
          ]}
        />
        <FilterSelect
          value={category}
          onChange={setCategory}
          options={[["", t("Każda kategoria")], ...Object.entries(CATEGORY_LABELS)]}
        />
        <label className="flex items-center gap-2 text-sm">
          <Switch checked={agentOnly} onCheckedChange={setAgentOnly} />
          {t("Tylko odpowiedzi agenta")}
        </label>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,420px)_1fr] gap-4">
        <Card className="overflow-hidden">
          <CardContent className="p-0 divide-y divide-border max-h-[75vh] overflow-y-auto">
            {list === null ? (
              <div className="flex items-center gap-2 text-sm text-muted-foreground p-6">
                <Loader2 className="h-4 w-4 animate-spin" /> {t("Wczytywanie…")}
              </div>
            ) : list.length === 0 ? (
              <p className="text-sm text-muted-foreground p-6">{t("Brak spraw w tym widoku.")}</p>
            ) : (
              list.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => select(c.id)}
                  className={`w-full text-left p-3 hover:bg-muted/50 ${search.id === c.id ? "bg-muted" : ""}`}
                >
                  <div className="flex items-center gap-2 text-sm">
                    <span className="font-mono text-xs text-muted-foreground">#{c.number}</span>
                    {c.category === "alarm" && (
                      <AlertTriangle className="h-3.5 w-3.5 text-destructive" />
                    )}
                    <span className="font-medium truncate">{c.title}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 mt-1">
                    <Badge variant={statusVariant(c.status)}>{STATUS_LABELS[c.status]}</Badge>
                    <span className="text-xs text-muted-foreground">
                      {c.patient || t("nadawca nierozpoznany")} · {assigneeLabel(c)}
                    </span>
                  </div>
                  <div className="text-[11px] text-muted-foreground mt-0.5">
                    {when(c.lastMessageAt)}
                    {c.status !== "closed" && c.dueAt ? ` · ${dueLabel(c.dueAt, now)}` : ""}
                    {c.escalated ? ` · ${t("eskalowana")}` : ""}
                  </div>
                </button>
              ))
            )}
          </CardContent>
        </Card>
        {search.id ? (
          <CasePanel
            id={search.id}
            readOnly={readOnly}
            onChange={load}
            onClose={() => select(undefined)}
          />
        ) : (
          <div className="rounded-lg border border-dashed border-border p-6 text-sm text-muted-foreground">
            {t("Wybierz sprawę z listy.")}
          </div>
        )}
      </div>
    </div>
  );
}

function FilterSelect({
  value,
  onChange,
  options,
}: {
  value: string;
  onChange: (v: string) => void;
  options: [string, string][];
}) {
  return (
    <Select value={value || "__all"} onValueChange={(v) => onChange(v === "__all" ? "" : v)}>
      <SelectTrigger className="w-[220px] h-9">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map(([v, label]) => (
          <SelectItem key={v || "__all"} value={v || "__all"}>
            {label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function MessageBubble({ m }: { m: CaseMessageView }) {
  const internal = m.direction === "internal";
  const inbound = m.direction === "inbound";
  const party = m.party === "doctor" ? t("lekarz") : m.party === "patient" ? t("pacjent") : "";
  return (
    <div
      className={`rounded-lg border p-3 text-sm ${
        internal
          ? "border-dashed bg-muted/40 text-muted-foreground"
          : inbound
            ? "bg-background"
            : "bg-primary/5 border-primary/30"
      } ${m.replaced ? "opacity-60" : ""}`}
    >
      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground mb-1">
        <Badge variant="outline" className="text-[10px]">
          {internal ? t("Notatka") : AUTHOR_LABELS[m.authorType]}
        </Badge>
        {!internal && (
          <span>
            {inbound ? t("od: {party}", { party }) : t("do: {party}", { party })} ·{" "}
            {m.channel.toUpperCase()}
          </span>
        )}
        {m.authorName && <span>· {m.authorName}</span>}
        <span>· {when(m.createdAt)}</span>
        {m.status === "draft" && <Badge variant="secondary">{t("szkic")}</Badge>}
        {m.status === "failed" && <Badge variant="destructive">{t("nie wysłano")}</Badge>}
        {m.replaced && m.status !== "sent" && <Badge variant="outline">{t("zastąpiony")}</Badge>}
        {m.approvedByName && (
          <span>· {t("zatwierdził(a): {name}", { name: m.approvedByName })}</span>
        )}
      </div>
      <p className="whitespace-pre-wrap">{m.body}</p>
      {m.note && <p className="text-[11px] text-muted-foreground mt-1">{m.note}</p>}
    </div>
  );
}

function CasePanel({
  id,
  readOnly,
  onChange,
  onClose,
}: {
  id: string;
  readOnly: boolean;
  onChange: () => void;
  onClose: () => void;
}) {
  const [c, setC] = useState<CaseDetail | null | undefined>(undefined);
  const [text, setText] = useState("");
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [doctors, setDoctors] = useState<{ id: string; name: string }[]>([]);
  const [doctorId, setDoctorId] = useState("");

  const load = useCallback(() => {
    getCase({ data: { id } })
      .then((row) => {
        setC(row);
        if (row?.draft && !editing) setText(row.draft.body);
      })
      .catch(() => setC(null));
  }, [id, editing]);
  useEffect(() => {
    setEditing(false);
    load();
    const timer = setInterval(load, REFRESH_MS);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  useEffect(() => {
    getCaseDoctors()
      .then(setDoctors)
      .catch(() => undefined);
  }, []);

  async function act(run: () => Promise<unknown>, done: string) {
    setBusy(true);
    try {
      await run();
      toast.success(done);
      setEditing(false);
      load();
      onChange();
    } catch (err) {
      toast.error(t("Nie udało się wykonać czynności"), { description: String(err) });
    } finally {
      setBusy(false);
    }
  }

  if (c === undefined)
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground p-6">
        <Loader2 className="h-4 w-4 animate-spin" /> {t("Wczytywanie…")}
      </div>
    );
  if (c === null)
    return <p className="text-sm text-muted-foreground p-6">{t("Nie znaleziono sprawy.")}</p>;

  const open = c.status !== "closed";
  const segments = smsSegments(text);
  const draftFromDoctor = c.draft?.authorType === "doctor";

  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex items-start justify-between gap-2">
          <div className="space-y-1">
            <CardTitle className="text-base flex flex-wrap items-center gap-2">
              <span className="font-mono text-muted-foreground">#{c.number}</span> {c.title}
            </CardTitle>
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge variant={statusVariant(c.status)}>{STATUS_LABELS[c.status]}</Badge>
              <Badge variant={c.category === "alarm" ? "destructive" : "outline"}>
                {CATEGORY_LABELS[c.category]}
              </Badge>
              <Badge variant="outline">{assigneeLabel(c)}</Badge>
              {c.agentOff && <Badge variant="outline">{t("Agent wyłączony w tej sprawie")}</Badge>}
            </div>
            <p className="text-xs text-muted-foreground">
              {c.contactId ? (
                <Link
                  to="/contacts/$id"
                  params={{ id: c.contactId }}
                  className="text-primary hover:underline"
                >
                  {c.patient}
                </Link>
              ) : (
                t("Nadawca: {address}", { address: c.fromAddress || "—" })
              )}
              {c.visit
                ? ` · ${t("wizyta {when}, {doctor}", { when: when(c.visit.startsAt), doctor: c.visit.doctor })}`
                : ""}
              {c.doctorName && c.routingConfidence !== null
                ? ` · ${t("lekarz: {doctor} (pewność {p}%)", {
                    doctor: c.doctorName,
                    p: Math.round(c.routingConfidence * 100),
                  })}`
                : ""}
            </p>
          </div>
          <Button variant="ghost" size="icon" onClick={onClose} aria-label={t("Zamknij")}>
            <X className="h-4 w-4" />
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="space-y-2 max-h-[45vh] overflow-y-auto pr-1">
          {c.messages
            .filter((m) => m.status !== "draft" || m.replaced)
            .map((m) => (
              <MessageBubble key={m.id} m={m} />
            ))}
        </div>

        {c.recommendations.length > 0 && (
          <details className="text-xs text-muted-foreground">
            <summary className="cursor-pointer">
              {t("Zalecenia lekarza w karcie ({n})", { n: c.recommendations.length })}
            </summary>
            <ul className="mt-1 space-y-1">
              {c.recommendations.map((r) => (
                <li key={r.id}>
                  {when(r.createdAt)} {r.doctor ? `· ${r.doctor}` : ""}: „{r.body}”
                </li>
              ))}
            </ul>
          </details>
        )}

        {!readOnly && open && c.candidates.length > 0 && (
          <div className="rounded-lg border p-3 space-y-2">
            <p className="text-sm">{t("Ten numer ma kilku pacjentów. Kogo dotyczy sprawa?")}</p>
            <div className="flex flex-wrap gap-2">
              {c.candidates.map((p) => (
                <Button
                  key={p.id}
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() =>
                    act(
                      () => assignCaseToPatient({ data: { id: c.id, contactId: p.id } }),
                      t("Sprawa przypisana."),
                    )
                  }
                >
                  <UserRound className="h-3.5 w-3.5 mr-1.5" /> {p.name}
                </Button>
              ))}
            </div>
          </div>
        )}
        {!readOnly && open && !c.contactId && c.candidates.length === 0 && (
          <AssignPatient caseId={c.id} busy={busy} act={act} />
        )}

        {!readOnly && open && (c.draft || c.status === "pending_approval") && (
          <div className="rounded-lg border border-primary/40 p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-medium">
                {c.draft
                  ? draftFromDoctor
                    ? t("Odpowiedź lekarza do przekazania")
                    : t("Szkic do zatwierdzenia")
                  : t("Odpowiedź do pacjenta")}
              </span>
              <span className="text-[11px] text-muted-foreground">
                {t("SMS: {n} części{u}", {
                  n: segments.parts,
                  u: segments.unicode ? ` (${t("polskie znaki")})` : "",
                })}
              </span>
            </div>
            <Textarea
              value={text}
              rows={4}
              readOnly={!!c.draft && !editing}
              onChange={(e) => setText(e.target.value)}
            />
            {c.draft?.note && <p className="text-[11px] text-muted-foreground">{c.draft.note}</p>}
            <div className="flex flex-wrap gap-2">
              {c.draft && !editing && (
                <Button
                  size="sm"
                  disabled={busy}
                  onClick={() =>
                    act(
                      () => approveCaseDraft({ data: { id: c.id, body: null } }),
                      t("Wysłano do pacjenta."),
                    )
                  }
                >
                  <CheckCheck className="h-3.5 w-3.5 mr-1.5" /> {t("Zatwierdź")}
                </Button>
              )}
              {c.draft && !editing && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => setEditing(true)}
                >
                  {t("Popraw")}
                </Button>
              )}
              {(editing || !c.draft) && (
                <Button
                  size="sm"
                  disabled={busy || !text.trim()}
                  onClick={() =>
                    act(
                      () =>
                        c.draft
                          ? approveCaseDraft({ data: { id: c.id, body: text } })
                          : replyInCase({ data: { id: c.id, body: text } }),
                      t("Wysłano do pacjenta."),
                    )
                  }
                >
                  <Send className="h-3.5 w-3.5 mr-1.5" /> {t("Wyślij")}
                </Button>
              )}
            </div>
          </div>
        )}

        {!readOnly && open && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {c.contactId && doctors.length > 0 && (
              <>
                <Select value={doctorId} onValueChange={setDoctorId}>
                  <SelectTrigger className="w-[220px] h-9">
                    <SelectValue placeholder={t("Wybierz lekarza")} />
                  </SelectTrigger>
                  <SelectContent>
                    {doctors.map((d) => (
                      <SelectItem key={d.id} value={d.id}>
                        {d.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy || !doctorId}
                  onClick={() =>
                    act(
                      () => forwardCaseToDoctor({ data: { id: c.id, doctorContactId: doctorId } }),
                      t("Przekazano lekarzowi."),
                    )
                  }
                >
                  <Stethoscope className="h-3.5 w-3.5 mr-1.5" /> {t("Przekaż lekarzowi")}
                </Button>
              </>
            )}
            {!c.agentOff && (
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() =>
                  act(
                    () => takeOverCase({ data: { id: c.id } }),
                    t("Rozmowa przejęta — agent nie pisze w tej sprawie."),
                  )
                }
              >
                <Hand className="h-3.5 w-3.5 mr-1.5" /> {t("Przejmij rozmowę")}
              </Button>
            )}
            {c.canCancelVisit && (
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() =>
                  act(
                    () => cancelCaseVisit({ data: { id: c.id } }),
                    t("Wizyta odwołana, pacjent dostał potwierdzenie."),
                  )
                }
              >
                {t("Odwołaj wizytę w grafiku")}
              </Button>
            )}
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => act(() => closeCaseFn({ data: { id: c.id } }), t("Sprawa zamknięta."))}
            >
              {t("Zamknij sprawę")}
            </Button>
          </div>
        )}
        {c.assigneeType === "agent" && c.status === "agent_answered" && (
          <p className="text-[11px] text-muted-foreground flex items-center gap-1.5">
            <Bot className="h-3.5 w-3.5" />{" "}
            {t("Agent odpowiedział z bazy wiedzy. Sprawa zamknie się sama po dobie ciszy.")}
          </p>
        )}
      </CardContent>
    </Card>
  );
}

function AssignPatient({
  caseId,
  busy,
  act,
}: {
  caseId: string;
  busy: boolean;
  act: (run: () => Promise<unknown>, done: string) => Promise<void>;
}) {
  const [q, setQ] = useState("");
  const [found, setFound] = useState<{ id: string; name: string; prmId: string }[]>([]);
  useEffect(() => {
    if (q.trim().length < 3) {
      setFound([]);
      return;
    }
    const timer = setTimeout(() => {
      getContactsPage({ data: { q: q.trim(), limit: 6 } as never })
        .then((page) =>
          setFound(
            page.rows.map((r) => ({
              id: r.id,
              name: `${r.firstName} ${r.lastName}`.trim(),
              prmId: r.prmId,
            })),
          ),
        )
        .catch(() => setFound([]));
    }, 300);
    return () => clearTimeout(timer);
  }, [q]);
  return (
    <div className="rounded-lg border p-3 space-y-2">
      <p className="text-sm">
        {t(
          "Nadawca spoza bazy. Sprawdź tożsamość (imię, nazwisko, data urodzenia) i przypisz sprawę do pacjenta.",
        )}
      </p>
      <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Szukaj pacjenta…")} />
      <div className="flex flex-wrap gap-2">
        {found.map((p) => (
          <Button
            key={p.id}
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() =>
              act(
                () => assignCaseToPatient({ data: { id: caseId, contactId: p.id } }),
                t("Sprawa przypisana."),
              )
            }
          >
            {p.name} <span className="text-muted-foreground ml-1">{p.prmId}</span>
          </Button>
        ))}
      </div>
    </div>
  );
}

/**
 * Visit confirmation: when the patient is asked to answer 1/2/3. Silence never
 * cancels a visit; change and cancel requests become cases for the desk.
 */
function ConfirmSettingsCard() {
  const [s, setS] = useState<ConfirmSettings | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    getVisitConfirmSettings()
      .then(setS)
      .catch(() => undefined);
  }, []);
  if (!s) return null;
  const set = (patch: Partial<ConfirmSettings>) => setS({ ...s, ...patch });
  const num = (label: string, value: number, onChange: (v: number) => void) => (
    <div className="space-y-1">
      <Label className="text-xs">{label}</Label>
      <Input type="number" value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </div>
  );
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base">{t("Potwierdzanie wizyt")}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <label className="flex items-start gap-3 rounded-lg border border-border p-3">
          <Switch checked={s.enabled} onCheckedChange={(v) => set({ enabled: v })} />
          <span>
            <span className="text-sm font-medium block">
              {t("Agent prosi o potwierdzenie wizyty")}
            </span>
            <span className="text-xs text-muted-foreground">
              {t(
                "SMS: „Odpisz 1, aby potwierdzić, 2, aby zmienić termin, lub 3, aby odwołać”. Brak odpowiedzi nie odwołuje wizyty. Prośba o zmianę lub odwołanie trafia do rejestracji jako sprawa — wizyta zostaje w grafiku, dopóki rejestracja jej nie zmieni.",
              )}
            </span>
          </span>
        </label>
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
          {num(t("Pierwsza prośba (h przed wizytą)"), s.firstHours, (v) => set({ firstHours: v }))}
          {num(t("Ponowienie (h przed wizytą, 0 = bez)"), s.repeatHours, (v) =>
            set({ repeatHours: v }),
          )}
          {num(t("Nie pytaj, gdy umówiono w ciągu (h)"), s.skipIfBookedWithinHours, (v) =>
            set({ skipIfBookedWithinHours: v }),
          )}
          <div className="space-y-1">
            <Label className="text-xs">{t("Wysyłka od")}</Label>
            <Input
              type="time"
              value={s.sendHours.from}
              onChange={(e) => set({ sendHours: { ...s.sendHours, from: e.target.value } })}
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">{t("Wysyłka do")}</Label>
            <Input
              type="time"
              value={s.sendHours.to}
              onChange={(e) => set({ sendHours: { ...s.sendHours, to: e.target.value } })}
            />
          </div>
        </div>
        <Button
          disabled={saving}
          onClick={async () => {
            setSaving(true);
            try {
              setS(await saveVisitConfirmSettings({ data: s }));
              toast.success(t("Ustawienia potwierdzeń zapisane."));
            } catch (err) {
              toast.error(t("Nie udało się zapisać ustawień"), { description: String(err) });
            } finally {
              setSaving(false);
            }
          }}
        >
          {saving && <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />}
          {t("Zapisz ustawienia")}
        </Button>
      </CardContent>
    </Card>
  );
}

function CaseSettingsCard({ onSaved }: { onSaved: (s: CaseSettings) => void }) {
  const [s, setS] = useState<CaseSettings | null>(null);
  const [doctors, setDoctors] = useState<DoctorContactView[]>([]);
  const [saving, setSaving] = useState(false);
  const loadDoctors = () =>
    getDoctorContacts()
      .then(setDoctors)
      .catch(() => undefined);
  useEffect(() => {
    getCaseSettingsFn()
      .then(setS)
      .catch(() => undefined);
    void loadDoctors();
  }, []);
  if (!s) return null;
  const set = (patch: Partial<CaseSettings>) => setS({ ...s, ...patch });

  async function save() {
    if (!s) return;
    setSaving(true);
    try {
      const saved = await saveCaseSettingsFn({ data: s });
      setS(saved);
      onSaved(saved);
      toast.success(t("Ustawienia spraw zapisane."));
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
  const num = (label: string, value: number, onChange: (v: number) => void) => (
    <div className="space-y-1">
      <Label className="text-xs">{label}</Label>
      <Input type="number" value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </div>
  );

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base">{t("Ustawienia spraw")}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid md:grid-cols-2 gap-2">
          {toggle(
            t("Sprawy włączone"),
            t(
              "Wiadomości pacjentów (SMS, e-mail) obsługuje agent spraw. Automatyzacje „Wiadomość od pacjenta” wtedy nie startują.",
            ),
            s.enabled,
            (v) => set({ enabled: v }),
          )}
          {toggle(
            t("Odpowiedź lekarza nie SMS-em"),
            t(
              "Treść medyczna nie idzie SMS-em: pacjent dostaje informację, a rejestracja przekazuje odpowiedź bezpiecznym kanałem. Wyłącz tylko na danych testowych.",
            ),
            s.medicalViaEncryptedEmail,
            (v) => set({ medicalViaEncryptedEmail: v }),
          )}
          {toggle(
            t("Lekarz widzi datę wizyty"),
            t(
              "Nagłówek do lekarza: imię, inicjał nazwiska, tytuł sprawy — i data wizyty, jeśli włączone.",
            ),
            s.showVisitDateToDoctor,
            (v) => set({ showVisitDateToDoctor: v }),
          )}
          {toggle(
            t("Przy wysokiej pewności od razu pytanie"),
            t(
              "Nagłówek i pytanie w jednej wiadomości, gdy pewność wyboru lekarza jest co najmniej 90%. Odpowiedź „2” nadal działa.",
            ),
            s.skipHandshakeAboveConfidence !== null,
            (v) => set({ skipHandshakeAboveConfidence: v ? 0.9 : null }),
          )}
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs">{t("Na co agent odpowiada sam (z bazy wiedzy)")}</Label>
          <div className="flex flex-wrap gap-2">
            {AUTO_TOPICS.map((topic) => {
              const on = s.autoAnswerTopics.includes(topic);
              return (
                <Button
                  key={topic}
                  size="sm"
                  variant={on ? "default" : "outline"}
                  onClick={() =>
                    set({
                      autoAnswerTopics: on
                        ? s.autoAnswerTopics.filter((x) => x !== topic)
                        : [...s.autoAnswerTopics, topic],
                    })
                  }
                >
                  {TOPIC_LABELS[topic]}
                </Button>
              );
            })}
          </div>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {num(t("Rejestracja ma (min)"), s.staffMinutes, (v) => set({ staffMinutes: v }))}
          {num(t("Lekarz ma (min)"), s.doctorMinutes, (v) => set({ doctorMinutes: v }))}
          {num(t("Ciąg dalszy rozmowy (min)"), s.followUpMinutes, (v) =>
            set({ followUpMinutes: v }),
          )}
          {num(t("Najdłuższa odpowiedź agenta (znaki)"), s.maxAgentChars, (v) =>
            set({ maxAgentChars: v }),
          )}
          <div className="space-y-1">
            <Label className="text-xs">{t("Numer alarmowy w odpowiedzi na alarm")}</Label>
            <Input
              value={s.emergencyNumber}
              inputMode="numeric"
              placeholder={t("domyślnie: 112 (PL) / 911 (USA)")}
              onChange={(e) =>
                set({ emergencyNumber: e.target.value.replace(/\D/g, "").slice(0, 6) })
              }
            />
          </div>
        </div>
        <Button onClick={save} disabled={saving}>
          {saving && <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />}
          {t("Zapisz ustawienia")}
        </Button>

        <div className="space-y-2 pt-2">
          <h3 className="text-sm font-semibold">{t("Kontakty lekarzy do spraw")}</h3>
          <p className="text-xs text-muted-foreground">
            {t(
              "Numer i adres lekarza nigdy nie trafiają do pacjenta. Lekarz bez kontaktu nie dostaje spraw — trafiają do rejestracji.",
            )}
          </p>
          {doctors.map((d) => (
            <DoctorRow
              key={d.doctorName}
              d={d}
              others={doctors.filter((o) => o.id && o.id !== d.id && o.active)}
              onSaved={loadDoctors}
            />
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

function DoctorRow({
  d,
  others,
  onSaved,
}: {
  d: DoctorContactView;
  others: DoctorContactView[];
  onSaved: () => void;
}) {
  const [v, setV] = useState(d);
  const [busy, setBusy] = useState(false);
  const dirty = JSON.stringify(v) !== JSON.stringify(d);
  return (
    <div className="grid grid-cols-1 md:grid-cols-[1.2fr_1fr_1.3fr_auto_1fr_auto_auto] gap-2 items-center rounded-lg border p-2">
      <span className="text-sm font-medium">{d.doctorName}</span>
      <Input
        value={v.phone}
        placeholder={t("Telefon")}
        onChange={(e) => setV({ ...v, phone: e.target.value })}
      />
      <Input
        value={v.email}
        placeholder={t("E-mail")}
        onChange={(e) => setV({ ...v, email: e.target.value })}
      />
      <Select
        value={v.preferredChannel}
        onValueChange={(c) => setV({ ...v, preferredChannel: c as "sms" | "email" })}
      >
        <SelectTrigger className="h-9 w-[110px]">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="sms">SMS</SelectItem>
          <SelectItem value="email">{t("E-mail")}</SelectItem>
        </SelectContent>
      </Select>
      <Select
        value={v.substituteId || "none"}
        onValueChange={(id) => setV({ ...v, substituteId: id === "none" ? "" : id })}
      >
        <SelectTrigger className="h-9" aria-label={t("Zastępca")}>
          <SelectValue placeholder={t("Zastępca")} />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="none">{t("Bez zastępcy")}</SelectItem>
          {others.map((o) => (
            <SelectItem key={o.id} value={o.id}>
              {t("Zastępca: {name}", { name: o.doctorName })}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <label className="flex items-center gap-1.5 text-xs">
        <Switch checked={v.active} onCheckedChange={(a) => setV({ ...v, active: a })} />{" "}
        {t("aktywny")}
      </label>
      <Button
        size="sm"
        variant="outline"
        disabled={!dirty || busy}
        onClick={async () => {
          setBusy(true);
          try {
            await saveDoctorContactFn({
              data: {
                doctorName: v.doctorName,
                phone: v.phone,
                email: v.email,
                preferredChannel: v.preferredChannel,
                smsEnabled: v.smsEnabled,
                active: v.active,
                substituteId: v.substituteId,
              },
            });
            toast.success(t("Zapisano kontakt lekarza."));
            onSaved();
          } catch (err) {
            toast.error(t("Nie udało się zapisać"), { description: String(err) });
          } finally {
            setBusy(false);
          }
        }}
      >
        {t("Zapisz")}
      </Button>
    </div>
  );
}
