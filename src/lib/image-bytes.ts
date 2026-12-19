// Magic-byte validation for uploaded coloring sheet designs (PNG / JPEG only).

export const MAX_DESIGN_BYTES = Math.floor(3.5 * 1024 * 1024); // 3.5 MiB

export type AllowedDesignMime = "image/png" | "image/jpeg";

const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/**
 * Inspects file magic bytes instead of trusting client-reported Content-Type.
 * Returns "image/png" or "image/jpeg", or null for any other file format.
 */
export function detectImageMime(bytes: Uint8Array): AllowedDesignMime | null {
  if (bytes.length >= 8 && PNG_SIG.every((b, idx) => bytes[idx] === b)) {
    return "image/png";
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  return null;
}

export function extensionForMime(mime: AllowedDesignMime): "png" | "jpg" {
  return mime === "image/png" ? "png" : "jpg";
}
