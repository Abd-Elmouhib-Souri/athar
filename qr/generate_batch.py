"""Generate a batch of single-use QR tokens and the matching printable pages.

For one café:
  1. create N unguessable 10-char base62 tokens sharing one `batch_id` (UUID v4),
  2. render each as an EC-M (>= 15% recovery) QR for https://<domain>/s/<token>,
  3. stamp one QR into the reserved white square of the coloring PDF (A4 or A5),
  4. write and verify a temporary PDF in the target directory,
  5. insert all tokens atomically in `tokens`, then rename the PDF into place
     (rolling back the batch in DB if finalisation fails).

Usage:
  python qr/generate_batch.py --cafe-id <uuid> --count 50 \
      --template coloring_A4.pdf --base-url https://athar.tn --out batch.pdf
  python qr/generate_batch.py --order-id <uuid> \
      --template coloring_A4.pdf --base-url https://athar.tn --out batch.pdf

Supabase credentials are read from .env.local (server-side service-role key).
"""

from __future__ import annotations

import argparse
import importlib.util
import io
import json
import os
import re
import secrets
import string
import sys
import tempfile
import time
import urllib.error
import urllib.request
import uuid
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path

import segno
from pypdf import PageObject, PdfReader, PdfWriter, Transformation

# --- Tokens -----------------------------------------------------------------

# base62 alphabet: URL-safe, no escaping, readable if ever typed by hand.
BASE62 = string.digits + string.ascii_uppercase + string.ascii_lowercase
TOKEN_LENGTH = 10  # 62^10 ~ 8.4e17 values (~59.5 bits): not guessable.

# Safety cap per run, so a typo (--count 50000) does not flood the table.
MAX_COUNT = 2000

# Byte-mode capacity of QR version 3 at EC-M (15% recovery).
MAX_V3_EC_M_BYTES = 42


def new_token() -> str:
    """One token from the OS CSPRNG (never `random`, which is predictable)."""
    return "".join(secrets.choice(BASE62) for _ in range(TOKEN_LENGTH))


def new_tokens(count: int) -> list[str]:
    """`count` distinct tokens (duplicates inside a batch are discarded)."""
    tokens: set[str] = set()
    while len(tokens) < count:
        tokens.add(new_token())
    return sorted(tokens)


def mask_token(token: str) -> str:
    """Short prefix for logs so raw single-use tokens never leak to stdout."""
    return f"{token[:4]}..."


# --- Page geometry ----------------------------------------------------------

MM_TO_PT = 72 / 25.4  # PDF user space is in points (1/72 inch).


@dataclass(frozen=True)
class Box:
    """Reserved white square, in mm from the page's bottom-left corner."""

    x: float
    y: float
    size: float


@dataclass(frozen=True)
class QrMetrics:
    """Measured properties of the QR symbols rendered in a batch."""

    version: int
    error: str
    modules_with_border: int
    module_mm: float


# Portrait page sizes in mm and the default reserved square for each:
# bottom-right corner, inside a safe print margin.
FORMATS: dict[str, tuple[tuple[float, float], Box]] = {
    "A4": ((210.0, 297.0), Box(x=158.0, y=12.0, size=40.0)),
    "A5": ((148.0, 210.0), Box(x=106.0, y=10.0, size=32.0)),
}


def detect_format(page: PageObject) -> str:
    """Return "A4" or "A5" from the page size (tolerance of 2 mm)."""
    width_mm = float(page.mediabox.width) / MM_TO_PT
    height_mm = float(page.mediabox.height) / MM_TO_PT
    for name, ((w, h), _) in FORMATS.items():
        if abs(width_mm - w) <= 2 and abs(height_mm - h) <= 2:
            return name
    raise SystemExit(
        f"Template page is {width_mm:.0f}x{height_mm:.0f} mm: expected portrait A4 "
        "(210x297) or A5 (148x210). Use --box to place the QR on another size."
    )


