import { useMemo, useState } from "react";
import { Check, ChevronsUpDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { countryMatches, countryOptions, type CountryOption } from "@/lib/demo/countries";
import { cn } from "@/lib/utils";
import { t } from "@/lib/i18n";

/**
 * A searchable list of countries: by name in the interface language, by ISO
 * code, or by dial code ("+44"). `variant="dial"` shows the dial code on the
 * button, for the phone field; `variant="country"` shows the name.
 */
export function CountryPicker({
  value,
  onChange,
  variant,
  id,
  invalid,
}: {
  value: string;
  onChange: (code: string) => void;
  variant: "dial" | "country";
  id?: string;
  invalid?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const options = useMemo(() => countryOptions(), []);
  const byCode = useMemo(() => new Map(options.map((o) => [o.code, o])), [options]);
  const selected = byCode.get(value);

  const label = (o: CountryOption | undefined) =>
    !o ? t("Wybierz…") : variant === "dial" ? `+${o.dial}` : o.name;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          id={id}
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          aria-invalid={invalid || undefined}
          aria-label={
            variant === "dial"
              ? t("Kierunkowy: {dial}", { dial: selected ? `+${selected.dial}` : "—" })
              : undefined
          }
          className={cn(
            "justify-between font-normal",
            variant === "dial" ? "w-[96px] shrink-0 px-3" : "w-full",
            invalid && "border-destructive",
          )}
        >
          <span className="truncate">{label(selected)}</span>
          <ChevronsUpDown className="ml-1 h-3.5 w-3.5 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[300px] p-0" align="start">
        <Command
          filter={(code, search) => {
            const o = byCode.get(code);
            return o && countryMatches(o, search) ? 1 : 0;
          }}
        >
          <CommandInput
            placeholder={variant === "dial" ? t("Kraj albo +kierunkowy…") : t("Szukaj kraju…")}
          />
          <CommandList>
            <CommandEmpty>{t("Nie ma takiego kraju na liście.")}</CommandEmpty>
            <CommandGroup>
              {options.map((o) => (
                <CommandItem
                  key={o.code}
                  value={o.code}
                  onSelect={() => {
                    onChange(o.code);
                    setOpen(false);
                  }}
                >
                  <Check
                    className={cn("mr-2 h-4 w-4", o.code === value ? "opacity-100" : "opacity-0")}
                  />
                  <span className="flex-1 truncate">{o.name}</span>
                  <span className="ml-2 text-xs text-muted-foreground">+{o.dial}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
