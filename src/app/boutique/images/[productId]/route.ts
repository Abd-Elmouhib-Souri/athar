import { NextResponse, type NextRequest } from "next/server";

import { detectImageMime } from "@/lib/image-bytes";
import { logServerError } from "@/lib/server-error";
import { getSupabaseAdmin } from "@/lib/supabase/server";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type GalleryImage = {
  id: string;
  storage_path: string;
  mime_type: string;
  position: number;
};

type ShopProductGallery =
  | {
      status: "ok";
      product: {
        id: string;
        storage_path: string;
        mime_type: string;
        active: boolean;
      };
      images: GalleryImage[];
    }
  | { status: "not_found" };

/**
 * GET /boutique/images/[productId]?img=[imageId]
 * Same-origin image proxy for private Storage bucket "shop_products".
 * Serves the requested gallery image (strictly scoped to productId) or the
 * cover image when ?img is omitted.
 */
export async function GET(
  request: NextRequest,
  { params }: RouteContext<"/boutique/images/[productId]">,
) {
  const { productId } = await params;
  if (!UUID_RE.test(productId)) {
    return new NextResponse(null, { status: 404 });
  }

  const rawImg = request.nextUrl.searchParams.get("img")?.trim() ?? "";
  if (rawImg && !UUID_RE.test(rawImg)) {
    return new NextResponse(null, { status: 404 });
  }

  try {
    const db = getSupabaseAdmin();
    const { data, error } = await db.rpc("get_shop_product_gallery", {
      p_product_id: productId,
    });
    if (error) throw error;

    const meta = data as ShopProductGallery;
    if (!meta || meta.status !== "ok") {
      return new NextResponse(null, { status: 404 });
    }

    const images = Array.isArray(meta.images) ? meta.images : [];
    let storagePath: string;
    let mimeType: string;

    if (rawImg) {
      const selected = images.find((img) => img.id === rawImg);
      if (!selected) {
        return new NextResponse(null, { status: 404 });
      }
      storagePath = selected.storage_path;
      mimeType = selected.mime_type;
    } else if (images.length > 0) {
      storagePath = images[0].storage_path;
      mimeType = images[0].mime_type;
    } else {
      storagePath = meta.product.storage_path;
      mimeType = meta.product.mime_type;
    }

    if (mimeType !== "image/png" && mimeType !== "image/jpeg") {
      return new NextResponse(null, { status: 404 });
    }

    const { data: blob, error: dlErr } = await db.storage
      .from("shop_products")
      .download(storagePath);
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
