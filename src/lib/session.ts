// Sign-in state for the screens. The auth client loads lazily (src/lib/supabase.ts), so the shell works with no Supabase config.
import type { AuthReason } from "../auth";

export async function isSignedIn(): Promise<boolean> {
  try {
    const { getSession } = await import("./supabase");
    return (await getSession()) !== null;
  } catch { return false; }
}

export async function isAuthAvailable(): Promise<boolean> {
  try { return (await import("./supabase")).isAuthConfigured(); } catch { return false; }
}

export type { AuthReason };
