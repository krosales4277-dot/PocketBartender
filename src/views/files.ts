// Export (download a JSON file made in memory) and import (read a file the person picks). Nothing is uploaded.
export function downloadJson(filename: string, data: unknown): void {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Opens the file picker; resolves with the text, or null when cancelled. */
export function pickTextFile(): Promise<string | null> {
  return new Promise((ok) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "application/json,.json";
    input.addEventListener("change", () => {
      const f = input.files?.[0];
      if (!f) return ok(null);
      void f.text().then(ok, () => ok(null));
    });
    input.addEventListener("cancel", () => ok(null));
    input.click();
  });
}
