import { useEffect, useState } from "react";
import { Hourglass, Loader2 } from "lucide-react";
import { getModelQueueStatus, type ModelQueueView } from "@/lib/api/ai.functions";
import { t } from "@/lib/i18n";

/** How often a waiting screen asks where its question stands. */
const POLL_MS = 1500;

/**
 * Under anything that waits for PRM_Agent's model: while `pending`, says
 * whether the question is queued behind others (and where) or being
 * answered — one model serves everybody, so a wait has a reason worth
 * telling. Renders nothing when the answer comes quickly.
 */
export function ModelQueueNotice({ pending, className }: { pending: boolean; className?: string }) {
  const [status, setStatus] = useState<ModelQueueView | null>(null);

  useEffect(() => {
    if (!pending) {
      setStatus(null);
      return;
    }
    let cancelled = false;
    const load = () =>
      void getModelQueueStatus()
        .then((s) => {
          if (!cancelled) setStatus(s);
        })
        .catch(() => {});
    // The first look after a moment: a quick answer needs no notice at all.
    const first = setTimeout(load, 800);
    const timer = setInterval(load, POLL_MS);
    return () => {
      cancelled = true;
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [pending]);

  if (!pending || !status) return null;
  const queued = status.position !== null;
  if (!queued && !status.answering) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className={`flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs ${className ?? ""}`}
    >
      {queued ? (
        <Hourglass className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
      ) : (
        <Loader2 className="mt-0.5 h-3.5 w-3.5 shrink-0 animate-spin text-muted-foreground" />
      )}
      <span>
        {queued
          ? t(
              "PRM_Agent odpowiada teraz innym — Twoje pytanie czeka w kolejce ({position}. miejsce). Odpowiedź pojawi się tu sama.",
              { position: status.position ?? 1 },
            )
          : t("PRM_Agent pisze odpowiedź…")}
      </span>
    </div>
  );
}
