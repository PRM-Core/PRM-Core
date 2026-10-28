import { defaultLocale } from "../i18n";

/**
 * The language of the demo's data — the clinic, its templates, automations,
 * segments, services and the patients' messages.
 *
 * **The installation's language (`PRM_LOCALE`), not the visitor's.** The data
 * is written once per reset and every visitor reads the same rows; the seed,
 * the simulator and the history also find templates and services by name, so
 * all three must pick the same text — which a per-request language would
 * break. A visitor who switches the interface to the other language sees the
 * interface translated and the clinic's data as the clinic wrote it, the same
 * as in a real installation.
 *
 * Read when a module is loaded: `PRM_LOCALE` does not change while the
 * process runs.
 */
export function demoText(pl: string, en: string): string {
  return defaultLocale() === "pl" ? pl : en;
}
