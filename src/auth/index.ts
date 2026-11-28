// Public entry for sign-in UI (D7). Screens import from here; the client lives in src/lib/supabase.ts.
export { mountAuth, type AuthMode, type AuthSheet, type MountAuthOptions } from "./sheet";
export { mountAuthPage, type MountAuthPageOptions } from "./pages";
export { AUTH_PATHS, authPageFor } from "./links";
export { COPY as AUTH_COPY, type Reason as AuthReason } from "./messages";
