/* Freeternity.tech Classic Admin — S3 Media & Content Gallery (zero-dependency IIFE)
 *
 * Backend Contract:
 *   GET    /api/admin/media?folder=&type=&q=
 *          -> { items: MediaAsset[], quota: { usedBytes, maxBytes, assetCount, pendingBytes? } }
 *   POST   /api/admin/media/presign
 *          -> { assetId, uploadUrl, s3Key, publicUrl, contentType, requiredHeaders? }
 *          (413 STORAGE_QUOTA_EXCEEDED: { detail, code, usedBytes, maxBytes, remainingBytes })
 *   PUT    <presigned uploadUrl>  (XMLHttpRequest for live progress bars)
 *   POST   /api/admin/media/{assetId}/confirm
 *          -> { item: MediaAsset, quota }
 *   PATCH  /api/admin/media/{assetId}   { title?, altText?, folder? }
 *          -> { item: MediaAsset, quota }
 *   DELETE /api/admin/media/{assetId}?force=false|true
 *          -> 200 { ok: true, quota } | 409 { code: "ASSET_IN_USE", usedIn: [...] }
 *
 * Public API:
 *   window.FTMediaGallery = { mount, refresh, openPicker, getQuota, compressImageFile }
 *   window.FTMediaPicker  = { open({ accept, multiple, folder, onSelect }) }
 *   Note: onSelect receives an array of selected MediaAsset objects (e.g. [asset]).
 */
