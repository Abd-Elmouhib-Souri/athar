// Server-only: pure Node.js vector QR + coloring sheet PDF generator (pdf-lib + qrcode).
import "server-only";

import { randomInt } from "node:crypto";

import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFImage, type PDFPage } from "pdf-lib";
import QRCode from "qrcode";

import type { AllowedDesignMime } from "./image-bytes";

export type PdfLayoutMode = "front_footer" | "duplex";
export type PageFormat = "A5" | "A4" | "A3";

const BASE62 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const TOKEN_LENGTH = 10;
const MM_TO_PT = 72 / 25.4;
const QUIET_ZONE_MODULES = 4;

// Exact ISO 216 portrait dimensions in millimetres.
const FORMAT_MM: Record<PageFormat, { w: number; h: number; marginMm: number; footerQrMm: number }> = {
  A5: { w: 148, h: 210, marginMm: 8, footerQrMm: 28 },
  A4: { w: 210, h: 297, marginMm: 10, footerQrMm: 36 },
  A3: { w: 297, h: 420, marginMm: 12, footerQrMm: 46 },
};

/** Generates `count` distinct 10-char base62 tokens using CSPRNG (matches qr/generate_batch.py). */
export function generateUniqueTokens(count: number): string[] {
  const set = new Set<string>();
  while (set.size < count) {
    let token = "";
    for (let i = 0; i < TOKEN_LENGTH; i++) {
      token += BASE62[randomInt(0, BASE62.length)];
    }
    set.add(token);
  }
  return Array.from(set).sort();
}

/**
 * Normalises a string to WinAnsi-encodable characters so pdf-lib's built-in
 * Helvetica fonts never crash on Arabic text, emoji, or unsupported glyphs.
 */
export function toWinAnsiSafe(raw: string, fallback = "Athar"): string {
  const replaced = raw
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\u2026/g, "...")
    .replace(/\u00A0/g, " ");

  let out = "";
  for (const ch of replaced) {
    const cp = ch.codePointAt(0) ?? 0;
    const isAscii = cp >= 0x20 && cp <= 0x7e;
    const isLatin1 = cp >= 0xa0 && cp <= 0xff;
    const isWinAnsiExtra = cp === 0x0152 || cp === 0x0153 || cp === 0x20ac; // Œ, œ, €
    if (isAscii || isLatin1 || isWinAnsiExtra) {
      out += ch;
    }
  }
  const clean = out.replace(/\s+/g, " ").trim();
  return clean || fallback;
}

/** Safe ASCII filename slug for Content-Disposition headers. */
export function slugifyFilename(raw: string): string {
  const slug = raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
  return slug || "cafe";
}

function fitFontSize(font: PDFFont, text: string, maxWidth: number, maxSize: number, minSize: number): number {
  let size = maxSize;
  while (size > minSize && font.widthOfTextAtSize(text, size) > maxWidth) {
    size -= 0.5;
  }
  return size;
}

function drawImageContain(
  page: PDFPage,
  image: PDFImage,
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number,
): void {
  const scale = Math.min(boxW / image.width, boxH / image.height);
  const drawW = image.width * scale;
  const drawH = image.height * scale;
  const x = boxX + (boxW - drawW) / 2;
  const y = boxY + (boxH - drawH) / 2;
  page.drawImage(image, { x, y, width: drawW, height: drawH });
}

/**
 * Draws a vector QR code (EC-M, >= 4-module white quiet zone) using horizontal
 * run-length merged rectangles so even 500-page PDFs stay compact for Vercel.
 */
