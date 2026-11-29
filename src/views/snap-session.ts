// In-memory only: the ingredient list confirmed on Snap (from a photo or typed), used by /results during this visit.
// Never written to storage; a reload falls back to My bar (AC-SNAP-12).
export const snapSession: { items: string[] | null } = { items: null };
