// Small preferences kept on the device (meta store): staples on hand, "Mocktails only" by default.
import { store, type KV } from "./db";

export interface Prefs { staples: boolean; mocktailsDefault: boolean }
export const DEFAULT_PREFS: Prefs = { staples: true, mocktailsDefault: false };

export async function loadPrefs(kv: KV = store()): Promise<Prefs> {
  try {
    const saved = await kv.get<Partial<Prefs>>("meta", "prefs");
    return { staples: saved?.staples ?? DEFAULT_PREFS.staples, mocktailsDefault: saved?.mocktailsDefault ?? DEFAULT_PREFS.mocktailsDefault };
  } catch { return { ...DEFAULT_PREFS }; }
}

export async function savePrefs(next: Prefs, kv: KV = store()): Promise<void> {
  await kv.put("meta", next, "prefs").catch(() => undefined);
}
