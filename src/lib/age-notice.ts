// First-launch age notice (responsible-drinking-content). Wording is still open with the lead (decisions.md, "Still open").
export const AGE_NOTICE_TEXT = "For adults of legal drinking age where you live. Mocktails are for everyone.";
export const AGE_NOTICE_KEY = "pb.ageNotice.v1";

export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function shouldShowAgeNotice(store: KeyValueStore | null): boolean {
  try {
    return store?.getItem(AGE_NOTICE_KEY) !== "seen";
  } catch {
    return true; // storage blocked: keep showing it, never hide it by accident
  }
}

export function markAgeNoticeSeen(store: KeyValueStore | null): void {
  try {
    store?.setItem(AGE_NOTICE_KEY, "seen");
  } catch {
    /* storage blocked (private mode): the notice simply shows again next time */
  }
}
