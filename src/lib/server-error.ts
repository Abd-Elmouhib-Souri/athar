import "server-only";

import { randomBytes } from "node:crypto";

/**
 * Logs an unexpected server/DB failure WITHOUT its sensitive parts and
 * returns a short reference shown to the user ("Réf. 7K2Q9X").
 *
 * Only the scope, the error class, the Postgres/PostgREST code and the
 * message are logged. Supabase errors also carry "details" and "hint",
 * which can contain row values (a phone number in a unique-key conflict),
 * so those are never logged. Callers never pass tokens or phones here.
 */
export function logServerError(scope: string, err: unknown): string {
  // 6 chars, no ambiguous 0/O/1/I: easy to read out over the phone.
  const alphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
  const ref = Array.from(randomBytes(6), (b) => alphabet[b % alphabet.length]).join("");

  const e = err as { name?: unknown; code?: unknown; message?: unknown } | null;
  console.error(
    JSON.stringify({
      level: "error",
      scope,
      ref,
      name: typeof e?.name === "string" ? e.name : typeof err,
      code: typeof e?.code === "string" ? e.code : undefined,
      // Messages are capped and never include details/hint.
      message: typeof e?.message === "string" ? e.message.slice(0, 200) : undefined,
    }),
  );
  return ref;
}
