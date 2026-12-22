import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Bot,
  CalendarCheck,
  CalendarClock,
  ListOrdered,
  Loader2,
  MessagesSquare,
  Stethoscope,
  Users,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { PatientActivityCard } from "@/components/dashboard/PatientActivityCard";
import { getDashboard, getOverview, type DashboardData } from "@/lib/api/dashboard.functions";
import type { Overview } from "@/lib/dashboard/overview.server";
import type { CaseCategory } from "@/lib/db/schema";
import { intlLocale, t } from "@/lib/i18n";
import { count } from "@/lib/plural";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: t("Dashboard — PRM Core") },
      {
        name: "description",
        content: t("Potwierdzenia wizyt, kolejka terminów, pytania do lekarzy i praca agenta."),
      },
    ],
  }),
  component: Dashboard,
});

/**
 * The dashboard answers five questions and shows what has to be done now,
 * then the contacts' activity chart and the recent events. Campaigns and
 * sends are in Reports → Marketing; the
 * agent's nightly signals are on the PRM_Agent page. One colour for the
 * tiles, a second only where something needs a person.
 */

const REFRESH_MS = 60_000;

const pct = (v: number | null) => (v === null ? "—" : `${Math.round(v * 100)}%`);
const num = (v: number) => v.toLocaleString(intlLocale());

function Dashboard() {
  const [data, setData] = useState<Overview | null>(null);
  const [failed, setFailed] = useState(false);
  const [activity, setActivity] = useState<DashboardData | null>(null);

  useEffect(() => {
    const load = () => {
      getOverview()
        .then((d) => {
          setData(d);
          setFailed(false);
        })
        .catch(() => setFailed(true));
      getDashboard()
        .then(setActivity)
        .catch(() => undefined);
    };
    void load();
    const timer = setInterval(load, REFRESH_MS);
    return () => clearInterval(timer);
  }, []);

  const today = new Date().toLocaleDateString(intlLocale(), {
    weekday: "long",
    day: "numeric",
    month: "long",
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl md:text-3xl font-semibold tracking-tight">{t("Dashboard")}</h1>
        <p className="text-sm text-muted-foreground mt-1">
          {today}
          {" · "}
          {t("liczby z ostatnich {n} dni, chyba że napisano inaczej", { n: data?.days ?? 30 })}
        </p>
      </div>

      {!data ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground py-10">
          {failed ? (
            t("Nie udało się wczytać pulpitu. Spróbuj odświeżyć stronę.")
          ) : (
            <>
              <Loader2 className="h-4 w-4 animate-spin" /> {t("Wczytywanie…")}
            </>
          )}
        </div>
      ) : (
        <>
          <KpiRow d={data} />
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <TodayCard d={data} />
            <ActionsCard d={data} />
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <ConfirmCard d={data} />
            <QueueCard d={data} />
            <QuestionsCard d={data} />
          </div>
          {/* Not in a grid: the chart card's own lg:col-span-2 then does nothing
              and the chart takes the full width. */}
          <div>
            <PatientActivityCard statusTotals={activity?.statusTotals ?? null} />
          </div>
          <RecentEventsCard data={activity} />
          <p className="text-xs text-muted-foreground">
            {t("Kampanie i wysyłki:")}{" "}
            <Link to="/reports" className="underline hover:text-foreground">
              {t("Raporty → Marketing")}
            </Link>
            {" · "}
            {t("sygnały i listy agenta:")}{" "}
            <Link to="/agent" className="underline hover:text-foreground">
              PRM_Agent
            </Link>
          </p>
        </>
      )}
    </div>
  );
}

