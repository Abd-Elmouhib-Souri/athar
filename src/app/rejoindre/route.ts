import { randomInt } from "node:crypto";

import type { NextRequest } from "next/server";

import { createSession, SESSION_COOKIE, SESSION_TTL_S } from "@/lib/dashboard-session";
import { sendTelegramOnboardingAlert } from "@/lib/notify";
import {
  createOnboardingCsrfToken,
  ONBOARDING_CSRF_COOKIE,
  ONBOARDING_CSRF_TTL_S,
  onboardingCsrfCookieOptions,
  verifyOnboardingCsrfToken,
} from "@/lib/onboarding-csrf";
import { checkOnboardingRateLimit, extractClientIp } from "@/lib/onboarding-rate-limit";
import { isValidOwnerSecret, OWNER_SECRET_ERROR } from "@/lib/owner-secret";
import { normalizeWhatsAppPhone } from "@/lib/phone";
import { isSameOrigin, redirectSeeOther } from "@/lib/same-origin";
import { logServerError } from "@/lib/server-error";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { cookieOptions } from "../dashboard/[cafeId]/data";
import { html } from "../s/[token]/shared";
import {
  onboardingErrorView,
  onboardingFormView,
  onboardingInvalidInviteView,
  onboardingMessageView,
  type OnboardingFormValues,
} from "./views";

const INVITE_CODE_RE = /^[A-Za-z0-9_-]{16,128}$/;

type VerifyInviteResult = { valid?: boolean };
type RegisterCafeResult =
  | { status: "ok"; cafe_id: string; slug: string }
  | { status: "invalid_invite" }
  | { status: "invalid"; field?: string };

function onboardingServerError(scope: string, err: unknown) {
  const res = html(onboardingErrorView(logServerError(scope, err)), 500);
  res.headers.set("Retry-After", "30");
  return res;
}

/**
 * GET /rejoindre?invite=<code>
 * Validates the field invite code server-side, issues a bound HMAC CSRF token
 * + double-submit cookie, and renders the zero-JS mobile onboarding form.
 */
export async function GET(request: NextRequest) {
  const invite = request.nextUrl.searchParams.get("invite")?.trim() ?? "";
  if (!INVITE_CODE_RE.test(invite)) {
    return html(onboardingInvalidInviteView(), 403);
  }

  try {
    const { data, error } = await getSupabaseAdmin().rpc("verify_onboarding_invite", {
      p_code: invite,
    });
    if (error) throw error;

    const result = (data ?? {}) as VerifyInviteResult;
    if (!result.valid) {
      return html(onboardingInvalidInviteView(), 403);
    }

    const csrfToken = createOnboardingCsrfToken(invite);
    const res = html(onboardingFormView({ inviteCode: invite, csrfToken }), 200);
    res.cookies.set(
      ONBOARDING_CSRF_COOKIE,
      csrfToken,
      onboardingCsrfCookieOptions(ONBOARDING_CSRF_TTL_S),
    );
    return res;
  } catch (err) {
    return onboardingServerError("rejoindre.get", err);
  }
}

function renderValidationError(invite: string, values: OnboardingFormValues, error: string) {
  const freshCsrf = createOnboardingCsrfToken(invite);
  const res = html(
    onboardingFormView({ inviteCode: invite, csrfToken: freshCsrf, values, error }),
    400,
  );
  res.cookies.set(
    ONBOARDING_CSRF_COOKIE,
    freshCsrf,
    onboardingCsrfCookieOptions(ONBOARDING_CSRF_TTL_S),
  );
  return res;
}

/**
 * POST /rejoindre
 * Enforces same-origin + HMAC CSRF double-submit + honeypot + rate-limit,
 * creates a pending café with an auto-generated 6-digit daily PIN, sets the
 * owner HMAC session cookie immediately, sends a best-effort Telegram alert,
 * and redirects 303 to /dashboard/[cafeId]?welcome=1#orders.
 */
