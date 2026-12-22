// Fills netlify/supabase-public.ts from VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY just
// before a deploy (edge functions are bundled by `netlify deploy`, not by Vite). Refuses a
// key that isn't the public one.
import { readFileSync, writeFileSync } from 'node:fs';

const FILE = new URL('../netlify/supabase-public.ts', import.meta.url);
const url = process.env.VITE_SUPABASE_URL ?? '';
const key = process.env.VITE_SUPABASE_ANON_KEY ?? '';

const fail = (why) => {
  console.error(`write-edge-config: ${why}`);
  process.exit(1);
};
if (!/^https:\/\/[a-z0-9.-]+\/?$/i.test(url)) fail('VITE_SUPABASE_URL is missing or not an https address');
if (key.startsWith('eyJ')) {
  let role;
  try {
    role = JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString()).role;
  } catch {
    fail('VITE_SUPABASE_ANON_KEY is not readable');
  }
  if (role !== 'anon') fail('VITE_SUPABASE_ANON_KEY is not the anon key');
} else if (!key.startsWith('sb_publishable_')) {
  fail('VITE_SUPABASE_ANON_KEY is missing or not a public key');
}

const before = readFileSync(FILE, 'utf8');
const after = before
  .replace(/^export const SUPABASE_URL: string = .*$/m, () => `export const SUPABASE_URL: string = ${JSON.stringify(url.replace(/\/$/, ''))};`)
  .replace(/^export const SUPABASE_ANON_KEY: string = .*$/m, () => `export const SUPABASE_ANON_KEY: string = ${JSON.stringify(key)};`);
if (after === before) fail('nothing was filled in');
writeFileSync(FILE, after);
console.log('Edge functions have the public API address.');
