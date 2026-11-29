// "My bar": what the person has at home. Stored on this device only (IndexedDB, see db.ts).
// Names are kept lower-case in the form TheCocktailDB / src/lib/match.ts use (a brand becomes its canonical
// name, "Tanqueray" -> "gin"), and the screen always shows the mapping.
import { canonical } from "./match";
import { store, type KV } from "./db";

export interface BarItem { name: string; addedAt: number }

/** Always-on-hand staples (copy `bar.staples`). When on, recipes don't count them as required. */
export const STAPLES: readonly string[] = ["ice", "water", "salt", "sugar"];

/** Common TheCocktailDB ingredient names offered as suggestions (names only, never recipes or measures). */
export const INGREDIENT_VOCABULARY: readonly string[] = [
  "gin", "vodka", "light rum", "dark rum", "rum", "tequila", "bourbon", "blended whiskey", "rye whiskey", "scotch", "scotch whisky", "whiskey", "whisky", "brandy", "cognac", "mezcal",
  "triple sec", "amaretto", "coffee liqueur", "campari", "aperol", "sweet vermouth", "dry vermouth", "baileys irish cream", "peach schnapps", "kahlua",
  "creme de cacao", "creme de menthe", "maraschino liqueur", "blue curacao", "elderflower liqueur", "prosecco", "champagne", "red wine", "white wine", "beer",
  "lime juice", "lemon juice", "orange juice", "pineapple juice", "cranberry juice", "grapefruit juice", "apple juice", "tomato juice",
  "sugar syrup", "grenadine", "honey", "agave syrup", "angostura bitters", "orange bitters",
  "soda water", "club soda", "tonic water", "ginger beer", "ginger ale", "coca-cola", "sprite", "lemonade", "milk", "cream", "coconut milk", "coffee",
  "lime", "lemon", "orange", "mint", "egg white", "egg yolk", "cherry", "maraschino cherry", "olive", "cinnamon", "nutmeg",
  "ice", "water", "salt", "sugar", "powdered sugar",
];

const GROUPS = [
  { id: "spirits", label: "Spirits", names: ["gin", "vodka", "light rum", "dark rum", "rum", "tequila", "bourbon", "blended whiskey", "rye whiskey", "scotch", "scotch whisky", "whiskey", "whisky", "brandy", "cognac", "mezcal"] },
  { id: "liqueurs", label: "Liqueurs and wine", names: ["triple sec", "amaretto", "coffee liqueur", "campari", "aperol", "sweet vermouth", "dry vermouth", "baileys irish cream", "peach schnapps", "kahlua", "creme de cacao", "creme de menthe", "maraschino liqueur", "blue curacao", "elderflower liqueur", "prosecco", "champagne", "red wine", "white wine"] },
  { id: "mixers", label: "Mixers", names: ["lime juice", "lemon juice", "orange juice", "pineapple juice", "cranberry juice", "grapefruit juice", "apple juice", "tomato juice", "sugar syrup", "grenadine", "soda water", "club soda", "tonic water", "ginger beer", "ginger ale", "coca-cola", "sprite", "lemonade", "milk", "cream", "coconut milk", "coffee", "honey", "agave syrup"] },
] as const;

export type GroupId = (typeof GROUPS)[number]["id"] | "other";
export interface BarGroup { id: GroupId; label: string; items: BarItem[] }

/** "gin" -> "Gin". Display only; the stored name stays lower-case. */
export function displayName(name: string): string {
  const t = name.trim();
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : t;
}

export const cleanInput = (text: string): string => text.trim().replace(/\s+/g, " ").slice(0, 60);

function distance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0] ?? 0;
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = row[j] ?? 0;
      row[j] = Math.min((row[j] ?? 0) + 1, (row[j - 1] ?? 0) + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return row[b.length] ?? 0;
}

/** Closest vocabulary name for a mistyped word (edit distance <= 2, or a shared start), else null. */
export function closestName(text: string, vocabulary: readonly string[] = INGREDIENT_VOCABULARY): string | null {
  const t = text.trim().toLowerCase();
  if (t.length < 3) return null;
  let best: { name: string; d: number } | null = null;
  for (const name of vocabulary) {
    const d = name.startsWith(t) || t.startsWith(name) ? 1 : distance(t, name);
    if (d <= 2 && (!best || d < best.d)) best = { name, d };
  }
  return best?.name ?? null;
}

export type Resolved =
  | { kind: "empty" }
  | { kind: "ok"; name: string; mappedFrom: string | null }
  | { kind: "unknown"; text: string; closest: string | null };