def parse_box(value: str) -> Box:
    """Parse --box "X,Y,SIZE" (mm)."""
    try:
        x, y, size = (float(part) for part in value.split(","))
    except ValueError as exc:
        raise argparse.ArgumentTypeError('expected "X,Y,SIZE" in mm, e.g. "158,12,40"') from exc
    if size <= 0:
        raise argparse.ArgumentTypeError("SIZE must be positive")
    return Box(x, y, size)


# --- QR rendering & verification --------------------------------------------

QUIET_ZONE = 4  # modules of white border required by the QR spec.


def build_qr_symbol(url: str, *, allow_v4: bool) -> segno.QRCode:
    """Build an EC-M (>= 15% recovery) QR symbol and enforce density limits.

    EC-M resists stray crayon marks on printed coloring sheets. boost_error
    raises recovery further whenever the same QR version still has headroom,
    at zero extra density.
    """
    qr = segno.make_qr(url, error="M", boost_error=True)
    version = int(qr.version)
    if version > 3 and not allow_v4:
        raise SystemExit(
            f"URL length ({len(url)} chars) exceeds QR version 3 EC-M capacity "
            f"({MAX_V3_EC_M_BYTES} bytes max; produced v{version} EC-{qr.error}). "
            "Use a shorter --base-url (<= 29 chars, e.g. https://athar.tn) or "
            "pass --allow-v4 explicitly."
        )
    if version > 4:
        raise SystemExit(
            f"URL length ({len(url)} chars) produces QR v{version} EC-{qr.error}, "
            "which is too dense for reliable mobile scanning on printed sheets."
        )
    return qr


def qr_page(url: str, box: Box, *, allow_v4: bool) -> tuple[PageObject, QrMetrics]:
    """Render the URL as a vector QR (one PDF page, 1 pt per module)."""
    qr = build_qr_symbol(url, allow_v4=allow_v4)
    modules_with_border = int(qr.symbol_size(border=QUIET_ZONE)[0])
    metrics = QrMetrics(
        version=int(qr.version),
        error=str(qr.error),
        modules_with_border=modules_with_border,
        module_mm=box.size / modules_with_border,
    )
    buffer = io.BytesIO()
    # Vector output: sharp at any print resolution, tiny file size.
    qr.save(buffer, kind="pdf", scale=1, border=QUIET_ZONE)
    return PdfReader(io.BytesIO(buffer.getvalue())).pages[0], metrics


def add_stamped_page(
    writer: PdfWriter, template_bytes: bytes, qr: PageObject, box: Box
) -> None:
    """Append a fresh in-memory copy of the template's first page with the QR."""
    # Re-parse from the in-memory buffer so every page is an independent object
    # without hitting the disk on every page of a large print run.
    page = writer.add_page(PdfReader(io.BytesIO(template_bytes)).pages[0])

    qr_size_pt = float(qr.mediabox.width)  # square, includes the quiet zone
    box_size_pt = box.size * MM_TO_PT
    scale = box_size_pt / qr_size_pt

    # Offset by the template's mediabox origin, which is not always (0, 0).
    tx = float(page.mediabox.left) + box.x * MM_TO_PT
    ty = float(page.mediabox.bottom) + box.y * MM_TO_PT

    page.merge_transformed_page(qr, Transformation().scale(scale, scale).translate(tx, ty))


def render_batch(
    tokens: list[str],
    base_url: str,
    template_bytes: bytes,
    box: Box,
    *,
    allow_v4: bool,
) -> tuple[bytes, QrMetrics]:
    """Build the whole PDF in memory: one page per token."""
    writer = PdfWriter()
    metrics: QrMetrics | None = None
    for token in tokens:
        qr_obj, m = qr_page(f"{base_url}/s/{token}", box, allow_v4=allow_v4)
        metrics = m
        add_stamped_page(writer, template_bytes, qr_obj, box)
    if metrics is None:
        raise RuntimeError("Cannot render an empty token batch.")
    buffer = io.BytesIO()
    writer.write(buffer)
    return buffer.getvalue(), metrics