function drawVectorQr(page: PDFPage, url: string, boxX: number, boxY: number, boxSizePt: number): void {
  const qr = QRCode.create(url, { errorCorrectionLevel: "M" });
  const size = qr.modules.size;
  const totalModules = size + QUIET_ZONE_MODULES * 2;
  const modPt = boxSizePt / totalModules;

  // Solid white background ensures a clean quiet zone (>= 4 modules) around the QR.
  page.drawRectangle({
    x: boxX,
    y: boxY,
    width: boxSizePt,
    height: boxSizePt,
    color: rgb(1, 1, 1),
  });

  const black = rgb(0, 0, 0);
  // Slight bleed prevents hairline anti-aliasing seams between adjacent modules.
  const bleed = 0.04;

  for (let row = 0; row < size; row++) {
    let col = 0;
    while (col < size) {
      if (!qr.modules.get(row, col)) {
        col++;
        continue;
      }
      const startCol = col;
      while (col < size && qr.modules.get(row, col)) {
        col++;
      }
      const runLen = col - startCol;
      const x = boxX + (startCol + QUIET_ZONE_MODULES) * modPt;
      const y = boxY + boxSizePt - (row + QUIET_ZONE_MODULES + 1) * modPt;
      page.drawRectangle({
        x,
        y,
        width: runLen * modPt + bleed,
        height: modPt + bleed,
        color: black,
      });
    }
  }
}

export type BuildPdfInput = {
  tokens: string[];
  baseUrl: string;
  format: PageFormat;
  layout: PdfLayoutMode;
  cafeName: string;
  rewardLabel: string;
  threshold: number;
  designImage?: { bytes: Uint8Array; mimeType: AllowedDesignMime } | null;
};

/**
 * Builds the printable vector QR PDF in memory.
 * Embeds the design image XObject ONCE and reuses it across every page.
 */
