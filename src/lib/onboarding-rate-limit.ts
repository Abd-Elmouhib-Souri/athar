// Server-only: lightweight sliding-window rate limiter for POST /rejoindre.
import "server-only";

import type { NextRequest } from "next/server";

const WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const MAX_ATTEMPTS = 15;
const MAX_TRACKED_KEYS = 1000;

const attemptsByKey = new Map<string, number[]>();

/** Extracts a normalised client IP bucket from reverse-proxy headers. */
export function extractClientIp(request: NextRequest): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first.slice(0, 64);
  }
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp.slice(0, 64);
  return "local";
}

function pruneStale(now: number): void {
  const cutoff = now - WINDOW_MS;
  for (const [key, timestamps] of attemptsByKey) {
    const fresh = timestamps.filter((t) => t > cutoff);
    if (fresh.length === 0) {
      attemptsByKey.delete(key);
    } else {
      attemptsByKey.set(key, fresh);
    }
  }
}

/**
 * Records a POST attempt for `key` and returns whether it is allowed.
 * Caps tracked keys so memory stays strictly bounded.
 */
export function checkOnboardingRateLimit(
  key: string,
): { allowed: true } | { allowed: false; retryAfterSec: number } {
  const now = Date.now();
  const cutoff = now - WINDOW_MS;

  if (attemptsByKey.size >= MAX_TRACKED_KEYS) {
    pruneStale(now);
    // If still full, evict oldest inserted entry.
    if (attemptsByKey.size >= MAX_TRACKED_KEYS) {
      const oldestKey = attemptsByKey.keys().next().value;
      if (oldestKey !== undefined) attemptsByKey.delete(oldestKey);
    }
  }

  const prev = (attemptsByKey.get(key) ?? []).filter((t) => t > cutoff);
  if (prev.length >= MAX_ATTEMPTS) {
    const oldest = prev[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + WINDOW_MS - now) / 1000));
    attemptsByKey.set(key, prev);
    return { allowed: false, retryAfterSec };
  }

  prev.push(now);
  attemptsByKey.set(key, prev);
  return { allowed: true };
}