(function () {
  "use strict";

  const API_BASE = "/api/admin/media";
  const MAX_TENANT_STORAGE_BYTES = 2 * 1024 * 1024 * 1024; // 2 GB
  const MAX_SINGLE_IMAGE_BYTES = 15 * 1024 * 1024; // 15 MB
  const MAX_SINGLE_DOC_BYTES = 25 * 1024 * 1024; // 25 MB
  const MAX_SINGLE_VIDEO_BYTES = 50 * 1024 * 1024; // 50 MB
  const MAX_PRECOMPRESS_IMAGE_BYTES = 35 * 1024 * 1024; // guard browser canvas RAM
  const MAX_IMAGE_DIM = 1920;
  const WEBP_QUALITY = 0.82;
  const WEBP_PREF_KEY = "ftmg_webp_compress_v1";

  const FOLDERS = [
    { id: "all", label: "All" },
    { id: "products", label: "Products" },
    { id: "banners", label: "Banners" },
    { id: "logos", label: "Logos" },
    { id: "videos", label: "Videos" },
    { id: "documents", label: "Docs" },
  ];
  const UPLOAD_FOLDERS = FOLDERS.filter((f) => f.id !== "all");

  const ALLOWED_MIMES = new Set([
    "image/jpeg",
    "image/png",
    "image/webp",
    "image/svg+xml",
    "application/pdf",
    "video/mp4",
  ]);
  const EXT_TO_MIME = {
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    png: "image/png",
    webp: "image/webp",
    svg: "image/svg+xml",
    pdf: "application/pdf",
    mp4: "video/mp4",
  };
  const MIME_EXTS = {
    "image/jpeg": ["jpg", "jpeg"],
    "image/png": ["png"],
    "image/webp": ["webp"],
    "image/svg+xml": ["svg"],
    "application/pdf": ["pdf"],
    "video/mp4": ["mp4"],
  };

  /* ---------- Utilities ---------- */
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
  function readCookie(name) {
    const m = document.cookie.match(
      new RegExp("(?:^|; )" + name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "=([^;]*)")
    );
    return m ? decodeURIComponent(m[1]) : "";
  }
  function safeUrl(raw) {
    const s = String(raw || "").trim();
    if (!s) return "";
    if (s.startsWith("/") && !s.startsWith("//")) return s;
    if (/^https?:\/\//i.test(s)) return s;
    return "";
  }
  function absoluteUrl(raw) {
    const u = safeUrl(raw);
    if (!u) return "";
    if (u.startsWith("/")) return location.origin + u;
    return u;
  }
  function fmtBytes(bytes) {
    const n = Math.max(0, Number(bytes) || 0);
    if (n < 1024) return `${Math.round(n)} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10 * 1024 ? 1 : 0)} KB`;
    if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(n < 100 * 1024 * 1024 ? 2 : 1)} MB`;
    return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }
  function fileExt(name) {
    const m = String(name || "").toLowerCase().match(/\.([a-z0-9]+)$/);
    return m ? m[1] : "";
  }
  function inferMime(file) {
    const rawType = String((file && file.type) || "").toLowerCase().trim();
    const ext = fileExt(file && file.name);
    if (rawType === "image/jpg") return "image/jpeg";
    if (rawType && ALLOWED_MIMES.has(rawType)) return rawType;
    if (!rawType && EXT_TO_MIME[ext]) return EXT_TO_MIME[ext];
    return rawType;
  }
  function assetKind(item) {
    if (!item) return "image";
    if (item.kind === "video" || item.kind === "pdf" || item.kind === "image") return item.kind;
    const ct = String(item.contentType || "").toLowerCase();
    if (ct.startsWith("video/")) return "video";
    if (ct === "application/pdf") return "pdf";
    return "image";
  }
  function folderLabel(id) {
    const found = FOLDERS.find((f) => f.id === id);
    return found ? found.label : (id || "Products");
  }
  function notifyToast(msg) {
    const el = qs("#toast");
    if (!el) return;
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(el._h);
    el._h = setTimeout(() => { el.hidden = true; }, 3400);
  }
  function readCompressPref() {
    try {
      const v = localStorage.getItem(WEBP_PREF_KEY);
      return v === null ? true : v === "1";
    } catch (_) {
      return true;
    }
  }
  function saveCompressPref(enabled) {
    try { localStorage.setItem(WEBP_PREF_KEY, enabled ? "1" : "0"); } catch (_) {}
  }

  /* ---------- API Layer (honest errors, single 401 refresh attempt) ---------- */
  let _refreshing = null;
  async function refreshSession() {
    if (!_refreshing) {
      _refreshing = (async () => {
        const csrf = readCookie("ft_csrf");
        const r = await fetch("/api/auth/refresh", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json", ...(csrf ? { "X-CSRF-Token": csrf } : {}) },
        });
        if (!r.ok) throw new Error("Session expired");
        return true;
      })().finally(() => { _refreshing = null; });
    }
    return _refreshing;
  }

  function makeApiError(status, data, fallbackMsg) {
    const msg = (data && (data.detail || data.message || data.error)) || fallbackMsg || `Request failed (${status})`;
    const err = new Error(msg);
    err.status = status;
    err.code = data && data.code ? data.code : null;
    err.data = data || {};
    return err;
  }

  async function apiJson(path, opts, _retry) {
    const options = opts || {};
    const method = (options.method || "GET").toUpperCase();
    const needsCsrf = ["POST", "PUT", "PATCH", "DELETE"].includes(method);
    const csrf = needsCsrf ? readCookie("ft_csrf") : "";
    let resp;
    try {
      resp = await fetch(API_BASE + path, {
        ...options,
        method,
        credentials: "same-origin",
        headers: {
          ...(options.body ? { "Content-Type": "application/json" } : {}),
          ...(csrf ? { "X-CSRF-Token": csrf } : {}),
          ...(options.headers || {}),
        },
      });
    } catch (_) {
      const err = new Error(
        navigator.onLine === false
          ? "You appear to be offline. Reconnect and try again."
          : "Network error contacting Media Gallery service. Please retry."
      );
      err.status = 0;
      err.code = "NETWORK_ERROR";
      throw err;
    }

    if (resp.status === 401 && _retry !== false) {
      try {
        await refreshSession();
        return apiJson(path, opts, false);
      } catch (_) {
        // Fall through with original 401
      }
    }

    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      throw makeApiError(
        resp.status,
        data,
        resp.status === 401
          ? "Session expired — please sign in again to manage media."
          : resp.status === 413
            ? "Storage quota exceeded (2 GB limit per store)."
            : `Media request failed (HTTP ${resp.status}).`
      );
    }
    return data;
  }

  function xhrPutFile(uploadUrl, file, contentType, requiredHeaders, onProgress) {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open("PUT", uploadUrl, true);
      const isSameOrigin = uploadUrl.startsWith("/") || uploadUrl.startsWith(location.origin + "/");
      xhr.withCredentials = isSameOrigin;
      xhr.timeout = 180000; // 3 min for up to 50 MB MP4

      const headers = requiredHeaders && typeof requiredHeaders === "object" ? requiredHeaders : {};
      let sentContentType = false;
      Object.entries(headers).forEach(([k, v]) => {
        const lower = k.toLowerCase();
        if (lower === "host" || lower === "content-length") return;
        if (lower === "content-type") sentContentType = true;
        xhr.setRequestHeader(k, String(v));
      });
      if (!sentContentType && contentType) {
        xhr.setRequestHeader("Content-Type", contentType);
      }

      if (xhr.upload && typeof onProgress === "function") {
        xhr.upload.addEventListener("progress", (ev) => {
          if (ev.lengthComputable && ev.total > 0) {
            onProgress(Math.min(100, Math.round((ev.loaded / ev.total) * 100)));
          }
        });
      }

      xhr.addEventListener("load", () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          if (typeof onProgress === "function") onProgress(100);
          resolve();
        } else {
          const detail = xhr.status === 403
            ? "Upload URL expired or was rejected by storage (HTTP 403)."
            : `Direct storage upload failed (HTTP ${xhr.status}).`;
          const err = new Error(detail);
          err.status = xhr.status;
          err.code = "S3_UPLOAD_FAILED";
          reject(err);
        }
      });
      xhr.addEventListener("error", () => {
        const err = new Error("Storage upload failed — check your connection or CORS configuration.");
        err.status = 0;
        err.code = "S3_UPLOAD_ERROR";
        reject(err);
      });
      xhr.addEventListener("timeout", () => {
        const err = new Error("Upload timed out before completing. Please try again.");
        err.status = 0;
        err.code = "S3_UPLOAD_TIMEOUT";
        reject(err);
      });
      xhr.addEventListener("abort", () => {
        const err = new Error("Upload was cancelled.");
        err.status = 0;
        err.code = "UPLOAD_ABORTED";
        reject(err);
      });

      xhr.send(file);
    });
  }

  /* ---------- Client-side Canvas WebP Auto-Compression ---------- */
  function loadImageElement(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.decoding = "async";
      img.onload = () => {
        URL.revokeObjectURL(url);
        resolve(img);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error("Could not decode image"));
      };
      img.src = url;
    });
  }

  async function decodeImage(file) {
    if (typeof createImageBitmap === "function") {
      try {
        const bmp = await createImageBitmap(file);
        return { source: bmp, width: bmp.width, height: bmp.height, close: () => { if (bmp.close) bmp.close(); } };
      } catch (_) {
        // Fallback to HTMLImageElement
      }
    }
    const img = await loadImageElement(file);
    return { source: img, width: img.naturalWidth || img.width, height: img.naturalHeight || img.height, close: () => {} };
  }

  /**
   * Compress JPEG/PNG (and oversized >250KB / >1920px WebP) via HTML5 Canvas -> WebP.
   * Skips SVG, PDF, MP4, and already-small WebP cleanly.
   */
  async function compressImageFile(file, enabled) {
    const originalBytes = file.size || 0;
    const mime = inferMime(file);
    if (!enabled) {
      return { file, originalBytes, compressedBytes: originalBytes, didCompress: false, reason: "Compression off" };
    }
    if (mime === "image/svg+xml" || mime === "application/pdf" || mime === "video/mp4") {
      return { file, originalBytes, compressedBytes: originalBytes, didCompress: false, reason: "Skipped non-raster" };
    }
    if (mime === "image/webp" && originalBytes <= 250 * 1024) {
      return { file, originalBytes, compressedBytes: originalBytes, didCompress: false, reason: "Small WebP kept" };
    }
    if (mime !== "image/jpeg" && mime !== "image/png" && mime !== "image/webp") {
      return { file, originalBytes, compressedBytes: originalBytes, didCompress: false, reason: "Unsupported for WebP" };
    }
    if (typeof document === "undefined" || typeof HTMLCanvasElement === "undefined") {
      return { file, originalBytes, compressedBytes: originalBytes, didCompress: false, reason: "Canvas unavailable" };
    }

    let decoded = null;
    try {
      decoded = await decodeImage(file);
      const srcW = decoded.width;
      const srcH = decoded.height;
      if (!srcW || !srcH) {
        return { file, originalBytes, compressedBytes: originalBytes, didCompress: false, reason: "Invalid dimensions" };
      }

      // Skip already-small WebP that also fits inside MAX_IMAGE_DIM
      if (mime === "image/webp" && Math.max(srcW, srcH) <= MAX_IMAGE_DIM) {
        return { file, originalBytes, compressedBytes: originalBytes, didCompress: false, reason: "WebP already optimal" };
      }

      const scale = Math.min(1, MAX_IMAGE_DIM / Math.max(srcW, srcH));
      const dstW = Math.max(1, Math.round(srcW * scale));
      const dstH = Math.max(1, Math.round(srcH * scale));

      const canvas = document.createElement("canvas");
      canvas.width = dstW;
      canvas.height = dstH;
      const ctx = canvas.getContext("2d");
      if (!ctx || typeof canvas.toBlob !== "function") {
        return { file, originalBytes, compressedBytes: originalBytes, didCompress: false, reason: "Canvas 2D unavailable" };
      }
      ctx.drawImage(decoded.source, 0, 0, dstW, dstH);

      const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/webp", WEBP_QUALITY));
      if (!blob || blob.type !== "image/webp" || blob.size >= originalBytes) {
        return {
          file,
          originalBytes,
          compressedBytes: originalBytes,
          didCompress: false,
          reason: blob && blob.type !== "image/webp" ? "WebP unsupported by browser" : "Original was smaller",
        };
      }

      const base = String(file.name || "image").replace(/\.[^.]+$/, "") || "image";
      const outName = `${base}.webp`;
      const outFile = new File([blob], outName, { type: "image/webp", lastModified: Date.now() });
      return {
        file: outFile,
        originalBytes,
        compressedBytes: outFile.size,
        didCompress: true,
        width: dstW,
        height: dstH,
      };
    } catch (_) {
      return { file, originalBytes, compressedBytes: originalBytes, didCompress: false, reason: "Fallback to original" };
    } finally {
      if (decoded && decoded.close) decoded.close();
    }
  }

  /* ---------- Validation & Accept Matching ---------- */
  function maxBytesForMime(mime) {
    if (mime === "video/mp4") return MAX_SINGLE_VIDEO_BYTES;
    if (mime === "application/pdf") return MAX_SINGLE_DOC_BYTES;
    return MAX_SINGLE_IMAGE_BYTES;
  }

  function validateFilePreCompress(file, compressOn) {
    const mime = inferMime(file);
    const ext = fileExt(file.name);
    if (!ALLOWED_MIMES.has(mime)) {
      return { ok: false, error: `Unsupported file type (${file.name}). Allowed: JPEG, PNG, WebP, SVG, PDF, MP4.` };
    }
    const validExts = MIME_EXTS[mime] || [];
    if (ext && validExts.length && !validExts.includes(ext)) {
      return { ok: false, error: `Extension .${ext} does not match content type ${mime}.` };
    }
    if (file.size <= 0) {
      return { ok: false, error: `"${file.name}" is empty (0 bytes).` };
    }
    const cap = maxBytesForMime(mime);
    const preCap = (compressOn && (mime === "image/jpeg" || mime === "image/png"))
      ? MAX_PRECOMPRESS_IMAGE_BYTES
      : cap;
    if (file.size > preCap) {
      const label = mime === "video/mp4" ? "video" : (mime === "application/pdf" ? "PDF" : "image");
      return { ok: false, error: `"${file.name}" is ${fmtBytes(file.size)} — max ${label} size is ${fmtBytes(cap)}.` };
    }
    return { ok: true, mime };
  }

  function matchesAccept(item, acceptStr) {
    if (!acceptStr || acceptStr === "*/*") return true;
    const tokens = String(acceptStr).split(",").map((t) => t.trim().toLowerCase()).filter(Boolean);
    if (!tokens.length) return true;
    const ct = String(item.contentType || "").toLowerCase();
    const ext = "." + fileExt(item.fileName);
    return tokens.some((tok) => {
      if (tok === ct) return true;
      if (tok.endsWith("/*")) return ct.startsWith(tok.slice(0, -1));
      if (tok.startsWith(".")) return ext === tok;
      return false;
    });
  }

  function suggestFolderForMime(mime, fallbackFolder) {
    if (fallbackFolder && fallbackFolder !== "all") return fallbackFolder;
    if (mime === "video/mp4") return "videos";
    if (mime === "application/pdf") return "documents";
    return "products";
  }

  /* ---------- Module State ---------- */
  const state = {
    mounted: false,
    items: [],
    quota: {
      usedBytes: 0,
      maxBytes: MAX_TENANT_STORAGE_BYTES,
      assetCount: 0,
      pendingBytes: 0,
    },
    folder: "all",
    typeFilter: "",
    query: "",
    viewMode: "grid",
    uploadFolder: "products",
    compressEnabled: readCompressPref(),
    sessionSavedBytes: 0,
    sessionCompressedCount: 0,
    loading: false,
    error: null,
    banner: null, // { kind: 'error'|'warn'|'ok', title, text }
    queue: [], // { id, name, status, progress, meta, error, kind }
    inFlightBytes: 0,
    lastFocused: null,
    searchTimer: null,
  };

  let qSeq = 0;

  /* ---------- Quota Helper ---------- */
  function normalizeQuota(q) {
    const src = q || {};
    return {
      usedBytes: Math.max(0, Number(src.usedBytes) || 0),
      maxBytes: Math.max(1, Number(src.maxBytes) || MAX_TENANT_STORAGE_BYTES),
      assetCount: Math.max(0, Number(src.assetCount) || 0),
      pendingBytes: Math.max(0, Number(src.pendingBytes) || 0),
    };
  }
  function quotaStatus(q) {
    const pct = Math.min(100, ((q.usedBytes + q.pendingBytes) / q.maxBytes) * 100);
    const level = pct > 90 ? "crit" : (pct >= 75 ? "warn" : "ok");
    const label = level === "crit" ? "Almost full" : (level === "warn" ? "Running low" : "Healthy");
    return { pct, level, label };
  }
  function quotaMeterMarkup(q) {
    const st = quotaStatus(q);
    const pctText = st.pct < 1 && q.usedBytes > 0 ? "<1%" : `${Math.round(st.pct)}%`;
    const remain = Math.max(0, q.maxBytes - q.usedBytes - q.pendingBytes);
    const pendingNote = q.pendingBytes > 0
      ? ` · ${fmtBytes(q.pendingBytes)} pending`
      : "";
    return `
      <div class="ftmg-quota is-${st.level}">
        <div class="ftmg-quota-head">
          <div class="ftmg-quota-title">
            <h3>Storage Used</h3>
            <span class="ftmg-pill is-${st.level}">${escHtml(st.label)} · ${escHtml(pctText)}</span>
          </div>
          <div class="ftmg-quota-stats">
            ${escHtml(fmtBytes(q.usedBytes))} / ${escHtml(fmtBytes(q.maxBytes))}
          </div>
        </div>
        <div class="ftmg-meter-track" role="progressbar" aria-label="Store media storage usage" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(st.pct)}">
          <div class="ftmg-meter-fill" style="width:${Math.max(st.pct > 0 ? 1.5 : 0, st.pct).toFixed(1)}%"></div>
        </div>
        <div class="ftmg-quota-sub">
          <span>${q.assetCount} file${q.assetCount === 1 ? "" : "s"}${escHtml(pendingNote)}</span>
          <span>${escHtml(fmtBytes(remain))} remaining</span>
        </div>
      </div>`;
  }

  /* ---------- Asset Markup Helpers ---------- */
  function assetThumbMarkup(item, compact) {
    const kind = assetKind(item);
    const url = safeUrl(item.publicUrl);
    const alt = escHtml(item.altText || item.title || item.fileName || "Media asset");
    if (kind === "image") {
      if (url) {
        return `<img src="${escHtml(url)}" alt="${alt}" loading="lazy">`;
      }
      return compact
        ? `<div class="ftmg-thumb-doc is-image" aria-hidden="true"><span style="font-size:1.15rem">IMG</span></div>`
        : `<div class="ftmg-thumb-doc is-image" role="img" aria-label="${alt}"><span class="ftmg-thumb-glyph" aria-hidden="true">🖼</span><span>Preview unavailable</span></div>`;
    }
    if (kind === "video") {
      return compact
        ? `<div class="ftmg-thumb-doc is-video" aria-hidden="true"><span style="font-size:1.3rem">▶</span></div>`
        : `<div class="ftmg-thumb-doc is-video"><span class="ftmg-thumb-glyph" aria-hidden="true">▶</span><span>MP4 Video</span></div>`;
    }
    if (kind === "pdf") {
      return compact
        ? `<div class="ftmg-thumb-doc is-pdf" aria-hidden="true"><span style="font-size:1.25rem">PDF</span></div>`
        : `<div class="ftmg-thumb-doc is-pdf"><span class="ftmg-thumb-glyph" aria-hidden="true">📄</span><span>PDF Document</span></div>`;
    }
    return compact
      ? `<div class="ftmg-thumb-doc is-image" aria-hidden="true"><span style="font-size:1.15rem">FILE</span></div>`
      : `<div class="ftmg-thumb-doc is-image"><span class="ftmg-thumb-glyph" aria-hidden="true">📎</span><span>Media File</span></div>`;
  }

  function formatUsedInEntry(entry) {
    if (typeof entry === "string") return entry;
    if (entry && typeof entry === "object") {
      const kind = entry.type || entry.kind || entry.entity || "Reference";
      const label = entry.name || entry.title || entry.label || entry.id || "item";
      const detail = entry.field || entry.location ? ` (${entry.field || entry.location})` : "";
      return `${kind}: ${label}${detail}`;
    }
    return String(entry);
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text);
    }
    return new Promise((resolve, reject) => {
      try {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand("copy");
        document.body.removeChild(ta);
        if (ok) resolve();
        else reject(new Error("Copy failed"));
      } catch (err) {
        reject(err);
      }
    });
  }

  /* ---------- Core Upload Pipeline (Pre-check -> WebP -> Presign -> XHR PUT -> Confirm) ---------- */
  async function uploadBatch(fileList, opts) {
    const options = opts || {};
    const files = Array.from(fileList || []).filter(Boolean);
    if (!files.length) return [];

    const onQueueUpdate = typeof options.onQueueUpdate === "function" ? options.onQueueUpdate : () => {};
    const onError = typeof options.onError === "function" ? options.onError : () => {};
    const onQuota = typeof options.onQuota === "function" ? options.onQuota : () => {};
    const compressOn = options.compressEnabled !== undefined ? options.compressEnabled : state.compressEnabled;
    const requestedFolder = options.folder || state.uploadFolder || "products";
    const uploaded = [];

    for (const rawFile of files) {
      const qid = "q" + (++qSeq);
      const qItem = {
        id: qid,
        name: rawFile.name || "upload",
        progress: 0,
        status: "checking",
        meta: "Checking file…",
        error: "",
      };
      state.queue.unshift(qItem);
      if (state.queue.length > 20) state.queue.length = 20;
      onQueueUpdate();

      const check = validateFilePreCompress(rawFile, compressOn);
      if (!check.ok) {
        qItem.status = "error";
        qItem.error = check.error;
        qItem.meta = check.error;
        onError("Upload skipped", check.error);
        onQueueUpdate();
        continue;
      }

      if (options.accept) {
        const probeItem = { contentType: check.mime, fileName: rawFile.name };
        if (!matchesAccept(probeItem, options.accept)) {
          const msg = `"${rawFile.name}" does not match required file type (${options.accept}).`;
          qItem.status = "error";
          qItem.error = msg;
          qItem.meta = msg;
          onError("File type mismatch", msg);
          onQueueUpdate();
          continue;
        }
      }

      let finalFile = rawFile;
      let savedText = "";
      let savedBytes = 0;

      if (compressOn && (check.mime === "image/jpeg" || check.mime === "image/png" || check.mime === "image/webp")) {
        qItem.status = "compressing";
        qItem.meta = "Optimizing to WebP…";
        qItem.progress = 8;
        onQueueUpdate();
        const res = await compressImageFile(rawFile, compressOn);
        finalFile = res.file;
        if (res.didCompress) {
          savedBytes = Math.max(0, res.originalBytes - res.compressedBytes);
          const pctSaved = res.originalBytes > 0 ? Math.round((savedBytes / res.originalBytes) * 100) : 0;
          savedText = `WebP saved ${fmtBytes(savedBytes)} (-${pctSaved}%)`;
        }
      }

      const finalMime = inferMime(finalFile) || check.mime;
      const postCap = maxBytesForMime(finalMime);
      if (finalFile.size > postCap) {
        const msg = `"${rawFile.name}" is ${fmtBytes(finalFile.size)} after optimization — exceeds ${fmtBytes(postCap)} limit.`;
        qItem.status = "error";
        qItem.error = msg;
        qItem.meta = msg;
        onError("File too large", msg);
        onQueueUpdate();
        continue;
      }

      // Client-side 2 GB quota pre-check before hitting presign
      const projected = state.quota.usedBytes + state.quota.pendingBytes + state.inFlightBytes + finalFile.size;
      if (projected > state.quota.maxBytes) {
        const remain = Math.max(0, state.quota.maxBytes - state.quota.usedBytes - state.quota.pendingBytes - state.inFlightBytes);
        const msg = `Not enough storage left for "${finalFile.name}" (${fmtBytes(finalFile.size)}). Remaining: ${fmtBytes(remain)} of ${fmtBytes(state.quota.maxBytes)}.`;
        qItem.status = "error";
        qItem.error = msg;
        qItem.meta = msg;
        onError("Storage quota exceeded (2 GB)", msg);
        onQueueUpdate();
        continue;
      }

      const targetFolder = suggestFolderForMime(finalMime, requestedFolder);
      state.inFlightBytes += finalFile.size;
      qItem.name = finalFile.name;
      qItem.status = "presigning";
      qItem.progress = 15;
      qItem.meta = savedText ? `${savedText} · Preparing upload…` : "Preparing secure S3 upload…";
      onQueueUpdate();

      try {
        const presign = await apiJson("/presign", {
          method: "POST",
          body: JSON.stringify({
            fileName: finalFile.name,
            contentType: finalMime,
            sizeBytes: finalFile.size,
            folder: targetFolder,
            title: finalFile.name.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ").trim().slice(0, 140),
          }),
        });

        if (!presign || !presign.uploadUrl || !presign.assetId) {
          throw new Error("Storage service returned an incomplete upload ticket.");
        }

        qItem.status = "uploading";
        qItem.progress = 18;
        qItem.meta = savedText ? `${savedText} · Uploading 0%` : "Uploading to S3… 0%";
        onQueueUpdate();

        await xhrPutFile(
          presign.uploadUrl,
          finalFile,
          presign.contentType || finalMime,
          presign.requiredHeaders,
          (pct) => {
            qItem.progress = Math.max(18, Math.min(92, Math.round(18 + pct * 0.74)));
            qItem.meta = savedText
              ? `${savedText} · Uploading ${pct}%`
              : `Uploading to S3… ${pct}%`;
            onQueueUpdate();
          }
        );

        qItem.status = "confirming";
        qItem.progress = 95;
        qItem.meta = "Verifying uploaded file…";
        onQueueUpdate();

        const confirmed = await apiJson(`/${encodeURIComponent(presign.assetId)}/confirm`, {
          method: "POST",
          body: JSON.stringify({}),
        });

        if (savedBytes > 0) {
          state.sessionSavedBytes += savedBytes;
          state.sessionCompressedCount += 1;
        }

        qItem.status = "done";
        qItem.progress = 100;
        qItem.meta = savedText
          ? `Uploaded (${fmtBytes(finalFile.size)}) · ${savedText}`
          : `Uploaded (${fmtBytes(finalFile.size)})`;

        if (confirmed && confirmed.quota) {
          state.quota = normalizeQuota(confirmed.quota);
          onQuota(state.quota);
        }
        if (confirmed && confirmed.item) {
          uploaded.push(confirmed.item);
        }
        onQueueUpdate();
      } catch (err) {
        let msg = err && err.message ? err.message : "Upload failed.";
        if (err && err.status === 413) {
          const remain = err.data && typeof err.data.remainingBytes === "number"
            ? ` (${fmtBytes(err.data.remainingBytes)} remaining)`
            : "";
          msg = `${msg}${remain}`;
          if (err.data && typeof err.data.usedBytes === "number") {
            state.quota = normalizeQuota({
              ...state.quota,
              usedBytes: err.data.usedBytes,
              maxBytes: err.data.maxBytes || state.quota.maxBytes,
            });
            onQuota(state.quota);
          }
        }
        qItem.status = "error";
        qItem.error = msg;
        qItem.meta = msg;
        onError(err && err.status === 413 ? "Storage quota exceeded" : "Upload failed", msg);
        onQueueUpdate();
      } finally {
        state.inFlightBytes = Math.max(0, state.inFlightBytes - finalFile.size);
      }
    }

    return uploaded;
  }

  /* ---------- Edit & Delete Modals ---------- */
  function ensureUtilityModals() {
    if (qs("#ftmgEditModal")) return;

    const editBd = document.createElement("div");
    editBd.id = "ftmgEditModal";
    editBd.className = "ftmg-modal-backdrop";
    editBd.hidden = true;
    editBd.setAttribute("role", "dialog");
    editBd.setAttribute("aria-modal", "true");
    editBd.setAttribute("aria-labelledby", "ftmgEditTitle");
    editBd.innerHTML = `
      <div class="ftmg-modal">
        <div class="ftmg-modal-head">
          <h3 id="ftmgEditTitle">Edit File Details</h3>
          <button type="button" class="ftmg-btn ftmg-btn-dark-ghost ftmg-btn-sm" id="ftmgEditClose" aria-label="Close edit dialog">Close</button>
        </div>
        <form id="ftmgEditForm" class="ftmg-modal-body">
          <div id="ftmgEditPreview" class="ftmg-edit-preview"></div>
          <div id="ftmgEditErr" class="ftmg-banner" hidden role="alert"></div>
          <label for="ftmgEditTitleInput">Display title</label>
          <input id="ftmgEditTitleInput" type="text" maxlength="160" placeholder="e.g. Banarasi Silk Saree — Hero">
          <label for="ftmgEditAltInput">Alt text (helps accessibility &amp; SEO)</label>
          <input id="ftmgEditAltInput" type="text" maxlength="300" placeholder="Describe what appears in the image or document">
          <label for="ftmgEditFolderSelect">Folder</label>
          <select id="ftmgEditFolderSelect">
            ${UPLOAD_FOLDERS.map((f) => `<option value="${escHtml(f.id)}">${escHtml(f.label)}</option>`).join("")}
          </select>
        </form>
        <div class="ftmg-modal-foot">
          <span class="ftmg-q-meta" id="ftmgEditFileMeta"></span>
          <div class="ftmg-modal-foot-right">
            <button type="button" class="ftmg-btn" id="ftmgEditCancel">Cancel</button>
            <button type="submit" form="ftmgEditForm" class="ftmg-btn ftmg-btn-primary" id="ftmgEditSave">Save Changes</button>
          </div>
        </div>
      </div>`;
    document.body.appendChild(editBd);

    const delBd = document.createElement("div");
    delBd.id = "ftmgDeleteModal";
    delBd.className = "ftmg-modal-backdrop";
    delBd.hidden = true;
    delBd.setAttribute("role", "dialog");
    delBd.setAttribute("aria-modal", "true");
    delBd.setAttribute("aria-labelledby", "ftmgDelTitle");
    delBd.innerHTML = `
      <div class="ftmg-modal">
        <div class="ftmg-modal-head">
          <h3 id="ftmgDelTitle">Delete File</h3>
          <button type="button" class="ftmg-btn ftmg-btn-dark-ghost ftmg-btn-sm" id="ftmgDelClose" aria-label="Close delete dialog">Close</button>
        </div>
        <div class="ftmg-modal-body">
          <div id="ftmgDelErr" class="ftmg-banner" hidden role="alert"></div>
          <p id="ftmgDelCopy" style="margin:0 0 10px;font-size:.94rem"></p>
          <div id="ftmgDelUsedInWrap" hidden>
            <div class="ftmg-banner is-warn" role="alert">
              <div class="ftmg-banner-body">
                <strong>This file is currently in use</strong>
                Deleting it may leave a broken image or link on your storefront.
              </div>
            </div>
            <ul id="ftmgDelUsedInList" class="ftmg-usedin-list"></ul>
          </div>
        </div>
        <div class="ftmg-modal-foot">
          <span class="ftmg-q-meta">Removes file from S3 &amp; frees storage quota</span>
          <div class="ftmg-modal-foot-right">
            <button type="button" class="ftmg-btn" id="ftmgDelCancel">Cancel</button>
            <button type="button" class="ftmg-btn ftmg-btn-danger-solid" id="ftmgDelConfirm">Delete File</button>
          </div>
        </div>
      </div>`;
    document.body.appendChild(delBd);

    // Close helpers
    const closeEdit = () => {
      editBd.hidden = true;
      if (state.lastFocused && state.lastFocused.focus) state.lastFocused.focus();
    };
    const closeDel = () => {
      delBd.hidden = true;
      if (state.lastFocused && state.lastFocused.focus) state.lastFocused.focus();
    };
    qs("#ftmgEditClose").addEventListener("click", closeEdit);
    qs("#ftmgEditCancel").addEventListener("click", closeEdit);
    editBd.addEventListener("click", (e) => { if (e.target === editBd) closeEdit(); });
    qs("#ftmgDelClose").addEventListener("click", closeDel);
    qs("#ftmgDelCancel").addEventListener("click", closeDel);
    delBd.addEventListener("click", (e) => { if (e.target === delBd) closeDel(); });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        if (!editBd.hidden) closeEdit();
        else if (!delBd.hidden) closeDel();
      }
    });
  }

  function openEditModal(item, onSaved) {
    ensureUtilityModals();
    state.lastFocused = document.activeElement;
    const bd = qs("#ftmgEditModal");
    const errBox = qs("#ftmgEditErr");
    errBox.hidden = true;

    qs("#ftmgEditPreview").innerHTML = `
      <div class="ftmg-edit-preview-thumb">${assetThumbMarkup(item, true)}</div>
      <div style="min-width:0;flex:1">
        <strong style="display:block;font-size:.9rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escHtml(item.fileName)}</strong>
        <span class="ftmg-q-meta">${escHtml(fmtBytes(item.sizeBytes))} · ${escHtml(item.contentType || "")}</span>
      </div>`;
    qs("#ftmgEditTitleInput").value = item.title || "";
    qs("#ftmgEditAltInput").value = item.altText || "";
    qs("#ftmgEditFolderSelect").value = UPLOAD_FOLDERS.some((f) => f.id === item.folder) ? item.folder : "products";
    qs("#ftmgEditFileMeta").textContent = `ID: ${(item.id || "").slice(0, 8)}`;

    const form = qs("#ftmgEditForm");
    const saveBtn = qs("#ftmgEditSave");
    form.onsubmit = async (e) => {
      e.preventDefault();
      errBox.hidden = true;
      saveBtn.disabled = true;
      saveBtn.textContent = "Saving…";
      try {
        const res = await apiJson(`/${encodeURIComponent(item.id)}`, {
          method: "PATCH",
          body: JSON.stringify({
            title: qs("#ftmgEditTitleInput").value.trim(),
            altText: qs("#ftmgEditAltInput").value.trim(),
            folder: qs("#ftmgEditFolderSelect").value,
          }),
        });
        if (res.quota) state.quota = normalizeQuota(res.quota);
        bd.hidden = true;
        notifyToast("File details updated");
        if (typeof onSaved === "function") onSaved(res.item || item);
        if (state.lastFocused && state.lastFocused.focus) state.lastFocused.focus();
      } catch (err) {
        errBox.innerHTML = `<div class="ftmg-banner-body"><strong>Could not save changes</strong>${escHtml(err.message)}</div>`;
        errBox.hidden = false;
      } finally {
        saveBtn.disabled = false;
        saveBtn.textContent = "Save Changes";
      }
    };

    bd.hidden = false;
    qs("#ftmgEditTitleInput").focus();
  }

  function openDeleteModal(item, onDeleted) {
    ensureUtilityModals();
    state.lastFocused = document.activeElement;
    const bd = qs("#ftmgDeleteModal");
    const errBox = qs("#ftmgDelErr");
    const usedWrap = qs("#ftmgDelUsedInWrap");
    const usedList = qs("#ftmgDelUsedInList");
    const confirmBtn = qs("#ftmgDelConfirm");

    let needsForce = false;
    errBox.hidden = true;
    usedWrap.hidden = true;
    usedList.innerHTML = "";
    confirmBtn.disabled = false;
    confirmBtn.textContent = "Delete File";
    qs("#ftmgDelTitle").textContent = "Delete File";
    qs("#ftmgDelCopy").innerHTML = `Delete <strong>${escHtml(item.title || item.fileName)}</strong> (${escHtml(fmtBytes(item.sizeBytes))}) from your Media Gallery and S3 storage?`;

    confirmBtn.onclick = async () => {
      errBox.hidden = true;
      confirmBtn.disabled = true;
      confirmBtn.textContent = needsForce ? "Deleting…" : "Checking usage…";
      try {
        const res = await apiJson(`/${encodeURIComponent(item.id)}?force=${needsForce ? "true" : "false"}`, {
          method: "DELETE",
        });
        if (res && res.quota) state.quota = normalizeQuota(res.quota);
        bd.hidden = true;
        notifyToast("File deleted from storage");
        if (typeof onDeleted === "function") onDeleted(item);
        if (state.lastFocused && state.lastFocused.focus) state.lastFocused.focus();
      } catch (err) {
        if (err && err.status === 409 && err.data && Array.isArray(err.data.usedIn) && err.data.usedIn.length) {
          needsForce = true;
          qs("#ftmgDelTitle").textContent = "File Is In Use — Confirm Delete";
          usedList.innerHTML = err.data.usedIn.map((u) => `<li>${escHtml(formatUsedInEntry(u))}</li>`).join("");
          usedWrap.hidden = false;
          confirmBtn.textContent = "Delete Anyway";
          confirmBtn.disabled = false;
        } else {
          errBox.innerHTML = `<div class="ftmg-banner-body"><strong>Delete failed</strong>${escHtml(err.message)}</div>`;
          errBox.hidden = false;
          confirmBtn.textContent = needsForce ? "Delete Anyway" : "Delete File";
          confirmBtn.disabled = false;
        }
      }
    };

    bd.hidden = false;
    confirmBtn.focus();
  }

  /* ---------- Main Gallery Pane Render & Events ---------- */
  function renderQueueHtml(list) {
    if (!list.length) return "";
    return list.map((q) => {
      const cls = q.status === "error" ? "is-error" : (q.status === "done" ? "is-done" : "");
      return `
        <div class="ftmg-q-item ${cls}">
          <div class="ftmg-q-top">
            <span class="ftmg-q-name">${escHtml(q.name)}</span>
            <span class="ftmg-q-meta">${escHtml(q.meta)}</span>
          </div>
          <div class="ftmg-q-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${q.progress}">
            <div class="ftmg-q-bar-fill" style="width:${q.progress}%"></div>
          </div>
        </div>`;
    }).join("");
  }

  function renderMainBanner() {
    const box = qs("#ftmgBannerSlot");
    if (!box) return;
    if (!state.banner) {
      box.innerHTML = "";
      box.hidden = true;
      return;
    }
    const kindCls = state.banner.kind === "warn" ? "is-warn" : (state.banner.kind === "ok" ? "is-ok" : "");
    const showAuthLink = state.banner.status === 401;
    box.hidden = false;
    box.innerHTML = `
      <div class="ftmg-banner ${kindCls}" role="alert">
        <div class="ftmg-banner-body">
          <strong>${escHtml(state.banner.title || "Notice")}</strong>
          ${escHtml(state.banner.text || "")}
        </div>
        <div class="ftmg-banner-actions">
          ${showAuthLink ? `<a class="ftmg-btn ftmg-btn-sm" href="/auth?mode=signin">Sign in</a>` : ""}
          ${state.banner.retry ? `<button type="button" class="ftmg-btn ftmg-btn-sm" id="ftmgBannerRetry">Retry</button>` : ""}
          <button type="button" class="ftmg-btn ftmg-btn-sm" id="ftmgBannerDismiss" aria-label="Dismiss notice">Dismiss</button>
        </div>
      </div>`;
    qs("#ftmgBannerDismiss", box)?.addEventListener("click", () => {
      state.banner = null;
      renderMainBanner();
    });
    qs("#ftmgBannerRetry", box)?.addEventListener("click", () => {
      state.banner = null;
      renderMainBanner();
      refresh();
    });
  }

  function renderMainQuota() {
    const box = qs("#ftmgQuotaSlot");
    if (!box) return;
    box.innerHTML = quotaMeterMarkup(state.quota);
  }

  function renderMainQueue() {
    const box = qs("#ftmgQueueSlot");
    if (!box) return;
    const html = renderQueueHtml(state.queue);
    box.innerHTML = html;
    box.hidden = !html;
    const sav = qs("#ftmgSavingsBadge");
    if (sav) {
      if (state.sessionSavedBytes > 0) {
        sav.hidden = false;
        sav.textContent = `Saved ${fmtBytes(state.sessionSavedBytes)} (${state.sessionCompressedCount} photo${state.sessionCompressedCount === 1 ? "" : "s"})`;
      } else {
        sav.hidden = true;
      }
    }
  }

  function renderMainAssets() {
    const box = qs("#ftmgAssetsSlot");
    if (!box) return;
    if (state.loading) {
      box.innerHTML = `<div class="ftmg-empty"><p>Loading your media library…</p></div>`;
      return;
    }
    if (state.error && !state.items.length) {
      box.innerHTML = `
        <div class="ftmg-empty">
          <div class="ftmg-empty-glyph" aria-hidden="true">⚠</div>
          <h3>Could not load Media Gallery</h3>
          <p>${escHtml(state.error)}</p>
          <button type="button" class="ftmg-btn ftmg-btn-primary" id="ftmgEmptyRetry">Retry</button>
        </div>`;
      qs("#ftmgEmptyRetry", box)?.addEventListener("click", () => refresh());
      return;
    }
    if (!state.items.length) {
      const filtered = state.folder !== "all" || state.typeFilter || state.query.trim();
      box.innerHTML = `
        <div class="ftmg-empty">
          <div class="ftmg-empty-glyph" aria-hidden="true">🖼</div>
          <h3>${filtered ? "No matching files found" : "Your Media Gallery is empty"}</h3>
          <p>${filtered
            ? "Try switching folders, clearing your search, or uploading a new file."
            : "Upload product photos, store banners, logos, PDFs, or MP4 videos. Photos are auto-compressed to crisp WebP to save your 2 GB storage."}</p>
          <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:center;margin-top:4px">
            ${filtered ? `<button type="button" class="ftmg-btn" id="ftmgClearFilters">Clear Filters</button>` : ""}
            <button type="button" class="ftmg-btn ftmg-btn-primary" id="ftmgEmptyUpload">Upload Files</button>
          </div>
        </div>`;
      qs("#ftmgClearFilters", box)?.addEventListener("click", () => {
        state.folder = "all";
        state.typeFilter = "";
        state.query = "";
        syncFilterControls();
        refresh();
      });
      qs("#ftmgEmptyUpload", box)?.addEventListener("click", () => qs("#ftmgFileInput")?.click());
      return;
    }

    if (state.viewMode === "list") {
      box.innerHTML = `<div class="ftmg-list">${state.items.map((item) => {
        const title = item.title || item.fileName;
        const altInfo = assetKind(item) === "image"
          ? (item.altText ? `Alt: ${item.altText}` : "No alt text")
          : (item.contentType || "");
        return `
          <article class="ftmg-list-row" data-asset-id="${escHtml(item.id)}">
            <div class="ftmg-list-thumb">${assetThumbMarkup(item, true)}</div>
            <div class="ftmg-list-info">
              <div class="ftmg-asset-title">${escHtml(title)}</div>
              <div class="ftmg-asset-sub">
                <span class="ftmg-pill is-accent">${escHtml(folderLabel(item.folder))}</span>
                <span>${escHtml(fmtBytes(item.sizeBytes))}</span>
                <span>${escHtml(item.fileName)}</span>
              </div>
              <div class="ftmg-q-meta" style="margin-top:2px">${escHtml(altInfo)}</div>
            </div>
            <div class="ftmg-list-actions">
              <button type="button" class="ftmg-btn ftmg-btn-sm" data-ftmg-copy="${escHtml(item.id)}">Copy URL</button>
              <button type="button" class="ftmg-btn ftmg-btn-sm" data-ftmg-edit="${escHtml(item.id)}">Edit</button>
              <button type="button" class="ftmg-btn ftmg-btn-danger ftmg-btn-sm" data-ftmg-del="${escHtml(item.id)}">Delete</button>
            </div>
          </article>`;
      }).join("")}</div>`;
    } else {
      box.innerHTML = `<div class="ftmg-grid">${state.items.map((item) => {
        const title = item.title || item.fileName;
        return `
          <article class="ftmg-asset-card" data-asset-id="${escHtml(item.id)}">
            <div class="ftmg-thumb-box">
              ${assetThumbMarkup(item, false)}
              <span class="ftmg-size-tag">${escHtml(fmtBytes(item.sizeBytes))}</span>
            </div>
            <div class="ftmg-asset-body">
              <div class="ftmg-asset-title" title="${escHtml(title)}">${escHtml(title)}</div>
              <div class="ftmg-asset-sub">
                <span class="ftmg-pill is-accent">${escHtml(folderLabel(item.folder))}</span>
                <span>${escHtml(assetKind(item).toUpperCase())}</span>
              </div>
              <div class="ftmg-asset-actions">
                <button type="button" class="ftmg-btn ftmg-btn-sm" data-ftmg-copy="${escHtml(item.id)}" title="Copy public URL">Copy URL</button>
                <button type="button" class="ftmg-btn ftmg-btn-sm" data-ftmg-edit="${escHtml(item.id)}" title="Edit alt text, title, or move folder">Edit</button>
                <button type="button" class="ftmg-btn ftmg-btn-danger ftmg-btn-sm" data-ftmg-del="${escHtml(item.id)}" title="Delete file">Delete</button>
              </div>
            </div>
          </article>`;
      }).join("")}</div>`;
    }

    const byId = (id) => state.items.find((x) => x.id === id);
    box.querySelectorAll("[data-ftmg-copy]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const item = byId(btn.dataset.ftmgCopy);
        const url = item ? absoluteUrl(item.publicUrl) : "";
        if (!url) { notifyToast("No public URL available for this asset."); return; }
        try {
          await copyText(url);
          notifyToast("Public URL copied to clipboard");
        } catch (_) {
          prompt("Copy this URL:", url);
        }
      });
    });
    box.querySelectorAll("[data-ftmg-edit]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const item = byId(btn.dataset.ftmgEdit);
        if (item) openEditModal(item, () => refresh());
      });
    });
    box.querySelectorAll("[data-ftmg-del]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const item = byId(btn.dataset.ftmgDel);
        if (item) openDeleteModal(item, () => refresh());
      });
    });
  }

  function syncFilterControls() {
    const pane = qs("#galleryPane");
    if (!pane) return;
    qsa("[data-ftmg-folder]", pane).forEach((btn) => {
      btn.setAttribute("aria-pressed", btn.dataset.ftmgFolder === state.folder ? "true" : "false");
    });
    const typeSel = qs("#ftmgTypeFilter", pane);
    if (typeSel) typeSel.value = state.typeFilter;
    const search = qs("#ftmgSearchInput", pane);
    if (search && search.value !== state.query) search.value = state.query;
    const upSel = qs("#ftmgUploadFolder", pane);
    if (upSel) upSel.value = state.uploadFolder;
    const comp = qs("#ftmgCompressToggle", pane);
    if (comp) comp.checked = state.compressEnabled;
    qsa("[data-ftmg-view]", pane).forEach((btn) => {
      btn.setAttribute("aria-pressed", btn.dataset.ftmgView === state.viewMode ? "true" : "false");
    });
  }

  function mount() {
    const pane = qs("#galleryPane");
    if (!pane || state.mounted) return;
    state.mounted = true;

    pane.innerHTML = `
      <div class="ftmg-root">
        <div class="ftmg-head-card">
          <div class="ftmg-head-copy">
            <span class="ftmg-kicker">● S3-Backed Media Library</span>
            <h2>Media Gallery</h2>
            <p>Upload product photos, banners, logos, PDF catalogs, and MP4 videos once — reuse them anywhere in your store.</p>
          </div>
          <div class="ftmg-head-actions">
            <button type="button" class="ftmg-btn ftmg-btn-dark-ghost" id="ftmgRefreshBtn">Refresh</button>
            <button type="button" class="ftmg-btn ftmg-btn-primary" id="ftmgTopUploadBtn">Upload Files</button>
          </div>
        </div>

        <div id="ftmgBannerSlot" hidden></div>

        <div class="ftmg-card" id="ftmgQuotaSlot">${quotaMeterMarkup(state.quota)}</div>

        <div class="ftmg-card">
          <div class="ftmg-dropzone" id="ftmgDropzone">
            <div class="ftmg-drop-main">
              <div class="ftmg-drop-copy">
                <div class="ftmg-drop-icon" aria-hidden="true">⬆</div>
                <div>
                  <strong>Drop files here or upload from phone camera roll</strong>
                  <span>JPEG, PNG, WebP, SVG (≤ 15 MB) · PDF (≤ 25 MB) · MP4 (≤ 50 MB) · 2 GB store limit</span>
                </div>
              </div>
              <div class="ftmg-drop-controls">
                <label class="ftmg-folder-select-wrap" for="ftmgUploadFolder">
                  <span>Save to</span>
                  <select id="ftmgUploadFolder" class="ftmg-select">
                    ${UPLOAD_FOLDERS.map((f) => `<option value="${escHtml(f.id)}">${escHtml(f.label)}</option>`).join("")}
                  </select>
                </label>
                <button type="button" class="ftmg-btn ftmg-btn-primary" id="ftmgBrowseBtn">Choose Files</button>
                <input id="ftmgFileInput" type="file" multiple accept="image/jpeg,image/png,image/webp,image/svg+xml,application/pdf,video/mp4" class="ftmg-sr-only" aria-label="Select media files to upload">
              </div>
            </div>
            <div class="ftmg-compress-row">
              <label class="ftmg-toggle" for="ftmgCompressToggle">
                <input type="checkbox" id="ftmgCompressToggle" ${state.compressEnabled ? "checked" : ""}>
                <span>
                  Auto-compress photos to WebP (Recommended)
                  <span class="ftmg-toggle-desc">Resizes JPEG/PNG photos to max 1920px at 82% quality before uploading. Skips SVG, PDF, MP4 &amp; small WebP.</span>
                </span>
              </label>
              <span class="ftmg-pill is-ok" id="ftmgSavingsBadge" hidden></span>
            </div>
          </div>
          <div id="ftmgQueueSlot" class="ftmg-queue" hidden></div>
        </div>

        <div class="ftmg-card">
          <div class="ftmg-toolbar">
            <div class="ftmg-pills-row" role="group" aria-label="Filter media by folder">
              ${FOLDERS.map((f) => `
                <button type="button" class="ftmg-folder-pill" data-ftmg-folder="${escHtml(f.id)}" aria-pressed="${f.id === state.folder ? "true" : "false"}">${escHtml(f.label)}</button>
              `).join("")}
            </div>
            <div class="ftmg-search-bar">
              <input id="ftmgSearchInput" type="search" class="ftmg-search-input" placeholder="Search by filename, title, or alt text…" aria-label="Search media files">
              <select id="ftmgTypeFilter" class="ftmg-select" aria-label="Filter by file type">
                <option value="">All types</option>
                <option value="image">Images</option>
                <option value="video">Videos (MP4)</option>
                <option value="pdf">Documents (PDF)</option>
              </select>
              <div class="ftmg-view-toggle" role="group" aria-label="Gallery layout">
                <button type="button" class="ftmg-view-btn" data-ftmg-view="grid" aria-pressed="true">▦ Grid</button>
                <button type="button" class="ftmg-view-btn" data-ftmg-view="list" aria-pressed="false">☰ List</button>
              </div>
            </div>
          </div>
          <div id="ftmgAssetsSlot" style="margin-top:16px"></div>
        </div>
      </div>`;

    const fileInput = qs("#ftmgFileInput", pane);
    const dropzone = qs("#ftmgDropzone", pane);

    const handleFiles = async (files) => {
      if (!files || !files.length) return;
      const done = await uploadBatch(files, {
        folder: state.uploadFolder,
        compressEnabled: state.compressEnabled,
        onQueueUpdate: renderMainQueue,
        onQuota: renderMainQuota,
        onError: (title, text) => {
          state.banner = { kind: "error", title, text, retry: false };
          renderMainBanner();
        },
      });
      if (done.length) {
        notifyToast(`Uploaded ${done.length} file${done.length === 1 ? "" : "s"} to Media Gallery`);
        await refresh();
      }
    };

    qs("#ftmgTopUploadBtn", pane).addEventListener("click", () => fileInput.click());
    qs("#ftmgBrowseBtn", pane).addEventListener("click", () => fileInput.click());
    qs("#ftmgRefreshBtn", pane).addEventListener("click", () => {
      state.banner = null;
      renderMainBanner();
      refresh();
    });
    fileInput.addEventListener("change", () => {
      const files = fileInput.files ? Array.from(fileInput.files) : [];
      fileInput.value = "";
      handleFiles(files);
    });

    // Drag and drop
    ["dragenter", "dragover"].forEach((evName) => {
      dropzone.addEventListener(evName, (e) => {
        e.preventDefault();
        e.stopPropagation();
        dropzone.classList.add("is-dragover");
      });
    });
    ["dragleave", "drop"].forEach((evName) => {
      dropzone.addEventListener(evName, (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (evName === "dragleave" && dropzone.contains(e.relatedTarget)) return;
        dropzone.classList.remove("is-dragover");
      });
    });
    dropzone.addEventListener("drop", (e) => {
      const files = e.dataTransfer && e.dataTransfer.files ? Array.from(e.dataTransfer.files) : [];
      handleFiles(files);
    });

    qs("#ftmgUploadFolder", pane).addEventListener("change", (e) => {
      state.uploadFolder = e.target.value;
    });
    qs("#ftmgCompressToggle", pane).addEventListener("change", (e) => {
      state.compressEnabled = !!e.target.checked;
      saveCompressPref(state.compressEnabled);
    });

    qsa("[data-ftmg-folder]", pane).forEach((btn) => {
      btn.addEventListener("click", () => {
        state.folder = btn.dataset.ftmgFolder;
        if (state.folder !== "all") state.uploadFolder = state.folder;
        syncFilterControls();
        refresh();
      });
    });
    qs("#ftmgTypeFilter", pane).addEventListener("change", (e) => {
      state.typeFilter = e.target.value;
      refresh();
    });
    qs("#ftmgSearchInput", pane).addEventListener("input", (e) => {
      state.query = e.target.value;
      clearTimeout(state.searchTimer);
      state.searchTimer = setTimeout(() => refresh(), 220);
    });
    qsa("[data-ftmg-view]", pane).forEach((btn) => {
      btn.addEventListener("click", () => {
        state.viewMode = btn.dataset.ftmgView;
        syncFilterControls();
        renderMainAssets();
      });
    });

    renderMainAssets();
  }

  let refreshSeq = 0;
  async function refresh() {
    if (!state.mounted) mount();
    const mySeq = ++refreshSeq;
    state.loading = true;
    state.error = null;
    renderMainAssets();

    const params = new URLSearchParams();
    if (state.folder && state.folder !== "all") params.set("folder", state.folder);
    if (state.typeFilter) params.set("type", state.typeFilter);
    if (state.query.trim()) params.set("q", state.query.trim());

    try {
      const data = await apiJson(`?${params.toString()}`);
      if (mySeq !== refreshSeq) return;
      state.items = Array.isArray(data.items) ? data.items : [];
      if (data.quota) state.quota = normalizeQuota(data.quota);
      state.error = null;
      if (state.banner && state.banner.kind === "error" && state.banner.retry) {
        state.banner = null;
      }
    } catch (err) {
      if (mySeq !== refreshSeq) return;
      state.error = err && err.message ? err.message : "Could not load Media Gallery.";
      state.banner = {
        kind: "error",
        status: err && err.status,
        title: err && err.status === 401 ? "Sign-in required" : "Unable to load Media Gallery",
        text: state.error,
        retry: !(err && err.status === 401),
      };
    } finally {
      if (mySeq !== refreshSeq) return;
      state.loading = false;
      renderMainBanner();
      renderMainQuota();
      renderMainAssets();
    }
  }

  /* ---------- Reusable Media Picker Modal ---------- */
  function openPicker(opts) {
    const options = opts || {};
    const accept = options.accept || "*/*";
    const multiple = !!options.multiple;
    const initialFolder = options.folder && UPLOAD_FOLDERS.some((f) => f.id === options.folder)
      ? options.folder
      : "all";
    const onSelect = typeof options.onSelect === "function" ? options.onSelect : () => {};

    const opener = document.activeElement;
    let pickerFolder = initialFolder;
    let pickerUploadFolder = initialFolder === "all" ? "products" : initialFolder;
    let pickerQuery = "";
    let pickerItems = [];
    let pickerLoading = true;
    let pickerError = "";
    let pickerBanner = null;
    let pickerCompress = state.compressEnabled;
    let pickerQueue = [];
    const selectedMap = new Map();
    let searchTimer = null;

    const existing = qs("#ftmgPickerModal");
    if (existing) existing.remove();

    const bd = document.createElement("div");
    bd.id = "ftmgPickerModal";
    bd.className = "ftmg-modal-backdrop";
    bd.setAttribute("role", "dialog");
    bd.setAttribute("aria-modal", "true");
    bd.setAttribute("aria-labelledby", "ftmgPickerTitle");
    bd.innerHTML = `
      <div class="ftmg-modal is-wide">
        <div class="ftmg-modal-head">
          <div>
            <h3 id="ftmgPickerTitle">${multiple ? "Select Media Files" : "Choose from Media Gallery"}</h3>
          </div>
          <button type="button" class="ftmg-btn ftmg-btn-dark-ghost ftmg-btn-sm" id="ftmgPkClose" aria-label="Close media picker">Close</button>
        </div>
        <div class="ftmg-modal-body" style="display:flex;flex-direction:column;gap:14px">
          <div id="ftmgPkBanner" hidden></div>
          <div id="ftmgPkQuota">${quotaMeterMarkup(state.quota)}</div>
          <div class="ftmg-dropzone" id="ftmgPkDropzone" style="padding:14px">
            <div class="ftmg-drop-main">
              <div class="ftmg-drop-copy">
                <div class="ftmg-drop-icon" style="width:42px;height:42px;font-size:1.15rem" aria-hidden="true">⬆</div>
                <div>
                  <strong>Upload new file &amp; auto-select</strong>
                  <span>Accepts ${escHtml(accept === "*/*" ? "Images, PDFs, MP4" : accept)}</span>
                </div>
              </div>
              <div class="ftmg-drop-controls">
                <select id="ftmgPkUploadFolder" class="ftmg-select" aria-label="Upload folder">
                  ${UPLOAD_FOLDERS.map((f) => `<option value="${escHtml(f.id)}" ${f.id === pickerUploadFolder ? "selected" : ""}>${escHtml(f.label)}</option>`).join("")}
                </select>
                <button type="button" class="ftmg-btn ftmg-btn-primary ftmg-btn-sm" id="ftmgPkUploadBtn">Upload Files</button>
                <input id="ftmgPkFileInput" type="file" ${multiple ? "multiple" : ""} accept="${escHtml(accept === "*/*" ? "image/jpeg,image/png,image/webp,image/svg+xml,application/pdf,video/mp4" : accept)}" class="ftmg-sr-only">
              </div>
            </div>
            <label class="ftmg-toggle" for="ftmgPkCompress">
              <input type="checkbox" id="ftmgPkCompress" ${pickerCompress ? "checked" : ""}>
              <span>Auto-compress JPEG/PNG to WebP (max 1920px, 82% quality)</span>
            </label>
            <div id="ftmgPkQueue" class="ftmg-queue" hidden></div>
          </div>

          <div class="ftmg-pills-row" role="group" aria-label="Picker folder filter">
            ${FOLDERS.map((f) => `
              <button type="button" class="ftmg-folder-pill" data-pk-folder="${escHtml(f.id)}" aria-pressed="${f.id === pickerFolder ? "true" : "false"}">${escHtml(f.label)}</button>
            `).join("")}
          </div>
          <input id="ftmgPkSearch" type="search" class="ftmg-search-input" placeholder="Search media files…" aria-label="Search media in picker">
          <div id="ftmgPkGrid"></div>
        </div>
        <div class="ftmg-modal-foot">
          <span class="ftmg-q-meta" id="ftmgPkSelCount">No file selected</span>
          <div class="ftmg-modal-foot-right">
            <button type="button" class="ftmg-btn" id="ftmgPkCancel">Cancel</button>
            <button type="button" class="ftmg-btn ftmg-btn-primary" id="ftmgPkConfirm" disabled>Use Selected</button>
          </div>
        </div>
      </div>`;
    document.body.appendChild(bd);

    const close = () => {
      document.removeEventListener("keydown", onKey);
      bd.remove();
      if (opener && typeof opener.focus === "function") opener.focus();
    };
    const onKey = (e) => {
      if (e.key === "Escape") close();
    };
    document.addEventListener("keydown", onKey);

    const renderPkBanner = () => {
      const box = qs("#ftmgPkBanner", bd);
      if (!pickerBanner) { box.hidden = true; box.innerHTML = ""; return; }
      box.hidden = false;
      box.innerHTML = `<div class="ftmg-banner" role="alert"><div class="ftmg-banner-body"><strong>${escHtml(pickerBanner.title)}</strong>${escHtml(pickerBanner.text)}</div></div>`;
    };
    const renderPkQuota = () => {
      const qBox = qs("#ftmgPkQuota", bd);
      if (qBox) qBox.innerHTML = quotaMeterMarkup(state.quota);
    };
    const renderPkQueue = () => {
      const box = qs("#ftmgPkQueue", bd);
      const html = renderQueueHtml(pickerQueue);
      box.innerHTML = html;
      box.hidden = !html;
    };
    const renderPkFooter = () => {
      const count = selectedMap.size;
      qs("#ftmgPkSelCount", bd).textContent = count
        ? `${count} file${count === 1 ? "" : "s"} selected`
        : "No file selected";
      qs("#ftmgPkConfirm", bd).disabled = count === 0;
    };
    const renderPkGrid = () => {
      const box = qs("#ftmgPkGrid", bd);
      if (pickerLoading) {
        box.innerHTML = `<div class="ftmg-empty"><p>Loading files…</p></div>`;
        return;
      }
      if (pickerError && !pickerItems.length) {
        box.innerHTML = `<div class="ftmg-empty"><p>${escHtml(pickerError)}</p><button type="button" class="ftmg-btn" id="ftmgPkRetry">Retry</button></div>`;
        qs("#ftmgPkRetry", box)?.addEventListener("click", loadPkItems);
        return;
      }
      if (!pickerItems.length) {
        box.innerHTML = `<div class="ftmg-empty"><p>No matching files in this folder yet. Upload one above!</p></div>`;
        return;
      }
      box.innerHTML = `<div class="ftmg-grid">${pickerItems.map((item) => {
        const isSel = selectedMap.has(item.id);
        return `
          <div class="ftmg-asset-card ${isSel ? "is-selected" : ""}">
            <button type="button" class="ftmg-pick-hit" data-pk-pick="${escHtml(item.id)}" aria-pressed="${isSel ? "true" : "false"}">
              <div class="ftmg-thumb-box">
                <span class="ftmg-select-badge" aria-hidden="true">${isSel ? "✓" : ""}</span>
                ${assetThumbMarkup(item, false)}
                <span class="ftmg-size-tag">${escHtml(fmtBytes(item.sizeBytes))}</span>
              </div>
              <div class="ftmg-asset-body">
                <div class="ftmg-asset-title">${escHtml(item.title || item.fileName)}</div>
                <div class="ftmg-asset-sub">
                  <span class="ftmg-pill is-accent">${escHtml(folderLabel(item.folder))}</span>
                  <span>${escHtml(assetKind(item).toUpperCase())}</span>
                </div>
              </div>
            </button>
          </div>`;
      }).join("")}</div>`;

      box.querySelectorAll("[data-pk-pick]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const id = btn.dataset.pkPick;
          const item = pickerItems.find((x) => x.id === id);
          if (!item) return;
          if (multiple) {
            if (selectedMap.has(id)) selectedMap.delete(id);
            else selectedMap.set(id, item);
          } else {
            selectedMap.clear();
            selectedMap.set(id, item);
          }
          renderPkGrid();
          renderPkFooter();
        });
      });
    };

    const loadPkItems = async () => {
      pickerLoading = true;
      pickerError = "";
      renderPkGrid();
      const params = new URLSearchParams();
      if (pickerFolder && pickerFolder !== "all") params.set("folder", pickerFolder);
      if (pickerQuery.trim()) params.set("q", pickerQuery.trim());
      try {
        const data = await apiJson(`?${params.toString()}`);
        const rawItems = Array.isArray(data.items) ? data.items : [];
        pickerItems = rawItems.filter((it) => matchesAccept(it, accept));
        if (data.quota) {
          state.quota = normalizeQuota(data.quota);
          renderPkQuota();
          if (state.mounted) renderMainQuota();
        }
      } catch (err) {
        pickerError = err && err.message ? err.message : "Could not load media library.";
        pickerBanner = { title: "Unable to load media", text: pickerError };
        renderPkBanner();
      } finally {
        pickerLoading = false;
        renderPkGrid();
      }
    };

    const handlePkFiles = async (files) => {
      if (!files || !files.length) return;
      pickerBanner = null;
      renderPkBanner();
      const beforeIds = new Set(state.queue.map((x) => x.id));
      const uploaded = await uploadBatch(files, {
        folder: pickerUploadFolder,
        compressEnabled: pickerCompress,
        accept,
        onQueueUpdate: () => {
          pickerQueue = state.queue.filter((x) => !beforeIds.has(x.id));
          renderPkQueue();
        },
        onQuota: () => {
          renderPkQuota();
          if (state.mounted) renderMainQuota();
        },
        onError: (title, text) => {
          pickerBanner = { title, text };
          renderPkBanner();
        },
      });
      if (uploaded.length) {
        if (!multiple) selectedMap.clear();
        uploaded.forEach((it) => selectedMap.set(it.id, it));
        await loadPkItems();
        renderPkFooter();
        if (state.mounted) refresh();
      }
    };

    qs("#ftmgPkClose", bd).addEventListener("click", close);
    qs("#ftmgPkCancel", bd).addEventListener("click", close);
    bd.addEventListener("click", (e) => { if (e.target === bd) close(); });
    qs("#ftmgPkUploadBtn", bd).addEventListener("click", () => qs("#ftmgPkFileInput", bd).click());
    qs("#ftmgPkUploadFolder", bd).addEventListener("change", (e) => { pickerUploadFolder = e.target.value; });
    qs("#ftmgPkCompress", bd).addEventListener("change", (e) => { pickerCompress = !!e.target.checked; });
    qs("#ftmgPkFileInput", bd).addEventListener("change", (e) => {
      const files = e.target.files ? Array.from(e.target.files) : [];
      e.target.value = "";
      handlePkFiles(files);
    });

    const dz = qs("#ftmgPkDropzone", bd);
    ["dragenter", "dragover"].forEach((evName) => {
      dz.addEventListener(evName, (e) => { e.preventDefault(); dz.classList.add("is-dragover"); });
    });
    ["dragleave", "drop"].forEach((evName) => {
      dz.addEventListener(evName, (e) => {
        e.preventDefault();
        if (evName === "dragleave" && dz.contains(e.relatedTarget)) return;
        dz.classList.remove("is-dragover");
      });
    });
    dz.addEventListener("drop", (e) => {
      handlePkFiles(e.dataTransfer && e.dataTransfer.files ? Array.from(e.dataTransfer.files) : []);
    });

    qsa("[data-pk-folder]", bd).forEach((btn) => {
      btn.addEventListener("click", () => {
        pickerFolder = btn.dataset.pkFolder;
        if (pickerFolder !== "all") pickerUploadFolder = pickerFolder;
        const upSel = qs("#ftmgPkUploadFolder", bd);
        if (upSel) upSel.value = pickerUploadFolder;
        qsa("[data-pk-folder]", bd).forEach((b) =>
          b.setAttribute("aria-pressed", b === btn ? "true" : "false")
        );
        loadPkItems();
      });
    });
    qs("#ftmgPkSearch", bd).addEventListener("input", (e) => {
      pickerQuery = e.target.value;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(loadPkItems, 220);
    });
    qs("#ftmgPkConfirm", bd).addEventListener("click", () => {
      const chosen = Array.from(selectedMap.values());
      close();
      onSelect(chosen);
    });

    loadPkItems();
    qs("#ftmgPkSearch", bd).focus();
  }

  /* ---------- Layout Builder Inspector & Product Form Picker Wiring ---------- */
  function attachButtonAfter(input, opts) {
    if (!input || input.dataset.ftmgWired === "1") return;
    input.dataset.ftmgWired = "1";
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "ftmg-inline-pick-btn";
    btn.textContent = opts.label || "Choose from Gallery";
    btn.addEventListener("click", () => {
      openPicker({
        accept: opts.accept || "image/*",
        multiple: false,
        folder: opts.folder || "banners",
        onSelect: (assets) => {
          const asset = Array.isArray(assets) ? assets[0] : assets;
          if (!asset || !asset.publicUrl) return;
          const url = safeUrl(asset.publicUrl);
          if (!url) return;
          input.value = url;
          input.dispatchEvent(new Event("input", { bubbles: true }));
          input.dispatchEvent(new Event("change", { bubbles: true }));
          notifyToast(`Selected "${asset.title || asset.fileName}"`);
        },
      });
    });
    input.insertAdjacentElement("afterend", btn);
  }

  function enhanceLayoutBuilderInspector() {
    const box = qs("#lbInspector");
    if (!box) return;

    // Header Logo URL (#lbInLogoUrl)
    const logoInput = qs("#lbInLogoUrl", box);
    if (logoInput) {
      attachButtonAfter(logoInput, { label: "🖼 Choose Logo from Gallery", accept: "image/*", folder: "logos" });
    }

    // Section imageUrl (banners, image-with-text) and video url inputs
    qsa("[data-lb-prop='imageUrl']", box).forEach((inp) => {
      attachButtonAfter(inp, {
        label: "🖼 Choose from Gallery",
        accept: "image/*",
        folder: "banners",
      });
    });
    qsa("[data-lb-prop='url']", box).forEach((inp) => {
      const heading = (qs("h3", box)?.textContent || "");
      if (!/video/i.test(heading)) return;
      attachButtonAfter(inp, {
        label: "🎬 Choose Video from Gallery",
        accept: "video/mp4",
        folder: "videos",
      });
    });

    // Repeatable array URL/imageUrl fields (slideshow, collage, galleries)
    qsa("[data-lb-rep]", box).forEach((inp) => {
      const parts = String(inp.dataset.lbRep || "").split(":");
      const field = parts[2] || "";
      if (field === "imageUrl" || field === "image" || field === "bannerUrl" || field === "logoUrl") {
        attachButtonAfter(inp, {
          label: "🖼 Choose from Gallery",
          accept: "image/*",
          folder: field === "logoUrl" ? "logos" : "banners",
        });
      }
    });
  }

  function watchLayoutBuilder() {
    const box = qs("#lbInspector");
    if (!box) return;
    enhanceLayoutBuilderInspector();
    const obs = new MutationObserver(() => enhanceLayoutBuilderInspector());
    obs.observe(box, { childList: true, subtree: true });
  }

  function wireProductFormPicker() {
    const btn = qs("#pChooseGalleryBtn");
    const hiddenInput = qs("#pGalleryUrl");
    const preview = qs("#pGalleryPreview");
    const previewImg = qs("#pGalleryPreviewImg");
    const previewName = qs("#pGalleryPreviewName");
    const clearBtn = qs("#pGalleryClearBtn");
    const fileInput = qs("#pImg");
    if (!btn || !hiddenInput) return;

    const showPreview = (url, name) => {
      if (!preview) return;
      const safe = safeUrl(url);
      if (!safe) {
        preview.hidden = true;
        if (previewImg) previewImg.removeAttribute("src");
        return;
      }
      if (previewImg) previewImg.src = safe;
      if (previewName) previewName.textContent = name || safe;
      preview.hidden = false;
    };

    btn.addEventListener("click", () => {
      openPicker({
        accept: "image/*",
        multiple: false,
        folder: "products",
        onSelect: (assets) => {
          const asset = Array.isArray(assets) ? assets[0] : assets;
          if (!asset || !asset.publicUrl) return;
          hiddenInput.value = asset.publicUrl;
          hiddenInput.dataset.assetName = asset.title || asset.fileName || "Gallery image";
          if (fileInput) fileInput.value = "";
          showPreview(asset.publicUrl, hiddenInput.dataset.assetName);
          notifyToast("Gallery photo attached — click Add/Save product to apply");
        },
      });
    });

    if (clearBtn) {
      clearBtn.addEventListener("click", () => {
        hiddenInput.value = "";
        delete hiddenInput.dataset.assetName;
        showPreview("", "");
      });
    }

    if (fileInput) {
      fileInput.addEventListener("change", () => {
        if (fileInput.files && fileInput.files.length) {
          hiddenInput.value = "";
          delete hiddenInput.dataset.assetName;
          showPreview("", "");
        }
      });
    }
  }

  /* ---------- Expose Global API & Boot ---------- */
  window.FTMediaGallery = {
    mount,
    refresh,
    openPicker,
    getQuota: () => ({ ...state.quota }),
    compressImageFile,
  };
  window.FTMediaPicker = {
    open: openPicker,
  };

  function boot() {
    mount();
    watchLayoutBuilder();
    wireProductFormPicker();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