export async function buildOrderBatchPdf(input: BuildPdfInput): Promise<Uint8Array> {
  const spec = FORMAT_MM[input.format] ?? FORMAT_MM.A4;
  const pageW = spec.w * MM_TO_PT;
  const pageH = spec.h * MM_TO_PT;
  const margin = spec.marginMm * MM_TO_PT;

  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(`Athar - ${toWinAnsiSafe(input.cafeName)}`);
  pdfDoc.setProducer("Athar");
  pdfDoc.setCreator("Athar");

  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  let embeddedDesign: PDFImage | null = null;
  if (input.designImage) {
    embeddedDesign =
      input.designImage.mimeType === "image/png"
        ? await pdfDoc.embedPng(input.designImage.bytes)
        : await pdfDoc.embedJpg(input.designImage.bytes);
  }

  const cafeTitle = toWinAnsiSafe(input.cafeName, "Athar");
  const rewardLine = toWinAnsiSafe(
    `${input.threshold} tampons = ${input.rewardLabel}`,
    `${input.threshold} tampons = Recompense`,
  );
  const ctaLine = "Scannez pour valider votre tampon";
  const baseUrlClean = input.baseUrl.replace(/\/+$/, "");

  const inkDark = rgb(0.08, 0.1, 0.14);
  const inkMuted = rgb(0.38, 0.42, 0.48);
  const ruleGray = rgb(0.84, 0.86, 0.88);
  const white = rgb(1, 1, 1);

  if (input.layout === "front_footer") {
    const footerH = pageH * 0.15;
    const qrSizePt = Math.min(spec.footerQrMm * MM_TO_PT, footerH - 4 * MM_TO_PT);
    const qrX = pageW - margin - qrSizePt;
    const qrY = (footerH - qrSizePt) / 2;
    const textMaxW = Math.max(40, qrX - margin - 6 * MM_TO_PT);

    const titleBaseSize = input.format === "A5" ? 13 : input.format === "A3" ? 20 : 16;
    const rewardBaseSize = input.format === "A5" ? 10 : input.format === "A3" ? 15 : 12;
    const ctaBaseSize = input.format === "A5" ? 8 : input.format === "A3" ? 12 : 9.5;

    const titleSize = fitFontSize(fontBold, cafeTitle, textMaxW, titleBaseSize, 8);
    const rewardSize = fitFontSize(fontRegular, rewardLine, textMaxW, rewardBaseSize, 7.5);
    const ctaSize = fitFontSize(fontRegular, ctaLine, textMaxW, ctaBaseSize, 7);

    // Top 85% reserved exclusively for the coloring design.
    const artX = margin;
    const artY = footerH + margin * 0.6;
    const artW = pageW - margin * 2;
    const artH = pageH - footerH - margin * 1.6;

    for (const token of input.tokens) {
      const page = pdfDoc.addPage([pageW, pageH]);
      page.drawRectangle({ x: 0, y: 0, width: pageW, height: pageH, color: white });

      if (embeddedDesign) {
        drawImageContain(page, embeddedDesign, artX, artY, artW, artH);
      }

      // Crisp white bottom footer band + subtle separator rule.
      page.drawRectangle({ x: 0, y: 0, width: pageW, height: footerH, color: white });
      page.drawLine({
        start: { x: margin, y: footerH },
        end: { x: pageW - margin, y: footerH },
        thickness: 0.75,
        color: ruleGray,
      });

      const blockHeight = titleSize + rewardSize + ctaSize + 10;
      const topTextY = (footerH + blockHeight) / 2 - titleSize;

      page.drawText(cafeTitle, {
        x: margin,
        y: topTextY,
        size: titleSize,
        font: fontBold,
        color: inkDark,
      });
      page.drawText(rewardLine, {
        x: margin,
        y: topTextY - rewardSize - 5,
        size: rewardSize,
        font: fontRegular,
        color: inkDark,
      });
      page.drawText(ctaLine, {
        x: margin,
        y: topTextY - rewardSize - ctaSize - 10,
        size: ctaSize,
        font: fontRegular,
        color: inkMuted,
      });

      drawVectorQr(page, `${baseUrlClean}/s/${token}`, qrX, qrY, qrSizePt);
    }
  } else {
    // Duplex: 2 pages per copy (front = full-frame design, back = centered 45mm QR + text).
    const duplexMargin = 10 * MM_TO_PT;
    const artW = pageW - duplexMargin * 2;
    const artH = pageH - duplexMargin * 2;
    const qrSizePt = 45 * MM_TO_PT;
    const qrX = (pageW - qrSizePt) / 2;
    const qrY = (pageH - qrSizePt) / 2 + 12 * MM_TO_PT;

    const textMaxW = pageW - duplexMargin * 2;
    const titleSize = fitFontSize(fontBold, cafeTitle, textMaxW, 18, 10);
    const rewardSize = fitFontSize(fontRegular, rewardLine, textMaxW, 13, 9);
    const ctaSize = fitFontSize(fontRegular, ctaLine, textMaxW, 10, 8);

    const titleW = fontBold.widthOfTextAtSize(cafeTitle, titleSize);
    const rewardW = fontRegular.widthOfTextAtSize(rewardLine, rewardSize);
    const ctaW = fontRegular.widthOfTextAtSize(ctaLine, ctaSize);

    for (const token of input.tokens) {
      // Odd page: front coloring design.
      const front = pdfDoc.addPage([pageW, pageH]);
      front.drawRectangle({ x: 0, y: 0, width: pageW, height: pageH, color: white });
      if (embeddedDesign) {
        drawImageContain(front, embeddedDesign, duplexMargin, duplexMargin, artW, artH);
      }

      // Even page: clean white back with centered vector QR + café reward info.
      const back = pdfDoc.addPage([pageW, pageH]);
      back.drawRectangle({ x: 0, y: 0, width: pageW, height: pageH, color: white });
      drawVectorQr(back, `${baseUrlClean}/s/${token}`, qrX, qrY, qrSizePt);

      const titleY = qrY - 10 * MM_TO_PT;
      back.drawText(cafeTitle, {
        x: (pageW - titleW) / 2,
        y: titleY,
        size: titleSize,
        font: fontBold,
        color: inkDark,
      });
      back.drawText(rewardLine, {
        x: (pageW - rewardW) / 2,
        y: titleY - rewardSize - 6,
        size: rewardSize,
        font: fontRegular,
        color: inkDark,
      });
      back.drawText(ctaLine, {
        x: (pageW - ctaW) / 2,
        y: titleY - rewardSize - ctaSize - 12,
        size: ctaSize,
        font: fontRegular,
        color: inkMuted,
      });
    }
  }

  return pdfDoc.save({ useObjectStreams: true });
}
