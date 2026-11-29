// In-memory Netlify Blobs store with the conditional-write semantics the console relies on:
// strong reads, etags that change on every write, onlyIfNew and onlyIfMatch. Can be told to fail.
export class FakeBlobStore {
  data = new Map<string, { value: unknown; etag: string }>();
  private n = 0;
  /** Throw on every read / write while set (Blobs outage). */
  failReads = false;
  failWrites = false;
  /** Called before each conditional write lands (to inject a concurrent write). */
  beforeWrite: ((key: string) => void | Promise<void>) | null = null;
  writes: string[] = [];
  /** Keys read through getWithMetadata / get, and "list:<prefix>" for list calls, in order. */
  reads: string[] = [];

  private nextEtag(): string {
    this.n += 1;
    return `"etag-${this.n}"`;
  }

  /** Put a value directly (fixtures, tampering), bypassing conditions. */
  put(key: string, value: unknown): string {
    const etag = this.nextEtag();
    this.data.set(key, { value: structuredClone(value), etag });
    return etag;
  }

  peek<T = unknown>(key: string): T | undefined {
    const e = this.data.get(key);
    return e ? (structuredClone(e.value) as T) : undefined;
  }

  async getWithMetadata(key: string): Promise<{ data: unknown; etag?: string } | null> {
    this.reads.push(key);
    if (this.failReads) throw new Error("blobs read failed");
    const e = this.data.get(key);
    return e ? { data: structuredClone(e.value), etag: e.etag } : null;
  }

  async get(key: string): Promise<unknown> {
    return (await this.getWithMetadata(key))?.data ?? null;
  }

  async setJSON(key: string, value: unknown, opts: { onlyIfNew?: true; onlyIfMatch?: string } = {}): Promise<{ modified: boolean; etag?: string }> {
    if (this.failWrites) throw new Error("blobs write failed");
    if (this.beforeWrite) await this.beforeWrite(key);
    const cur = this.data.get(key);
    if (opts.onlyIfNew && cur) return { modified: false };
    if (opts.onlyIfMatch !== undefined && (!cur || cur.etag !== opts.onlyIfMatch)) return { modified: false };
    const etag = this.nextEtag();
    this.data.set(key, { value: structuredClone(value), etag });
    this.writes.push(key);
    return { modified: true, etag };
  }

  async list(opts: { prefix?: string } = {}): Promise<{ blobs: { key: string; etag: string }[] }> {
    this.reads.push(`list:${opts.prefix ?? ""}`);
    if (this.failReads) throw new Error("blobs list failed");
    return { blobs: [...this.data].filter(([k]) => !opts.prefix || k.startsWith(opts.prefix)).map(([key, e]) => ({ key, etag: e.etag })) };
  }
}