export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) {
    return html(onboardingMessageView("Refusé", "Origine invalide."), 403);
  }

  try {
    const form = await request.formData();
    const text = (key: string) => {
      const v = form.get(key);
      return typeof v === "string" ? v.trim() : "";
    };

    // Silent honeypot check: bots filling the hidden "website" field are rejected.
    if (text("website").length > 0) {
      return html(
        onboardingMessageView("Requête refusée", "Votre demande n'a pas pu être validée."),
        403,
      );
    }

    // Basic server-side sliding-window rate limit per IP.
    const rate = checkOnboardingRateLimit(extractClientIp(request));
    if (!rate.allowed) {
      const res = html(
        onboardingMessageView(
          "Trop de tentatives",
          "Veuillez patienter quelques minutes avant de réessayer.",
        ),
        429,
      );
      res.headers.set("Retry-After", String(rate.retryAfterSec));
      return res;
    }

    const invite = text("invite");
    if (!INVITE_CODE_RE.test(invite)) {
      return html(onboardingInvalidInviteView(), 403);
    }

    const formCsrf = text("csrf_token");
    const cookieCsrf = request.cookies.get(ONBOARDING_CSRF_COOKIE)?.value;
    if (!verifyOnboardingCsrfToken(formCsrf, cookieCsrf, invite)) {
      return html(
        onboardingMessageView(
          "Session expirée",
          "Le formulaire a expiré ou n'est pas valide. Scannez à nouveau le QR code d'invitation.",
        ),
        403,
      );
    }

    const name = text("name");
    const whatsappRaw = text("whatsapp_phone");
    const rewardLabel = text("reward_label");
    const thresholdRaw = text("stamp_threshold");
    const ownerPin = text("owner_pin");
    const logoRaw = text("logo_url");

    const preserved: OnboardingFormValues = {
      name,
      whatsapp_phone: whatsappRaw,
      reward_label: rewardLabel,
      stamp_threshold: thresholdRaw || "6",
      logo_url: logoRaw,
    };

    if (name.length < 1 || name.length > 80) {
      return renderValidationError(
        invite,
        preserved,
        "Le nom du café doit contenir entre 1 et 80 caractères.",
      );
    }

    let whatsappPhone: string | null;
    try {
      whatsappPhone = normalizeWhatsAppPhone(whatsappRaw);
    } catch (err) {
      return renderValidationError(
        invite,
        preserved,
        err instanceof Error ? err.message : "Numéro WhatsApp invalide.",
      );
    }
    if (!whatsappPhone) {
      return renderValidationError(
        invite,
        preserved,
        "Le téléphone WhatsApp est requis (8 chiffres tunisiens, ex. 22 123 456).",
      );
    }

    if (rewardLabel.length < 1 || rewardLabel.length > 120) {
      return renderValidationError(
        invite,
        preserved,
        "La récompense doit contenir entre 1 et 120 caractères.",
      );
    }

    const stampThreshold = Number(thresholdRaw);
    if (!/^\d+$/.test(thresholdRaw) || stampThreshold < 1 || stampThreshold > 50) {
      return renderValidationError(
        invite,
        preserved,
        "Le nombre de tampons nécessaires doit être compris entre 1 et 50.",
      );
    }

    if (!isValidOwnerSecret(ownerPin)) {
      return renderValidationError(invite, preserved, OWNER_SECRET_ERROR);
    }

    let logoUrl: string | null = null;
    if (logoRaw) {
      if (logoRaw.length > 500 || !/^https:\/\/[^\s"<>]+$/i.test(logoRaw)) {
        return renderValidationError(
          invite,
          preserved,
          "L'URL du logo doit commencer par https:// (500 caractères max).",
        );
      }
      try {
        const parsedUrl = new URL(logoRaw);
        if (parsedUrl.protocol !== "https:") {
          return renderValidationError(
            invite,
            preserved,
            "L'URL du logo doit utiliser le protocole https://.",
          );
        }
        logoUrl = parsedUrl.href;
      } catch {
        return renderValidationError(invite, preserved, "L'URL du logo est invalide.");
      }
    }

    // CSPRNG 6-digit daily PIN (preserves cafes.pin_du_jour format & redeem_reward).
    const dailyPin = randomInt(0, 1_000_000).toString().padStart(6, "0");

    const { data, error } = await getSupabaseAdmin().rpc("register_pending_cafe", {
      p_invite_code: invite,
      p_name: name,
      p_whatsapp_phone: whatsappPhone,
      p_reward_label: rewardLabel,
      p_stamp_threshold: stampThreshold,
      p_owner_pin_hash: ownerPin,
      p_daily_pin_hash: dailyPin,
      p_logo_url: logoUrl,
    });
    if (error) throw error;

    const result = data as RegisterCafeResult;
    if (!result || result.status === "invalid_invite") {
      return html(onboardingInvalidInviteView(), 403);
    }
    if (result.status !== "ok") {
      return renderValidationError(
        invite,
        preserved,
        "Certaines informations sont invalides. Vérifiez le formulaire.",
      );
    }

    // Best-effort Telegram operator alert: never fails onboarding if unreachable.
    try {
      await sendTelegramOnboardingAlert({
        cafeId: result.cafe_id,
        name,
        whatsappPhone,
        rewardLabel,
        stampThreshold,
      });
    } catch {
      // Non-fatal: the pending café is already persisted and visible in /admin.
    }

    // Auto-login: issue the exact same HMAC owner session cookie as /dashboard/[cafeId]/login.
    const res = redirectSeeOther(`/dashboard/${result.cafe_id}?welcome=1#orders`);
    res.cookies.set(
      SESSION_COOKIE,
      createSession(result.cafe_id),
      cookieOptions(result.cafe_id, SESSION_TTL_S),
    );
    // Consume the onboarding CSRF cookie.
    res.cookies.set(ONBOARDING_CSRF_COOKIE, "", onboardingCsrfCookieOptions(0));
    return res;
  } catch (err) {
    return onboardingServerError("rejoindre.post", err);
  }
}
