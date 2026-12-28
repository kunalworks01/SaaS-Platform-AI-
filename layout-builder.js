/* Freeternity Layout Builder (Admin) — enhanced standalone widget builder.
 *
 * Better version of the homepage drag-and-drop simulation, wired to the real
 * storefront layout API (GET/PUT /me/studio/layout, POST .../reset):
 *  - Drag widgets from the palette onto the outline or canvas (click adds too)
 *  - Drag to reorder sections (plus up/down buttons as fallback)
 *  - Duplicate, hide/show, delete sections; show-hidden ghost preview
 *  - Desktop / Tablet / Mobile preview widths
 *  - Structured repeaters for list props (slides, FAQ items, menu items...)
 *    instead of raw JSON textareas (advanced JSON kept in a collapsible)
 *  - Layout presets, Undo (button + Ctrl/Cmd+Z), Export/Import layout JSON
 *  - Save Draft / Publish Live against the same endpoints the studio uses
 *
 * Self-contained: no dependency on the host page's pane navigation. It only
 * initialises when its markup (ids prefixed lb-) is present, lazily loading
 * the layout the first time the Layout Builder tab/section is opened.
 */
(function () {
  "use strict";
  if (!document.getElementById("lbOutline")) return;

  const WIDGETS = (window.FT_BUILDER_DATA && window.FT_BUILDER_DATA.WIDGETS) || [];
  const WM = Object.fromEntries(WIDGETS.map((w) => [w.type, w]));
  const CATS = (window.FT_BUILDER_DATA && window.FT_BUILDER_DATA.CATEGORIES) || [];

  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const safeId = (t) => `${t}-${Date.now().toString(36).slice(-4)}-${Math.floor(Math.random() * 999)}`;
  function toast(msg) {
    if (typeof window.toast === "function") { window.toast(msg); return; }
    const t = $("#toast");
    if (t) { t.textContent = msg; t.hidden = false; setTimeout(() => { t.hidden = true; }, 3400); }
  }

  let lbState = { header: { logoText: "", logoUrl: "", logoAlign: "left", announcement: "", menuItems: [] }, sections: [], pages: {} };
  let lbMeta = { published_version: 0, published_at: null, has_unpublished_changes: false };
  let lbMe = null;
  let lbSelected = "header";
  let lbDevice = "desktop";
  let lbShowHidden = false;
  let lbLoaded = false;
  let lbHistory = [];
  let lbProducts = [];

  /* ---------------- API (cookie-only + double-submit CSRF, matches admin.html) ---------------- */
  function readCookie(name) {
    const m = document.cookie.match(new RegExp("(?:^|;\\s*)" + name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "=([^;]*)"));
    return m ? decodeURIComponent(m[1]) : "";
  }
  async function lbCall(path, opts = {}) {
    const method = (opts.method || "GET").toUpperCase();
    const doFetch = () => {
      const csrf = ["POST", "PUT", "PATCH", "DELETE"].includes(method) ? readCookie("ft_csrf") : "";
      return fetch("/api" + path, {
        ...opts,
        credentials: "same-origin",
        headers: { "Content-Type": "application/json", ...(csrf ? { "X-CSRF-Token": csrf } : {}), ...(opts.headers || {}) },
      });
    };
    let r = await doFetch();
    if (r.status === 401 && !path.startsWith("/auth/")) {
      try {
        const csrf = readCookie("ft_csrf");
        const rr = await fetch("/api/auth/refresh", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json", ...(csrf ? { "X-CSRF-Token": csrf } : {}) },
        });
        if (rr.ok) r = await doFetch();
      } catch (_) { /* fall through to error below */ }
    }
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.detail || ("Request failed (" + r.status + ")"));
    return data;
  }

  /* ---------------- History / persisted Undo / mutation helpers ---------------- */
  const MAX_PERSISTED_UNDO = 10;
  function undoStorageKey() {
    const slug = lbMe && lbMe.tenant_slug
      ? String(lbMe.tenant_slug).trim().toLowerCase().replace(/[^a-z0-9_-]/g, "")
      : "";
    return slug ? `freeternity:builder-undo:${slug}` : null;
  }
  function persistUndo() {
    const key = undoStorageKey();
    if (!key) return;
    try {
      if (!lbHistory.length) {
        sessionStorage.removeItem(key);
        return;
      }
      sessionStorage.setItem(key, JSON.stringify(lbHistory.slice(-MAX_PERSISTED_UNDO)));
    } catch (_) { /* ignore storage quota errors */ }
  }
  function restorePersistedUndo() {
    const key = undoStorageKey();
    if (!key) return [];
    try {
      const raw = sessionStorage.getItem(key);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.filter((s) => typeof s === "string").slice(-MAX_PERSISTED_UNDO) : [];
    } catch (_) {
      return [];
    }
  }
  function clearPersistedUndo() {
    lbHistory = [];
    const key = undoStorageKey();
    if (key) { try { sessionStorage.removeItem(key); } catch (_) {} }
    updateUndoButtons();
  }
  function updateUndoButtons() {
    const has = lbHistory.length > 0;
    const restoreBtn = $("#lbRestoreEverydayBtn");
    if (restoreBtn) restoreBtn.hidden = !has;
    const undoBtn = $("#lbUndoBtn");
    if (undoBtn) undoBtn.disabled = !has;
  }
  function snapshot() {
    lbHistory.push(JSON.stringify(lbState));
    if (lbHistory.length > 40) lbHistory.shift();
    persistUndo();
    updateUndoButtons();
  }
  function markDirty() { lbMeta.has_unpublished_changes = true; }
  function mutate(fn) { snapshot(); fn(); markDirty(); renderAll(); }
  function undo(opts) {
    if (!lbHistory.length) { toast("Nothing to undo"); updateUndoButtons(); return; }
    lbState = JSON.parse(lbHistory.pop());
    if (lbSelected !== "header" && !lbState.sections.some((s) => s.id === lbSelected)) lbSelected = "header";
    persistUndo();
    updateUndoButtons();
    markDirty();
    renderAll();
    if (opts && opts.saveDraft) {
      lbSave(false).then(() => toast("Everyday look restored to draft"));
    } else {
      toast("Undone");
    }
  }
  function renderAll() { renderStatus(); renderOutline(); renderCanvas(); renderInspector(); updateUndoButtons(); }

  /* ---------------- Load / save ---------------- */
  async function lbLoad() {
    try {
      const [res, me, prods] = await Promise.all([
        lbCall("/me/studio/layout"),
        lbCall("/me").catch(() => null),
        lbCall("/products").catch(() => []),
      ]);
      lbProducts = Array.isArray(prods) ? prods : [];
      lbMe = me;
      const draft = res.draft || {};
      lbState = {
        header: {
          logoText: (draft.header && draft.header.logoText) || (me ? me.tenant_name : "My Store"),
          logoUrl: (draft.header && draft.header.logoUrl) || "",
          logoAlign: (draft.header && draft.header.logoAlign) || "left",
          announcement: (draft.header && draft.header.announcement) || "",
          menuStyle: (draft.header && draft.header.menuStyle) || "classic",
          menuItems: Array.isArray(draft.header && draft.header.menuItems)
            ? draft.header.menuItems : [{ label: "Shop All", href: "#products" }],
        },
        sections: Array.isArray(draft.sections) ? draft.sections : [],
        pages: draft.pages || {},
      };
      lbMeta = {
        published_version: res.published_version || 0,
        published_at: res.published_at || null,
        has_unpublished_changes: !!res.has_unpublished_changes,
      };
      lbHistory = restorePersistedUndo();
      if (lbSelected !== "header" && !lbState.sections.some((s) => s.id === lbSelected)) lbSelected = "header";
      lbLoaded = true;
      renderAll();
      renderPalette();
    } catch (e) {
      const st = $("#lbStatus");
      if (st) { st.className = "badge draft"; st.textContent = "Sign in to use Layout Builder"; }
    }
  }

  async function lbSave(publish) {
    try {
      const res = await lbCall("/me/studio/layout", {
        method: "PUT",
        body: JSON.stringify({ ...lbState, publish: !!publish }),
      });
      lbMeta = {
        published_version: res.published_version || 0,
        published_at: res.published_at || null,
        has_unpublished_changes: !!res.has_unpublished_changes,
      };
      renderStatus();
      toast(publish ? `Published v${lbMeta.published_version} to your live storefront!` : "Draft saved!");
    } catch (e) { toast(e.message); }
  }

  async function lbReset() {
    if (!confirm("Reset storefront widgets back to the default layout?")) return;
    try {
      await lbCall("/me/studio/layout/reset", { method: "POST" });
      toast("Reset to default layout");
      await lbLoad();
    } catch (e) { toast(e.message); }
  }

  function renderStatus() {
    const el = $("#lbStatus");
    if (!el) return;
    if (lbMeta.has_unpublished_changes) { el.className = "badge warn"; el.textContent = "Unpublished draft changes"; }
    else if (lbMeta.published_version > 0) { el.className = "badge published"; el.textContent = `Live · v${lbMeta.published_version}`; }
    else { el.className = "badge draft"; el.textContent = "Using default layout"; }
  }

  /* ---------------- Presets ---------------- */
  const LB_PRESETS = [
    { id: "cafe", label: "Cafe Starter", types: ["image-banner", "featured-collection", "multicolumn", "rich-text", "email-signup"] },
    { id: "bazaar", label: "Bazaar Classic", types: ["slideshow", "collection-list", "featured-product", "rich-text", "faq"] },
    { id: "minimal", label: "Minimal Clean", types: ["rich-text", "featured-collection", "contact-form"] },
    { id: "festive", label: "Festive Sale", types: ["countdown-timer", "promo-strip", "bestsellers", "testimonials", "whatsapp-cta"] },
    { id: "menu", label: "Menu & Price List", types: ["image-with-text", "price-list", "product-tabs", "gallery", "social-links"] },
  ];
  function renderPresets() {
    const row = $("#lbPresetRow");
    if (!row) return;
    row.innerHTML = LB_PRESETS.map((p) => `<button type="button" class="btn ghost sm" data-lb-preset="${p.id}">${esc(p.label)}</button>`).join(" ");
    row.querySelectorAll("[data-lb-preset]").forEach((b) => {
      b.onclick = () => {
        const preset = LB_PRESETS.find((p) => p.id === b.dataset.lbPreset);
        if (!preset) return;
        if (!confirm(`Apply "${preset.label}" preset? This replaces your current sections (Save/Publish to make it live).`)) return;
        mutate(() => {
          lbState.sections = preset.types.filter((t) => WM[t]).map((t) => ({
            id: safeId(t), type: t, visible: true,
            props: WM[t].defaults ? clone(WM[t].defaults()) : {},
          }));
          lbSelected = lbState.sections[0] ? lbState.sections[0].id : "header";
        });
        toast(`Preset "${preset.label}" applied — remember to Save or Publish`);
      };
    });
  }

  /* ---------------- Palette ---------------- */
  function renderPalette() {
    const box = $("#lbPalette");
    if (!box) return;
    const cnt = $("#lbWidgetCount");
    if (cnt) cnt.textContent = String(WIDGETS.length);
    const q = (($("#lbWidgetSearch") || {}).value || "").toLowerCase().trim();
    const list = WIDGETS.filter((w) => !q || `${w.name} ${w.type} ${w.cat} ${w.short || ""}`.toLowerCase().includes(q));
    const byCat = new Map();
    list.forEach((w) => { if (!byCat.has(w.cat)) byCat.set(w.cat, []); byCat.get(w.cat).push(w); });
    const catLabel = (id) => ((CATS.find((c) => c.id === id) || {}).short || id);
    box.innerHTML = [...byCat.entries()].map(([cat, ws]) => `
      <div class="lb-cat">${esc(catLabel(cat))}</div>
      <div class="lb-palette-grid">${ws.map((w) => `
        <button type="button" class="lb-pal-btn" draggable="true" data-lb-add="${esc(w.type)}" title="${esc(w.short || w.desc || w.name)} — drag onto outline/canvas or click">
          <span>${esc(w.icon || "■")}</span><span>${esc(w.name)}</span>
        </button>`).join("")}</div>`).join("") || `<p class="note">No widgets match “${esc(q)}”.</p>`;
    box.querySelectorAll("[data-lb-add]").forEach((btn) => {
      btn.addEventListener("click", () => insertWidget(btn.dataset.lbAdd, lbState.sections.length));
      btn.addEventListener("dragstart", (e) => {
        e.dataTransfer.setData("text/plain", JSON.stringify({ kind: "new", type: btn.dataset.lbAdd }));
        e.dataTransfer.effectAllowed = "copy";
      });
    });
  }

  function makeSection(type) {
    const def = WM[type];
    return { id: safeId(type), type, visible: true, props: def && def.defaults ? clone(def.defaults()) : {} };
  }
  function insertWidget(type, atIdx) {
    if (!WM[type]) return;
    if (lbState.sections.length >= 40) { toast("Maximum 40 widgets per storefront"); return; }
    mutate(() => {
      const sec = makeSection(type);
      lbState.sections.splice(Math.max(0, Math.min(atIdx, lbState.sections.length)), 0, sec);
      lbSelected = sec.id;
    });
    toast(`Added "${WM[type].name}" — remember to Save or Publish`);
  }

  /* ---------------- Outline (drag reorder + actions) ---------------- */
  function renderOutline() {
    const box = $("#lbOutline");
    if (!box) return;
    const hdrRow = `<div class="lb-row ${lbSelected === "header" ? "active" : ""}" data-lb-select="header">
      <span class="lb-drag" title="Header is fixed at the top">⠿</span><span>🧭</span>
      <span class="lb-title">Header &amp; Announcement</span><span class="lb-actions"></span></div>`;
    const rows = lbState.sections.map((s, idx) => {
      const def = WM[s.type] || { icon: "■", name: s.type };
      return `<div class="lb-row ${lbSelected === s.id ? "active" : ""} ${s.visible === false ? "lb-row-hidden" : ""}" data-lb-select="${esc(s.id)}" data-lb-idx="${idx}">
        <span class="lb-drag" draggable="true" data-lb-drag="${idx}" title="Drag to reorder">⠿</span>
        <span>${esc(def.icon || "■")}</span>
        <span class="lb-title">${esc(s.props.heading || s.props.title || def.name)}</span>
        <span class="lb-actions">
          <button type="button" data-lb-up="${idx}" title="Move up" ${idx === 0 ? "disabled" : ""}>↑</button>
          <button type="button" data-lb-dn="${idx}" title="Move down" ${idx === lbState.sections.length - 1 ? "disabled" : ""}>↓</button>
          <button type="button" data-lb-dup="${idx}" title="Duplicate">⧉</button>
          <button type="button" data-lb-vis="${idx}" title="${s.visible === false ? "Show" : "Hide"}">${s.visible === false ? "○" : "👁"}</button>
          <button type="button" data-lb-del="${idx}" title="Remove">×</button>
        </span></div>`;
    }).join("");
    box.innerHTML = hdrRow + (rows || `<p class="note" style="margin-top:8px">No widgets yet — drag one from the palette or click to add.</p>`);

    box.querySelectorAll("[data-lb-select]").forEach((el) => {
      el.addEventListener("click", (e) => {
        if (e.target.closest(".lb-actions") || e.target.closest("[data-lb-drag]")) return;
        lbSelected = el.dataset.lbSelect;
        renderOutline(); renderCanvas(); renderInspector();
      });
    });
    const wire = (sel, fn) => box.querySelectorAll(sel).forEach((b) => { b.onclick = (e) => { e.stopPropagation(); fn(+Object.values(b.dataset)[0]); }; });
    wire("[data-lb-up]", (i) => moveSec(i, -1));
    wire("[data-lb-dn]", (i) => moveSec(i, 1));
    wire("[data-lb-dup]", (i) => duplicateSec(i));
    wire("[data-lb-vis]", (i) => mutate(() => { lbState.sections[i].visible = lbState.sections[i].visible === false; }));
    wire("[data-lb-del]", (i) => mutate(() => {
      const [rm] = lbState.sections.splice(i, 1);
      if (rm && lbSelected === rm.id) lbSelected = "header";
    }));

    // Drag from handle: reorder. Drag from palette: insert. Drop on a row:
    // upper half = insert before it, lower half = after it.
    box.querySelectorAll("[data-lb-drag]").forEach((h) => {
      h.addEventListener("dragstart", (e) => {
        e.dataTransfer.setData("text/plain", JSON.stringify({ kind: "move", idx: +h.dataset.lbDrag }));
        e.dataTransfer.effectAllowed = "move";
      });
    });
    box.querySelectorAll("[data-lb-idx]").forEach((row) => {
      row.addEventListener("dragover", (e) => {
        e.preventDefault();
        const r = row.getBoundingClientRect();
        const after = e.clientY > r.top + r.height / 2;
        row.classList.toggle("lb-drop-before", !after);
        row.classList.toggle("lb-drop-after", after);
      });
      row.addEventListener("dragleave", () => row.classList.remove("lb-drop-before", "lb-drop-after"));
      row.addEventListener("drop", (e) => {
        e.preventDefault();
        row.classList.remove("lb-drop-before", "lb-drop-after");
        handleDrop(e.dataTransfer.getData("text/plain"), +row.dataset.lbIdx, e);
      });
    });
  }

  function dropIndex(rowIdx, e) {
    const rows = document.querySelectorAll("#lbOutline [data-lb-idx]");
    const row = rows[rowIdx];
    if (!row) return lbState.sections.length;
    const r = row.getBoundingClientRect();
    return e.clientY > r.top + r.height / 2 ? rowIdx + 1 : rowIdx;
  }
  function handleDrop(text, targetIdx, e) {
    let data;
    try { data = JSON.parse(text); } catch (_) { return; }
    const at = e && e.currentTarget && e.currentTarget.dataset.lbIdx !== undefined
      ? dropIndex(+e.currentTarget.dataset.lbIdx, e) : targetIdx;
    if (data.kind === "new") { insertWidget(data.type, at); return; }
    if (data.kind === "move") {
      const from = data.idx;
      mutate(() => {
        const [sec] = lbState.sections.splice(from, 1);
        let to = at > from ? at - 1 : at;
        to = Math.max(0, Math.min(to, lbState.sections.length));
        lbState.sections.splice(to, 0, sec);
        lbSelected = sec.id;
      });
    }
  }
  function moveSec(idx, dir) {
    const j = idx + dir;
    if (j < 0 || j >= lbState.sections.length) return;
    mutate(() => { const a = lbState.sections; [a[idx], a[j]] = [a[j], a[idx]]; });
  }
  function duplicateSec(idx) {
    if (lbState.sections.length >= 40) { toast("Maximum 40 widgets per storefront"); return; }
    mutate(() => {
      const copy = clone(lbState.sections[idx]);
      copy.id = safeId(copy.type);
      lbState.sections.splice(idx + 1, 0, copy);
      lbSelected = copy.id;
    });
    toast("Widget duplicated");
  }

  /* ---------------- Canvas preview ---------------- */
  function lbBrand() {
    const t = (lbMe && lbMe.theme) || {};
    return { brand: (t.tokens || {}).brand || "#ff6b1a", accent: (t.tokens || {}).accent || "#12d18e", tokens: t.tokens || {} };
  }
  function renderPreviewSection(sec) {
    const p = sec.props || {};
    const { brand, accent } = lbBrand();
    switch (sec.type) {
      case "image-banner":
        return `<div style="padding:36px 20px;text-align:${esc(p.align || "center")};color:#fff;background:${esc(p.gradient || `linear-gradient(120deg,#0b1b33,${brand})`)}">
          <h3 style="font-family:Fraunces,Georgia,serif;font-size:1.45rem;margin-bottom:6px">${esc(p.heading || "Hero Banner")}</h3>
          <p style="opacity:.9;font-size:.86rem">${esc(p.subheading || "")}</p>
          ${p.primaryLabel ? `<span style="display:inline-block;margin-top:12px;background:#fff;color:#0b1b33;padding:7px 14px;border-radius:999px;font-weight:800;font-size:.78rem">${esc(p.primaryLabel)}</span>` : ""}</div>`;
      case "slideshow":
        return `<div style="display:grid;grid-template-columns:repeat(${Math.max(1, Math.min(3, (p.slides || []).length || 1))},1fr);gap:6px;padding:12px;background:#0f172a">${(p.slides || []).slice(0, 3).map((sl) =>
          `<div style="padding:20px 8px;text-align:center;color:#fff;background:${esc(sl.bg || brand)};border-radius:8px"><b style="font-size:.8rem">${esc(sl.heading || "Slide")}</b><div style="font-size:.7rem;opacity:.88">${esc(sl.caption || "")}</div></div>`).join("") || `<div style="color:#fff;text-align:center;padding:16px">Rotating Slideshow</div>`}</div>`;
      case "promo-strip":
        return `<div style="overflow:hidden;background:linear-gradient(90deg,${brand},${accent});color:#fff;padding:9px 0;font-weight:800;font-size:.8rem;text-align:center">${(p.items || []).map((it) => `${esc(it.icon || "✦")} ${esc(it.text || "")}`).join("  ·  ")}</div>`;
      case "countdown-timer":
        return `<div style="padding:24px 18px;text-align:center;color:#fff;background:linear-gradient(135deg,#0b1b33,${brand})">
          <b>${esc(p.heading || "Offer Ends Soon")}</b>
          <div style="font-size:1.25rem;font-weight:800;margin-top:6px">⏳ ${esc(String(p.targetDate || "").slice(0, 10))}</div>
          <div class="note" style="color:#fff;opacity:.85">Live countdown on storefront</div></div>`;
      case "bestsellers":
      case "new-arrivals":
        return `<div style="padding:18px"><b>${esc(p.title || (WM[sec.type] || {}).name)}</b>
          <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-top:8px">${[1, 2, 3].map((n) =>
            `<div style="background:#f1f5f9;border-radius:8px;padding:14px 8px;text-align:center;font-size:.75rem">${sec.type === "bestsellers" ? "Top seller" : "New"} ${n}</div>`).join("")}</div>
          <div class="note" style="font-size:.72rem">Live from your catalog (shown up to ${esc(p.limit || 4)})</div></div>`;
      case "product-tabs":
        return `<div style="padding:18px"><b>${esc(p.title || "Shop by Category")}</b>
          <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px">${(lbProducts.length ? [...new Set(lbProducts.map((x) => x.category).filter(Boolean))] : ["Category"]).slice(0, 4).map((c) =>
            `<span style="border:1px solid ${esc(brand)};border-radius:999px;padding:5px 12px;font-size:.75rem;font-weight:700">${esc(c)}</span>`).join("")}</div></div>`;
      case "price-list":
        return `<div style="padding:18px"><b>${esc(p.title || "Price List")}</b>${(lbProducts.length ? lbProducts.slice(0, 4) : []).map((pr) =>
          `<div style="display:flex;justify-content:space-between;border-top:1px solid #e3e8ef;padding:7px 0;font-size:.8rem"><span>${esc(pr.name)}</span><b>₹${esc((pr.price_cents / 100).toFixed(2))}</b></div>`).join("") || `<p class="note">Add products to preview your price list.</p>`}</div>`;
      case "testimonials":
        return `<div style="padding:18px"><b style="display:block;text-align:center;margin-bottom:8px">${esc(p.title || "Testimonials")}</b>
          <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px">${(p.items || []).slice(0, 3).map((it) =>
            `<div style="background:#fff7ed;border-radius:9px;padding:10px;font-size:.74rem"><div style="color:#b45309;font-weight:800">${esc(it.rating || "★★★★★")}</div>${esc((it.text || "").slice(0, 70))}<br><b>${esc(it.name || "")}</b></div>`).join("")}</div></div>`;
      case "stats-counter":
        return `<div style="padding:18px;text-align:center"><b>${esc(p.title || "")}</b>
          <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-top:8px">${(p.items || []).slice(0, 3).map((it) =>
            `<div><div style="font-size:1.3rem;font-weight:800;color:${esc(brand)}">${esc(it.value || "")}</div><div class="note" style="font-size:.72rem">${esc(it.label || "")}</div></div>`).join("")}</div></div>`;
      case "gallery":
        return `<div style="padding:18px"><b>${esc(p.title || "Gallery")}</b>
          <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin-top:8px">${(p.tiles || []).slice(0, 4).map((t) =>
            `<div style="background:${esc(t.bg || brand)};color:#fff;border-radius:8px;padding:16px 6px;text-align:center;font-size:.72rem"><div style="font-size:1.1rem">${esc(t.emoji || "✨")}</div>${esc(t.label || "")}</div>`).join("")}</div></div>`;
      case "video":
        return `<div style="padding:28px 18px;text-align:center;color:#fff;background:#0f172a"><div style="font-size:1.4rem">▶</div><b>${esc(p.title || "Video")}</b><div class="note" style="color:#cbd5e1">${esc(p.source || "youtube")} · ${esc(p.url || "no URL yet — add one in settings")}</div></div>`;
      case "multirow":
        return `<div style="padding:18px"><b>${esc(p.heading || "")}</b>${(p.rows || []).slice(0, 3).map((r) =>
          `<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;align-items:center;margin-top:8px"><div style="background:${esc(r.bg || brand)};color:#fff;border-radius:9px;padding:18px;text-align:center;font-size:1.2rem">${esc(r.emoji || "✨")}</div><div style="font-size:.78rem"><b>${esc(r.title || "")}</b><p class="note">${esc((r.text || "").slice(0, 80))}</p></div></div>`).join("")}</div>`;
      case "collage":
        return `<div style="padding:18px"><b>${esc(p.title || "Collage")}</b>
          <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin-top:8px">${(p.tiles || []).slice(0, 3).map((t) =>
            `<div style="background:${esc(t.bg || brand)};color:#fff;border-radius:8px;padding:16px 6px;text-align:center;font-size:.72rem">${esc(t.kind || "")}<br><b>${esc(t.label || "")}</b></div>`).join("")}</div></div>`;
      case "page": {
        const pages = (window.FT_BUILDER_DATA || {}).STORE_PAGES || {};
        const pg = pages[p.pageKey] || pages.about || {};
        return `<div style="padding:20px"><b>${esc(pg.title || p.heading || "Store Page")}</b><p class="note" style="margin-top:4px">${esc((pg.body || "").slice(0, 140))}</p></div>`;
      }
      case "whatsapp-cta":
        return `<div style="padding:24px 18px;text-align:center;color:#fff;background:linear-gradient(135deg,#128c4a,#25d366)"><b>${esc(p.heading || "Order on WhatsApp")}</b><div class="note" style="color:#fff;opacity:.9">${esc(p.subtext || "")}</div><span style="display:inline-block;margin-top:10px;background:#fff;color:#075e35;padding:7px 16px;border-radius:999px;font-weight:800;font-size:.76rem">💬 ${esc(p.buttonLabel || "Chat on WhatsApp")}</span></div>`;
      case "button-cta":
        return `<div style="padding:24px 18px;text-align:${esc(p.align || "center")};border:2px solid ${esc(brand)};border-radius:12px"><b>${esc(p.heading || "")}</b><p class="note">${esc(p.subtext || "")}</p><span style="display:inline-block;margin-top:8px;background:${esc(brand)};color:#fff;padding:7px 16px;border-radius:999px;font-weight:800;font-size:.76rem">${esc(p.buttonLabel || "Shop")}</span></div>`;
      case "social-links":
        return `<div style="padding:18px;text-align:center"><b>${esc(p.title || "Follow Us")}</b><div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap;margin-top:8px">${(p.items || []).map((it) =>
          `<span style="border:1px solid #e3e8ef;border-radius:999px;padding:7px 14px;font-size:.76rem;font-weight:700">${esc(it.icon || "🔗")} ${esc(it.label || "")}</span>`).join("")}</div></div>`;
      case "image-with-text":
        return `<div style="display:grid;grid-template-columns:1fr 1fr;gap:14px;padding:18px;align-items:center">
          <div style="background:${esc(p.bg || brand)};min-height:92px;border-radius:10px;display:grid;place-items:center;color:#fff;font-size:1.6rem">${esc(p.emoji || "✨")}</div>
          <div><b>${esc(p.heading || "Split Story")}</b><p class="note" style="margin:4px 0">${esc((p.body || "").slice(0, 90))}</p></div></div>`;
      case "rich-text":
        return `<div style="padding:24px 20px;text-align:${esc(p.align || "center")}">
          <small style="color:${esc(brand)};font-weight:800;text-transform:uppercase">${esc(p.eyebrow || "")}</small>
          <h3 style="margin:4px 0">${esc(p.heading || "Rich Text")}</h3><p class="note">${esc(p.body || "")}</p></div>`;
      case "multicolumn":
        return `<div style="padding:18px"><b style="display:block;text-align:center;margin-bottom:10px">${esc(p.title || "Why Shop With Us")}</b>
          <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px">${(p.items || []).slice(0, 3).map((it) =>
            `<div style="background:#f8fafc;border:1px solid #e3e8ef;border-radius:9px;padding:10px;text-align:center;font-size:.76rem"><div style="font-size:1.1rem">${esc(it.icon || "✓")}</div><b>${esc(it.heading || "")}</b></div>`).join("")}</div></div>`;
      case "faq":
        return `<div style="padding:18px"><b>${esc(p.title || "FAQs")}</b>${(p.items || []).slice(0, 3).map((it) => `<div style="border-top:1px solid #e3e8ef;padding:7px 0;font-size:.8rem"><b>+ ${esc(it.q || it.heading || "")}</b></div>`).join("")}</div>`;
      case "email-signup":
        return `<div style="padding:22px;text-align:center;background:#fff7ed"><b>${esc(p.heading || "Join our newsletter")}</b>
          <p class="note" style="margin:4px 0 8px">${esc(p.subtext || "")}</p>
          <span style="display:inline-block;background:${esc(brand)};color:#fff;padding:6px 14px;border-radius:999px;font-size:.76rem;font-weight:800">${esc(p.buttonLabel || "Subscribe")}</span></div>`;
      case "contact-form":
        return `<div style="padding:20px;background:#f8fafc"><b>${esc(p.heading || "Contact Us")}</b>
          <p class="note">${esc(p.subtext || "Embedded inquiry form saved directly into Leads & Subscribers.")}</p></div>`;
      case "featured-collection":
      case "collection-list":
      case "featured-product":
        return `<div style="padding:18px;background:#ffffff">
          <b>${esc(p.title || p.badge || (WM[sec.type] || {}).name || sec.type)}</b>
          <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-top:8px">${[1, 2, 3].map((n) =>
            `<div style="background:#f1f5f9;border-radius:8px;padding:14px 8px;text-align:center;font-size:.75rem">Live Product ${n}</div>`).join("")}</div></div>`;
      case "custom-liquid":
        return `<div style="padding:16px;background:#0f172a;color:#e2e8f0;font-size:.78rem;text-align:center">
          <b>Custom HTML / Liquid Block</b> — ${esc(p.title || "Custom promo")} (rendered safely on storefront)</div>`;
      default:
        return `<div style="padding:18px;text-align:center;background:#f8fafc">
          <b>${esc(p.heading || p.title || (WM[sec.type] || {}).name || sec.type)}</b>
          <div class="note" style="font-size:.76rem;color:${esc(accent)}">Widget active in live storefront layout</div></div>`;
    }
  }

  function renderCanvas() {
    const inner = $("#lbCanvasInner");
    if (!inner) return;
    inner.className = "lb-canvas-inner lb-device-" + lbDevice;
    const h = lbState.header || {};
    const ann = h.announcement ? `<div class="lb-pv-ann">${esc(h.announcement)}</div>` : "";
    const hdr = `<div class="lb-pv-sec ${lbSelected === "header" ? "selected" : ""}" data-lb-canvas-sel="header">
      <span class="lb-pv-tag">Header</span>
      <div class="lb-pv-hdr" style="justify-content:${h.logoAlign === "center" ? "center" : "space-between"}">
        <span style="display:inline-flex;align-items:center;gap:8px">${h.logoUrl && (/^(https?:)?\/\//.test(h.logoUrl) || h.logoUrl.startsWith("/")) ? `<img src="${esc(h.logoUrl)}" alt="${esc(h.logoText || "Store")} logo" style="height:32px;max-width:170px;width:auto;object-fit:contain;border-radius:6px">` : ""}<b>${esc(h.logoText || "Store")}</b></span>
        <span class="note" style="font-size:.74rem">${(h.menuItems || []).map((m) => esc(m.label)).join(" · ") || "Products · Cart"}</span>
      </div></div>`;
    const body = lbState.sections
      .map((s, idx) => ({ s, idx }))
      .filter(({ s }) => s.visible !== false || lbShowHidden)
      .map(({ s, idx }) => `<div class="lb-pv-sec ${lbSelected === s.id ? "selected" : ""} ${s.visible === false ? "lb-pv-hidden" : ""}" data-lb-canvas-sel="${esc(s.id)}" data-lb-sec-idx="${idx}">
        <span class="lb-pv-tag">${esc((WM[s.type] || {}).name || s.type)}${s.visible === false ? " · hidden" : ""}</span>
        ${renderPreviewSection(s)}</div>`)
      .join("");
    inner.innerHTML = ann + hdr + (body || `<div style="padding:48px 20px;text-align:center" class="note">Add widgets from the left panel to build your storefront homepage.</div>`);
    inner.querySelectorAll("[data-lb-canvas-sel]").forEach((el) => {
      el.addEventListener("click", () => {
        lbSelected = el.dataset.lbCanvasSel;
        renderOutline(); renderCanvas(); renderInspector();
      });
    });
    // Drop palette/move payloads onto the canvas: insert before that section.
    inner.querySelectorAll("[data-lb-sec-idx]").forEach((el) => {
      el.addEventListener("dragover", (e) => { e.preventDefault(); el.classList.add("lb-drop-before"); });
      el.addEventListener("dragleave", () => el.classList.remove("lb-drop-before"));
      el.addEventListener("drop", (e) => {
        e.preventDefault(); el.classList.remove("lb-drop-before");
        handleDrop(e.dataTransfer.getData("text/plain"), +el.dataset.lbSecIdx, null);
      });
    });
  }

  /* ---------------- Inspector (structured editors) ---------------- */
  function itemKeys(items) {
    const keys = [];
    (items || []).forEach((it) => {
      if (it && typeof it === "object") Object.keys(it).forEach((k) => {
        if (!keys.includes(k) && ["string", "number", "boolean"].includes(typeof it[k])) keys.push(k);
      });
    });
    return keys;
  }
  function renderArrayEditor(sec, key, items) {
    const keys = itemKeys(items);
    if (!keys.length) {
      return `<details><label>${esc(key)} (JSON items)</label>
        <textarea rows="5" data-lb-json-prop="${esc(key)}">${esc(JSON.stringify(items || [], null, 2))}</textarea>
        <p class="note" data-lb-json-err="${esc(key)}" style="color:#b91c1c"></p></details>`;
    }
    const rows = (items || []).map((it, i) => `
      <div class="lb-rep-item">
        <div class="lb-rep-head"><span>#{i + 1}</span>
          <button type="button" data-lb-rep-del="${esc(key)}:${i}" title="Remove item">×</button></div>
        ${keys.map((k) => typeof it[k] === "boolean"
          ? `<label class="lb-rep-check"><input type="checkbox" data-lb-rep="${esc(key)}:${i}:${esc(k)}" ${it[k] ? "checked" : ""}> ${esc(k)}</label>`
          : `<label>${esc(k)}</label><input data-lb-rep="${esc(key)}:${i}:${esc(k)}" value="${esc(it[k] ?? "")}">`).join("")}
      </div>`).join("");
    return `<label>${esc(key)} <span class="note">(${(items || []).length} item(s))</span></label>
      ${rows || `<p class="note">No items yet.</p>`}
      <button type="button" class="btn ghost sm" data-lb-rep-add="${esc(key)}">+ Add item</button>
      <details style="margin-top:6px"><summary class="note">Advanced JSON</summary>
        <textarea rows="4" data-lb-json-prop="${esc(key)}">${esc(JSON.stringify(items || [], null, 2))}</textarea>
        <p class="note" data-lb-json-err="${esc(key)}" style="color:#b91c1c"></p></details>`;
  }

  function renderInspector() {
    const box = $("#lbInspector");
    if (!box) return;
    if (lbSelected === "header") {
      const h = lbState.header;
      box.innerHTML = `<h3>Header &amp; Announcement</h3>
        <label>Brand / Logo text</label><input id="lbInLogoText" value="${esc(h.logoText || "")}">
        <label>Logo image URL (optional)</label><input id="lbInLogoUrl" placeholder="https://..." value="${esc(h.logoUrl || "")}">
        <label>Store logo upload — shown top-left in the header</label>
        <input type="file" id="lbInLogoFile" accept="image/png,image/jpeg,image/webp,image/gif">
        <button type="button" class="btn ghost sm" id="lbLogoUploadBtn">Upload logo</button>
        <div id="lbLogoPreview" style="margin-top:6px">${h.logoUrl ? `<img src="${esc(h.logoUrl)}" alt="${esc(h.logoText || "Store")} logo" style="height:34px;max-width:170px;width:auto;object-fit:contain;border-radius:6px">` : `<span class="note">No logo yet — your store name shows at the top-left instead.</span>`}</div>
        <p class="note">Best practice: wide transparent PNG (max 10 MB). The logo stays top-left by default; choose Center only for logo-only brands.</p>
        <label>Logo alignment</label>
        <select id="lbInLogoAlign"><option value="left" ${h.logoAlign !== "center" ? "selected" : ""}>Left</option><option value="center" ${h.logoAlign === "center" ? "selected" : ""}>Center</option></select>
        <label>Top announcement bar</label><input id="lbInAnnounce" placeholder="Free delivery above ₹999 • Use DIWALI10" value="${esc(h.announcement || "")}">
        <label>Menu dropdown style</label>
        <select id="lbInMenuStyle">
          <option value="classic" ${h.menuStyle !== "mega" && h.menuStyle !== "minimal" ? "selected" : ""}>Classic dropdown</option>
          <option value="mega" ${h.menuStyle === "mega" ? "selected" : ""}>Mega menu (wide panel)</option>
          <option value="minimal" ${h.menuStyle === "minimal" ? "selected" : ""}>Minimal (plain links)</option>
        </select>
        <label>Menu items</label>
        <div id="lbMenuRep">${(h.menuItems || []).map((m, i) => `
          <div class="lb-rep-item">
            <div class="lb-rep-head"><span>Menu #{i + 1}</span><button type="button" data-lb-menu-del="${i}" title="Remove">×</button></div>
            <label>Label</label><input data-lb-menu="${i}:label" value="${esc(m.label || "")}">
            <label>Link</label><input data-lb-menu="${i}:href" value="${esc(m.href || "")}">
            <label>Dropdown sub-items <span class="note">(Label|link, Label|link)</span></label>
            <input data-lb-menu-children="${i}" placeholder="Silk Sarees|#products, Kurtis|#products" value="${esc((m.children || []).map((c) => `${c.label}|${c.href || "#products"}`).join(", "))}">
          </div>`).join("") || `<p class="note">No menu items.</p>`}</div>
        <button type="button" class="btn ghost sm" id="lbMenuAdd">+ Add menu item</button>`;
      let snapDone = false;
      const bind = (id, apply) => {
        const el = $(id); if (!el) return;
        el.addEventListener("focus", () => { if (!snapDone) { snapshot(); snapDone = true; } });
        el.addEventListener("input", () => { apply(el.value); markDirty(); renderCanvas(); renderStatus(); });
      };
      bind("#lbInLogoText", (v) => { lbState.header.logoText = v; });
      bind("#lbInLogoUrl", (v) => { lbState.header.logoUrl = v; });
      bind("#lbInLogoAlign", (v) => { lbState.header.logoAlign = v; });
      const logoBtn = $("#lbLogoUploadBtn");
      if (logoBtn) logoBtn.onclick = async () => {
        const fileEl = $("#lbInLogoFile");
        const file = fileEl && fileEl.files && fileEl.files[0];
        if (!file) { toast("Choose a logo image first"); return; }
        if (!lbMe || !lbMe.tenant_slug) { toast("Sign in first, then upload your logo"); return; }
        logoBtn.disabled = true; logoBtn.textContent = "Uploading…";
        try {
          snapshot();
          const buf = await file.arrayBuffer();
          const digest = await crypto.subtle.digest("SHA-256", buf);
          const sha = [...new Uint8Array(digest)].map((x) => x.toString(16).padStart(2, "0")).join("");
          const presigned = await lbCall("/assets/presign", { method: "POST", body: JSON.stringify({ purpose: "logo", content_type: file.type || "image/jpeg", size_bytes: file.size, sha256: sha }) });
          const asset = presigned.asset;
          if (presigned.upload && presigned.upload.url) {
            const up = await fetch(presigned.upload.url, { method: "PUT", headers: presigned.upload.headers, body: file });
            if (!up.ok) throw new Error("Logo upload to storage failed (" + up.status + ")");
          }
          const done = await lbCall(`/assets/${asset.id}/complete`, { method: "POST" });
          lbState.header.logoUrl = `/api/public/${lbMe.tenant_slug}/assets/${done.id}`;
          if (!lbState.header.logoText) lbState.header.logoText = lbMe.tenant_name || "My Store";
          if (lbState.header.logoAlign !== "center") lbState.header.logoAlign = "left";
          markDirty(); renderCanvas(); renderStatus();
          const urlInput = $("#lbInLogoUrl"); if (urlInput) urlInput.value = lbState.header.logoUrl;
          const pv = $("#lbLogoPreview");
          if (pv) pv.innerHTML = `<img src="${esc(lbState.header.logoUrl)}" alt="${esc(lbState.header.logoText)} logo" style="height:34px;max-width:170px;width:auto;object-fit:contain;border-radius:6px">`;
          const txt = $("#lbInLogoText"); if (txt) txt.value = lbState.header.logoText;
          toast("Logo uploaded — top-left in your header. Save Draft or Publish Live to apply.");
        } catch (e) { toast(e.message); }
        logoBtn.disabled = false; logoBtn.textContent = "Upload logo";
      };
      bind("#lbInAnnounce", (v) => { lbState.header.announcement = v; });
      bind("#lbInMenuStyle", (v) => { lbState.header.menuStyle = v; });
      box.querySelectorAll("[data-lb-menu]").forEach((el) => {
        el.addEventListener("focus", () => { if (!snapDone) { snapshot(); snapDone = true; } });
        el.addEventListener("input", () => {
          const [i, k] = el.dataset.lbMenu.split(":");
          lbState.header.menuItems[+i][k] = el.value;
          markDirty(); renderCanvas(); renderStatus();
        });
      });
      box.querySelectorAll("[data-lb-menu-children]").forEach((el) => {
        el.addEventListener("focus", () => { if (!snapDone) { snapshot(); snapDone = true; } });
        el.addEventListener("input", () => {
          const i = +el.dataset.lbMenuChildren;
          const item = lbState.header.menuItems[i];
          if (!item) return;
          item.children = el.value.split(",").map((part) => {
            const [label, href] = part.split("|").map((s) => (s || "").trim());
            return label ? { label, href: href || "#products" } : null;
          }).filter(Boolean).slice(0, 4);
          markDirty(); renderCanvas(); renderStatus();
        });
      });
      box.querySelectorAll("[data-lb-menu-del]").forEach((b) => (b.onclick = () =>
        mutate(() => { lbState.header.menuItems.splice(+b.dataset.lbMenuDel, 1); })));
      const addM = $("#lbMenuAdd");
      if (addM) addM.onclick = () => mutate(() => { lbState.header.menuItems.push({ label: "New link", href: "#" }); });
      return;
    }

    const sec = lbState.sections.find((s) => s.id === lbSelected);
    if (!sec) { box.innerHTML = `<p class="note">Select Header or a widget to edit its settings.</p>`; return; }
    const def = WM[sec.type] || { name: sec.type, desc: "" };
    const p = sec.props || {};
    const PROP_LABELS = {
      heading: "Heading", subheading: "Subheading", subtext: "Subtext", body: "Body text", title: "Title",
      eyebrow: "Eyebrow label", align: "Text alignment", position: "Image position", layout: "Layout",
      transition: "Transition", source: "Video source", mode: "Video mode", url: "URL",
      imageUrl: "Image URL", gradient: "Background (CSS gradient)", bg: "Background",
      primaryLabel: "Primary button label", secondaryLabel: "Secondary button label",
      ctaLabel: "Button label", buttonLabel: "Button label", submitLabel: "Submit button label",
      placeholder: "Input placeholder", badge: "Badge", collection: "Collection / category",
      columns: "Columns", limit: "Max items shown", productIndex: "Product", showAdd: "Show Add button",
      showControls: "Show controls", showGallery: "Show gallery", showVariants: "Show variant picker",
      showPhone: "Show phone field", autoPlay: "Auto-play", overlayOpacity: "Overlay opacity %",
      targetDate: "Sale ends on", phone: "WhatsApp number (with country code)", href: "Button link",
      caption: "Caption", code: "Custom code (HTML/CSS)", pageKey: "Store page", emoji: "Icon / emoji",
    };
    const plabel = (k) => PROP_LABELS[k] || k.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, (c) => c.toUpperCase());
    const ENUMS = {
      align: ["left", "center", "right"],
      position: ["left", "right"],
      layout: ["grid", "slider", "list"],
      transition: ["slide", "fade"],
      source: ["youtube", "vimeo", "mp4"],
      mode: ["playable", "background"],
      pageKey: Object.keys((window.FT_BUILDER_DATA || {}).STORE_PAGES || { about: {}, shipping: {}, returns: {}, hours: {} }),
    };
    const fields = Object.entries(p)
      .filter(([k, v]) => !Array.isArray(v) && ["string", "number", "boolean"].includes(typeof v))
      .map(([k, v]) => {
        const L = esc(plabel(k));
        if (typeof v === "boolean") return `<label class="lb-check"><input type="checkbox" data-lb-prop="${esc(k)}" ${v ? "checked" : ""}> ${L}</label>`;
        if (k === "productIndex" && lbProducts.length) {
          return `<label>${L}</label><select data-lb-prop="${esc(k)}">${lbProducts.map((pr, i) =>
            `<option value="${i}" ${String(i) === String(v) ? "selected" : ""}>${esc(pr.name)} — ₹${esc((pr.price_cents / 100).toFixed(2))}</option>`).join("")}</select>`;
        }
        if (k === "collection" && lbProducts.length) {
          const cats = [...new Set(lbProducts.map((x) => x.category).filter(Boolean))];
          const opts = ["Bestsellers", ...cats];
          if (v && !opts.includes(v)) opts.push(v);
          return `<label>${L}</label><select data-lb-prop="${esc(k)}">${opts.map((c) =>
            `<option value="${esc(c)}" ${c === v ? "selected" : ""}>${esc(c)}</option>`).join("")}</select>`;
        }
        if (ENUMS[k]) {
          return `<label>${L}</label><select data-lb-prop="${esc(k)}">${ENUMS[k].map((o) =>
            `<option value="${esc(o)}" ${o === v ? "selected" : ""}>${esc(o)}</option>`).join("")}</select>`;
        }
        if (k === "targetDate") return `<label>${L}</label><input type="date" data-lb-prop="${esc(k)}" value="${esc(String(v || "").slice(0, 10))}">`;
        if (["body", "subtext", "code", "caption"].includes(k)) return `<label>${L}</label><textarea rows="${k === "code" ? 6 : 3}" data-lb-prop="${esc(k)}">${esc(v)}</textarea>`;
        if (typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v))
          return `<label>${L}</label><input type="color" data-lb-prop="${esc(k)}" value="${esc(v)}">`;
        const isNum = typeof v === "number";
        const hint = k === "phone" ? `<span class="note">digits only on storefront, e.g. 919876543210</span>` : "";
        return `<label>${L}</label><input type="${isNum ? "number" : "text"}" ${k === "limit" || k === "columns" ? 'min="1" max="12" step="1"' : ""} data-lb-prop="${esc(k)}" value="${esc(v)}">${hint}`;
      }).join("");
    const arrays = Object.entries(p).filter(([, v]) => Array.isArray(v))
      .map(([k, v]) => renderArrayEditor(sec, k, v)).join("");
    box.innerHTML = `<h3>${esc(def.icon || "■")} ${esc(def.name)}</h3>
      <p class="note" style="margin-bottom:8px">${esc(def.desc || "")}</p>
      ${fields}${arrays}${(!fields && !arrays) ? `<p class="note">This widget uses smart storefront defaults.</p>` : ""}`;

    box.querySelectorAll("[data-lb-prop]").forEach((el) => {
      let snapped = false;
      const handler = () => {
        if (!snapped) { snapshot(); snapped = true; }
        const k = el.dataset.lbProp;
        if (el.type === "checkbox") sec.props[k] = el.checked;
        else if (k === "productIndex") sec.props[k] = +el.value || 0;
        else if (k === "targetDate") sec.props[k] = el.value ? `${el.value}T23:59:59` : "";
        else if (el.type === "number") sec.props[k] = +el.value;
        else sec.props[k] = el.value;
        markDirty(); renderOutline(); renderCanvas(); renderStatus();
      };
      el.addEventListener("focus", () => { if (!snapped) { snapshot(); snapped = true; } });
      el.addEventListener("input", handler); el.addEventListener("change", handler);
    });
    box.querySelectorAll("[data-lb-rep]").forEach((el) => {
      el.addEventListener("focus", () => snapshot());
      el.addEventListener("input", () => {
        const [key, i, k] = el.dataset.lbRep.split(":");
        const item = sec.props[key][+i];
        if (!item) return;
        item[k] = el.type === "checkbox" ? el.checked
          : (typeof item[k] === "number" ? +el.value : el.value);
        markDirty(); renderCanvas(); renderStatus();
      });
    });
    box.querySelectorAll("[data-lb-rep-add]").forEach((b) => {
      b.onclick = () => mutate(() => {
        const key = b.dataset.lbRepAdd;
        const keys = itemKeys(sec.props[key]);
        const blank = {};
        keys.forEach((k) => { blank[k] = typeof (sec.props[key][0] || {})[k] === "number" ? 0 : typeof (sec.props[key][0] || {})[k] === "boolean" ? false : ""; });
        sec.props[key].push(blank);
      });
    });
    box.querySelectorAll("[data-lb-rep-del]").forEach((b) => {
      b.onclick = () => mutate(() => {
        const [key, i] = b.dataset.lbRepDel.split(":");
        sec.props[key].splice(+i, 1);
      });
    });
    box.querySelectorAll("[data-lb-json-prop]").forEach((el) => {
      el.addEventListener("focus", () => snapshot());
      el.addEventListener("input", () => {
        const k = el.dataset.lbJsonProp;
        const errEl = box.querySelector(`[data-lb-json-err="${k}"]`);
        try {
          const parsed = JSON.parse(el.value);
          if (!Array.isArray(parsed)) throw new Error("Must be a JSON array");
          sec.props[k] = parsed;
          if (errEl) errEl.textContent = "";
          markDirty(); renderCanvas(); renderStatus();
        } catch (e) { if (errEl) errEl.textContent = "Invalid JSON: " + e.message; }
      });
    });
  }

  /* ---------------- Export / Import ---------------- */
  function exportLayout() {
    const blob = new Blob([JSON.stringify(lbState, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "freeternity-layout.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    toast("Layout JSON exported");
  }
  async function importLayout(file) {
    try {
      const data = JSON.parse(await file.text());
      if (!data || !Array.isArray(data.sections)) throw new Error("JSON must have a sections array");
      const unknown = data.sections.filter((s) => s && s.type && !WM[s.type]).length;
      mutate(() => {
        lbState = {
          header: { logoText: "", logoUrl: "", logoAlign: "left", announcement: "", menuItems: [{ label: "Shop All", href: "#products" }], ...(data.header || {}) },
          sections: data.sections.filter((s) => s && typeof s.type === "string")
            .map((s) => ({ id: s.id || safeId(s.type), type: s.type, visible: s.visible !== false, props: s.props || {} })),
          pages: data.pages || {},
        };
        lbSelected = "header";
      });
      toast(`Layout imported${unknown ? ` (${unknown} unknown widget type(s) kept as-is)` : ""} — Save or Publish to apply`);
    } catch (e) { toast("Import failed: " + e.message); }
  }

  /* ---------------- Wiring ---------------- */
  function wire() {
    renderPresets();
    const dev = { desktop: $("#lbDevDesktop"), tablet: $("#lbDevTablet"), mobile: $("#lbDevMobile") };
    Object.entries(dev).forEach(([name, btn]) => {
      if (!btn) return;
      btn.onclick = () => {
        lbDevice = name;
        Object.values(dev).forEach((b) => b && b.classList.remove("active"));
        btn.classList.add("active");
        renderCanvas();
      };
    });
    const sh = $("#lbShowHidden");
    if (sh) sh.onchange = () => { lbShowHidden = sh.checked; renderCanvas(); };
    const undoBtn = $("#lbUndoBtn");
    if (undoBtn) undoBtn.onclick = () => undo();
    const restoreBtn = $("#lbRestoreEverydayBtn");
    if (restoreBtn) restoreBtn.onclick = () => undo({ saveDraft: true });
    const festiveBtn = $("#lbFestiveBtn");
    if (festiveBtn) {
      festiveBtn.onclick = async () => {
        const festive = LB_PRESETS.find((p) => p.id === "festive");
        if (!festive) return;
        snapshot();
        lbState.sections = festive.types.filter((t) => WM[t]).map((t) => ({
          id: safeId(t),
          type: t,
          visible: true,
          props: WM[t].defaults ? clone(WM[t].defaults()) : {},
        }));
        lbSelected = lbState.sections[0] ? lbState.sections[0].id : "header";
        markDirty();
        renderAll();
        await lbSave(false); // Draft ONLY — never auto-publishes
        toast("Festive Mode saved as Draft — click Restore Everyday Look anytime");
      };
    }
    // Expose discard helper cleanly if needed
    window.FTLayoutBuilderUndo = { clear: clearPersistedUndo, key: undoStorageKey };
    const exp = $("#lbExportBtn");
    if (exp) exp.onclick = exportLayout;
    const impBtn = $("#lbImportBtn"), impFile = $("#lbImportFile");
    if (impBtn && impFile) {
      impBtn.onclick = () => impFile.click();
      impFile.onchange = () => { if (impFile.files[0]) importLayout(impFile.files[0]); impFile.value = ""; };
    }
    const rst = $("#lbResetBtn");
    if (rst) rst.onclick = lbReset;
    const sd = $("#lbSaveDraftBtn");
    if (sd) sd.onclick = () => lbSave(false);
    const pub = $("#lbPublishBtn");
    if (pub) {
      pub.onclick = () => {
        const runPublish = () => lbSave(true);
        if (typeof window.ftConfirmPublish === "function") {
          window.ftConfirmPublish({
            title: "Publish layout live?",
            description: "Your current draft header and widgets will immediately replace what customers see on your live storefront. You can keep editing safely with Save Draft anytime.",
            confirmLabel: "Publish Live",
            onConfirm: runPublish,
          });
        } else {
          // Accessible inline fallback dialog (never bare immediate publish or window.confirm)
          const old = document.getElementById("lbPubConfirmFallback");
          if (old) old.remove();
          const opener = document.activeElement;
          const bd = document.createElement("div");
          bd.id = "lbPubConfirmFallback";
          bd.setAttribute("role", "dialog");
          bd.setAttribute("aria-modal", "true");
          bd.setAttribute("aria-labelledby", "lbPubConfirmTitle");
          bd.style.cssText = "position:fixed;inset:0;background:rgba(7,18,36,.62);z-index:130;display:flex;align-items:center;justify-content:center;padding:16px";
          bd.innerHTML = `<div style="background:#fff;border:1px solid #d4c6b0;border-radius:20px;max-width:480px;width:100%;overflow:hidden;box-shadow:0 24px 60px rgba(7,18,36,.22)">
            <div style="background:#071224;color:#fff;padding:16px 20px"><h3 id="lbPubConfirmTitle" style="margin:0;font-family:Fraunces,Georgia,serif;font-size:1.2rem">Publish layout live?</h3></div>
            <div style="padding:18px 20px;background:#fff8ee;color:#071224;font-size:.92rem;line-height:1.5">Your current draft header and widgets will immediately replace what customers see on your live storefront. You can keep editing safely with Save Draft anytime.</div>
            <div style="padding:12px 20px;background:#fff;border-top:1px solid #e9dfcf;display:flex;gap:8px;justify-content:flex-end">
              <button type="button" class="btn ghost sm" id="lbPubFbCancel" style="margin-top:0">Cancel</button>
              <button type="button" class="btn sm" id="lbPubFbOk" style="margin-top:0">Publish Live</button>
            </div>
          </div>`;
          document.body.appendChild(bd);
          const close = () => {
            document.removeEventListener("keydown", onKey);
            bd.remove();
            if (opener && opener.focus) opener.focus();
          };
          const onKey = (ev) => { if (ev.key === "Escape") close(); };
          document.addEventListener("keydown", onKey);
          bd.onclick = (ev) => { if (ev.target === bd) close(); };
          bd.querySelector("#lbPubFbCancel").onclick = close;
          bd.querySelector("#lbPubFbOk").onclick = () => { close(); runPublish(); };
          bd.querySelector("#lbPubFbOk").focus();
        }
      };
    }
    const search = $("#lbWidgetSearch");
    if (search) search.addEventListener("input", renderPalette);
    document.addEventListener("keydown", (e) => {
      if (!lbLoaded) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        const t = e.target;
        if (t && t.closest && t.closest("input, textarea, select")) return;
        e.preventDefault(); undo();
      }
    });
    // Lazy-load the first time the Layout Builder tab is opened.
    document.addEventListener("click", (e) => {
      const tab = e.target.closest && e.target.closest("[data-tab]");
      if (tab && tab.dataset.tab === "widgets" && !lbLoaded) lbLoad();
    }, true);
  }

  wire();
  window.__ftLbLoad = lbLoad; // Theme-pane logo uploads refresh the builder draft through this
  if (readCookie("ft_csrf")) lbLoad();
})();
