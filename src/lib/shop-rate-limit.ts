// Server-only: lightweight sliding-window IP rate limiter for COD shop orders.
import "server-only";

import type { NextRequest } from "next/server";

import { extractClientIp } from "./onboarding-rate-limit";

const WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const MAX_ATTEMPTS = 15;
const MAX_TRACKED_KEYS = 1000;

const attemptsByIp = new Map<string, number[]>();

function pruneStale(now: number): void {
  const cutoff = now - WINDOW_MS;
  for (const [key, timestamps] of attemptsByIp) {
    const fresh = timestamps.filter((t) => t > cutoff);
    if (fresh.length === 0) attemptsByIp.delete(key);
    else attemptsByIp.set(key, fresh);
  }
}

/** Records a COD order POST attempt for the caller IP and checks the window cap. */
export function checkShopOrderRateLimit(
  request: NextRequest,
): { allowed: true } | { allowed: false; retryAfterSec: number } {
  const key = extractClientIp(request);
  const now = Date.now();
  const cutoff = now - WINDOW_MS;

  if (attemptsByIp.size >= MAX_TRACKED_KEYS) {
    pruneStale(now);
    if (attemptsByIp.size >= MAX_TRACKED_KEYS) {
      const oldestKey = attemptsByIp.keys().next().value;
      if (oldestKey !== undefined) attemptsByIp.delete(oldestKey);
    }
  }

  const prev = (attemptsByIp.get(key) ?? []).filter((t) => t > cutoff);
  if (prev.length >= MAX_ATTEMPTS) {
    const oldest = prev[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + WINDOW_MS - now) / 1000));
    attemptsByIp.set(key, prev);
    return { allowed: false, retryAfterSec };
  }

  prev.push(now);
  attemptsByIp.set(key, prev);
  return { allowed: true };
}
