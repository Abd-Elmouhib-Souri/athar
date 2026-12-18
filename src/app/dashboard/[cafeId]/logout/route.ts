import { NextResponse, type NextRequest } from "next/server";

import { SESSION_COOKIE } from "@/lib/dashboard-session";
import { redirectSeeOther } from "@/lib/same-origin";

import { cookieOptions, sameOrigin, UUID_RE } from "../data";
import { html, messageView } from "../views";

/** POST /dashboard/<cafeId>/logout — drops the owner session cookie. */
export async function POST(
  request: NextRequest,
  { params }: RouteContext<"/dashboard/[cafeId]/logout">,
) {
  const { cafeId } = await params;
  if (!UUID_RE.test(cafeId)) return new NextResponse(null, { status: 404 });
  if (!sameOrigin(request)) return html(messageView("Refusé", "Origine invalide."), 403);

  const res = redirectSeeOther(`/dashboard/${cafeId}`);
  // Same name and path as at login, with an immediate expiry.
  res.cookies.set(SESSION_COOKIE, "", cookieOptions(cafeId, 0));
  return res;
}