def _decode_pdf_qrs(pdf_path: Path) -> list[str] | None:
    """Decode QR payloads from each page when optional decoder deps are present.

    Returns the list of decoded URLs, or None when optional rasteriser/decoder
    libraries are not installed in the current environment.
    """
    has_pyzbar = importlib.util.find_spec("pyzbar") is not None
    has_cv2 = importlib.util.find_spec("cv2") is not None
    has_pdfium = importlib.util.find_spec("pypdfium2") is not None
    if not (has_pdfium and (has_pyzbar or has_cv2)):
        return None

    import pypdfium2 as pdfium  # type: ignore[import-not-found]

    doc = pdfium.PdfDocument(str(pdf_path))
    decoded: list[str] = []
    try:
        for idx in range(len(doc)):
            pil_img = doc[idx].render(scale=2.0).to_pil()
            value: str | None = None
            if has_pyzbar:
                from pyzbar.pyzbar import decode as zbar_decode  # type: ignore[import-not-found]

                hits = zbar_decode(pil_img)
                if hits:
                    value = hits[0].data.decode("utf-8")
            elif has_cv2:
                import cv2  # type: ignore[import-not-found]
                import numpy as np  # type: ignore[import-not-found]

                detector = cv2.QRCodeDetector()
                text, _, _ = detector.detectAndDecode(np.array(pil_img))
                if text:
                    value = text
            if not value:
                raise RuntimeError(f"QR verification failed: unreadable QR on page {idx + 1}.")
            decoded.append(value)
    finally:
        doc.close()
    return decoded


def verify_pdf(pdf_path: Path, expected_count: int, expected_urls: list[str]) -> str:
    """Verify the temporary PDF before inserting tokens into the database."""
    reader = PdfReader(pdf_path)
    actual_pages = len(reader.pages)
    if actual_pages != expected_count:
        raise RuntimeError(
            f"PDF verification failed: expected {expected_count} page(s), found {actual_pages}."
        )

    decoded = _decode_pdf_qrs(pdf_path)
    if decoded is None:
        print(
            "Warning: QR decode check skipped (optional packages pyzbar/cv2 + "
            f"pypdfium2 not installed); page count verified ({actual_pages}/{expected_count}).",
            file=sys.stderr,
        )
        return "page-count-only"

    if decoded != expected_urls:
        raise RuntimeError("PDF verification failed: decoded QR URLs do not match the batch.")
    return "decoded-all"


def write_and_verify_temp_pdf(
    pdf_bytes: bytes,
    out_dir: Path,
    expected_count: int,
    expected_urls: list[str],
) -> tuple[Path, str]:
    """Write PDF to a temp file in `out_dir` (same filesystem for atomic rename)."""
    tmp_path: Path | None = None
    try:
        with tempfile.NamedTemporaryFile(
            mode="wb",
            dir=out_dir,
            prefix=".tmp_batch_",
            suffix=".pdf",
            delete=False,
        ) as handle:
            tmp_path = Path(handle.name)
            handle.write(pdf_bytes)
            handle.flush()
            os.fsync(handle.fileno())
        verify_mode = verify_pdf(tmp_path, expected_count, expected_urls)
        return tmp_path, verify_mode
    except Exception:
        if tmp_path is not None:
            tmp_path.unlink(missing_ok=True)
        raise


# --- Supabase (PostgREST) ---------------------------------------------------

UUID_RE = re.compile(r"^[0-9a-fA-F]{8}-(?:[0-9a-fA-F]{4}-){3}[0-9a-fA-F]{12}$")

