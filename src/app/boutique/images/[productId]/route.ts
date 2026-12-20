import { NextResponse, type NextRequest } from "next/server";

import { detectImageMime } from "@/lib/image-bytes";
import { logServerError } from "@/lib/server-error";
import { getSupabaseAdmin } from "@/lib/supabase/server";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type ShopProductMeta =
  | {
      status: "ok";
      product: {
        id: string;
        storage_path: string;
        mime_type: string;
        active: boolean;
      };
    }
  | { status: "not_found" };

/**
 * GET /boutique/images/[productId]
 * Same-origin image proxy for private Storage bucket "shop_products", keeping
 * strict CSP img-src 'self' and verified magic bytes.
 */
export async function GET(
  _request: NextRequest,
  { params }: RouteContext<"/boutique/images/[productId]">,
) {
  const { productId } = await params;
  if (!UUID_RE.test(productId)) {
    return new NextResponse(null, { status: 404 });
  }

  try {
    const db = getSupabaseAdmin();
    const { data, error } = await db.rpc("get_shop_product", { p_id: productId });
    if (error) throw error;

    const meta = data as ShopProductMeta;
    if (!meta || meta.status !== "ok") {
      return new NextResponse(null, { status: 404 });
    }
    const { storage_path, mime_type } = meta.product;
    if (mime_type !== "image/png" && mime_type !== "image/jpeg") {
      return new NextResponse(null, { status: 404 });
    }

    const { data: blob, error: dlErr } = await db.storage
      .from("shop_products")
      .download(storage_path);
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
        "Cache-Control": "public, max-age=300",
        "Content-Security-Policy": "default-src 'none'",
        "X-Content-Type-Options": "nosniff",
        "Cross-Origin-Resource-Policy": "same-origin",
      },
    });
  } catch (err) {
    logServerError("boutique.images.get", err);
    return new NextResponse(null, { status: 500 });
  }
}
