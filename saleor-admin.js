/* Freeternity.tech Merchant Admin — Homepage-Aligned Guided Shell
 * Design principles:
 *  - Calm, spacious, non-overwhelming workspace for non-technical Indian SMB owners
 *  - Guided 4-step launch path on Home (add products → design look → orders → share)
 *  - Progressive disclosure: Product Doctor, Forecast, Checklist, Shopify Import,
 *    CSV & Supplier Reorders tucked cleanly inside collapsible drawers
 *  - Deep navy sidebar + warm paper canvas matching Freeternity.tech Homepage
 *  - Global Command Palette (`/` and `Ctrl+K` / `Cmd+K`), Favorites/Pins, AI drawer
 *  - Honest live data only: reads real FastAPI endpoints, zero fabricated stats.
 */
(function () {
  "use strict";

  const NAV_GROUPS = [
    {
      label: "Start",
      items: [
        { id: "home", label: "Home", icon: "⌂", type: "home" },
        { id: "search", label: "Quick Search", icon: "⌕", type: "search", kbd: "/" },
      ],
    },
    {
      label: "My Store",
      items: [
        { id: "products", label: "Products", icon: "📦", type: "tab" },
        { id: "gallery", label: "Media Gallery", icon: "🖼", type: "tab" },
        { id: "widgets", label: "Design & Layout", icon: "🧩", type: "tab" },
        { id: "templates", label: "Themes (45)", icon: "🎨", type: "tab" },
      ],
    },
    {
      label: "Sales & Credit",
      items: [
        { id: "orders", label: "Orders", icon: "🧾", type: "tab", badgeId: "slOrdersBadge" },
        { id: "ledger", label: "Khata / Credit", icon: "📒", type: "tab" },
      ],
    },
    {
      label: "Grow & Tools",
      items: [
        { id: "xray", label: "Business X-Ray", icon: "🩻", type: "tab" },
        { id: "studio", label: "Insights & AI", icon: "📊", type: "tab" },
        { id: "insights", label: "Offers & Tips", icon: "💡", type: "tab" },
        { id: "growth", label: "Growth & APIs", icon: "🚀", type: "tab" },
        { id: "phase4", label: "GST & Wallet", icon: "🏛", type: "tab" },
        { id: "security", label: "Security", icon: "🔒", type: "link", href: "/auth" },
      ],
    },
  ];

  const FLAT_ITEMS = NAV_GROUPS.flatMap((g) => g.items);
  const PINS_KEY_BASE = "ft_sl_pins_v1";
  const COLLAPSE_KEY = "ft_sl_sidebar_collapsed";

  let shellMounted = false;
  let activeSection = "home";
  let productViewMode = "table";
  let cachedProducts = [];
  let cachedOrders = [];
  let cachedQueues = null;
  let cachedGst = null;
  let lastFocusedBeforeCmd = null;
  let cmdActiveIdx = 0;
  let forecastHomeSlot = null;

  function qs(sel, root) {
    return (root || document).querySelector(sel);
  }
  function qsa(sel, root) {
    return Array.from((root || document).querySelectorAll(sel));
  }
  function escHtml(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    }[c]));
  }
  function fmtInr(cents) {
    const val = (Number(cents) || 0) / 100;
    try {
      return new Intl.NumberFormat("en-IN", {
        style: "currency", currency: "INR", maximumFractionDigits: 0,
      }).format(val);
    } catch (_) {
      return "₹" + Math.round(val);
    }
  }
  function currentSlug() {
    const el = qs("#whoAmI");
    return (el && el.textContent ? el.textContent : "store").trim().toLowerCase().replace(/[^a-z0-9_-]/g, "");
  }
  function pinsKey() {
    return `${PINS_KEY_BASE}:${currentSlug() || "default"}`;
  }
  function readPins() {
    try {
      const raw = localStorage.getItem(pinsKey());
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (_) {
      return [];
    }
  }
  function savePins(pins) {
    try { localStorage.setItem(pinsKey(), JSON.stringify(pins)); } catch (_) {}
  }
  function togglePin(id) {
    const pins = readPins();
    const idx = pins.indexOf(id);
    if (idx >= 0) pins.splice(idx, 1);
    else pins.push(id);
    savePins(pins);
    renderSidebarNav();
  }

  async function apiGet(path) {
    const r = await fetch("/api" + path, { credentials: "same-origin" });
    if (!r.ok) throw new Error("HTTP " + r.status);
    return r.json();
  }

  function clickLegacyTab(tabId) {
    const tabBtn = qs(`.tabs[aria-label="Admin sections"] .tab[data-tab="${tabId}"]`);
    if (tabBtn) tabBtn.click();
  }

  function placeForecastCard(forHome) {
    const forecastCard = qs("#forecastCard");
    const wsGrid = qs(".ws-grid");
    if (!forecastCard) return;
    if (forHome) {
      if (forecastHomeSlot && forecastCard.parentNode !== forecastHomeSlot) {
        forecastHomeSlot.appendChild(forecastCard);
      }
      forecastCard.hidden = false;
    } else if (wsGrid && wsGrid.parentNode && forecastCard.parentNode !== wsGrid.parentNode) {
      wsGrid.parentNode.insertBefore(forecastCard, wsGrid);
    }
  }

  function setSection(id) {
    const item = FLAT_ITEMS.find((x) => x.id === id);
    if (item && item.type === "search") {
      openCmd();
      return;
    }
    if (item && item.type === "link" && item.href) {
      location.href = item.href;
      return;
    }
    activeSection = id;
    document.body.classList.remove("sl-mobile-nav-open");

    const homeBox = qs("#slHomeDashboard");
    const snapBar = qs(".ws-snap-bar");
    const setupCard = qs("#setupCard");
    const forecastCard = qs("#forecastCard");

    if (id === "home") {
      if (homeBox) homeBox.hidden = false;
      placeForecastCard(true);
      if (setupCard) setupCard.hidden = false;
      if (snapBar) snapBar.hidden = true;
      qsa("[data-pane]").forEach((p) => { p.hidden = true; });
    } else if (id === "gallery") {
      if (homeBox) homeBox.hidden = true;
      placeForecastCard(false);
      if (forecastCard) forecastCard.hidden = true;
      if (setupCard) setupCard.hidden = true;
      if (snapBar) snapBar.hidden = true;
      qsa("[data-pane]").forEach((p) => { p.hidden = p.dataset.pane !== "gallery"; });
      qsa('.tabs[aria-label="Admin sections"] .tab').forEach((t) =>
        t.setAttribute("aria-selected", t.dataset.tab === "gallery" ? "true" : "false")
      );
      const galleryPane = qs("#galleryPane");
      if (galleryPane) galleryPane.hidden = false;
      if (window.FTMediaGallery && typeof window.FTMediaGallery.refresh === "function") {
        window.FTMediaGallery.refresh();
      }
    } else {
      if (homeBox) homeBox.hidden = true;
      placeForecastCard(false);
      if (forecastCard) forecastCard.hidden = id !== "studio" && id !== "insights";
      if (setupCard) setupCard.hidden = true;
      if (snapBar) snapBar.hidden = !(id === "widgets" || id === "templates");
      clickLegacyTab(id);
    }

    const bc = qs("#slBreadcrumb");
    if (bc) bc.textContent = item ? item.label : "Home";

    qsa(".sl-nav-item").forEach((el) => {
      if (el.dataset.slNav === id) el.setAttribute("aria-current", "page");
      else el.removeAttribute("aria-current");
    });

    if (id === "home") refreshHomeWidgets();
  }

  function buildSidebarRow(item, pins, showPinBtn) {
    const isPinned = pins.includes(item.id);
    const badgeHtml = item.badgeId
      ? `<span class="sl-nav-badge" id="${item.badgeId}" hidden>0</span>`
      : "";
    const kbdHtml = item.kbd ? `<span class="sl-nav-kbd" aria-hidden="true">${escHtml(item.kbd)}</span>` : "";
    const pinBtn = showPinBtn && item.type !== "search" && item.id !== "home"
      ? `<button type="button" class="sl-pin-btn ${isPinned ? "is-pinned" : ""}" data-sl-pin="${escHtml(item.id)}" aria-label="${isPinned ? "Unpin" : "Pin"} ${escHtml(item.label)}" title="${isPinned ? "Unpin favorite" : "Pin to favorites"}">${isPinned ? "★" : "☆"}</button>`
      : "";
    return `
      <div class="sl-nav-row">
        <button type="button" class="sl-nav-item" data-sl-nav="${escHtml(item.id)}" ${activeSection === item.id ? 'aria-current="page"' : ""} title="${escHtml(item.label)}">
          <span class="sl-nav-ic" aria-hidden="true">${item.icon}</span>
          <span class="sl-nav-text">${escHtml(item.label)}</span>
          ${badgeHtml}${kbdHtml}
        </button>
        ${pinBtn}
      </div>`;
  }

  function renderSidebarNav() {
    const nav = qs("#slNav");
    if (!nav) return;
    const pins = readPins();
    const pinnedItems = pins
      .map((id) => FLAT_ITEMS.find((x) => x.id === id))
      .filter(Boolean);

    let html = "";
    if (pinnedItems.length) {
      html += `<div>
        <div class="sl-nav-group-label">★ Favorites</div>
        <div class="sl-nav-list">${pinnedItems.map((it) => buildSidebarRow(it, pins, true)).join("")}</div>
      </div>`;
    }
    html += NAV_GROUPS.map((g) => `
      <div>
        <div class="sl-nav-group-label">${escHtml(g.label)}</div>
        <div class="sl-nav-list">${g.items.map((it) => buildSidebarRow(it, pins, true)).join("")}</div>
      </div>`).join("");

    nav.innerHTML = html;
    nav.querySelectorAll("[data-sl-nav]").forEach((btn) => {
      btn.onclick = () => setSection(btn.dataset.slNav);
    });
    nav.querySelectorAll("[data-sl-pin]").forEach((btn) => {
      btn.onclick = (e) => {
        e.stopPropagation();
        togglePin(btn.dataset.slPin);
      };
    });
  }

  /* ---------- Command Palette (`/` or `Ctrl+K` / `Cmd+K`) ---------- */
  function buildCmdResults(query) {
    const q = (query || "").trim().toLowerCase();
    const entries = [];

    FLAT_ITEMS.filter((i) => i.type !== "search").forEach((i) => {
      entries.push({
        label: i.label, icon: i.icon, kind: "Section",
        action: () => setSection(i.id),
      });
    });

    const quickActions = [
      { label: "Add a new product", icon: "➕", kind: "Action", action: () => { setSection("products"); setTimeout(() => qs("#pName")?.focus(), 80); } },
      { label: "Import from Shopify URL", icon: "🛍", kind: "Action", action: () => {
        setSection("products");
        const det = qs("#slProdMoreTools"); if (det) det.open = true;
        setTimeout(() => qs("#impUrl")?.focus(), 100);
      }},
      { label: "Export inventory CSV", icon: "⬇", kind: "Action", action: () => { location.href = "/api/me/inventory/export.csv"; } },
      { label: "Save storefront snapshot", icon: "📸", kind: "Action", action: () => { qs("#wsSaveSnapBtn")?.click(); } },
      { label: "Toggle AI Store Manager", icon: "✨", kind: "Action", action: () => toggleInspector() },
      { label: "Open live storefront", icon: "↗", kind: "Store", action: () => { const a = qs("#viewStore"); if (a && a.href) window.open(a.href, "_blank", "noopener"); } },
    ];
    entries.push(...quickActions);

    cachedProducts.slice(0, 40).forEach((p) => {
      entries.push({
        label: `${p.name}${p.sku ? " · " + p.sku : ""} (${fmtInr(p.price_cents)})`,
        icon: "📦",
        kind: "Product",
        action: () => setSection("products"),
      });
    });
    cachedOrders.slice(0, 25).forEach((o) => {
      entries.push({
        label: `Order #${(o.id || "").slice(0, 8)} · ${o.customer_name || "Buyer"} (${fmtInr(o.total_cents)})`,
        icon: "🧾",
        kind: o.status || "Order",
        action: () => setSection("orders"),
      });
    });

    if (!q) return entries.slice(0, 14);
    return entries.filter((e) => (e.label + " " + e.kind).toLowerCase().includes(q)).slice(0, 18);
  }

  let currentCmdItems = [];
  function renderCmdList(query) {
    const list = qs("#slCmdList");
    if (!list) return;
    currentCmdItems = buildCmdResults(query);
    cmdActiveIdx = 0;
    if (!currentCmdItems.length) {
      list.innerHTML = `<div style="padding:18px;text-align:center;color:var(--sl-muted);font-size:.88rem">No matches found.</div>`;
      return;
    }
    list.innerHTML = currentCmdItems.map((it, idx) => `
      <button type="button" class="sl-cmd-item ${idx === 0 ? "is-active" : ""}" data-cmd-idx="${idx}">
        <span aria-hidden="true">${it.icon}</span>
        <span>${escHtml(it.label)}</span>
        <span class="sl-cmd-kind">${escHtml(it.kind)}</span>
      </button>`).join("");
    list.querySelectorAll("[data-cmd-idx]").forEach((btn) => {
      btn.onclick = () => runCmdIdx(Number(btn.dataset.cmdIdx));
    });
  }
  function runCmdIdx(idx) {
    const item = currentCmdItems[idx];
    closeCmd();
    if (item && typeof item.action === "function") item.action();
  }
  function openCmd() {
    const bd = qs("#slCmdBackdrop");
    if (!bd) return;
    lastFocusedBeforeCmd = document.activeElement;
    bd.hidden = false;
    const inp = qs("#slCmdInput");
    inp.value = "";
    renderCmdList("");
    inp.focus();
  }
  function closeCmd() {
    const bd = qs("#slCmdBackdrop");
    if (!bd || bd.hidden) return;
    bd.hidden = true;
    if (lastFocusedBeforeCmd && typeof lastFocusedBeforeCmd.focus === "function") {
      lastFocusedBeforeCmd.focus();
    }
  }

  function toggleInspector() {
    const open = document.body.classList.toggle("sl-inspector-open");
    const btn = qs("#slInspectorToggle");
    if (btn) {
      btn.classList.toggle("active", open);
      btn.setAttribute("aria-expanded", open ? "true" : "false");
    }
  }

  /* ---------- Calm Products Layout (Toolbar + Collapsible Advanced Tools) ---------- */
  function renderProductTiles() {
    const box = qs("#slProductTiles");
    if (!box) return;
    if (!cachedProducts.length) {
      box.innerHTML = `<p class="note">No products yet — add your first product above.</p>`;
      return;
    }
    box.innerHTML = cachedProducts.map((p) => {
      const stock = Number(p.stock) || 0;
      const pillCls = stock === 0 ? "err" : (stock <= 5 ? "warn" : "ok");
      const pillTxt = stock === 0 ? "Out of stock" : (stock <= 5 ? `Low: ${stock}` : `In stock: ${stock}`);
      return `
        <article class="sl-tile">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:6px">
            <span class="sl-tile-title">${escHtml(p.name)}</span>
            <span class="sl-pill ${pillCls}">${pillTxt}</span>
          </div>
          <div class="sl-tile-meta">${escHtml(p.category || "Uncategorized")}${p.sku ? " · SKU " + escHtml(p.sku) : ""}</div>
          <div class="sl-tile-price">${fmtInr(p.price_cents)}</div>
        </article>`;
    }).join("");
  }

  function declutterProductsPane() {
    const pane = qs('[data-pane="products"]');
    const list = qs("#productList");
    if (!pane || !list || qs("#slProdToolbar")) return;

    const shopifyBox = qs("#shopifyImportBox", pane);
    const csvBar = qs("#invExportCsvBtn", pane)?.parentElement || null;
    const csvBox = qs("#invCsvBox", pane);
    const reorderBox = qs("#reorderForm", pane)?.closest(".p1-box") || null;

    // Replace raw heading with calm toolbar + Table/Tiles toggle
    const yourHeading = qsa("h2", pane).find((h) => /your products/i.test(h.textContent || ""));
    const toolbar = document.createElement("div");
    toolbar.id = "slProdToolbar";
    toolbar.className = "sl-list-toolbar";
    toolbar.innerHTML = `
      <h2>Your products</h2>
      <div class="sl-view-switch" role="group" aria-label="Product list layout">
        <button type="button" class="sl-vs-btn" data-sl-pview="table" aria-pressed="true">☰ Table</button>
        <button type="button" class="sl-vs-btn" data-sl-pview="tiles" aria-pressed="false">▦ Tiles</button>
      </div>`;
    if (yourHeading) yourHeading.replaceWith(toolbar);
    else list.parentNode.insertBefore(toolbar, list);

    const tiles = document.createElement("div");
    tiles.id = "slProductTiles";
    tiles.className = "sl-tile-grid";
    tiles.hidden = true;
    list.parentNode.insertBefore(tiles, list.nextSibling);

    toolbar.querySelectorAll("[data-sl-pview]").forEach((btn) => {
      btn.onclick = () => {
        productViewMode = btn.dataset.slPview;
        toolbar.querySelectorAll("[data-sl-pview]").forEach((b) =>
          b.setAttribute("aria-pressed", b === btn ? "true" : "false")
        );
        list.hidden = productViewMode === "tiles";
        tiles.hidden = productViewMode !== "tiles";
        if (productViewMode === "tiles") renderProductTiles();
      };
    });

    // Tuck secondary advanced tools inside a clean collapsible disclosure
    const advancedNodes = [shopifyBox, csvBar, csvBox, reorderBox].filter(Boolean);
    if (advancedNodes.length) {
      const details = document.createElement("details");
      details.id = "slProdMoreTools";
      details.className = "sl-more-details";
      details.innerHTML = `
        <summary class="sl-more-summary">
          <span>
            Import, CSV &amp; Supplier Reorders
            <small> · Optional bulk tools (hidden to keep things simple)</small>
          </span>
          <span class="sl-more-caret" aria-hidden="true"><span class="sl-more-label"></span> <span class="sl-more-arrow">▾</span></span>
        </summary>
        <div class="sl-more-body" id="slProdMoreBody"></div>`;
      tiles.parentNode.insertBefore(details, tiles.nextSibling);
      const body = qs("#slProdMoreBody", details);
      advancedNodes.forEach((n) => body.appendChild(n));
      if (shopifyBox) shopifyBox.style.marginTop = "0";
      if (reorderBox) reorderBox.style.marginTop = "0";
    }
  }

  /* ---------- Sync Live Storefront Link (may populate asynchronously) ---------- */
  function syncLiveStoreLinks() {
    const legacyLink = qs("#viewStore");
    const href = legacyLink && legacyLink.getAttribute("href");
    if (!href) return;
    const topLink = qs("#slTopViewStore");
    if (topLink) topLink.setAttribute("href", href);
    const heroLink = qs("#slHeroViewStore");
    if (heroLink) heroLink.setAttribute("href", href);
    const urlText = (qs("#storeUrl")?.textContent || "").trim();
    const footUrl = qs("#slFootUrl");
    if (footUrl && urlText) footUrl.textContent = urlText;
  }

  /* ---------- Live Home Dashboard & Guided 4-Step Launch Path ---------- */
  async function refreshHomeWidgets() {
    syncLiveStoreLinks();
    try {
      const [prods, orders, queues, gst] = await Promise.all([
        apiGet("/products").catch(() => []),
        apiGet("/orders").catch(() => []),
        apiGet("/me/orders/queues?queue=all&limit=50").catch(() => null),
        apiGet("/me/gst/wallet-summary").catch(() => null),
      ]);
      cachedProducts = Array.isArray(prods) ? prods : (prods.items || []);
      cachedOrders = Array.isArray(orders) ? orders : (orders.items || []);
      cachedQueues = queues;
      cachedGst = gst;

      const revenue = cachedOrders
        .filter((o) => o.status !== "cancelled")
        .reduce((acc, o) => acc + (Number(o.total_cents) || 0), 0);
      const lowStock = cachedProducts.filter((p) => (Number(p.stock) || 0) <= 5);
      const outStock = cachedProducts.filter((p) => (Number(p.stock) || 0) === 0);
      const noSku = cachedProducts.filter((p) => !(p.sku || "").trim());
      const noDesc = cachedProducts.filter((p) => !(p.description || "").trim());
      const noPhoto = cachedProducts.filter((p) => !p.image_asset_id && !(p.attributes && p.attributes.image_url));

      const qCounts = (queues && queues.counts) || {};
      const toFulfill =
        (qCounts.new || cachedOrders.filter((o) => o.status === "new").length) +
        (qCounts.confirmed || 0) +
        (qCounts.packed || 0);

      // Update sidebar Orders badge
      const badge = qs("#slOrdersBadge");
      if (badge) {
        badge.textContent = String(toFulfill);
        badge.hidden = toFulfill <= 0;
      }

      // Dynamic friendly Hero CTA
      const heroBtn = qs("#slHeroPrimaryBtn");
      const heroSub = qs("#slHeroSub");
      const heroKicker = qs("#slHeroKicker");
      if (heroBtn) {
        if (cachedProducts.length === 0) {
          heroBtn.textContent = "Add First Product →";
          heroBtn.dataset.heroAction = "add-product";
          if (heroSub) heroSub.textContent = "Follow the 4 simple steps below to get your store ready — no coding or design skills needed.";
        } else {
          heroBtn.textContent = "Design Your Store →";
          heroBtn.dataset.heroAction = "builder";
          if (heroSub) heroSub.textContent = `You have ${cachedProducts.length} product(s) ready. Preview your storefront anytime or keep adding items.`;
        }
      }
      if (heroKicker) {
        const hasProds = cachedProducts.length > 0;
        heroKicker.textContent = hasProds ? "● Catalog Ready · Setup" : "● Getting Started";
        heroKicker.classList.toggle("is-live", hasProds);
      }

      // Update Step 1 (Products) & Step 3 (Orders) honestly from real DB counts
      const step1 = qs("#slStep1");
      const step1Pill = qs("#slStep1Pill");
      if (step1 && step1Pill) {
        const done = cachedProducts.length > 0;
        step1.classList.toggle("is-done", done);
        step1Pill.className = `sl-pill ${done ? "ok" : "neutral"}`;
        step1Pill.textContent = done ? `✓ ${cachedProducts.length} added` : "Start here";
      }
      const step3Pill = qs("#slStep3Pill");
      if (step3Pill) {
        step3Pill.className = `sl-pill ${toFulfill > 0 ? "warn" : "neutral"}`;
        step3Pill.textContent = toFulfill > 0 ? `${toFulfill} to pack` : `${cachedOrders.length} orders`;
      }

      // KPI Cards
      const kRev = qs("#slKpiRev"); if (kRev) kRev.textContent = fmtInr(revenue);
      const kRevSub = qs("#slKpiRevSub"); if (kRevSub) kRevSub.textContent = cachedOrders.length ? `${cachedOrders.length} total order(s)` : "Orders appear here live";
      const kCat = qs("#slKpiCatalog"); if (kCat) kCat.textContent = String(cachedProducts.length);
      const kCatSub = qs("#slKpiCatalogSub"); if (kCatSub) kCatSub.textContent = cachedProducts.length === 0 ? "Add your first item" : (lowStock.length ? `${lowStock.length} low/out of stock` : "All stock healthy");
      const kOrd = qs("#slKpiOrders"); if (kOrd) kOrd.textContent = String(toFulfill);
      const kOrdSub = qs("#slKpiOrdersSub"); if (kOrdSub) kOrdSub.textContent = toFulfill ? `${qCounts.new || 0} new awaiting confirmation` : "All caught up";
      const kGst = qs("#slKpiGst"); if (kGst) kGst.textContent = gst ? fmtInr(gst.tax_cents) : "₹0";
      const kGstSub = qs("#slKpiGstSub"); if (kGstSub) kGstSub.textContent = gst && gst.source_order_count ? `${gst.source_order_count} invoiced order(s)` : "Auto-calculated on invoices";

      // Product Doctor (inside collapsible drawer)
      const docEl = qs("#slProductDoctor");
      if (docEl) {
        const checks = [
          { label: "Out-of-stock products", count: outStock.length, sev: outStock.length ? "err" : "ok" },
          { label: "Low stock (≤ 5 units)", count: lowStock.length, sev: lowStock.length ? "warn" : "ok" },
          { label: "Missing product photo", count: noPhoto.length, sev: noPhoto.length ? "warn" : "ok" },
          { label: "Missing SKU code", count: noSku.length, sev: noSku.length ? "warn" : "ok" },
          { label: "Missing description", count: noDesc.length, sev: noDesc.length ? "warn" : "ok" },
        ];
        docEl.innerHTML = checks.map((c) => `
          <li>
            <span>${escHtml(c.label)}</span>
            <span class="sl-pill ${c.sev}">${c.count === 0 ? "✓ Good" : c.count + " to review"}</span>
          </li>`).join("");
      }

      // Order Alerts (inside collapsible drawer)
      const alertEl = qs("#slOrderAlerts");
      if (alertEl) {
        const cancelled = cachedOrders.filter((o) => o.status === "cancelled").length;
        const unpaid = cachedOrders.filter((o) => o.payment_status === "unpaid" && o.status !== "cancelled").length;
        const alerts = [
          { label: "New orders awaiting action", count: qCounts.new || cachedOrders.filter((o) => o.status === "new").length, sev: toFulfill > 0 ? "warn" : "ok" },
          { label: "Unpaid active orders (COD/Pending)", count: unpaid, sev: unpaid > 0 ? "warn" : "ok" },
          { label: "Cancelled orders", count: cancelled, sev: cancelled > 0 ? "err" : "ok" },
        ];
        alertEl.innerHTML = alerts.map((a) => `
          <li>
            <span>${escHtml(a.label)}</span>
            <span class="sl-pill ${a.sev}">${a.count}</span>
          </li>`).join("");
      }

      if (productViewMode === "tiles") renderProductTiles();
    } catch (_) {}
  }

  function mountShell() {
    if (shellMounted) return;
    const appCard = qs("#appCard");
    if (!appCard || appCard.hidden) return;
    shellMounted = true;
    document.body.classList.add("sl-enhanced", "sl-app-active");

    const who = (qs("#whoAmI")?.textContent || "Merchant").trim();
    const storeDisplayName = who.split("·")[0].trim() || who;
    const storeUrl = (qs("#storeUrl")?.textContent || "").trim();
    const liveHref = qs("#viewStore")?.getAttribute("href") || "/";
    const initial = (storeDisplayName.charAt(0) || "F").toUpperCase();

    const shell = document.createElement("div");
    shell.className = "sl-shell";
    shell.id = "slShell";
    if (localStorage.getItem(COLLAPSE_KEY) === "1") shell.classList.add("is-collapsed");

    shell.innerHTML = `
      <div class="sl-drawer-backdrop" id="slDrawerBackdrop" aria-hidden="true"></div>
      <aside class="sl-sidebar" aria-label="Store administration sidebar">
        <div class="sl-side-head">
          <a class="sl-logo" href="/" title="Freeternity.tech home">
            <span class="sl-logo-mark" aria-hidden="true">F</span>
            <span class="sl-logo-text">freeternity<small>.tech</small></span>
          </a>
          <button type="button" class="sl-collapse-btn" id="slCollapseBtn" aria-label="Toggle sidebar width" title="Collapse / expand sidebar">⇄</button>
        </div>
        <nav class="sl-nav" id="slNav" aria-label="Store sections"></nav>
        <div class="sl-side-foot">
          <span class="sl-avatar" aria-hidden="true">${escHtml(initial)}</span>
          <div class="sl-user-meta">
            <strong>${escHtml(storeDisplayName)}</strong>
            <span id="slFootUrl">${escHtml(storeUrl || "Merchant Admin")}</span>
          </div>
        </div>
      </aside>
      <div class="sl-main">
        <header class="sl-topbar">
          <button type="button" class="sl-burger" id="slBurgerBtn" aria-label="Open navigation menu">☰</button>
          <span class="sl-breadcrumb" id="slBreadcrumb">Home</span>
          <button type="button" class="sl-search-trigger" id="slSearchTrigger" aria-label="Search or jump to section (Press / or Ctrl+K)">
            <span aria-hidden="true">⌕</span>
            <span class="sl-search-label">Find a product, order, or tool…</span>
            <span class="sl-nav-kbd" aria-hidden="true">/</span>
          </button>
          <div class="sl-top-actions">
            <button type="button" class="sl-top-btn" id="slInspectorToggle" aria-expanded="false" title="Open AI Store Manager">
              <span aria-hidden="true">✨</span><span class="sl-btn-label">AI Help</span>
            </button>
            <button type="button" class="sl-top-btn" id="slCopyStoreBtn" title="Copy storefront link">
              <span aria-hidden="true">⧉</span><span class="sl-btn-label">Share link</span>
            </button>
            <a class="sl-top-btn primary" id="slTopViewStore" href="${escHtml(liveHref)}" target="_blank" rel="noopener">
              <span class="sl-btn-label">View store</span><span aria-hidden="true">↗</span>
            </a>
            <button type="button" class="sl-top-btn" id="slSignOutBtn" title="Sign out">
              <span aria-hidden="true">⎋</span><span class="sl-btn-label">Sign out</span>
            </button>
          </div>
        </header>
        <div class="sl-content" id="slContent"></div>
      </div>

      <!-- Command Palette Modal -->
      <div class="sl-cmd-backdrop" id="slCmdBackdrop" hidden role="dialog" aria-modal="true" aria-label="Quick search and command palette">
        <div class="sl-cmd">
          <div class="sl-cmd-head">
            <span aria-hidden="true" style="color:var(--sl-muted);font-size:1.1rem">⌕</span>
            <input type="text" class="sl-cmd-input" id="slCmdInput" placeholder="Jump to Products, Design, Orders, or search…" autocomplete="off" aria-label="Search commands">
            <button type="button" class="sl-top-btn" id="slCmdClose" aria-label="Close search">Esc</button>
          </div>
          <div class="sl-cmd-list" id="slCmdList" role="listbox"></div>
          <div class="sl-cmd-foot">
            <span>↑↓ Navigate · Enter Open · Esc Close</span>
            <span>Quick Jump</span>
          </div>
        </div>
      </div>`;

    document.body.insertBefore(shell, document.body.firstChild);
    const contentHost = qs("#slContent");
    contentHost.appendChild(appCard);

    // Build calm, guided Home Dashboard
    const home = document.createElement("section");
    home.id = "slHomeDashboard";
    home.className = "sl-home";
    home.setAttribute("aria-label", "Store overview dashboard");
    home.innerHTML = `
      <div class="sl-hero">
        <div class="sl-hero-copy">
          <span class="sl-hero-kicker" id="slHeroKicker">● Getting Started</span>
          <h2>Namaste, ${escHtml(storeDisplayName)} — welcome to your store.</h2>
          <p id="slHeroSub">Follow the 4 simple steps below to launch cleanly. No coding, no cluttered dashboards.</p>
        </div>
        <div class="sl-hero-actions">
          <button type="button" class="sl-hero-cta" id="slHeroPrimaryBtn" data-hero-action="add-product">Add First Product →</button>
          <a class="sl-hero-ghost" id="slHeroViewStore" href="${escHtml(liveHref)}" target="_blank" rel="noopener">Preview Store ↗</a>
        </div>
      </div>

      <div>
        <div class="sl-section-head">
          <h3>Launch your store in 4 easy steps</h3>
          <span>Click any step — everything saves automatically</span>
        </div>
        <div class="sl-steps-grid">
          <button type="button" class="sl-step-card" id="slStep1" data-sl-qa="add-product">
            <div class="sl-step-top">
              <span class="sl-step-num">1</span>
              <span class="sl-pill neutral" id="slStep1Pill">Start here</span>
            </div>
            <span class="sl-step-title">Add your products</span>
            <span class="sl-step-desc">Upload photos from your phone, set your rupee price, and track stock.</span>
            <span class="sl-step-cta">Go to Products →</span>
          </button>
          <button type="button" class="sl-step-card" data-sl-jump="widgets">
            <div class="sl-step-top">
              <span class="sl-step-num">2</span>
              <span class="sl-pill neutral">28 blocks</span>
            </div>
            <span class="sl-step-title">Design your storefront</span>
            <span class="sl-step-desc">Pick from 45 ready looks and drag banners, grids, and FAQs into place.</span>
            <span class="sl-step-cta">Open Layout Builder →</span>
          </button>
          <button type="button" class="sl-step-card" data-sl-jump="orders">
            <div class="sl-step-top">
              <span class="sl-step-num">3</span>
              <span class="sl-pill neutral" id="slStep3Pill">Ready</span>
            </div>
            <span class="sl-step-title">Orders &amp; SMS alerts</span>
            <span class="sl-step-desc">Confirm, pack, and ship orders — customers stay informed at every step.</span>
            <span class="sl-step-cta">View Orders →</span>
          </button>
          <button type="button" class="sl-step-card" data-sl-qa="copy-link">
            <div class="sl-step-top">
              <span class="sl-step-num">4</span>
              <span class="sl-pill neutral">Share</span>
            </div>
            <span class="sl-step-title">Share on WhatsApp</span>
            <span class="sl-step-desc">Copy your store link for Instagram bio, WhatsApp status, and regular buyers.</span>
            <span class="sl-step-cta">Copy Store Link →</span>
          </button>
        </div>
      </div>

      <div>
        <div class="sl-section-head">
          <h3>Today at a glance</h3>
          <span>Live numbers from your store</span>
        </div>
        <div class="sl-kpi-grid">
          <div class="sl-kpi-card">
            <span class="sl-kpi-label">Total Sales</span>
            <span class="sl-kpi-value" id="slKpiRev">—</span>
            <span class="sl-kpi-sub" id="slKpiRevSub">Checking live orders…</span>
          </div>
          <div class="sl-kpi-card">
            <span class="sl-kpi-label">Products Added</span>
            <span class="sl-kpi-value" id="slKpiCatalog">—</span>
            <span class="sl-kpi-sub" id="slKpiCatalogSub">Checking catalog…</span>
          </div>
          <div class="sl-kpi-card">
            <span class="sl-kpi-label">Orders To Pack</span>
            <span class="sl-kpi-value" id="slKpiOrders">—</span>
            <span class="sl-kpi-sub" id="slKpiOrdersSub">Checking queue…</span>
          </div>
          <div class="sl-kpi-card">
            <span class="sl-kpi-label">Est. GST Recorded</span>
            <span class="sl-kpi-value" id="slKpiGst">—</span>
            <span class="sl-kpi-sub" id="slKpiGstSub">Auto-calculated on invoices</span>
          </div>
        </div>
      </div>

      <details class="sl-more-details" id="slHomeMore">
        <summary class="sl-more-summary">
          <span>
            More store insights, Product Doctor &amp; setup tools
            <small> · Open only when you want extra detail</small>
          </span>
          <span class="sl-more-caret" aria-hidden="true"><span class="sl-more-label"></span> <span class="sl-more-arrow">▾</span></span>
        </summary>
        <div class="sl-more-body">
          <div class="sl-widgets-grid">
            <div class="sl-widget">
              <div class="sl-widget-head">
                <h3>🩺 Product Doctor</h3>
                <button type="button" class="sl-top-btn" data-sl-jump="products">Manage →</button>
              </div>
              <ul class="sl-health-list" id="slProductDoctor">
                <li><span>Scanning your catalog…</span></li>
              </ul>
            </div>
            <div class="sl-widget">
              <div class="sl-widget-head">
                <h3>🔔 Order Alerts</h3>
                <button type="button" class="sl-top-btn" data-sl-jump="orders">Open Orders →</button>
              </div>
              <ul class="sl-health-list" id="slOrderAlerts">
                <li><span>Checking active orders…</span></li>
              </ul>
            </div>
            <div class="sl-widget">
              <div class="sl-widget-head">
                <h3>⚡ Quick Shortcuts</h3>
              </div>
              <div class="sl-qa-grid">
                <button type="button" class="sl-qa-btn" data-sl-qa="add-product">➕ Add Product</button>
                <button type="button" class="sl-qa-btn" data-sl-qa="shopify-import">🛍 Import Shopify URL</button>
                <button type="button" class="sl-qa-btn" data-sl-qa="themes">🎨 Browse 45 Themes</button>
                <button type="button" class="sl-qa-btn" data-sl-qa="csv">⬇ Export Inventory CSV</button>
                <button type="button" class="sl-qa-btn" data-sl-qa="ai">✨ Open AI Help</button>
                <button type="button" class="sl-qa-btn" data-sl-jump="ledger">📒 Khata / Credit</button>
              </div>
            </div>
            <div class="sl-widget">
              <div class="sl-widget-head">
                <h3>📊 More Workspace Tools</h3>
                <button type="button" class="sl-top-btn" data-sl-jump="phase4">GST &amp; Wallet →</button>
              </div>
              <ul class="sl-health-list">
                <li><span>Leads, BI &amp; Analytics</span><button type="button" class="sl-top-btn" data-sl-jump="studio">Open</button></li>
                <li><span>Offers &amp; Growth Tips</span><button type="button" class="sl-top-btn" data-sl-jump="insights">Open</button></li>
                <li><span>New 3-Col Admin (Beta)</span><a class="sl-top-btn" href="/admin-v2">Open ✨</a></li>
                <li><span>Security &amp; Sessions</span><a class="sl-top-btn" href="/auth">Manage</a></li>
              </ul>
            </div>
          </div>
          <div id="slForecastHomeSlot"></div>
          <div id="slSetupHomeSlot"></div>
        </div>
      </details>`;
    // Explicitly mark legacy duplicate header card so it stays hidden reliably in all browsers
    const legacyTop = qs("#whoAmI", appCard)?.closest(".card");
    if (legacyTop) legacyTop.classList.add("sl-legacy-topbar");

    appCard.insertBefore(home, appCard.firstChild);

    // Move Forecast & Setup Checklist into the collapsible disclosure cleanly (keeps all IDs/listeners!)
    forecastHomeSlot = qs("#slForecastHomeSlot", home);
    const setupSlot = qs("#slSetupHomeSlot", home);
    const setupCard = qs("#setupCard");
    if (setupCard && setupSlot) setupSlot.appendChild(setupCard);

    renderSidebarNav();
    declutterProductsPane();

    // Wire merchant self-service Store Name & Contact editor (PATCH /api/me/store)
    const spForm = qs("#storeProfileForm");
    if (spForm) {
      apiGet("/me").then((m) => {
        const spn = qs("#spName"); if (spn && m.tenant_name) spn.value = m.tenant_name;
        const spp = qs("#spPhone"); if (spp && m.contact_phone) spp.value = m.contact_phone;
      }).catch(() => {});
      spForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const resEl = qs("#spResult");
        const nameVal = (qs("#spName")?.value || "").trim();
        const phoneVal = (qs("#spPhone")?.value || "").trim();
        if (nameVal.length < 2) { if (resEl) resEl.textContent = "Enter at least 2 characters."; return; }
        const csrfMatch = document.cookie.match(/(?:^|;\s*)ft_csrf=([^;]+)/);
        const csrf = csrfMatch ? decodeURIComponent(csrfMatch[1]) : "";
        if (resEl) resEl.textContent = "Saving…";
        try {
          const r = await fetch("/api/me/store", {
            method: "PATCH",
            credentials: "same-origin",
            headers: { "Content-Type": "application/json", ...(csrf ? { "X-CSRF-Token": csrf } : {}) },
            body: JSON.stringify({ name: nameVal, contact_phone: phoneVal }),
          });
          const data = await r.json().catch(() => ({}));
          if (!r.ok) throw new Error(data.detail || "Could not update store name.");
          const whoEl = qs("#whoAmI");
          if (whoEl && whoEl.textContent) {
            const parts = whoEl.textContent.split("·");
            parts[0] = data.name + " ";
            whoEl.textContent = parts.join("·").trim();
          }
          const heroH2 = qs(".sl-hero h2");
          if (heroH2) heroH2.textContent = `Namaste, ${data.name} — welcome to your store.`;
          const footStrong = qs(".sl-user-meta strong");
          if (footStrong) footStrong.textContent = data.name;
          const avatarEl = qs(".sl-avatar");
          if (avatarEl) avatarEl.textContent = (data.name.charAt(0) || "F").toUpperCase();
          if (resEl) resEl.textContent = `✓ Saved as "${data.name}"`;
        } catch (err) {
          if (resEl) resEl.textContent = err instanceof Error ? err.message : "Could not save.";
        }
      });
    }

    // Wire shell interactions
    qs("#slCollapseBtn").onclick = () => {
      const collapsed = shell.classList.toggle("is-collapsed");
      try { localStorage.setItem(COLLAPSE_KEY, collapsed ? "1" : "0"); } catch (_) {}
    };
    qs("#slBurgerBtn").onclick = () => document.body.classList.toggle("sl-mobile-nav-open");
    qs("#slDrawerBackdrop").onclick = () => document.body.classList.remove("sl-mobile-nav-open");
    qs("#slSearchTrigger").onclick = openCmd;
    qs("#slInspectorToggle").onclick = toggleInspector;
    qs("#slCopyStoreBtn").onclick = () => qs("#copyStoreBtn")?.click();
    qs("#slSignOutBtn").onclick = () => qs("#logoutBtn")?.click();
    qs("#slCmdClose").onclick = closeCmd;
    qs("#slCmdBackdrop").onclick = (e) => { if (e.target === qs("#slCmdBackdrop")) closeCmd(); };

    qs("#slHeroPrimaryBtn").onclick = (e) => {
      const act = e.currentTarget.dataset.heroAction;
      if (act === "builder") setSection("widgets");
      else { setSection("products"); setTimeout(() => qs("#pName")?.focus(), 80); }
    };

    qs("#slCmdInput").addEventListener("input", (e) => renderCmdList(e.target.value));
    qs("#slCmdInput").addEventListener("keydown", (e) => {
      const rows = qsa(".sl-cmd-item", qs("#slCmdList"));
      if (e.key === "ArrowDown") {
        e.preventDefault();
        cmdActiveIdx = Math.min(cmdActiveIdx + 1, Math.max(0, rows.length - 1));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        cmdActiveIdx = Math.max(cmdActiveIdx - 1, 0);
      } else if (e.key === "Enter") {
        e.preventDefault();
        runCmdIdx(cmdActiveIdx);
        return;
      } else if (e.key === "Escape") {
        e.preventDefault();
        closeCmd();
        return;
      }
      rows.forEach((r, i) => r.classList.toggle("is-active", i === cmdActiveIdx));
      rows[cmdActiveIdx]?.scrollIntoView({ block: "nearest" });
    });

    home.querySelectorAll("[data-sl-jump]").forEach((b) => {
      b.onclick = () => setSection(b.dataset.slJump);
    });
    home.querySelectorAll("[data-sl-qa]").forEach((b) => {
      b.onclick = () => {
        const qa = b.dataset.slQa;
        if (qa === "add-product") { setSection("products"); setTimeout(() => qs("#pName")?.focus(), 80); }
        else if (qa === "shopify-import") {
          setSection("products");
          const det = qs("#slProdMoreTools"); if (det) det.open = true;
          setTimeout(() => qs("#impUrl")?.focus(), 100);
        } else if (qa === "builder") setSection("widgets");
        else if (qa === "themes") setSection("templates");
        else if (qa === "csv") location.href = "/api/me/inventory/export.csv";
        else if (qa === "ai") toggleInspector();
        else if (qa === "copy-link") qs("#copyStoreBtn")?.click();
      };
    });

    // Global hotkeys (`/` and `Ctrl+K` / `Cmd+K` and `Escape`)
    document.addEventListener("keydown", (e) => {
      const tag = (document.activeElement && document.activeElement.tagName) || "";
      const typing = ["INPUT", "TEXTAREA", "SELECT"].includes(tag) || (document.activeElement && document.activeElement.isContentEditable);
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        openCmd();
        return;
      }
      if (e.key === "/" && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        openCmd();
        return;
      }
      if (e.key === "Escape") {
        if (!qs("#slCmdBackdrop").hidden) closeCmd();
        else if (document.body.classList.contains("sl-inspector-open")) toggleInspector();
        else if (document.body.classList.contains("sl-mobile-nav-open")) document.body.classList.remove("sl-mobile-nav-open");
      }
    });

    // Land on calm guided Home view
    setSection("home");
    setTimeout(syncLiveStoreLinks, 600);
  }

  // Wait for existing admin.html boot() to unhide #appCard
  function watchAuthState() {
    const appCard = qs("#appCard");
    if (!appCard) return;
    if (!appCard.hidden) {
      mountShell();
      return;
    }
    const obs = new MutationObserver(() => {
      if (!appCard.hidden) {
        obs.disconnect();
        setTimeout(mountShell, 60);
      }
    });
    obs.observe(appCard, { attributes: true, attributeFilter: ["hidden"] });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", watchAuthState);
  } else {
    watchAuthState();
  }
})();
