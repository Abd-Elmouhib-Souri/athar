// Progressive-enhancement controller for /boutique/pack-sur-mesure
// (CSP: script-src 'self', zero inline scripts, zero inline style writes).
(function () {
  "use strict";

  var root = document.getElementById("bundle-builder-root");
  if (!root) return;

  var PENCILS_PRICE = 6000;

  var TIERS = {
    5: {
      size: 5,
      code: "decouverte",
      name: "Pack Découverte",
      price: 24000,
      shipping: 8000,
      nextSize: 10,
      nextLabel: "Passer au Pack 10",
      upsellText:
        "Pack 5 feuilles complet ! Passez au Pack Duo (10 feuilles — 36 DT) ou retirez une planche.",
    },
    10: {
      size: 10,
      code: "duo",
      name: "Pack Duo",
      price: 36000,
      shipping: 8000,
      nextSize: 15,
      nextLabel: "Passer au Pack 15",
      upsellText:
        "Pack 10 feuilles complet ! Passez au Pack Atelier (15 feuilles — 49 DT, livraison gratuite) ou retirez une planche.",
    },
    15: {
      size: 15,
      code: "atelier",
      name: "Pack Atelier",
      price: 49000,
      shipping: 0,
      nextSize: null,
      nextLabel: "",
      upsellText:
        "Maximum atteint (15 feuilles). Pour une commande plus grande, contactez-nous sur Instagram.",
    },
  };

  var COPIED_MSG = "Message copié — collez-le dans le DM Athar";
  var FALLBACK_MSG =
    "Sélectionnez le récapitulatif ci-dessus pour le copier dans le DM Athar.";

  var igDmUrl = (root.getAttribute("data-ig-dm-url") || "").trim();
  var pencilsCheckbox = document.getElementById("include_pencils");
  var tierRadios = Array.prototype.slice.call(
    root.querySelectorAll('input[name="pack_size"]'),
  );
  var tierCards = Array.prototype.slice.call(root.querySelectorAll(".tier-card"));
  var filterButtons = Array.prototype.slice.call(
    root.querySelectorAll(".univ-pill"),
  );
  var sheetCards = Array.prototype.slice.call(root.querySelectorAll(".sheet-card"));
  var emptyFilterBox = document.getElementById("empty-filter-msg");

  var overflowAlert = document.getElementById("tier-overflow-alert");
  var overflowText = document.getElementById("tier-overflow-text");
  var upsellToast = document.getElementById("upsell-toast");
  var upsellToastText = document.getElementById("upsell-toast-text");
  var upsellToastActions = document.getElementById("upsell-toast-actions");
  var upsellCloseBtn = document.getElementById("upsell-toast-close");

  var progressBar = document.getElementById("bundle-progress");
  var progressLabel = document.getElementById("bundle-progress-label");
  var mobileStickyBar = document.getElementById("mobile-sticky-bar");
  var mobileProgressBar = document.getElementById("mobile-bundle-progress");
  var mobileProgressLabel = document.getElementById("mobile-progress-label");
  var mobileTotalLabel = document.getElementById("mobile-total-label");
  var mobileBarBtn = document.getElementById("mobile-bar-btn");
  var summarySection = document.getElementById("bundle-summary");

  var selectedListEl = document.getElementById("selected-items-list");
  var selectedEmptyEl = document.getElementById("selected-items-empty");
  var summaryTierEl = document.getElementById("summary-tier-label");
  var summarySubtotalEl = document.getElementById("summary-subtotal");
  var summaryPencilsRow = document.getElementById("summary-pencils-row");
  var summaryShippingEl = document.getElementById("summary-shipping");
  var summaryTotalEl = document.getElementById("summary-total");
  var submitBtn = document.getElementById("bundle-submit-btn");
  var dmPreviewEl = document.getElementById("ig-dm-preview-text");
  var dmCopyBtn = document.getElementById("ig-dm-copy-btn");
  var dmLink = document.getElementById("ig-dm-link");
  var dmFeedbackEl = document.getElementById("ig-dm-feedback");
  var copyToastEl = document.getElementById("dm-copy-toast");
  var copyToastTextEl = document.getElementById("dm-copy-toast-text");
  var copyToastCloseBtn = document.getElementById("dm-copy-toast-close");

  var state = {
    packSize: 10,
    includePencils: Boolean(pencilsCheckbox && pencilsCheckbox.checked),
    activeUniverse: "all",
    quantities: {},
    sheetsById: {},
    sheetOrder: [],
    toastTimer: null,
    copyToastTimer: null,
  };

  function formatMillimes(m) {
    var whole = Math.floor(m / 1000);
    var rem = m % 1000;
    if (rem === 0) return whole + " DT";
    var frac = String(rem);
    while (frac.length < 3) frac = "0" + frac;
    return whole + "," + frac + " DT";
  }

  function formatShipping(m) {
    return m <= 0 ? "Gratuite (0 DT)" : formatMillimes(m);
  }

  // Hydrate initial state from server-rendered DOM.
  tierRadios.forEach(function (radio) {
    if (radio.checked) {
      var parsed = parseInt(radio.value, 10);
      if (TIERS[parsed]) state.packSize = parsed;
    }
  });

  sheetCards.forEach(function (card) {
    var id = card.getAttribute("data-sheet-id");
    var title = card.getAttribute("data-sheet-title") || "";
    var universe = card.getAttribute("data-sheet-universe") || "cozy";
    var input = card.querySelector('input[data-role="sheet-qty"]');
    var qty = input ? parseInt(input.value, 10) || 0 : 0;
    if (qty < 0) qty = 0;
    if (qty > 15) qty = 15;
    if (id) {
      state.sheetOrder.push(id);
      state.sheetsById[id] = {
        id: id,
        title: title,
        universe: universe,
        card: card,
        input: input,
        badge: card.querySelector('[data-role="sheet-badge"]'),
        countEl: card.querySelector('[data-role="sheet-count"]'),
        minusBtn: card.querySelector('[data-action="minus"]'),
        plusBtn: card.querySelector('[data-action="plus"]'),
      };
      state.quantities[id] = qty;
    }
  });

  function getTotalCount() {
    var sum = 0;
    for (var i = 0; i < state.sheetOrder.length; i++) {
      sum += state.quantities[state.sheetOrder[i]] || 0;
    }
    return sum;
  }

  function getSelectedItems() {
    var items = [];
    for (var i = 0; i < state.sheetOrder.length; i++) {
      var id = state.sheetOrder[i];
      var q = state.quantities[id] || 0;
      if (q > 0) {
        items.push({
          id: id,
          title: state.sheetsById[id].title,
          universe: state.sheetsById[id].universe,
          quantity: q,
        });
      }
    }
    return items;
  }

  function hideToast() {
    if (!upsellToast) return;
    upsellToast.hidden = true;
    if (state.toastTimer) {
      clearTimeout(state.toastTimer);
      state.toastTimer = null;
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

  function hideCopyToast() {
    if (!copyToastEl) return;
    copyToastEl.hidden = true;
    copyToastEl.classList.add("is-hidden");
    if (state.copyToastTimer) {
      clearTimeout(state.copyToastTimer);
      state.copyToastTimer = null;
    }
  }

  function showCopyFeedback(copied) {
    var msg = copied ? COPIED_MSG : FALLBACK_MSG;
    if (dmFeedbackEl) {
      dmFeedbackEl.textContent = msg;
      dmFeedbackEl.hidden = false;
      dmFeedbackEl.classList.remove("is-hidden");
    }
    if (copyToastEl && copyToastTextEl) {
      copyToastTextEl.textContent = msg;
      copyToastEl.hidden = false;
      copyToastEl.classList.remove("is-hidden");
      if (state.copyToastTimer) clearTimeout(state.copyToastTimer);
      state.copyToastTimer = setTimeout(hideCopyToast, 4500);
    }
  }

  function detectBundleEdition(items) {
    if (!items.length) return "Classique";
    var hasVelours = false;
    var allVelours = true;
    for (var i = 0; i < items.length; i++) {
      if (items[i].universe === "velours") {
        hasVelours = true;
      } else {
        allVelours = false;
      }
    }
    if (allVelours) return "Velours";
    if (hasVelours) return "Mixte (Velours & Classique)";
    return "Classique";
  }

  function buildCurrentInstagramMessage() {
    var tier = TIERS[state.packSize] || TIERS[10];
    var items = getSelectedItems();
    var totalSelected = getTotalCount();
    var pencilsCost = state.includePencils ? PENCILS_PRICE : 0;
    var total = tier.price + pencilsCost + tier.shipping;
    var lines = [
      "Bonjour Athar ! Je souhaite commander un pack sur mesure :",
      "• Marque : Athar (A4 · 160g)",
      "• Pack : " +
        tier.name +
        " Sur-Mesure (" +
        tier.size +
        " planches — " +
        formatMillimes(tier.price) +
        ")",
      "• Édition : " + detectBundleEdition(items),
    ];
    if (items.length > 0) {
      lines.push("• Planches sélectionnées (" + totalSelected + "/" + tier.size + ") :");
      items.forEach(function (it) {
        lines.push("  - " + it.quantity + "× " + it.title);
      });
    } else {
      lines.push(
        "• Planches sélectionnées : 0/" +
          tier.size +
          " (sélection à finaliser en DM)",
      );
    }
    if (state.includePencils) {
      lines.push("• Option crayons : +12 crayons de couleur (+6 DT)");
    }
    lines.push(
      tier.shipping <= 0
        ? "• Livraison : Gratuite (dès 2 packs ou Pack 15)"
        : "• Livraison : " +
            formatMillimes(tier.shipping) +
            " (frais standards — gratuite dès 2 packs ou Pack 15)",
    );
    lines.push(
      "• Total estimé : " +
        formatMillimes(total) +
        " — Paiement à la livraison (Tunisie)",
    );
    return lines.join("\n");
  }

  function triggerInstagramCopy(customMsg) {
    var msg = customMsg || buildCurrentInstagramMessage();
    if (dmPreviewEl && !customMsg) dmPreviewEl.textContent = msg;
    copyText(msg, showCopyFeedback);
  }

  function showUpsellToast() {
    if (!upsellToast || !upsellToastText || !upsellToastActions) return;
    var tier = TIERS[state.packSize] || TIERS[10];
    upsellToastText.textContent = tier.upsellText;
    upsellToastActions.textContent = "";

    if (tier.nextSize && TIERS[tier.nextSize]) {
      var upBtn = document.createElement("button");
      upBtn.type = "button";
      upBtn.className = "toast-upgrade-btn";
      upBtn.textContent = tier.nextLabel;
      upBtn.addEventListener("click", function () {
        setPackSize(tier.nextSize);
        hideToast();
      });
      upsellToastActions.appendChild(upBtn);
    } else if (igDmUrl) {
      var igBtn = document.createElement("a");
      igBtn.className = "toast-ig-btn";
      igBtn.href = igDmUrl;
      igBtn.target = "_blank";
      igBtn.rel = "noopener noreferrer";
      igBtn.textContent = "Commander sur Instagram";
      igBtn.addEventListener("click", function () {
        triggerInstagramCopy(
          buildCurrentInstagramMessage() +
            "\n• Demande spéciale : commande supérieure à 15 feuilles.",
        );
      });
      upsellToastActions.appendChild(igBtn);
    }

    upsellToast.hidden = false;
    if (state.toastTimer) clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(hideToast, 7000);
  }

  function setPackSize(nextSize) {
    if (!TIERS[nextSize]) return;
    state.packSize = nextSize;
    tierRadios.forEach(function (radio) {
      radio.checked = parseInt(radio.value, 10) === nextSize;
    });
    renderAll();
  }

  function setSheetQty(id, nextQty) {
    var sheet = state.sheetsById[id];
    if (!sheet) return;
    var clamped = Math.max(0, Math.min(15, nextQty));
    state.quantities[id] = clamped;
    if (sheet.input) sheet.input.value = String(clamped);
    renderAll();
  }

  function applyUniverseFilter() {
    var visibleCount = 0;
    filterButtons.forEach(function (btn) {
      var key = btn.getAttribute("data-universe") || "all";
      var isActive = key === state.activeUniverse;
      btn.classList.toggle("active", isActive);
      btn.setAttribute("aria-pressed", isActive ? "true" : "false");
    });

    sheetCards.forEach(function (card) {
      var univ = card.getAttribute("data-sheet-universe") || "cozy";
      var show = state.activeUniverse === "all" || univ === state.activeUniverse;
      card.hidden = !show;
      if (show) visibleCount += 1;
    });

    if (emptyFilterBox) {
      emptyFilterBox.hidden = visibleCount > 0;
    }
  }

  function renderSelectedList(items) {
    if (!selectedListEl || !selectedEmptyEl) return;
    selectedListEl.textContent = "";
    if (items.length === 0) {
      selectedEmptyEl.hidden = false;
      selectedListEl.hidden = true;
      return;
    }
    selectedEmptyEl.hidden = true;
    selectedListEl.hidden = false;

    items.forEach(function (item) {
      var li = document.createElement("li");
      li.className = "sel-row";

      var labelSpan = document.createElement("span");
      labelSpan.className = "sel-title";
      labelSpan.setAttribute("dir", "auto");

      var qtyStrong = document.createElement("strong");
      qtyStrong.className = "sel-qty";
      qtyStrong.textContent = item.quantity + "× ";

      labelSpan.appendChild(qtyStrong);
      labelSpan.appendChild(document.createTextNode(item.title));

      var rmBtn = document.createElement("button");
      rmBtn.type = "button";
      rmBtn.className = "sel-remove";
      rmBtn.setAttribute("aria-label", "Retirer " + item.title);
      rmBtn.textContent = "×";
      rmBtn.addEventListener("click", function () {
        setSheetQty(item.id, 0);
      });

      li.appendChild(labelSpan);
      li.appendChild(rmBtn);
      selectedListEl.appendChild(li);
    });
  }

  function renderAll() {
    var tier = TIERS[state.packSize] || TIERS[10];
    var total = getTotalCount();
    var target = tier.size;
    var remaining = target - total;
    var items = getSelectedItems();
    var pencilsCost = state.includePencils ? PENCILS_PRICE : 0;

    // Update tier cards active state.
    tierCards.forEach(function (card) {
      var cardSize = parseInt(card.getAttribute("data-tier-size") || "0", 10);
      card.classList.toggle("is-selected", cardSize === target);
    });

    // Update each sheet card badge, counter, and stepper buttons.
    for (var i = 0; i < state.sheetOrder.length; i++) {
      var id = state.sheetOrder[i];
      var s = state.sheetsById[id];
      var q = state.quantities[id] || 0;
      s.card.classList.toggle("is-picked", q > 0);
      if (s.badge) {
        s.badge.hidden = q <= 0;
        s.badge.textContent = "×" + q;
      }
      if (s.countEl) s.countEl.textContent = String(q);
      if (s.minusBtn) s.minusBtn.disabled = q <= 0;
      if (s.plusBtn) {
        s.plusBtn.setAttribute("aria-disabled", total >= target ? "true" : "false");
        s.plusBtn.classList.toggle("at-limit", total >= target);
      }
    }

    // Update progress bars (desktop sticky + mobile fixed bar).
    var progressValue = Math.min(total, target);
    if (progressBar) {
      progressBar.max = target;
      progressBar.value = progressValue;
      progressBar.classList.toggle("is-complete", total === target);
      progressBar.classList.toggle("is-over", total > target);
    }
    if (mobileProgressBar) {
      mobileProgressBar.max = target;
      mobileProgressBar.value = progressValue;
      mobileProgressBar.classList.toggle("is-complete", total === target);
      mobileProgressBar.classList.toggle("is-over", total > target);
    }

    var statusMsg;
    var mobileMsg;
    if (remaining > 0) {
      statusMsg =
        total +
        " / " +
        target +
        " feuilles choisies — encore " +
        remaining +
        (remaining > 1 ? " feuilles" : " feuille") +
        " pour valider";
      mobileMsg = total + " / " + target + " feuilles";
    } else if (remaining === 0) {
      statusMsg =
        target + " / " + target + " feuilles choisies — Pack complet, prêt à commander";
      mobileMsg = target + " / " + target + " · Pack complet";
    } else {
      var excess = Math.abs(remaining);
      statusMsg =
        total +
        " / " +
        target +
        " feuilles choisies — retirez " +
        excess +
        (excess > 1 ? " feuilles" : " feuille") +
        " en trop";
      mobileMsg = total + " / " + target + " · -" + excess + " en trop";
    }

    if (progressLabel) progressLabel.textContent = statusMsg;
    if (mobileProgressLabel) mobileProgressLabel.textContent = mobileMsg;

    // Downsizing overflow alert.
    if (overflowAlert && overflowText) {
      if (total > target) {
        var over = total - target;
        overflowText.textContent =
          "Vous avez déjà sélectionné " +
          total +
          " feuilles pour ce pack de " +
          target +
          " feuilles. Retirez " +
          over +
          (over > 1 ? " feuilles" : " feuille") +
          " ou sélectionnez un palier supérieur.";
        overflowAlert.hidden = false;
      } else {
        overflowAlert.hidden = true;
      }
    }

    // Selected illustrations list.
    renderSelectedList(items);

    // Pricing breakdown (pencils never unlock free shipping).
    var grandTotal = tier.price + pencilsCost + tier.shipping;
    if (summaryTierEl) {
      summaryTierEl.textContent = tier.name + " (" + tier.size + " feuilles)";
    }
    if (summarySubtotalEl) summarySubtotalEl.textContent = formatMillimes(tier.price);
    if (summaryPencilsRow) {
      summaryPencilsRow.hidden = !state.includePencils;
      summaryPencilsRow.classList.toggle("is-hidden", !state.includePencils);
    }
    if (summaryShippingEl) {
      summaryShippingEl.textContent = formatShipping(tier.shipping);
      summaryShippingEl.classList.toggle("is-free", tier.shipping <= 0);
    }
    if (summaryTotalEl) summaryTotalEl.textContent = formatMillimes(grandTotal);
    if (mobileTotalLabel) mobileTotalLabel.textContent = formatMillimes(grandTotal);

    // Dynamic submit CTA button & mobile fixed bottom button.
    if (submitBtn) {
      if (remaining > 0) {
        submitBtn.disabled = true;
        submitBtn.textContent =
          "Ajoutez encore " +
          remaining +
          (remaining > 1 ? " feuilles" : " feuille");
      } else if (remaining < 0) {
        var extra = Math.abs(remaining);
        submitBtn.disabled = true;
        submitBtn.textContent =
          "Retirez " + extra + (extra > 1 ? " feuilles" : " feuille") + " en trop";
      } else {
        submitBtn.disabled = false;
        submitBtn.textContent =
          "Commander mon pack sur mesure (Paiement à la livraison)";
      }
    }

    if (mobileBarBtn) {
      if (remaining > 0) {
        mobileBarBtn.disabled = true;
        mobileBarBtn.textContent = "Encore " + remaining;
      } else if (remaining < 0) {
        mobileBarBtn.disabled = true;
        mobileBarBtn.textContent = "Retirer " + Math.abs(remaining);
      } else {
        mobileBarBtn.disabled = false;
        mobileBarBtn.textContent = "Valider";
      }
    }

    // Live structured Instagram DM recap preview.
    if (dmPreviewEl) {
      dmPreviewEl.textContent = buildCurrentInstagramMessage();
    }
  }

  // Bind tier radios.
  tierRadios.forEach(function (radio) {
    radio.addEventListener("change", function () {
      var parsed = parseInt(radio.value, 10);
      if (TIERS[parsed]) {
        hideToast();
        setPackSize(parsed);
      }
    });
  });

  // Bind universe filters.
  filterButtons.forEach(function (btn) {
    btn.addEventListener("click", function () {
      state.activeUniverse = btn.getAttribute("data-universe") || "all";
      applyUniverseFilter();
    });
  });

  // Bind sheet +/- tactile buttons.
  state.sheetOrder.forEach(function (id) {
    var s = state.sheetsById[id];
    if (s.minusBtn) {
      s.minusBtn.addEventListener("click", function () {
        var cur = state.quantities[id] || 0;
        if (cur > 0) {
          hideToast();
          setSheetQty(id, cur - 1);
        }
      });
    }
    if (s.plusBtn) {
      s.plusBtn.addEventListener("click", function () {
        var total = getTotalCount();
        var target = (TIERS[state.packSize] || TIERS[10]).size;
        if (total >= target) {
          showUpsellToast();
          return;
        }
        var cur = state.quantities[id] || 0;
        setSheetQty(id, cur + 1);
      });
    }
  });

  if (pencilsCheckbox) {
    pencilsCheckbox.addEventListener("change", function () {
      state.includePencils = Boolean(pencilsCheckbox.checked);
      renderAll();
    });
  }

  if (mobileBarBtn && summarySection) {
    mobileBarBtn.addEventListener("click", function () {
      if (mobileBarBtn.disabled) return;
      summarySection.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }

  // Hide the mobile sticky bar whenever the COD order card / submit CTA enters view.
  if (
    mobileStickyBar &&
    summarySection &&
    typeof IntersectionObserver === "function"
  ) {
    var stickyObserver = new IntersectionObserver(
      function (entries) {
        var visible = false;
        for (var i = 0; i < entries.length; i++) {
          if (entries[i].isIntersecting) {
            visible = true;
            break;
          }
        }
        mobileStickyBar.classList.toggle("is-hidden", visible);
      },
      { threshold: 0.05 },
    );
    stickyObserver.observe(summarySection);
  }

  if (dmCopyBtn) {
    dmCopyBtn.addEventListener("click", function () {
      triggerInstagramCopy();
    });
  }

  if (dmLink) {
    dmLink.addEventListener("click", function () {
      triggerInstagramCopy();
    });
  }

  if (copyToastCloseBtn) {
    copyToastCloseBtn.addEventListener("click", hideCopyToast);
  }

  if (upsellCloseBtn) {
    upsellCloseBtn.addEventListener("click", hideToast);
  }

  applyUniverseFilter();
  renderAll();
})();