function RecentEventsCard({ data }: { data: DashboardData | null }) {
  return (
    <Card className="border-border/60 shadow-[var(--shadow-card)]">
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle className="text-base">{t("Ostatnie zdarzenia")}</CardTitle>
        <Button variant="ghost" size="sm" className="text-xs" asChild>
          <Link to="/automation" search={{ tab: "engine" }}>
            {t("Zobacz dziennik")}
          </Link>
        </Button>
      </CardHeader>
      <CardContent className="space-y-3">
        {!data ? (
          <div className="flex justify-center py-6">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : data.events.length === 0 ? (
          <p className="text-sm text-muted-foreground py-4">
            {t(
              "Nic się jeszcze nie wydarzyło. Zdarzenia pojawią się tu, gdy silnik wykona krok albo pacjent napisze.",
            )}
          </p>
        ) : (
          data.events.map((r) => (
            <div
              key={r.id}
              className="flex items-center gap-3 rounded-lg p-2 -mx-2 hover:bg-muted/60 transition-colors"
            >
              <div className="h-9 w-9 shrink-0 rounded-full bg-primary-soft flex items-center justify-center text-primary">
                <Activity className="h-4 w-4" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm truncate">
                  <span className="font-medium">{r.who}</span>{" "}
                  <span className="text-muted-foreground">{r.what}</span>
                </p>
              </div>
              <span className="text-xs text-muted-foreground whitespace-nowrap">{r.when}</span>
            </div>
          ))
        )}
      </CardContent>
    </Card>
  );
}

// ── the five tiles ──────────────────────────────────────────────────────────

function Kpi({
  to,
  search,
  icon: Icon,
  label,
  value,
  sub,
  off,
}: {
  to: string;
  search?: Record<string, string>;
  icon: typeof Users;
  label: string;
  value: string;
  sub: string;
  off?: boolean;
}) {
  return (
    <Link to={to} search={search} className="group">
      <Card className="h-full border-border/60 shadow-[var(--shadow-card)] transition-colors group-hover:border-primary/40">
        <CardContent className="p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs uppercase tracking-wide text-muted-foreground font-medium">
              {label}
            </p>
            <Icon className="h-4 w-4 text-primary" />
          </div>
          <p
            className={`mt-2 text-2xl font-semibold tracking-tight ${off ? "text-muted-foreground" : ""}`}
          >
            {value}
          </p>
          <p className="mt-1 text-xs text-muted-foreground leading-snug">{sub}</p>
        </CardContent>
      </Card>
    </Link>
  );
}

function KpiRow({ d }: { d: Overview }) {
  const c = d.confirm;
  const answered = c.byStatus.confirmed + c.byStatus.change + c.byStatus.cancel + c.byStatus.late;
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
      <Kpi
        to="/contacts"
        icon={Users}
        label={t("Pacjenci")}
        value={num(d.patients.total)}
        sub={t("{u} z wizytą w kalendarzu · +{n} nowych", {
          u: num(d.patients.withUpcomingVisit),
          n: num(d.patients.newInWindow),
        })}
      />
      <Kpi
        to="/cases"
        icon={CalendarCheck}
        label={t("Potwierdzenia wizyt")}
        off={!c.enabled && c.asked === 0}
        value={c.asked === 0 ? (c.enabled ? "—" : t("wyłączone")) : pct(c.confirmRate)}
        sub={
          c.asked === 0
            ? c.enabled
              ? t("Agent jeszcze nie pytał — pierwsze prośby 72 h przed wizytą.")
              : t("Włącz w Sprawy → Ustawienia → Potwierdzanie wizyt.")
            : t("{c} z {a} potwierdziło · {r} odpowiedziało", {
                c: num(c.byStatus.confirmed),
                a: num(c.asked),
                r: num(answered),
              })
        }
      />
      <Kpi
        to="/agent"
        search={{ tab: "queue" }}
        icon={ListOrdered}
        label={t("W kolejce teraz")}
        off={!d.queue.enabled}
        value={num(d.queue.waiting)}
        sub={
          d.queue.enabled
            ? t("{s} wolnych terminów · {o} ofert czeka na odpowiedź", {
                s: num(d.queue.openSlots),
                o: num(d.queue.offersOut),
              })
            : t("Kolejka terminów wyłączona.")
        }
      />
      <Kpi
        to="/cases"
        icon={Stethoscope}
        label={t("Pytania do lekarzy")}
        value={num(d.questions.open)}
        sub={t("otwarte · {n} w ostatnich {d} dniach", {
          n: num(d.questions.byCategory.medical + d.questions.byCategory.from_recommendations),
          d: d.days,
        })}
      />
      <Kpi
        to="/cases"
        icon={Bot}
        label={t("Agent odpowiedział sam")}
        off={!d.agent.enabled && d.agent.cases === 0}
        value={num(d.agent.byAgentAlone)}
        sub={
          d.agent.cases === 0
            ? t("Brak wiadomości pacjentów w sprawach.")
            : t("{p} z {n} wiadomości pacjentów, bez udziału człowieka", {
                p: pct(d.agent.share),
                n: num(d.agent.cases),
              })
        }
      />
    </div>
  );
}

