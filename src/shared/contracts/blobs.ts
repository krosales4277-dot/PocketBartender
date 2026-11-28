// Netlify Blobs stores and key formats. No accounts, photos, tokens or favourites in Blobs (D8 #3).
export const BLOB_STORES = {
  /** TheCocktailDB responses. Eventual consistency. Keys: lookup:<id>, filter:i:<name>, picks:<day>. */
  cocktaildb: "cocktaildb",
  /** Console job state and progress events. Strong consistency. Key: <jobId>. */
  jobs: "jobs",
  /** Proposals and their audit trail (who, when, commit SHA). Strong consistency. Key: <proposalId>. */
  proposals: "proposals",
  /** Daily counters for Claude tokens and per-route budgets. Strong consistency. Key: <counter>:<day>. */
  budgets: "budgets",
} as const;

export type BlobStore = (typeof BLOB_STORES)[keyof typeof BLOB_STORES];

export const blobKeys = {
  lookup: (id: string) => `lookup:${id}`,
  filterByIngredient: (name: string) => `filter:i:${encodeURIComponent(name.trim().toLowerCase())}`,
  picks: (day: string) => `picks:${day}`,
  budget: (counter: "claude-tokens" | "vision-calls" | "console-calls", day: string) => `${counter}:${day}`,
} as const;
