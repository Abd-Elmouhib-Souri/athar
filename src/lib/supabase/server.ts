// Fails the build if this module is ever imported from a Client Component,
// so the service-role key can never end up in the browser bundle.
import "server-only";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

// Cached per server instance: one client is enough for the whole process.
let adminClient: SupabaseClient | null = null;

/**
 * Supabase client authenticated with the service-role key.
 * It bypasses Row Level Security: use it only in Route Handlers,
 * Server Actions and Server Components, after validating the request.
 */
export function getSupabaseAdmin(): SupabaseClient {
  if (adminClient) return adminClient;

  // The URL is public; the service-role key is a server-only secret.
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  // Fail loudly at first use instead of sending unauthenticated requests.
  if (!url || !serviceRoleKey) {
    throw new Error(
      "Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in the server environment.",
    );
  }

  adminClient = createClient(url, serviceRoleKey, {
    auth: {
      // No user session on the server: never store or refresh tokens.
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });

  return adminClient;
}
