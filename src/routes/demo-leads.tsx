import { createFileRoute, redirect } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Download, Loader2, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { exportDemoLeadsCsv, listDemoLeads, type DemoLeadView } from "@/lib/api/demo.functions";
import { formatActivityDate } from "@/lib/activity-date";
import { countryName } from "@/lib/demo/countries";
import { t } from "@/lib/i18n";

export const Route = createFileRoute("/demo-leads")({
  head: () => ({ meta: [{ title: t("Leady z demo — PRM Core") }] }),
  // The administrator's screen; the server refuses everyone else anyway.
  beforeLoad: ({ context }) => {
    if (context.user?.role !== "admin") throw redirect({ to: "/" });
  },
  component: DemoLeadsPage,
});

function DemoLeadsPage() {
  const [data, setData] = useState<{ demo: boolean; leads: DemoLeadView[] } | null>(null);
  const [error, setError] = useState("");
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    listDemoLeads()
      .then(setData)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  }, []);

  const download = async () => {
    setExporting(true);
    try {
      const { filename, csv } = await exportDemoLeadsCsv();
      const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      toast.error(t("Eksport nie powiódł się"), {
        description: e instanceof Error ? e.message : String(e),
      });
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{t("Leady z demo")}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {t(
              "Osoby, które weszły do publicznego demo przez formularz. Ta lista nie znika przy nocnym resecie i nie widzi jej żaden odwiedzający.",
            )}
          </p>
        </div>
        <Button onClick={download} disabled={exporting || !data?.leads.length} variant="outline">
          {exporting ? (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          ) : (
            <Download className="mr-2 h-4 w-4" />
          )}
          {t("Eksport CSV")}
        </Button>
      </div>

      {error && <p className="text-sm text-destructive">{error}</p>}
      {!data && !error && <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />}
      {data && !data.demo && (
        <Card className="p-6 text-sm text-muted-foreground">
          {t("Ta instalacja nie działa w trybie demo (PRM_DEMO), więc nie zbiera leadów.")}
        </Card>
      )}
      {data?.demo && data.leads.length === 0 && (
        <Card className="flex items-center gap-3 p-6 text-sm text-muted-foreground">
          <UserPlus className="h-5 w-5" />
          {t("Nikt jeszcze nie wszedł do demo przez formularz.")}
        </Card>
      )}
      {data?.demo && data.leads.length > 0 && (
        <Card className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("Osoba")}</TableHead>
                <TableHead>{t("Kontakt")}</TableHead>
                <TableHead>{t("Placówka")}</TableHead>
                <TableHead>{t("Kraj")}</TableHead>
                <TableHead>{t("Marketing")}</TableHead>
                <TableHead className="text-right">{t("Wizyty")}</TableHead>
                <TableHead>{t("Ostatnio")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.leads.map((l) => (
                <TableRow key={l.id}>
                  <TableCell>
                    <div className="font-medium">
                      {l.firstName} {l.lastName}
                    </div>
                    <div className="text-xs text-muted-foreground">{l.position}</div>
                  </TableCell>
                  <TableCell>
                    <div>{l.email}</div>
                    <div className="text-xs text-muted-foreground">{l.phone}</div>
                  </TableCell>
                  <TableCell>{l.facility}</TableCell>
                  <TableCell>{countryName(l.country)}</TableCell>
                  <TableCell>
                    {l.marketingConsent ? (
                      <Badge variant="secondary">{t("zgoda")}</Badge>
                    ) : (
                      <span className="text-xs text-muted-foreground">—</span>
                    )}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{l.visits}</TableCell>
                  <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                    {formatActivityDate(l.lastSeenAt)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
    </div>
  );
}