ENV_KEYS = ("NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "PUBLIC_BASE_URL")


def load_env(path: Path) -> dict[str, str]:
    """Minimal .env reader (KEY=VALUE lines); real env vars take priority."""
    values: dict[str, str] = {}
    if path.exists():
        for line in path.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, _, value = line.partition("=")
            values[key.strip()] = value.strip().strip('"').strip("'")
    # Only the keys this script needs are taken from the process environment.
    for key in ENV_KEYS:
        if os.environ.get(key):
            values[key] = os.environ[key]
    return values


class Supabase:
    """Tiny PostgREST client using the service-role key (server-side only)."""

    def __init__(self, url: str, service_key: str) -> None:
        self.base = url.rstrip("/") + "/rest/v1"
        self.headers = {
            "apikey": service_key,
            "Authorization": f"Bearer {service_key}",
            "Content-Type": "application/json",
        }

    def request(self, method: str, path: str, body: object | None = None, prefer: str = ""):
        headers = dict(self.headers)
        if prefer:
            headers["Prefer"] = prefer
        data = json.dumps(body).encode("utf-8") if body is not None else None
        req = urllib.request.Request(self.base + path, data=data, method=method, headers=headers)
        with urllib.request.urlopen(req, timeout=30) as resp:
            raw = resp.read()
        return json.loads(raw) if raw else None

    def get_cafe(self, cafe_id: str) -> dict | None:
        rows = self.request("GET", f"/cafes?id=eq.{cafe_id}&select=id,nom,actif")
        return rows[0] if rows else None

    def insert_tokens(self, cafe_id: str, batch_id: str, tokens: list[str]) -> list[dict]:
        """Insert all tokens with a shared batch_id in ONE atomic statement."""
        rows = [{"token": t, "cafe_id": cafe_id, "batch_id": batch_id} for t in tokens]
        return self.request(
            "POST",
            "/tokens?select=token,cafe_id,batch_id,used_at",
            rows,
            "return=representation",
        )

    def delete_batch(self, batch_id: str) -> list[dict]:
        """Roll back unused tokens of a failed batch in ONE statement."""
        rows = self.request(
            "DELETE",
            f"/tokens?batch_id=eq.{batch_id}&used_at=is.null",
            prefer="return=representation",
        )
        return rows if isinstance(rows, list) else []

    def get_order(self, order_id: str) -> dict | None:
        """Fetch pack order details via the server-only admin_get_order RPC."""
        resp = self.request("POST", "/rpc/admin_get_order", {"p_order_id": order_id})
        if isinstance(resp, dict) and resp.get("status") == "ok":
            return resp.get("order")
        return None

    def attach_batch_to_order(self, order_id: str, batch_id: str) -> dict:
        """Attach the generated batch_id to the pack order and mark it ready."""
        resp = self.request(
            "POST",
            "/rpc/admin_attach_batch_to_order",
            {"p_order_id": order_id, "p_batch_id": batch_id},
        )
        return resp if isinstance(resp, dict) else {"status": "error"}


def rollback_batch(db: Supabase, batch_id: str, cause: Exception) -> None:
    """Delete inserted unused tokens when finalising the PDF fails."""
    try:
        deleted = db.delete_batch(batch_id)
        print(
            f"Rollback succeeded: deleted {len(deleted)} unused token(s) for "
            f"batch_id={batch_id} after finalise error ({cause}).",
            file=sys.stderr,
        )
    except Exception as rb_err:
        print(
            f"CRITICAL: rollback failed for batch_id={batch_id} ({rb_err}) "
            f"after finalise error ({cause}).\n"
            "Run this SQL manually to clean up orphan tokens:\n"
            f"  DELETE FROM public.tokens WHERE batch_id = '{batch_id}' AND used_at IS NULL;",
            file=sys.stderr,
        )


def create_and_commit_batch(
    *,
    db: Supabase | None,
    cafe_id: str | None,
    count: int,
    base_url: str,
    template_bytes: bytes,
    box: Box,
    out: Path,
    allow_v4: bool,
    dry_run: bool,
    attempts: int = 3,
) -> tuple[str, list[str], QrMetrics, str]:
    """Generate, render, verify on disk, insert into DB, and atomically rename.

    On a 409 unique clash, the temp PDF is discarded and a fresh batch (new
    batch_id, new tokens, new rendered & verified temp PDF) is built before
    retrying so the printed PDF can never drift from the database rows.
    """
    out.parent.mkdir(parents=True, exist_ok=True)

    for _ in range(attempts):
        batch_id = str(uuid.uuid4())
        tokens = new_tokens(count)
        expected_urls = [f"{base_url}/s/{t}" for t in tokens]
        pdf_bytes, metrics = render_batch(
            tokens, base_url, template_bytes, box, allow_v4=allow_v4
        )
        tmp_path, verify_mode = write_and_verify_temp_pdf(
            pdf_bytes, out.parent, count, expected_urls
        )

        if dry_run:
            try:
                os.replace(tmp_path, out)
            except Exception:
                tmp_path.unlink(missing_ok=True)
                raise
            return batch_id, tokens, metrics, verify_mode

        assert db is not None and cafe_id is not None
        try:
            inserted = db.insert_tokens(cafe_id, batch_id, tokens)
        except urllib.error.HTTPError as exc:
            tmp_path.unlink(missing_ok=True)
            if exc.code == 409:  # unique clash: rebuild tokens + PDF and retry
                continue
            raise
        except Exception:
            tmp_path.unlink(missing_ok=True)
            raise

        # Tokens are now in DB: any failure below MUST roll back the batch.
        try:
            if sorted(row["token"] for row in inserted) != tokens:
                raise RuntimeError("Inserted tokens do not match the rendered batch.")
            os.replace(tmp_path, out)
        except Exception as commit_err:
            tmp_path.unlink(missing_ok=True)
            rollback_batch(db, batch_id, commit_err)
            raise

        return batch_id, tokens, metrics, verify_mode

    raise SystemExit("Could not insert a collision-free batch, aborting.")


# --- CLI --------------------------------------------------------------------


def main(argv: list[str] | None = None) -> int:
    started = time.perf_counter()

    # Café names are French/Arabic: force UTF-8 even on a cp1252 Windows console.
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    if hasattr(sys.stderr, "reconfigure"):
        sys.stderr.reconfigure(encoding="utf-8")

    parser = argparse.ArgumentParser(description="Generate a batch of QR coloring pages.")
    parser.add_argument(
        "--order-id",
        default=None,
        help="pack_orders.id (uuid); resolves cafe_id & quantity and attaches batch_id",
    )
    parser.add_argument(
        "--cafe-id",
        default=None,
        help="cafes.id (uuid; required unless --dry-run or --order-id is set)",
    )
    parser.add_argument(
        "--count",
        default=None,
        type=int,
        help="number of tokens/pages (required unless --order-id is set)",
    )
    parser.add_argument("--template", required=True, type=Path, help="coloring PDF (A4 or A5)")
    parser.add_argument(
        "--base-url",
        default=None,
        help="public site, e.g. https://athar.tn (default: PUBLIC_BASE_URL from env)",
    )
    parser.add_argument("--box", type=parse_box, help='reserved square "X,Y,SIZE" in mm')
    parser.add_argument("--out", type=Path, help="output PDF (default: batch_<cafe>_<time>.pdf)")
    parser.add_argument("--env-file", type=Path, default=Path(".env.local"))
    parser.add_argument(
        "--allow-v4",
        action="store_true",
        help="explicitly allow QR version 4 for URLs longer than 42 characters",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="generate and verify the PDF locally without touching Supabase",
    )
    args = parser.parse_args(argv)

    # Validate inputs before touching the database.
    if args.order_id is not None:
        if not UUID_RE.match(args.order_id):
            parser.error("--order-id must be a uuid")
        if args.dry_run:
            parser.error("--order-id cannot be combined with --dry-run")
        if args.cafe_id is not None or args.count is not None:
            parser.error("--order-id already determines --cafe-id and --count")
    else:
        if args.cafe_id is not None and not UUID_RE.match(args.cafe_id):
            parser.error("--cafe-id must be a uuid")
        if not args.dry_run and not args.cafe_id:
            parser.error("--cafe-id is required unless --dry-run or --order-id is set")
        if args.count is None or not 1 <= args.count <= MAX_COUNT:
            parser.error(f"--count must be between 1 and {MAX_COUNT}")
    if not args.template.is_file():
        parser.error(f"template not found: {args.template}")

    env = load_env(args.env_file)
    base_url = (args.base_url or env.get("PUBLIC_BASE_URL") or "").rstrip("/")
    # QR links must be https: the scan page sets a Secure cookie.
    if not re.match(r"^https://[A-Za-z0-9.-]+(:\d+)?$", base_url):
        parser.error("--base-url (or PUBLIC_BASE_URL) must look like https://domain")

    # Load the template once into memory and validate geometry up front.
    template_bytes = args.template.read_bytes()
    template_page = PdfReader(io.BytesIO(template_bytes)).pages[0]
    if template_page.get("/Rotate", 0) not in (0, None):
        raise SystemExit("Rotated template pages are not supported; export it unrotated.")
    fmt = detect_format(template_page) if args.box is None else "custom"
    box = args.box or FORMATS[fmt][1]

    db: Supabase | None = None
    cafe_id: str | None = args.cafe_id
    count: int = args.count or 0
    cafe_label = args.cafe_id or "dry-run"
    if not args.dry_run:
        supabase_url = env.get("NEXT_PUBLIC_SUPABASE_URL")
        service_key = env.get("SUPABASE_SERVICE_ROLE_KEY")
        if not supabase_url or not service_key:
            raise SystemExit("NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY missing.")
        db = Supabase(supabase_url, service_key)

        if args.order_id is not None:
            order = db.get_order(args.order_id)
            if order is None:
                raise SystemExit(f"No pack order with id {args.order_id}.")
            if order.get("batch_id") is not None:
                raise SystemExit(
                    f"Order {args.order_id} already has batch_id {order['batch_id']}; "
                    "refusing duplicate generation."
                )
            if order.get("status") not in ("pending", "in_progress"):
                raise SystemExit(
                    f"Order {args.order_id} has status {order.get('status')!r}; "
                    "expected 'pending' or 'in_progress'."
                )
            if not order.get("cafe_actif", True):
                raise SystemExit(f"Café {order.get('snapshot_cafe_name')!r} is inactive.")
            cafe_id = str(order["cafe_id"])
            count = int(order["quantity"])
            if not 1 <= count <= MAX_COUNT:
                raise SystemExit(f"Order quantity {count} out of allowed range 1..{MAX_COUNT}.")
            cafe_label = str(order.get("snapshot_cafe_name") or cafe_id)
        else:
            # Never print QR codes for a café that does not exist or is disabled.
            assert cafe_id is not None
            cafe = db.get_cafe(cafe_id)
            if cafe is None:
                raise SystemExit(f"No café with id {cafe_id}.")
            if not cafe["actif"]:
                raise SystemExit(f"Café {cafe['nom']!r} is inactive.")
            cafe_label = cafe["nom"]

    cafe_tag = cafe_id[:8] if cafe_id else "dryrun"
    out = args.out or Path(
        f"batch_{cafe_tag}_{datetime.now().strftime('%Y%m%d_%H%M%S')}.pdf"
    )

    batch_id, tokens, metrics, verify_mode = create_and_commit_batch(
        db=db,
        cafe_id=cafe_id,
        count=count,
        base_url=base_url,
        template_bytes=template_bytes,
        box=box,
        out=out,
        allow_v4=args.allow_v4,
        dry_run=args.dry_run,
    )

    if args.order_id is not None:
        assert db is not None
        attach = db.attach_batch_to_order(args.order_id, batch_id)
        if attach.get("status") != "ok":
            raise SystemExit(
                f"Batch {batch_id} was generated and saved to {out}, "
                f"but attaching to order {args.order_id} failed: {attach}"
            )

    elapsed = time.perf_counter() - started
    sample = ", ".join(mask_token(t) for t in tokens[:5])
    if len(tokens) > 5:
        sample += f", ... (+{len(tokens) - 5} more)"

    mode = "dry-run" if args.dry_run else "live"
    print(f"Mode: {mode} | Batch ID: {batch_id}")
    if args.order_id is not None:
        print(f"Order ID: {args.order_id} | Status: ready")
    print(f"Café: {cafe_label} | Format: {fmt} | Box: x={box.x}mm y={box.y}mm size={box.size}mm")
    print(
        f"QR: v{metrics.version} EC-{metrics.error} "
        f"({metrics.modules_with_border}x{metrics.modules_with_border} incl. quiet zone) | "
        f"Module: {metrics.module_mm:.2f} mm"
    )
    print(f"Tokens: {len(tokens)} ({sample}) | Verification: {verify_mode}")
    print(f"Output: {out} | Duration: {elapsed:.2f}s")
    return 0


if __name__ == "__main__":
    sys.exit(main())
