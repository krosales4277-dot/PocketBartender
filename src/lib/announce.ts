// One polite live region for the whole app (counts, "Added Gin", "Removed Gin"). Announce in short sentences, not on every keystroke.
let region: HTMLElement | null = null;
export function setAnnouncer(el: HTMLElement): void { region = el; }

export function announce(text: string): void {
  if (!region) return;
  const r = region;
  r.textContent = "";
  // A tick later so the same sentence twice still reads out.
  window.setTimeout(() => { r.textContent = text; }, 30);
}
