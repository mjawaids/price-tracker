// The API address and public (anon) key for the edge functions: the same two values every
// visitor's browser gets in the app. Empty here; the deploy fills them in
// (scripts/write-edge-config.mjs, run by .github/workflows/ci-cd.yml). Never a secret key.
export const SUPABASE_URL: string = '';
export const SUPABASE_ANON_KEY: string = '';
