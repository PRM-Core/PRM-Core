import { useNavigate, useRouter, Link } from "@tanstack/react-router";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { Loader2, LogIn } from "lucide-react";
import { toast } from "sonner";

import { AuthLayout } from "@/components/AuthLayout";
import { CountryPicker } from "@/components/demo/CountryPicker";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { submitDemoLead, type DemoEntryConfig } from "@/lib/api/demo.functions";
import { DEFAULT_COUNTRY } from "@/lib/demo/countries";
import { HONEYPOT_FIELD, demoLeadSchema, type DemoLeadInput } from "@/lib/demo/lead-form";
import { t } from "@/lib/i18n";

/**
 * The public demo's front door (`PRM_DEMO=1`): a prospective client leaves
 * their details and enters at once, without a password. The administrator's
 * sign-in stays one link away (`/login?admin`).
 */
export function DemoEntryForm({ config }: { config: DemoEntryConfig }) {
  const navigate = useNavigate();
  const router = useRouter();
  const form = useForm<DemoLeadInput>({
    resolver: zodResolver(demoLeadSchema()),
    defaultValues: {
      firstName: "",
      lastName: "",
      email: "",
      phoneCountry: DEFAULT_COUNTRY,
      phoneNumber: "",
      position: "",
      facility: "",
      country: DEFAULT_COUNTRY,
      consent: false as unknown as true,
      marketing: false,
      [HONEYPOT_FIELD]: "",
    },
  });

  const onSubmit = async (values: DemoLeadInput) => {
    // The honeypot is read from the DOM, not the form state: a bot fills the
    // input element, which react-hook-form would know nothing about.
    const trap = document.querySelector<HTMLInputElement>(`input[name="${HONEYPOT_FIELD}"]`);
    try {
      const result = await submitDemoLead({
        data: { ...values, [HONEYPOT_FIELD]: trap?.value ?? "" },
      });
      if (!result.ok) {
        for (const [field, message] of Object.entries(result.fields ?? {}))
          form.setError(field as keyof DemoLeadInput, { message });
        toast.error(result.error);
        return;
      }
      toast.success(t("Witaj w demo PRM Core"), {
        description: result.firstName
          ? t("{firstName}, dane są symulowane — klikaj śmiało.", { firstName: result.firstName })
          : undefined,
      });
      await router.invalidate();
      navigate({ to: "/" });
    } catch (err) {
      toast.error(t("Nie udało się wejść do demo"), {
        description: err instanceof Error ? err.message : t("Spróbuj ponownie."),
      });
    }
  };

  const submitting = form.formState.isSubmitting;

  return (
    <AuthLayout
      title={t("Zobacz PRM Core w działaniu")}
      subtitle={t(
        "Zostaw kontakt i wejdź od razu — bez hasła. Pacjenci są fikcyjni, a system pracuje na żywo: przychodzą leady, kończą się wizyty, automatyzacje wysyłają.",
      )}
    >
      {/* Who already has an account — the operator's team — signs in here;
          the form below is for everybody else. Up top, so nobody scrolls
          past a whole form looking for it. */}
      <div className="-mt-4 mb-5 flex items-center justify-between gap-3 rounded-md border border-border bg-muted/40 px-3 py-2 text-sm">
        <span className="text-muted-foreground">{t("Masz już konto?")}</span>
        <Link
          to="/login"
          search={{ admin: true }}
          className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
        >
          <LogIn className="h-4 w-4" />
          {t("Zaloguj się")}
        </Link>
      </div>
      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-3.5" noValidate>
          <div className="grid grid-cols-2 gap-3">
            <FormField
              control={form.control}
              name="firstName"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t("Imię")}</FormLabel>
                  <FormControl>
                    <Input autoComplete="given-name" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="lastName"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t("Nazwisko")}</FormLabel>
                  <FormControl>
                    <Input autoComplete="family-name" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>

          <FormField
            control={form.control}
            name="email"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t("Służbowy e-mail")}</FormLabel>
                <FormControl>
                  <Input type="email" autoComplete="email" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="phoneNumber"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t("Telefon")}</FormLabel>
                <div className="flex gap-2">
                  <CountryPicker
                    variant="dial"
                    value={form.watch("phoneCountry")}
                    invalid={!!form.formState.errors.phoneCountry}
                    onChange={(code) =>
                      form.setValue("phoneCountry", code, { shouldValidate: true })
                    }
                  />
                  <FormControl>
                    <Input type="tel" inputMode="tel" autoComplete="tel-national" {...field} />
                  </FormControl>
                </div>
                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="position"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t("Stanowisko")}</FormLabel>
                <FormControl>
                  <Input autoComplete="organization-title" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="facility"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t("Placówka")}</FormLabel>
                <FormControl>
                  <Input autoComplete="organization" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="country"
            render={({ field }) => (
              <FormItem className="flex flex-col">
                <FormLabel>{t("Kraj")}</FormLabel>
                <CountryPicker
                  variant="country"
                  value={field.value}
                  invalid={!!form.formState.errors.country}
                  onChange={(code) => form.setValue("country", code, { shouldValidate: true })}
                />
                <FormMessage />
              </FormItem>
            )}
          />

          {/* The honeypot: invisible and unreachable for people, tempting for bots. */}
          <div aria-hidden="true" className="absolute -left-[10000px] h-px w-px overflow-hidden">
            <label>
              Website
              <input name={HONEYPOT_FIELD} type="text" tabIndex={-1} autoComplete="off" />
            </label>
          </div>

          <FormField
            control={form.control}
            name="consent"
            render={({ field }) => (
              <FormItem>
                <div className="flex items-start gap-2.5 pt-1">
                  <FormControl>
                    <Checkbox
                      checked={field.value === true}
                      onCheckedChange={(v) => field.onChange(v === true)}
                      className="mt-0.5"
                    />
                  </FormControl>
                  <FormLabel className="text-xs font-normal leading-relaxed text-muted-foreground">
                    {config.consent}{" "}
                    {config.privacyUrl && (
                      <a
                        href={config.privacyUrl}
                        target="_blank"
                        rel="noreferrer noopener"
                        className="text-foreground underline underline-offset-2"
                      >
                        {t("Polityka prywatności")}
                      </a>
                    )}
                    <span className="text-destructive"> *</span>
                  </FormLabel>
                </div>
                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="marketing"
            render={({ field }) => (
              <FormItem>
                <div className="flex items-start gap-2.5">
                  <FormControl>
                    <Checkbox
                      checked={field.value === true}
                      onCheckedChange={(v) => field.onChange(v === true)}
                      className="mt-0.5"
                    />
                  </FormControl>
                  <FormLabel className="text-xs font-normal leading-relaxed text-muted-foreground">
                    {config.marketing}
                  </FormLabel>
                </div>
              </FormItem>
            )}
          />

          <Button type="submit" className="w-full" disabled={submitting}>
            {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {t("Wejdź do demo")}
          </Button>

          <p className="text-[11px] leading-relaxed text-muted-foreground">
            {t(
              "Demo jest wspólne dla wszystkich odwiedzających i co noc o {hour}:00 wraca do stanu początkowego. Nie wpisuj w nim prawdziwych danych pacjentów. Nic, co system „wyśle”, nie wychodzi z serwera.",
              { hour: config.resetHour },
            )}
          </p>
        </form>
      </Form>
    </AuthLayout>
  );
}