/** What typing `text` means: a known name, a brand mapped to its canonical name, or something we don't know yet. */
export function resolveInput(text: string, vocabulary: readonly string[] = INGREDIENT_VOCABULARY): Resolved {
  const clean = cleanInput(text);
  if (!clean) return { kind: "empty" };
  const lower = clean.toLowerCase();
  const canon = canonical(lower);
  if (canon !== lower) return { kind: "ok", name: canon, mappedFrom: clean };
  if (vocabulary.includes(lower)) return { kind: "ok", name: lower, mappedFrom: null };
  return { kind: "unknown", text: clean, closest: closestName(lower, vocabulary) };
}

/** Suggestions for the combobox: names starting with the text first, then names containing it. */
export function suggestions(text: string, limit = 8, vocabulary: readonly string[] = INGREDIENT_VOCABULARY): string[] {
  const t = text.trim().toLowerCase();
  if (!t) return [];
  const starts = vocabulary.filter((n) => n.startsWith(t));
  const words = vocabulary.filter((n) => !n.startsWith(t) && n.split(/[\s-]/).some((w) => w.startsWith(t)));
  return [...starts, ...words].slice(0, limit);
}

export function groupItems(items: readonly BarItem[]): BarGroup[] {
  const out: BarGroup[] = GROUPS.map((g) => ({ id: g.id, label: g.label, items: [] }));
  const other: BarGroup = { id: "other", label: "Other", items: [] };
  for (const it of items) {
    const idx = GROUPS.findIndex((g) => (g.names as readonly string[]).includes(it.name));
    (idx < 0 ? other : out[idx])?.items.push(it);
  }
  return [...out, other].filter((g) => g.items.length > 0);
}

/** Names to send to /api/drinks/candidates: not staples, spirits first, at most `max`. */
export function candidateNames(items: readonly BarItem[], max: number): string[] {
  const staples = new Set(STAPLES);
  const order = new Map<GroupId, number>([["spirits", 0], ["liqueurs", 1], ["mixers", 2], ["other", 3]]);
  const list = groupItems(items.filter((i) => !staples.has(i.name)))
    .sort((a, b) => (order.get(a.id) ?? 9) - (order.get(b.id) ?? 9))
    .flatMap((g) => g.items.map((i) => i.name));
  return list.slice(0, max);
}

export const GROUPING_THRESHOLD = 8;

// ---- backup (export / import) -------------------------------------------------------------------
export interface BarBackup { app: "pocket-bartender"; kind: "bar"; version: 1; items: string[] }

export function exportBar(items: readonly BarItem[]): BarBackup {
  return { app: "pocket-bartender", kind: "bar", version: 1, items: items.map((i) => i.name) };
}

export function parseBarBackup(text: string): string[] | null {
  try {
    const j = JSON.parse(text) as Partial<BarBackup>;
    if (j.app !== "pocket-bartender" || j.kind !== "bar" || !Array.isArray(j.items)) return null;
    const names = j.items.filter((n): n is string => typeof n === "string").map((n) => cleanInput(n).toLowerCase()).filter(Boolean);
    return [...new Set(names)].slice(0, 200);
  } catch { return null; }
}

// ---- state --------------------------------------------------------------------------------------
export class BarState {
  private list: BarItem[] = [];
  private loaded: Promise<void> | null = null;
  private listeners = new Set<() => void>();
  constructor(private readonly kv: () => KV = store) {}

  load(): Promise<void> {
    this.loaded ??= this.kv().getAll<BarItem>("bar").then((rows) => {
      this.list = rows.filter((r) => typeof r?.name === "string").sort((a, b) => a.addedAt - b.addedAt);
    }).catch(() => { this.list = []; });
    return this.loaded;
  }
  /** Force the next load() to read storage again (after clearing data or an import). */
  reset(): void { this.loaded = null; this.list = []; this.emit(); }

  items(): readonly BarItem[] { return this.list; }
  names(): string[] { return this.list.map((i) => i.name); }
  has(name: string): boolean { return this.list.some((i) => i.name === name); }

  /** Add one (already resolved) name. Returns false for a duplicate. */
  async add(name: string, now = Date.now()): Promise<boolean> {
    await this.load();
    const n = name.trim().toLowerCase();
    if (!n || this.has(n)) return false;
    const item: BarItem = { name: n, addedAt: now };
    this.list = [...this.list, item];
    await this.kv().put("bar", item).catch(() => undefined); // saved before the screen says so
    this.emit();
    return true;
  }
  async remove(name: string): Promise<void> {
    await this.load();
    this.list = this.list.filter((i) => i.name !== name);
    await this.kv().delete("bar", name).catch(() => undefined);
    this.emit();
  }
  async clear(): Promise<void> {
    await this.load();
    this.list = [];
    await this.kv().clear("bar").catch(() => undefined);
    this.emit();
  }
  subscribe(fn: () => void): () => void { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  private emit(): void { this.listeners.forEach((fn) => fn()); }
}

export const bar = new BarState();
