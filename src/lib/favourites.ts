// Favourites: saved on this device with a timestamp (D8 #3). No server counts, nothing shared.
import type { Recipe } from "../shared/contracts/drinks";
import { alcoholLabel } from "./match";
import { store, type KV } from "./db";

/** `recipe` is a snapshot so the list works offline and can show a score; it is null for ids restored from a backup until looked up. */
export interface Favourite { id: string; savedAt: number; recipe: Recipe | null }
export type FavFilter = "all" | "alcoholic" | "non-alcoholic";

export const DAY_MS = 86_400_000;

/** Newest first. */
export const newestFirst = (list: readonly Favourite[]): Favourite[] => [...list].sort((a, b) => b.savedAt - a.savedAt);

/** Favourites saved in the last `days` days (7 = "This week", 30 = "This month"). */
export function inWindow(list: readonly Favourite[], days: number, now = Date.now()): Favourite[] {
  const from = now - days * DAY_MS;
  return newestFirst(list.filter((f) => f.savedAt >= from && f.savedAt <= now + DAY_MS));
}

/**
 * "Alcoholic" keeps everything that is not strictly non-alcoholic: "Alcohol optional" and unknown labels stay with the
 * alcoholic drinks, so a recipe that may contain a spirit is never hidden from that list. "Non-alcoholic" is strict.
 * Saved ids with no recipe yet (restored from a backup) only show under "All".
 */
export function byFilter(list: readonly Favourite[], filter: FavFilter): Favourite[] {
  if (filter === "all") return [...list];
  return list.filter((f) => {
    if (f.recipe === null) return false;
    const strict = alcoholLabel(f.recipe.alcoholic).kind === "non-alcoholic";
    return filter === "non-alcoholic" ? strict : !strict;
  });
}

export interface FavouritesBackup { app: "pocket-bartender"; kind: "favourites"; version: 1; favourites: { id: string; savedAt: string }[] }

/** Only ids and timestamps leave the device (AC-FAV-4). */
export function exportFavourites(list: readonly Favourite[]): FavouritesBackup {
  return { app: "pocket-bartender", kind: "favourites", version: 1, favourites: newestFirst(list).map((f) => ({ id: f.id, savedAt: new Date(f.savedAt).toISOString() })) };
}

/** Returns null for anything that isn't one of our backups, so a bad file changes nothing. */
export function parseFavouritesBackup(text: string): { id: string; savedAt: number }[] | null {
  try {
    const j = JSON.parse(text) as Partial<FavouritesBackup>;
    if (j.app !== "pocket-bartender" || j.kind !== "favourites" || !Array.isArray(j.favourites)) return null;
    const out: { id: string; savedAt: number }[] = [];
    for (const f of j.favourites as unknown[]) {
      const r = f as { id?: unknown; savedAt?: unknown };
      const t = typeof r.savedAt === "string" ? Date.parse(r.savedAt) : NaN;
      if (typeof r.id !== "string" || !/^\d{1,10}$/.test(r.id) || Number.isNaN(t)) return null;
      out.push({ id: r.id, savedAt: t });
    }
    return out.slice(0, 500);
  } catch { return null; }
}

export class FavouritesState {
  private map = new Map<string, Favourite>();
  private loaded: Promise<void> | null = null;
  private listeners = new Set<() => void>();
  constructor(private readonly kv: () => KV = store) {}

  load(): Promise<void> {
    this.loaded ??= this.kv().getAll<Favourite>("favourites").then((rows) => {
      this.map = new Map(rows.filter((r) => typeof r?.id === "string").map((r) => [r.id, r]));
    }).catch(() => { this.map = new Map(); });
    return this.loaded;
  }
  reset(): void { this.loaded = null; this.map = new Map(); this.emit(); }

  list(): Favourite[] { return newestFirst([...this.map.values()]); }
  has(id: string): boolean { return this.map.has(id); }

  async add(recipe: Recipe, now = Date.now()): Promise<void> {
    await this.load();
    if (this.map.has(recipe.id)) return;
    await this.put({ id: recipe.id, savedAt: now, recipe });
  }
  /** Used by Undo and import: keep the original timestamp. */
  async put(fav: Favourite): Promise<void> {
    await this.load();
    this.map.set(fav.id, fav);
    await this.kv().put("favourites", fav).catch(() => undefined); // saved before the screen says so
    this.emit();
  }
  async remove(id: string): Promise<Favourite | undefined> {
    await this.load();
    const prev = this.map.get(id);
    this.map.delete(id);
    await this.kv().delete("favourites", id).catch(() => undefined);
    this.emit();
    return prev;
  }
  async toggle(recipe: Recipe): Promise<boolean> {
    await this.load();
    if (this.has(recipe.id)) { await this.remove(recipe.id); return false; }
    await this.add(recipe);
    return true;
  }
  subscribe(fn: () => void): () => void { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  private emit(): void { this.listeners.forEach((fn) => fn()); }
}

export const favourites = new FavouritesState();
