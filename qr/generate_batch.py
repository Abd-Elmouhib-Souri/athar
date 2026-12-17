"""Generate a batch of single-use QR tokens and the matching printable pages.

For one café:
  1. create N unguessable 10-char base62 tokens and insert them in `tokens`,
  2. render each as a low-density QR for https://<domain>/s/<token>,
  3. stamp one QR into the reserved white square of the coloring PDF,
     producing one page per token (A4 or A5 templates).

Usage:
  python qr/generate_batch.py --cafe-id <uuid> --count 50 \
      --template coloring_A4.pdf --base-url https://athar.tn --out batch.pdf

Supabase credentials are read from .env.local (server-side service-role key).
"""

from __future__ import annotations

import argparse
import io
import json
import os
import re
import secrets
import string
import sys
import urllib.error
import urllib.request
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


def new_token() -> str:
    """One token from the OS CSPRNG (never `random`, which is predictable)."""
    return "".join(secrets.choice(BASE62) for _ in range(TOKEN_LENGTH))


def new_tokens(count: int) -> list[str]:
    """`count` distinct tokens (duplicates inside a batch are discarded)."""
    tokens: set[str] = set()
    while len(tokens) < count:
        tokens.add(new_token())
    return sorted(tokens)


# --- Page geometry ----------------------------------------------------------

MM_TO_PT = 72 / 25.4  # PDF user space is in points (1/72 inch).


@dataclass(frozen=True)
class Box:
    """Reserved white square, in mm from the page's bottom-left corner."""

    x: float
    y: float
    size: float


# Portrait page sizes in mm and the default reserved square for each:
# bottom-right corner, inside a safe print margin. A5 gets a smaller square
# but modules stay above ~0.85 mm, readable by any phone camera.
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


# --- QR rendering -----------------------------------------------------------

QUIET_ZONE = 4  # modules of white border required by the QR spec.


def qr_page(url: str) -> PageObject:
    """Render the URL as a vector QR (one PDF page, 1 pt per module).

    Low density: error level "L" lets segno pick the smallest version that
    fits the URL. boost_error (segno default) then raises the correction
    level as far as that same version allows, so robustness against a
    crayon stroke improves at zero extra density.
    """
    qr = segno.make_qr(url, error="L", boost_error=True)
    buffer = io.BytesIO()
    # Vector output: sharp at any print resolution, tiny file size.
    qr.save(buffer, kind="pdf", scale=1, border=QUIET_ZONE)
    return PdfReader(io.BytesIO(buffer.getvalue())).pages[0]


def add_stamped_page(writer: PdfWriter, template_path: Path, qr: PageObject, box: Box) -> None:
    """Append a fresh copy of the template's first page with the QR in `box`."""
    # Re-read the template so every output page is an independent object
    # (merging into a shared page would stack all QRs on the same page).
    # The page is attached to the writer before merging, as pypdf requires.
    page = writer.add_page(PdfReader(template_path).pages[0])

    qr_size_pt = float(qr.mediabox.width)  # square, includes the quiet zone
    box_size_pt = box.size * MM_TO_PT
    scale = box_size_pt / qr_size_pt

    # Offset by the template's mediabox origin, which is not always (0, 0).
    tx = float(page.mediabox.left) + box.x * MM_TO_PT
    ty = float(page.mediabox.bottom) + box.y * MM_TO_PT

    page.merge_transformed_page(qr, Transformation().scale(scale, scale).translate(tx, ty))


def render_batch(tokens: list[str], base_url: str, template: Path, box: Box) -> bytes:
    """Build the whole PDF in memory: one page per token."""
    writer = PdfWriter()
    for token in tokens:
        add_stamped_page(writer, template, qr_page(f"{base_url}/s/{token}"), box)
    buffer = io.BytesIO()
    writer.write(buffer)
    return buffer.getvalue()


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

    def insert_tokens(self, cafe_id: str, tokens: list[str]) -> list[dict]:
        """Insert all tokens in ONE statement: the batch is all-or-nothing."""
        rows = [{"token": t, "cafe_id": cafe_id} for t in tokens]
        return self.request("POST", "/tokens?select=token,cafe_id,used_at", rows, "return=representation")


