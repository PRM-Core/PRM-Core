import { useEffect, useState } from "react";
import { Link, useRouteContext, useRouterState } from "@tanstack/react-router";
import { FlaskConical } from "lucide-react";
import { getDemoStatus, type DemoStatus } from "@/lib/api/demo.functions";
import { DemoChecklist } from "@/components/demo/DemoChecklist";
import { t } from "@/lib/i18n";

/**
 * Above every page of a demo installation (`PRM_DEMO=1`): the data is
 * simulated, nothing is sent, and here is what would have been. For the
 * operator's administrator a link to the demo's leads; for a visitor, what
 * is left of their model calls and, on the dashboard, a short "what to
 * see" list. Renders
 * nothing anywhere else.
 */
export function DemoBanner() {
  const { user } = useRouteContext({ from: "__root__" });
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const [status, setStatus] = useState<DemoStatus | null>(null);

  useEffect(() => {
    void getDemoStatus()
      .then(setStatus)
      .catch(() => setStatus(null));
  }, []);

  if (!status?.demo) return null;

  return (
    <>
      <div
        role="note"
        className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-amber-500/40 bg-amber-500/10 px-4 py-2 text-sm md:px-6 lg:px-8"
      >
        <FlaskConical className="h-4 w-4 shrink-0 text-amber-600" />
        <span className="font-medium">{t("Wersja demonstracyjna — dane symulowane")}</span>
        <span className="text-muted-foreground">
          {t(
            "Pacjenci są fikcyjni, a wiadomości nie wychodzą do nikogo. Dane wracają do stanu początkowego codziennie o {hour}:00.",
            { hour: status.resetHour },
          )}
        </span>
        {status.visitorAi && (
          <span className="text-muted-foreground">
            {status.aiMode === "off"
              ? t("Funkcje AI są w tym demo wyłączone — reszta działa.")
              : t("Wywołania AI: {left} z {limit}.", {
                  left: Math.max(0, status.visitorAi.limit - status.visitorAi.used),
                  limit: status.visitorAi.limit,
                })}
          </span>
        )}
        {status.aiMode === "demo-claude" && (
          <span className="basis-full text-xs text-muted-foreground">
            {t(
              "AI w tym demo działa na modelu Claude (Anthropic), bo wszystkie dane są syntetyczne. W placówce PRM_Agent działa na modelu w jej własnej sieci — dane pacjentów jej nie opuszczają.",
            )}
          </span>
        )}
        <Link to="/demo" className="font-medium underline underline-offset-2">
          {t("Zobacz, co system by wysłał")}
        </Link>
        {user?.role === "admin" && (
          <Link to="/demo-leads" className="font-medium underline underline-offset-2">
            {t("Leady z demo")}
          </Link>
        )}
      </div>
      {/* On the dashboard only — the first screen; elsewhere it would push the page down. */}
      {status.visitorAi && pathname === "/" && <DemoChecklist />}
    </>
  );
}
