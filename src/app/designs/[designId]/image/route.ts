import { NextResponse, type NextRequest } from "next/server";

import { detectImageMime } from "@/lib/image-bytes";
import { logServerError } from "@/lib/server-error";
import { getSupabaseAdmin } from "@/lib/supabase/server";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type DesignImageMeta =
  | { status: "ok"; id: string; storage_path: string; mime_type: string; active: boolean }
  | { status: "not_found" };

/**
 * GET /designs/[designId]/image
 * Same-origin image proxy for private Storage bucket "designs", allowing
 * thumbnails in /admin and /dashboard/[cafeId] under strict CSP img-src 'self'.
 */
export async function GET(
  _request: NextRequest,
  { params }: RouteContext<"/designs/[designId]/image">,
) {
  const { designId } = await params;
  if (!UUID_RE.test(designId)) {
    return new NextResponse(null, { status: 404 });
  }

  try {
    const db = getSupabaseAdmin();
    const { data, error } = await db.rpc("get_design_image_meta", { p_design_id: designId });
    if (error) throw error;

    const meta = data as DesignImageMeta;
    if (!meta || meta.status !== "ok") {
      return new NextResponse(null, { status: 404 });
    }
    if (meta.mime_type !== "image/png" && meta.mime_type !== "image/jpeg") {
      return new NextResponse(null, { status: 404 });
    }

    const { data: blob, error: dlErr } = await db.storage
      .from("designs")
      .download(meta.storage_path);
    if (dlErr || !blob) {
      return new NextResponse(null, { status: 404 });
    }

    const bytes = new Uint8Array(await blob.arrayBuffer());
    const detected = detectImageMime(bytes);
    if (!detected) {
      return new NextResponse(null, { status: 404 });
    }

    return new NextResponse(Buffer.from(bytes), {
      status: 200,
      headers: {
        "Content-Type": detected,
        "Cache-Control": "public, max-age=3600",
        "X-Content-Type-Options": "nosniff",
        "Cross-Origin-Resource-Policy": "same-origin",
      },
    });
  } catch (err) {
    logServerError("designs.image.get", err);
    return new NextResponse(null, { status: 500 });
  }
}