def create_batch(
    db: Supabase, cafe_id: str, count: int, render, attempts: int = 3
) -> tuple[list[str], bytes]:
    """Generate tokens, render their PDF, then insert them.

    Order matters: rendering happens BEFORE the insert, so a rendering error
    leaves no orphan tokens in the database; the PDF file is only written by
    the caller AFTER the insert, so a printed QR always has a DB row.
    A clash with an existing token is astronomically unlikely, but the
    database (token is the primary key) remains the final judge: on a clash
    the whole batch is regenerated.
    """
    for _ in range(attempts):
        tokens = new_tokens(count)
        pdf_bytes = render(tokens)
        try:
            inserted = db.insert_tokens(cafe_id, tokens)
        except urllib.error.HTTPError as exc:
            if exc.code == 409:  # unique violation: retry with fresh tokens
                continue
            raise
        # Sanity check: the DB stored exactly the tokens that were rendered.
        if sorted(row["token"] for row in inserted) != tokens:
            raise SystemExit("Inserted tokens do not match the rendered batch.")
        return tokens, pdf_bytes
    raise SystemExit("Could not insert a collision-free batch, aborting.")


# --- CLI --------------------------------------------------------------------


def main(argv: list[str] | None = None) -> int:
    # Café names are French: print UTF-8 even on a cp1252 Windows console.
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")

    parser = argparse.ArgumentParser(description="Generate a batch of QR coloring pages.")
    parser.add_argument("--cafe-id", required=True, help="cafes.id (uuid)")
    parser.add_argument("--count", required=True, type=int, help="number of tokens/pages")
    parser.add_argument("--template", required=True, type=Path, help="coloring PDF (A4 or A5)")
    parser.add_argument(
        "--base-url",
        default=None,
        help="public site, e.g. https://athar.tn (default: PUBLIC_BASE_URL from env)",
    )
    parser.add_argument("--box", type=parse_box, help='reserved square "X,Y,SIZE" in mm')
    parser.add_argument("--out", type=Path, help="output PDF (default: batch_<cafe>_<time>.pdf)")
    parser.add_argument("--env-file", type=Path, default=Path(".env.local"))
    args = parser.parse_args(argv)

    # Validate inputs before touching the database.
    if not UUID_RE.match(args.cafe_id):
        parser.error("--cafe-id must be a uuid")
    if not 1 <= args.count <= MAX_COUNT:
        parser.error(f"--count must be between 1 and {MAX_COUNT}")
    if not args.template.is_file():
        parser.error(f"template not found: {args.template}")

    env = load_env(args.env_file)
    base_url = (args.base_url or env.get("PUBLIC_BASE_URL") or "").rstrip("/")
    # QR links must be https: the scan page sets a Secure cookie.
    if not re.match(r"^https://[A-Za-z0-9.-]+(:\d+)?$", base_url):
        parser.error("--base-url (or PUBLIC_BASE_URL) must look like https://domain")

    # Check the template and resolve the reserved square first, so a bad
    # template never leaves orphan tokens in the database.
    template_page = PdfReader(args.template).pages[0]
    if template_page.get("/Rotate", 0) not in (0, None):
        raise SystemExit("Rotated template pages are not supported; export it unrotated.")
    fmt = detect_format(template_page) if args.box is None else "custom"
    box = args.box or FORMATS[fmt][1]

    supabase_url = env.get("NEXT_PUBLIC_SUPABASE_URL")
    service_key = env.get("SUPABASE_SERVICE_ROLE_KEY")
    if not supabase_url or not service_key:
        raise SystemExit("NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY missing.")
    db = Supabase(supabase_url, service_key)

    # Never print QR codes for a café that does not exist or is disabled.
    cafe = db.get_cafe(args.cafe_id)
    if cafe is None:
        raise SystemExit(f"No café with id {args.cafe_id}.")
    if not cafe["actif"]:
        raise SystemExit(f"Café {cafe['nom']!r} is inactive.")

    # Render in memory, insert into the DB, and only then write the file.
    tokens, pdf_bytes = create_batch(
        db,
        args.cafe_id,
        args.count,
        lambda batch: render_batch(batch, base_url, args.template, box),
    )

    out = args.out or Path(
        f"batch_{args.cafe_id[:8]}_{datetime.now().strftime('%Y%m%d_%H%M%S')}.pdf"
    )
    out.write_bytes(pdf_bytes)

    print(f"Café: {cafe['nom']} | format: {fmt} | box: {box}")
    print(f"Inserted {len(tokens)} token(s):")
    for token in tokens:
        print(f"  {base_url}/s/{token}")
    print(f"Wrote {len(tokens)} page(s) to {out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
