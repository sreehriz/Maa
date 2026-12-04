import { createClient, type SupabaseClient } from '@supabase/supabase-js';

let cachedClient: SupabaseClient | null = null;

function readSupabaseEnv(): { url: string; anonKey: string } | null {
  const url =
    typeof import.meta.env.VITE_SUPABASE_URL === 'string'
      ? import.meta.env.VITE_SUPABASE_URL.trim()
      : '';
  const anonKey =
    typeof import.meta.env.VITE_SUPABASE_ANON_KEY === 'string' &&
    import.meta.env.VITE_SUPABASE_ANON_KEY.trim()
      ? import.meta.env.VITE_SUPABASE_ANON_KEY.trim()
      : typeof import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY === 'string'
        ? import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY.trim()
        : '';

  if (!url || !anonKey) {
    return null;
  }
  return { url, anonKey };
}

export function isSupabaseConfigured(): boolean {
  return readSupabaseEnv() !== null;
}

export function getSupabaseClient(): SupabaseClient | null {
  const env = readSupabaseEnv();
  if (!env) {
    return null;
  }
  if (!cachedClient) {
    cachedClient = createClient(env.url, env.anonKey, {
      realtime: {
        params: {
          eventsPerSecond: 10,
        },
      },
    });
  }
  return cachedClient;
}
