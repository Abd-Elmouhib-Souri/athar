// Progressive-enhancement controller for /boutique/[productId]
// (CSP: script-src 'self', zero inline scripts, zero inline style writes).
// Live-updates the COD price recap and Instagram DM message preview when
// quantity or the 12-pencils option changes, and copies the structured DM
// recap to clipboard with textarea fallback + toast feedback.
(function () {
  "use strict";

  var root = document.getElementById("product-checkout-root");
  if (!root) return;

  var PENCILS_PRICE = 6000;
  var DEFAULT_SHIPPING = 8000;
  var FREE_SHIPPING_THRESHOLD = 44000;
  var COPIED_MSG = "Message copié — collez-le dans le DM Athar";
  var FALLBACK_MSG =
    "Sélectionnez le récapitulatif ci-dessus pour le copier dans le DM Athar.";

  var title = root.getAttribute("data-product-title") || "";
  var format = root.getAttribute("data-product-format") || "Pack";
  var edition = root.getAttribute("data-product-edition") || "Classique";
  var unitPrice = parseInt(root.getAttribute("data-unit-price") || "0", 10) || 0;

  var qtyInput = document.getElementById("quantity");
  var pencilsCheckbox = document.getElementById("include_pencils");

  var subtotalLabelEl = document.getElementById("prod-subtotal-label");
  var subtotalValEl = document.getElementById("prod-subtotal-val");
  var discountRowEl = document.getElementById("prod-discount-row");
  var discountValEl = document.getElementById("prod-discount-val");
  var pencilsRowEl = document.getElementById("prod-pencils-row");
  var shippingValEl = document.getElementById("prod-shipping-val");
  var totalValEl = document.getElementById("prod-total-val");

  var previewEl = document.getElementById("ig-dm-preview-text");
  var copyBtn = document.getElementById("ig-dm-copy-btn");
  var dmLink = document.getElementById("ig-dm-link");
  var feedbackEl = document.getElementById("ig-dm-feedback");
  var toastEl = document.getElementById("dm-copy-toast");
  var toastTextEl = document.getElementById("dm-copy-toast-text");
  var toastCloseBtn = document.getElementById("dm-copy-toast-close");
  var toastTimer = null;

  function formatMillimes(m) {
    var safe = Math.max(0, Math.floor(m));
    var whole = Math.floor(safe / 1000);
    var rem = safe % 1000;
    if (rem === 0) return whole + " DT";
    var frac = String(rem);
    while (frac.length < 3) frac = "0" + frac;
    return whole + "," + frac + " DT";
  }

  function getQty() {
    var raw = qtyInput ? parseInt(qtyInput.value, 10) : 1;
    if (!raw || raw < 1) return 1;
    if (raw > 20) return 20;
    return raw;
  }

  function computeTotals() {
    var qty = getQty();
    var includePencils = Boolean(pencilsCheckbox && pencilsCheckbox.checked);
    var subtotal = unitPrice * qty;
    var discount =
      format === "Pack" && qty >= 3 ? Math.floor((subtotal * 10) / 100) : 0;
    var net = subtotal - discount;
    var shipping =
      (format === "Pack" && qty >= 2) || net >= FREE_SHIPPING_THRESHOLD
        ? 0
        : DEFAULT_SHIPPING;
    var pencils = includePencils ? PENCILS_PRICE : 0;
    var total = net + pencils + shipping;
    return {
      qty: qty,
      includePencils: includePencils,
      subtotal: subtotal,
      discount: discount,
      shipping: shipping,
      total: total,
    };
  }

  function buildInstagramMessage(t) {
    var lines = [
      "Bonjour Athar ! Je souhaite commander :",
      "• Marque : Athar (A4 · 160g)",
      "• Pack : " + title + " (" + formatMillimes(unitPrice) + ") × " + t.qty,
      "• Édition : " + edition,
    ];
    if (t.discount > 0) {
      lines.push("• Remise (-10 %) : -" + formatMillimes(t.discount));
    }
    if (t.includePencils) {
      lines.push("• Option crayons : +12 crayons de couleur (+6 DT)");
    }
    lines.push(
      t.shipping === 0
        ? "• Livraison : Gratuite (dès 2 packs ou Pack 15)"
        : "• Livraison : " +
            formatMillimes(t.shipping) +
            " (frais standards — gratuite dès 2 packs ou Pack 15)",
    );
    lines.push(
      "• Total estimé : " +
        formatMillimes(t.total) +
        " — Paiement à la livraison (Tunisie)",
    );
    return lines.join("\n");
  }

  function render() {
    var t = computeTotals();
    if (subtotalLabelEl) {
      subtotalLabelEl.textContent =
        "Sous-total (" + t.qty + " × " + formatMillimes(unitPrice) + ")";
    }
    if (subtotalValEl) subtotalValEl.textContent = formatMillimes(t.subtotal);

    if (discountRowEl) {
      var hasDiscount = t.discount > 0;
      discountRowEl.hidden = !hasDiscount;
      discountRowEl.classList.toggle("is-hidden", !hasDiscount);
    }
    if (discountValEl && t.discount > 0) {
      discountValEl.textContent = "-" + formatMillimes(t.discount);
    }

    if (pencilsRowEl) {
      pencilsRowEl.hidden = !t.includePencils;
      pencilsRowEl.classList.toggle("is-hidden", !t.includePencils);
    }

    if (shippingValEl) {
      shippingValEl.textContent =
        t.shipping === 0 ? "Gratuite" : formatMillimes(t.shipping);
      shippingValEl.classList.toggle("is-free", t.shipping === 0);
    }

    if (totalValEl) totalValEl.textContent = formatMillimes(t.total);

    if (previewEl) {
      previewEl.textContent = buildInstagramMessage(t);
    }
  }

  function fallbackCopy(text) {
    try {
      var ta = document.createElement("textarea");
      ta.className = "sr-copy-area";
      ta.setAttribute("readonly", "readonly");
      ta.value = text;
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      ta.setSelectionRange(0, text.length);
      var ok = document.execCommand("copy");
      document.body.removeChild(ta);
      return Boolean(ok);
    } catch {
      return false;
    }
  }

  function copyText(text, onDone) {
    if (
      navigator.clipboard &&
      typeof navigator.clipboard.writeText === "function" &&
      window.isSecureContext
    ) {
      navigator.clipboard.writeText(text).then(
        function () {
          onDone(true);
        },
        function () {
          onDone(fallbackCopy(text));
        },
      );
      return;
    }
    onDone(fallbackCopy(text));
  }

  function hideToast() {
    if (!toastEl) return;
    toastEl.hidden = true;
    toastEl.classList.add("is-hidden");
    if (toastTimer) {
      clearTimeout(toastTimer);
      toastTimer = null;
    }
  }

  function showFeedback(copied) {
    var msg = copied ? COPIED_MSG : FALLBACK_MSG;
    if (feedbackEl) {
      feedbackEl.textContent = msg;
      feedbackEl.hidden = false;
      feedbackEl.classList.remove("is-hidden");
    }
    if (toastEl && toastTextEl) {
      toastTextEl.textContent = msg;
      toastEl.hidden = false;
      toastEl.classList.remove("is-hidden");
      if (toastTimer) clearTimeout(toastTimer);
      toastTimer = setTimeout(hideToast, 4500);
    }
  }

  function triggerCopy() {
    var msg = buildInstagramMessage(computeTotals());
    if (previewEl) previewEl.textContent = msg;
    copyText(msg, showFeedback);
  }

  if (qtyInput) {
    qtyInput.addEventListener("input", render);
    qtyInput.addEventListener("change", render);
  }
  if (pencilsCheckbox) {
    pencilsCheckbox.addEventListener("change", render);
  }
  if (copyBtn) {
    copyBtn.addEventListener("click", triggerCopy);
  }
  if (dmLink) {
    dmLink.addEventListener("click", triggerCopy);
  }
  if (toastCloseBtn) {
    toastCloseBtn.addEventListener("click", hideToast);
  }

  render();
})();