// ── today and tomorrow / what needs a person ────────────────────────────────

function Section({
  title,
  icon: Icon,
  action,
  className = "",
  children,
}: {
  title: string;
  icon: typeof Users;
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Card className={`border-border/60 shadow-[var(--shadow-card)] ${className}`}>
      <CardHeader className="pb-2 flex flex-row items-center justify-between gap-2 space-y-0">
        <CardTitle className="text-base flex items-center gap-2">
          <Icon className="h-4 w-4 text-primary" /> {title}
        </CardTitle>
        {action}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

function MoreLink({
  to,
  search,
  label,
}: {
  to: string;
  search?: Record<string, string>;
  label: string;
}) {
  return (
    <Link
      to={to}
      search={search}
      className="text-xs text-muted-foreground hover:text-foreground inline-flex items-center gap-1"
    >
      {label} <ArrowRight className="h-3 w-3" />
    </Link>
  );
}

function TodayCard({ d }: { d: Overview }) {
  return (
    <Section title={t("Dziś i jutro")} icon={CalendarClock} className="lg:col-span-2">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {d.plan.map((p) => {
          const share = p.visits > 0 ? p.confirmed / p.visits : 0;
          return (
            <div key={p.day} className="rounded-lg border border-border p-3 space-y-2">
              <div className="flex items-baseline justify-between">
                <span className="text-sm font-medium">
                  {p.day === "today" ? t("Dziś") : t("Jutro")}
                </span>
                <span className="text-xs text-muted-foreground">
                  {count(p.visits, "wizyta", "wizyty", "wizyt")}
                </span>
              </div>
              <div
                className="h-2 rounded-full bg-muted overflow-hidden"
                role="img"
                aria-label={t("Potwierdzone: {p}", { p: pct(share) })}
              >
                <div
                  className="h-full bg-primary"
                  style={{ width: `${Math.round(share * 100)}%` }}
                />
              </div>
              <div className="space-y-1 text-sm">
                <Row label={t("potwierdzone")} value={num(p.confirmed)} />
                <Row label={t("czeka na odpowiedź")} value={num(p.waiting)} />
                <Row
                  label={t("do działania")}
                  value={num(p.needsAction)}
                  strong={p.needsAction > 0}
                  alert={p.needsAction > 0}
                />
              </div>
            </div>
          );
        })}
      </div>
      <p className="mt-3 text-xs text-muted-foreground">
        {t(
          "Brak odpowiedzi nie odwołuje wizyty — wizyta niepotwierdzona zostaje w grafiku. „Do działania”: prośba o zmianę lub odwołanie, spóźnienie albo SMS, który nie doszedł.",
        )}
      </p>
    </Section>
  );
}

function Stat({ label, value, alert }: { label: string; value: number; alert?: boolean }) {
  return (
    <div>
      <dd className={`text-lg font-semibold ${alert ? "text-destructive" : ""}`}>{num(value)}</dd>
      <dt className="text-[11px] text-muted-foreground leading-tight">{label}</dt>
    </div>
  );
}

const relative = (ms: number) => {
  const minutes = Math.max(1, Math.round((Date.now() - ms) / 60000));
  if (minutes < 60) return t("{n} min po terminie", { n: minutes });
  const hours = Math.round(minutes / 60);
  return hours < 48
    ? t("{n} h po terminie", { n: hours })
    : t("{d} po terminie", { d: count(Math.round(hours / 24), "dzień", "dni", "dni") });
};

function ActionsCard({ d }: { d: Overview }) {
  const owner = (o: Overview["overdue"][number]) =>
    o.assigneeType === "doctor"
      ? o.doctorName || t("lekarz")
      : o.assigneeType === "staff"
        ? t("rejestracja")
        : t("agent");
  const nothing = d.overdueTotal === 0 && d.confirmActions === 0;
  return (
    <Section
      title={t("Wymaga działania")}
      icon={AlertTriangle}
      action={<MoreLink to="/cases" label={t("Sprawy")} />}
    >
      {nothing ? (
        <p className="text-sm text-muted-foreground">{t("Nic nie jest po terminie.")}</p>
      ) : (
        <ul className="space-y-2 text-sm">
          {d.confirmActions > 0 && (
            <li className="rounded-md bg-muted/50 px-2.5 py-2">
              <Link to="/cases" className="font-medium hover:underline">
                {t("Odpowiedzi na potwierdzenie czekające na rejestrację: {n}", {
                  n: num(d.confirmActions),
                })}
              </Link>
            </li>
          )}
          {d.overdue.map((o) => (
            <li key={o.id} className="flex items-start gap-2">
              <span
                className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${o.category === "alarm" ? "bg-destructive" : "bg-warning"}`}
              />
              <div className="min-w-0">
                <Link to="/cases" search={{ id: o.id }} className="font-medium hover:underline">
                  #{o.number} {o.title}
                </Link>
                <div className="text-xs text-muted-foreground">
                  {owner(o)} · {relative(o.dueAt)}
                </div>
              </div>
            </li>
          ))}
          {d.overdueTotal > d.overdue.length && (
            <li className="text-xs text-muted-foreground">
              {t("i {n} więcej po terminie", { n: num(d.overdueTotal - d.overdue.length) })}
            </li>
          )}
        </ul>
      )}
    </Section>
  );
}

// ── how the agent works ─────────────────────────────────────────────────────

const CONFIRM_ROWS = () =>
  [
    { key: "confirmed", label: t("potwierdzone"), tone: "bg-primary" },
    { key: "asked", label: t("bez odpowiedzi (wizyta zostaje)"), tone: "bg-muted-foreground/40" },
    { key: "change", label: t("prośba o zmianę"), tone: "bg-warning" },
    { key: "cancel", label: t("prośba o odwołanie"), tone: "bg-destructive/70" },
    { key: "late", label: t("spóźni się"), tone: "bg-warning/60" },
    { key: "failed", label: t("SMS nie doszedł — zadzwoń"), tone: "bg-destructive" },
  ] as const;

function ConfirmCard({ d }: { d: Overview }) {
  const c = d.confirm;
  const rows = CONFIRM_ROWS();
  return (
    <Section title={t("Jak agent potwierdza wizyty")} icon={CalendarCheck}>
      {c.asked === 0 ? (
        <p className="text-sm text-muted-foreground">
          {c.enabled
            ? t("Agent jeszcze o nic nie pytał.")
            : t(
                "Potwierdzanie jest wyłączone. Agent wysyła SMS 72 h przed wizytą (odpowiedź 1/2/3) i ponawia 24 h przed.",
              )}
        </p>
      ) : (
        <div className="space-y-3">
          <div
            className="flex h-3 rounded-full overflow-hidden bg-muted"
            role="img"
            aria-label={t("Odpowiedzi pacjentów")}
          >
            {rows.map((r) =>
              c.byStatus[r.key] > 0 ? (
                <div
                  key={r.key}
                  className={r.tone}
                  style={{ width: `${(c.byStatus[r.key] / c.asked) * 100}%` }}
                  title={`${r.label}: ${c.byStatus[r.key]}`}
                />
              ) : null,
            )}
          </div>
          <ul className="space-y-1 text-sm">
            {rows.map((r) => (
              <li key={r.key} className="flex items-center gap-2">
                <span className={`h-2.5 w-2.5 rounded-sm ${r.tone}`} />
                <span className="flex-1 text-muted-foreground">{r.label}</span>
                <span className="font-medium tabular-nums">{num(c.byStatus[r.key])}</span>
              </li>
            ))}
          </ul>
          <div className="grid grid-cols-2 gap-2 border-t border-border pt-2 text-center">
            <div>
              <dd className="text-lg font-semibold">{pct(c.confirmRate)}</dd>
              <dt className="text-[11px] text-muted-foreground leading-tight">
                {t("skuteczność: potwierdzone z doręczonych")}
              </dt>
            </div>
            <div>
              <dd className="text-lg font-semibold">
                {c.medianAnswerMinutes === null
                  ? "—"
                  : c.medianAnswerMinutes < 90
                    ? t("{n} min", { n: Math.round(c.medianAnswerMinutes) })
                    : t("{n} h", { n: Math.round(c.medianAnswerMinutes / 60) })}
              </dd>
              <dt className="text-[11px] text-muted-foreground leading-tight">
                {t("mediana czasu odpowiedzi")}
              </dt>
            </div>
          </div>
        </div>
      )}
    </Section>
  );
}

function QueueCard({ d }: { d: Overview }) {
  const q = d.queue;
  return (
    <Section
      title={t("Kolejka terminów")}
      icon={ListOrdered}
      action={<MoreLink to="/agent" search={{ tab: "queue" }} label={t("Szczegóły")} />}
    >
      {!q.enabled && q.released === 0 ? (
        <p className="text-sm text-muted-foreground">
          {t(
            "Kolejka jest wyłączona. Zwolniony termin trafia do pacjentów, którzy zgodzili się na wcześniejszą wizytę.",
          )}
        </p>
      ) : (
        <div className="space-y-3">
          <div className="grid grid-cols-3 gap-2 text-center">
            <Stat label={t("pacjentów czeka")} value={q.waiting} />
            <Stat label={t("wolne terminy")} value={q.openSlots} />
            <Stat label={t("oferty w toku")} value={q.offersOut} />
          </div>
          <div className="border-t border-border pt-2 space-y-1 text-sm">
            <Row label={t("zwolnione terminy")} value={num(q.released)} />
            <Row label={t("zajęte przez kolejkę")} value={num(q.filledByQueue)} />
            <Row label={t("zajęte inaczej")} value={num(q.filled - q.filledByQueue)} />
            <Row label={t("przepadły")} value={num(q.lost)} />
            <Row label={t("skuteczność kolejki")} value={pct(q.fillRate)} strong />
            <Row label={t("dni zyskane przez pacjentów")} value={num(q.daysGained)} />
          </div>
        </div>
      )}
    </Section>
  );
}

function Row({
  label,
  value,
  strong,
  alert,
}: {
  label: string;
  value: string;
  strong?: boolean;
  alert?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-muted-foreground">{label}</span>
      <span
        className={`tabular-nums ${strong ? "font-semibold" : "font-medium"} ${alert ? "text-destructive" : ""}`}
      >
        {value}
      </span>
    </div>
  );
}

const CATEGORY_ROWS = (): { key: CaseCategory; label: string }[] => [
  { key: "medical", label: t("medyczne — do lekarza") },
  { key: "from_recommendations", label: t("z zaleceń lekarza") },
  { key: "organizational", label: t("organizacyjne") },
  { key: "alarm", label: t("alarm") },
  { key: "unknown_sender", label: t("nierozpoznany nadawca") },
];

function QuestionsCard({ d }: { d: Overview }) {
  const q = d.questions;
  const total = Object.values(q.byCategory).reduce((a, b) => a + b, 0);
  const max = Math.max(1, ...q.byDoctor.map((x) => x.total));
  return (
    <Section
      title={t("Pytania pacjentów")}
      icon={MessagesSquare}
      action={<MoreLink to="/cases" label={t("Sprawy")} />}
    >
      {total === 0 ? (
        <p className="text-sm text-muted-foreground">
          {t("Brak wiadomości pacjentów w sprawach.")}
        </p>
      ) : (
        <div className="space-y-3">
          <ul className="space-y-1 text-sm">
            {CATEGORY_ROWS().map((r) => (
              <li key={r.key} className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">{r.label}</span>
                <span
                  className={`font-medium tabular-nums ${r.key === "alarm" && q.byCategory.alarm > 0 ? "text-destructive" : ""}`}
                >
                  {num(q.byCategory[r.key])}
                </span>
              </li>
            ))}
          </ul>
          <div className="border-t border-border pt-2">
            <p className="text-xs font-medium mb-1.5">{t("Do których lekarzy")}</p>
            {q.byDoctor.length === 0 ? (
              <p className="text-xs text-muted-foreground">{t("Brak pytań medycznych.")}</p>
            ) : (
              <ul className="space-y-1.5">
                {q.byDoctor.map((x) => (
                  <li key={x.doctor} className="text-xs">
                    <div className="flex justify-between gap-2">
                      <span className="truncate">{x.doctor}</span>
                      <span className="tabular-nums text-muted-foreground">
                        {x.open > 0
                          ? t("{n} · {o} otwarte", { n: x.total, o: x.open })
                          : num(x.total)}
                      </span>
                    </div>
                    <div className="mt-0.5 h-1.5 rounded-full bg-muted overflow-hidden">
                      <div
                        className="h-full bg-primary"
                        style={{ width: `${(x.total / max) * 100}%` }}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </Section>
  );
}
