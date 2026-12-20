/**
 * The seam for a voice machine that phones patients about a slot freed today.
 * The product ships none: without one every same-day candidate becomes a call
 * for the reception. An installation that has a voice service registers a
 * caller here, or drops a `callers/<name>.caller.ts` module (exporting `caller`)
 * next to this file.
 *
 * What the machine says is not written here on purpose — those texts need a
 * lawyer's approval. The engine passes the facts and two obligations the
 * caller must keep: say at the start that it is a machine (AI Act, art. 50)
 * and hand over to the reception whenever the patient asks.
 */

export type VoiceOutcome = "accepted" | "declined" | "no_answer" | "hung_up" | "transfer";

export interface VoiceCall {
  /** Report the result with `reportVoiceOutcome(offerId, outcome)`. */
  offerId: string;
  phone: string;
  firstName: string;
  doctor: string;
  /** The freed slot and the patient's own visit, epoch ms. */
  slotStartsAt: number;
  ownVisitAt: number;
  location: string;
  mustDiscloseAutomation: true;
  mustOfferReception: true;
}

export interface VoiceCaller {
  id: string;
  name: string;
  /** Ready to place calls now (configured, line free). */
  available(): Promise<boolean> | boolean;
  /** Starts one call. The result comes back later through `reportVoiceOutcome`. */
  call(call: VoiceCall): Promise<void>;
}

interface VoiceCallerModule {
  caller?: VoiceCaller;
}

/**
 * Callers found in `callers/` when the application is built. Vite resolves the
 * glob; outside Vite (unit tests, scripts) there are none and a caller is
 * registered from code.
 */
const CALLERS: VoiceCaller[] = (() => {
  try {
    return Object.values(
      import.meta.glob<VoiceCallerModule>("./callers/*.caller.ts", { eager: true }),
    )
      .map((m) => m?.caller)
      .filter((c): c is VoiceCaller => !!c);
  } catch {
    return [];
  }
})();

export function registerVoiceCaller(caller: VoiceCaller): void {
  unregisterVoiceCaller(caller.id);
  CALLERS.push(caller);
}

export function unregisterVoiceCaller(id: string): void {
  const i = CALLERS.findIndex((c) => c.id === id);
  if (i >= 0) CALLERS.splice(i, 1);
}

/** The caller to use now, or null — then the reception calls. */
export async function activeVoiceCaller(): Promise<VoiceCaller | null> {
  for (const caller of CALLERS) {
    try {
      if (await caller.available()) return caller;
    } catch {
      // A caller that cannot say whether it is ready is not ready.
    }
  }
  return null;
}
