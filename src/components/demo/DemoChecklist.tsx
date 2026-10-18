import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Check, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { t, localized } from "@/lib/i18n";

/**
 * "What to see" for a first-time visitor of the public demo: the product's
 * strongest screens, each a click away. Items tick themselves off when
 * visited; the list hides for good once dismissed. Both remembered in the
 * browser only — a convenience, not data.
 */

const HIGHLIGHTS = localized(() => [
  {
    url: "/agent",
    title: t("PRM_Agent: kogo dziś zadzwonić i dlaczego"),
    text: t("Rekomendacje z dowodami, listy telefonów, poranny brief i dziennik decyzji."),
  },
  {
    url: "/automation",
    title: t("Automatyzacje z konwersją na żywo"),
    text: t("Powitanie leada, przypomnienia, NPS, recall i kampania szczepień z testem A/B."),
  },
  {
    url: "/inbox",
    title: t("Skrzynka z triażem"),
    text: t("Odpowiedzi pacjentów posortowane według pilności i tematu."),
  },
  {
    url: "/segments",
    title: t("Segmenty, które liczą się same"),
    text: t("Recall kardiologiczny, ryzyko nieobecności, leady bez wizyty po 48 h, VIP."),
  },
  {
    url: "/reports",
    title: t("Raporty: przychód, koszt nieobecności, A/B"),
    text: t("Konwersja lead → wizyta i wyniki wariantów z istotnością statystyczną."),
  },
  {
    url: "/contacts",
    title: t("Karta pacjenta"),
    text: t("Historia wizyt z systemu rezerwacji, zgody, wiadomości i podsumowanie AI."),
  },
  {
    url: "/demo",
    title: t("Co system by wysłał"),
    text: t("Każdy e-mail i SMS z automatyzacji — zatrzymany na serwerze."),
  },
]);

const SEEN_KEY = "prm.demo.checklist.seen";
const HIDDEN_KEY = "prm.demo.checklist.hidden";

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // private window or blocked storage — the list just forgets
  }
}

export function DemoChecklist() {
  const [hidden, setHidden] = useState(true);
  const [seen, setSeen] = useState<string[]>([]);

  useEffect(() => {
    setHidden(read(HIDDEN_KEY) === "1");
    try {
      setSeen(JSON.parse(read(SEEN_KEY) ?? "[]") as string[]);
    } catch {
      setSeen([]);
    }
  }, []);

  if (hidden) return null;

  const mark = (url: string) => {
    const next = [...new Set([...seen, url])];
    setSeen(next);
    write(SEEN_KEY, JSON.stringify(next));
  };
  const dismiss = () => {
    setHidden(true);
    write(HIDDEN_KEY, "1");
  };

  return (
    <section
      aria-label={t("Co warto zobaczyć")}
      className="border-b bg-muted/30 px-4 py-3 md:px-6 lg:px-8"
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">
          {t("Co warto zobaczyć — {done} z {n}", {
            done: HIGHLIGHTS.filter((h) => seen.includes(h.url)).length,
            n: HIGHLIGHTS.length,
          })}
        </h2>
        <Button
          variant="ghost"
          size="sm"
          className="h-7 px-2 text-xs"
          onClick={dismiss}
          aria-label={t("Ukryj listę")}
        >
          <X className="mr-1 h-3.5 w-3.5" />
          {t("Ukryj")}
        </Button>
      </div>
      <ol className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
        {HIGHLIGHTS.map((h, i) => {
          const done = seen.includes(h.url);
          return (
            <li key={h.url}>
              <Link
                to={h.url}
                onClick={() => mark(h.url)}
                className="flex h-full gap-2 rounded-md border bg-background p-2.5 text-left transition-colors hover:border-primary/50"
              >
                <span
                  className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold ${
                    done ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"
                  }`}
                >
                  {done ? <Check className="h-3 w-3" /> : i + 1}
                </span>
                <span className="min-w-0">
                  <span className="block text-xs font-medium">{h.title}</span>
                  <span className="block text-[11px] leading-snug text-muted-foreground">
                    {h.text}
                  </span>
                </span>
              </Link>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
