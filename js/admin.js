(function () {
  "use strict";
  const DRAFT_KEY = "fh-config-draft";
  const SESSION_KEY = "fh-sb-session";
  const AUTO_PUB_KEY = "fh-auto-pub";
  const LAST_ACTIVE_KEY = "fh-last-active";
  const IDLE_TIMEOUT_MS = 15 * 60 * 1000;
  const IDLE_WARN_MS = 60 * 1000;
  const $ = id => document.getElementById(id);
  const clone = obj => JSON.parse(JSON.stringify(obj));

  const sbUrl = (typeof SUPABASE_CONFIG !== "undefined" ? String(SUPABASE_CONFIG.url || "").trim().replace(/\/rest\/v1\/?$/i, "").replace(/\/+$/, "") : "");
  const sbKey = (typeof SUPABASE_CONFIG !== "undefined" ? String(SUPABASE_CONFIG.anonKey || "").trim() : "");
  const sbEnabled = Boolean(sbUrl && sbKey && /^https:\/\//i.test(sbUrl));
  let sbSession = null;
  let autoPublish = true;
  let lastActivityWrite = 0;
  let idleTickTimer = null;
  try {
    sbSession = JSON.parse(localStorage.getItem(SESSION_KEY) || "null");
    if (localStorage.getItem(AUTO_PUB_KEY) === "0") autoPublish = false;
  } catch (e) {}

  function isSafeImgSrc(src) {
    const s = String(src || "").trim();
    if (!s) return false;
    if (/^data:image\/(png|jpe?g|webp|gif);base64,/i.test(s)) return true;
    if (/^https?:\/\//i.test(s)) return true;
    return !/^[a-z][a-z0-9+.-]*:/i.test(s);
  }

  function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  }

  function loadDraft() {
    try {
      const raw = localStorage.getItem(DRAFT_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object" && parsed.businessName) {
          return { data: normalizeConfig(parsed), hasDraft: true };
        }
      }
    } catch (e) {}
    return { data: normalizeConfig(clone(PAYMENT_CONFIG)), hasDraft: false };
  }

  function normalizeConfig(c) {
    c.banks = Array.isArray(c.banks) ? c.banks : [];
    c.ewallets = Array.isArray(c.ewallets) ? c.ewallets : [];
    c.qris = c.qris && typeof c.qris === "object" ? c.qris : { merchantName: c.businessName, items: [] };
    c.qris.items = Array.isArray(c.qris.items) ? c.qris.items : [];
    [...c.banks, ...c.ewallets, ...c.qris.items].forEach(item => {
      if (typeof item.enabled !== "boolean") item.enabled = true;
      if (typeof item.maintenance !== "boolean") item.maintenance = false;
      if (item.maintenanceNote == null) item.maintenanceNote = "";
    });
    return c;
  }

  let { data: cfg, hasDraft } = loadDraft();
  let toastTimer, editing = null, pendingDelete = null, hasRenderedOnce = false;
  const UNDO_WINDOW_MS = 6500;

  function toast(msg, opts) {
    clearTimeout(toastTimer);
    const box = $("admToast");
    box.replaceChildren(el("span", "", msg));
    const duration = (opts && opts.duration) || 3200;
    if (opts && opts.actionLabel && typeof opts.onAction === "function") {
      const btn = el("button", "toast-action", opts.actionLabel);
      btn.type = "button";
      btn.addEventListener("click", () => {
        clearTimeout(toastTimer);
        box.classList.remove("show");
        opts.onAction();
      });
      box.appendChild(btn);
    }
    box.classList.add("show");
    toastTimer = setTimeout(() => box.classList.remove("show"), duration);
  }

  function flushPendingDelete(options) {
    if (!pendingDelete) return;
    const pd = pendingDelete;
    pendingDelete = null;
    clearTimeout(pd.timer);
    if (sbEnabled && sbSession && autoPublish && !(options && options.skipPush)) {
      pushToSupabase(Boolean(options && options.silent), Boolean(options && options.keepalive));
    }
  }

  function clearPendingDeleteTimer() {
    if (!pendingDelete) return;
    clearTimeout(pendingDelete.timer);
    pendingDelete = null;
  }

  function deleteItemWithUndo(kind, idx, item) {
    // Jika ada penghapusan sebelumnya yang masih menunggu jeda Urungkan, langsung commit dulu
    if (pendingDelete) flushPendingDelete({ silent: true });

    const list = getList(kind);
    const prevHadDraft = hasDraft;
    const prevLiveText = $("liveText").textContent;
    const prevLiveBusy = $("liveBar").classList.contains("is-busy");
    const prevLiveErr = $("liveBar").classList.contains("is-err");
    const itemName = item.name || item.id || "Item";

    list.splice(idx, 1);
    hasDraft = true;
    try { localStorage.setItem(DRAFT_KEY, JSON.stringify(cfg)); } catch (e) {}
    renderAll();

    const willPush = sbEnabled && sbSession && autoPublish;
    if (willPush) {
      setLiveStatus("busy", "\"" + itemName + "\" dihapus · menunggu 6 dtk sebelum live");
    }

    const token = {
      kind,
      idx,
      item: clone(item),
      name: itemName,
      timer: null
    };
    pendingDelete = token;

    if (willPush) {
      token.timer = setTimeout(() => {
        if (pendingDelete !== token) return;
        pendingDelete = null;
        if (!autoPublish) {
          setLiveStatus("busy", "Perubahan lokal belum dipublish — klik Publish Live");
          return;
        }
        pushToSupabase(false);
      }, UNDO_WINDOW_MS);
    }

    toast("\"" + itemName + "\" dihapus", {
      duration: UNDO_WINDOW_MS,
      actionLabel: "Urungkan",
      onAction: () => {
        if (pendingDelete === token) {
          clearTimeout(token.timer);
          pendingDelete = null;
          const targetList = getList(kind);
          targetList.splice(Math.min(idx, targetList.length), 0, token.item);
          hasDraft = prevHadDraft;
          try {
            if (prevHadDraft) localStorage.setItem(DRAFT_KEY, JSON.stringify(cfg));
            else localStorage.removeItem(DRAFT_KEY);
          } catch (e) {}
          if (willPush) {
            setLiveStatus(prevLiveErr ? "err" : prevLiveBusy ? "busy" : "ok", prevLiveText);
          }
          renderAll();
          toast("\"" + itemName + "\" dibatalkan — tetap aktif");
        } else {
          // Jika jeda sudah lewat & sempat terhapus di live, tetap bisa pulihkan dan push ulang
          const targetList = getList(kind);
          targetList.splice(Math.min(idx, targetList.length), 0, token.item);
          saveDraft("\"" + itemName + "\" dipulihkan");
        }
      }
    });
  }

  function openQrPreview(item) {
    if (!item || !isSafeImgSrc(item.imageSrc)) return;
    $("qrPreviewTitle").textContent = item.name || "Pratinjau QRIS";
    $("qrPreviewImg").src = item.imageSrc;
    $("qrPreviewImg").alt = "QRIS " + (item.name || "");
    const meta = (item.merchantName || cfg.qris.merchantName || "") + (item.nmid ? " · NMID: " + item.nmid : "");
    $("qrPreviewMeta").textContent = meta;
    $("qrPreviewModal").hidden = false;
  }

  function closeQrPreview() {
    $("qrPreviewModal").hidden = true;
    $("qrPreviewImg").removeAttribute("src");
  }

  function setLiveStatus(state, text) {
    const bar = $("liveBar");
    bar.classList.remove("is-busy", "is-err");
    if (state === "busy") bar.classList.add("is-busy");
    if (state === "err") bar.classList.add("is-err");
    $("liveText").textContent = text;
  }

  function saveSession(s) {
    sbSession = s;
    try {
      if (s) localStorage.setItem(SESSION_KEY, JSON.stringify(s));
      else {
        localStorage.removeItem(SESSION_KEY);
        localStorage.removeItem(LAST_ACTIVE_KEY);
      }
    } catch (e) {}
  }

  function getLastActive() {
    try {
      const v = Number(localStorage.getItem(LAST_ACTIVE_KEY) || 0);
      return Number.isFinite(v) && v > 0 ? v : 0;
    } catch (e) {
      return 0;
    }
  }

  function touchActivity(force) {
    if (!sbEnabled || !sbSession || !sbSession.access_token) return;
    const now = Date.now();
    if (!force && now - lastActivityWrite < 2000) return;
    lastActivityWrite = now;
    try { localStorage.setItem(LAST_ACTIVE_KEY, String(now)); } catch (e) {}
    updateIdleUI(now);
  }

  function formatRemaining(ms) {
    const totalSec = Math.max(0, Math.ceil(ms / 1000));
    const min = Math.floor(totalSec / 60);
    const sec = totalSec % 60;
    return String(min).padStart(2, "0") + ":" + String(sec).padStart(2, "0");
  }

  function updateIdleUI(now) {
    const wrap = $("sessionTimer");
    const txt = $("sessionTimerText");
    if (!wrap || !txt) return;
    if (!sbEnabled || !sbSession || !sbSession.access_token) return;
    const last = getLastActive() || now;
    const rem = IDLE_TIMEOUT_MS - (now - last);
    txt.textContent = "Sesi: " + formatRemaining(rem);
    wrap.classList.toggle("is-warn", rem <= IDLE_WARN_MS);
  }

  function setLoginVisible(show) {
    $("loginModal").hidden = !show;
    document.documentElement.classList.toggle("is-login-open", show);
    document.body.classList.toggle("is-login-open", show);
    if (show) {
      setTimeout(() => {
        const email = $("loginEmail");
        if (email && !email.value) email.focus();
      }, 60);
    }
  }

  function revokeSupabaseSession(token) {
    if (!sbEnabled || !token) return;
    try {
      fetch(sbUrl + "/auth/v1/logout", {
        method: "POST",
        keepalive: true,
        headers: { apikey: sbKey, Authorization: "Bearer " + token }
      }).catch(() => {});
    } catch (e) {}
  }

  function performLogout(reason) {
    const prevToken = sbSession && sbSession.access_token;
    clearPendingDeleteTimer();
    if (reason === "manual" && prevToken) revokeSupabaseSession(prevToken);
    saveSession(null);
    stopIdleWatch();
    if (typeof closeModal === "function" && !$("editModal").hidden) closeModal();
    if (typeof closeQrPreview === "function" && !$("qrPreviewModal").hidden) closeQrPreview();
    $("liveBar").hidden = true;
    $("sideFoot").hidden = true;
    const errEl = $("loginErr");
    errEl.classList.remove("is-warn");
    if (reason === "timeout") {
      const mins = Math.round(IDLE_TIMEOUT_MS / 60000);
      errEl.textContent = "Sesi berakhir karena tidak ada aktivitas selama " + mins + " menit. Silakan login ulang.";
      errEl.classList.add("is-warn");
      errEl.hidden = false;
      toast("Otomatis keluar karena tidak ada aktivitas.");
    } else if (reason === "expired") {
      errEl.textContent = "Sesi login telah habis. Silakan masuk ulang.";
      errEl.classList.add("is-warn");
      errEl.hidden = false;
      toast("Sesi habis — silakan login ulang.");
    } else {
      errEl.hidden = true;
      toast("Berhasil keluar");
    }
    setLoginVisible(true);
  }

  function checkIdleTimeout() {
    if (!sbEnabled || !sbSession || !sbSession.access_token) return false;
    const now = Date.now();
    const last = getLastActive();
    if (last && now - last >= IDLE_TIMEOUT_MS) {
      performLogout("timeout");
      return true;
    }
    if (!last) touchActivity(true);
    else updateIdleUI(now);
    return false;
  }

  function startIdleWatch() {
    stopIdleWatch();
    if (!sbEnabled || !sbSession || !sbSession.access_token) return;
    if (!getLastActive()) touchActivity(true);
    else updateIdleUI(Date.now());
    idleTickTimer = setInterval(checkIdleTimeout, 1000);
  }

  function stopIdleWatch() {
    if (idleTickTimer) {
      clearInterval(idleTickTimer);
      idleTickTimer = null;
    }
  }

  async function refreshSbToken() {
    if (!sbSession || !sbSession.refresh_token) return false;
    try {
      const res = await fetch(sbUrl + "/auth/v1/token?grant_type=refresh_token", {
        method: "POST",
        headers: { apikey: sbKey, "Content-Type": "application/json" },
        body: JSON.stringify({ refresh_token: sbSession.refresh_token })
      });
      if (!res.ok) { saveSession(null); return false; }
      const data = await res.json();
      saveSession({
        access_token: data.access_token,
        refresh_token: data.refresh_token,
        email: (data.user && data.user.email) || sbSession.email || "",
        expires_at: Date.now() + ((data.expires_in || 3600) - 60) * 1000
      });
      return true;
    } catch (e) { return false; }
  }

  async function getValidToken() {
    if (!sbSession || !sbSession.access_token) return null;
    if (sbSession.expires_at && Date.now() > sbSession.expires_at) {
      const ok = await refreshSbToken();
      if (!ok) return null;
    }
    return sbSession.access_token;
  }

  async function pullFromSupabase() {
    if (!sbEnabled) return;
    if (pendingDelete || hasDraft) {
      setLiveStatus("busy", "Ada draf lokal belum dipublish — klik Publish Live");
      return;
    }
    try {
      const res = await fetch(sbUrl + "/rest/v1/payment_settings?id=eq.main&select=config", {
        cache: "no-store",
        headers: { apikey: sbKey, Authorization: "Bearer " + sbKey }
      });
      if (!res.ok) return;
      const rows = await res.json();
      const remoteCfg = rows && rows[0] && rows[0].config;
      if (remoteCfg && typeof remoteCfg === "object" && remoteCfg.businessName) {
        if (pendingDelete || hasDraft) {
          setLiveStatus("busy", "Ada draf lokal belum dipublish — klik Publish Live");
          return;
        }
        cfg = normalizeConfig(remoteCfg);
        hasDraft = false;
        try { localStorage.removeItem(DRAFT_KEY); } catch (e) {}
        renderAll();
        setLiveStatus("ok", "Live · " + ((sbSession && sbSession.email) || "Supabase"));
      }
    } catch (e) {
      setLiveStatus("err", "Gagal memuat data live");
    }
  }

  async function pushToSupabase(silentToast, useKeepalive) {
    if (!sbEnabled) return false;
    const token = await getValidToken();
    if (!token) {
      performLogout("expired");
      return false;
    }
    const payload = JSON.stringify({ id: "main", config: cfg, updated_at: new Date().toISOString() });
    const allowKeepalive = Boolean(useKeepalive && payload.length < 55000);
    setLiveStatus("busy", "Menyimpan ke Live...");
    try {
      let res = await fetch(sbUrl + "/rest/v1/payment_settings?on_conflict=id", {
        method: "POST",
        keepalive: allowKeepalive,
        headers: {
          apikey: sbKey,
          Authorization: "Bearer " + token,
          "Content-Type": "application/json",
          Prefer: "resolution=merge-duplicates"
        },
        body: payload
      });
      if (res.status === 401 && await refreshSbToken()) {
        res = await fetch(sbUrl + "/rest/v1/payment_settings?on_conflict=id", {
          method: "POST",
          keepalive: allowKeepalive,
          headers: {
            apikey: sbKey,
            Authorization: "Bearer " + sbSession.access_token,
            "Content-Type": "application/json",
            Prefer: "resolution=merge-duplicates"
          },
          body: payload
        });
      }
      if (!res.ok) throw new Error("HTTP " + res.status);
      hasDraft = false;
      try { localStorage.removeItem(DRAFT_KEY); } catch (e) {}
      renderAll();
      setLiveStatus("ok", "Live tersimpan · " + new Date().toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" }));
      if (!silentToast) toast("Perubahan langsung LIVE untuk semua pelanggan!");
      return true;
    } catch (e) {
      setLiveStatus("err", "Gagal publish ke Supabase (" + e.message + ")");
      toast("Gagal publish live. Coba klik Publish Live lagi.");
      return false;
    }
  }

  function saveDraft(msg) {
    clearPendingDeleteTimer();
    hasDraft = true;
    try { localStorage.setItem(DRAFT_KEY, JSON.stringify(cfg)); } catch (e) {}
    renderAll();
    if (sbEnabled && sbSession && autoPublish) {
      pushToSupabase(false);
    } else if (msg) {
      toast(msg);
    }
  }

  function getStatus(item) {
    if (item.enabled === false) return "off";
    if (item.maintenance === true) return "maint";
    return "on";
  }

  function getList(kind) {
    if (kind === "bank") return cfg.banks;
    if (kind === "ewallet") return cfg.ewallets;
    return cfg.qris.items;
  }

  function textOf(v) {
    if (v && typeof v === "object") return v.id || v.en || "";
    return v || "";
  }

  function formatPhone(raw) {
    const d = String(raw || "").replace(/\D/g, "");
    if (!d) return "";
    return d.replace(/(\d{4})(?=\d)/g, "$1 ").trim();
  }

  function applyTheme() {
    document.documentElement.dataset.theme = "light";
  }

  function renderList(kind) {
    const box = $("list-" + kind);
    const list = getList(kind);
    box.replaceChildren();
    if (!list.length) {
      box.appendChild(el("div", "empty-state", "Belum ada item. Klik tombol + Tambah di atas."));
      return;
    }
    const usedVt = new Set();
    list.forEach((item, idx) => {
      const st = getStatus(item);
      const card = el("div", "item-card status-" + st);
      let vtName = "vt-" + kind + "-" + String(item.id || idx).replace(/[^\w-]/g, "_");
      if (usedVt.has(vtName)) vtName += "-" + idx;
      usedVt.add(vtName);
      card.style.viewTransitionName = vtName;
      card.style.setProperty("--p", /^#[0-9a-f]{3,8}$/i.test(item.accentColor) ? item.accentColor : "#3538cd");

      const head = el("div", "item-head");
      const title = el("div", "item-title");
      if (isSafeImgSrc(item.logo)) {
        const img = el("img", "item-logo");
        img.src = item.logo;
        img.alt = item.name || "";
        img.onerror = () => { img.replaceWith(el("span", "item-badge", item.shortCode || "?")); };
        title.appendChild(img);
      } else {
        title.appendChild(el("span", "item-badge", item.shortCode || (kind === "qris" ? "QR" : "ID")));
      }
      const meta = el("div");
      meta.appendChild(el("strong", "", item.name || item.label || item.id));
      const subText = kind === "bank"
        ? (item.accountNumberDisplay || item.accountNumber || "-") + " · " + (item.accountHolder || "")
        : kind === "ewallet"
          ? (item.phoneNumberDisplay || item.phoneNumber || "-") + " · " + (item.accountHolder || "")
          : (item.merchantName || cfg.qris.merchantName || "") + (item.nmid ? " · NMID: " + item.nmid : "");
      meta.appendChild(el("span", "", subText));
      title.appendChild(meta);

      const pill = el("span", "status-pill " + st, st === "on" ? "Aktif" : st === "maint" ? "Maintenance" : "Disembunyikan");
      head.append(title, pill);
      if (kind === "qris" && isSafeImgSrc(item.imageSrc)) {
        const thumbBtn = el("button", "qris-thumb-btn");
        thumbBtn.type = "button";
        thumbBtn.title = "Lihat pratinjau QR " + (item.name || "");
        thumbBtn.setAttribute("aria-label", "Lihat pratinjau QR " + (item.name || ""));
        const thumbImg = el("img", "qris-thumb");
        thumbImg.src = item.imageSrc;
        thumbImg.alt = "QR " + (item.name || "");
        thumbImg.loading = "lazy";
        thumbImg.onerror = () => { thumbBtn.hidden = true; };
        thumbBtn.appendChild(thumbImg);
        thumbBtn.addEventListener("click", () => openQrPreview(item));
        head.appendChild(thumbBtn);
      }

      const ctrl = el("div", "item-controls");
      const seg = el("div", "seg");
      [
        ["on", "Aktif"],
        ["maint", "Maintenance"],
        ["off", "Sembunyikan"]
      ].forEach(([val, lbl]) => {
        const b = el("button", st === val ? "active-" + val : "", lbl);
        b.type = "button";
        b.addEventListener("click", () => {
          if (val === "on") { item.enabled = true; item.maintenance = false; }
          else if (val === "maint") { item.enabled = true; item.maintenance = true; }
          else { item.enabled = false; item.maintenance = false; }
          saveDraft((item.name || item.id) + " → " + lbl);
        });
        seg.appendChild(b);
      });

      const btns = el("div", "item-btns");
      const up = el("button", "btn sm", "↑");
      up.type = "button"; up.disabled = idx === 0; up.title = "Geser ke atas";
      up.addEventListener("click", () => {
        [list[idx - 1], list[idx]] = [list[idx], list[idx - 1]];
        saveDraft("Urutan diperbarui");
      });
      const down = el("button", "btn sm", "↓");
      down.type = "button"; down.disabled = idx === list.length - 1; down.title = "Geser ke bawah";
      down.addEventListener("click", () => {
        [list[idx + 1], list[idx]] = [list[idx], list[idx + 1]];
        saveDraft("Urutan diperbarui");
      });
      const edit = el("button", "btn sm", "Edit");
      edit.type = "button";
      edit.addEventListener("click", () => openModal(kind, idx));
      const dup = el("button", "btn sm", "Duplikat");
      dup.type = "button";
      dup.addEventListener("click", () => {
        const copy = clone(item);
        copy.id = (item.id || kind) + "-" + Date.now().toString(36).slice(-4);
        copy.name = (item.name || "") + " (Salinan)";
        list.splice(idx + 1, 0, copy);
        saveDraft("Item diduplikat — silakan edit nama & logo");
      });
      const del = el("button", "btn sm danger", "Hapus");
      del.type = "button";
      del.addEventListener("click", () => {
        deleteItemWithUndo(kind, idx, item);
      });
      btns.append(up, down, edit, dup, del);

      ctrl.append(seg, btns);
      card.append(head, ctrl);
      box.appendChild(card);
    });
  }

  function renderSettings() {
    $("setBizName").value = cfg.businessName || "";
    $("setMonogram").value = cfg.monogram || "";
    $("setDefaultTab").value = cfg.defaultTab || "";
    $("setWa").value = cfg.whatsappNumber || "";
    const tag = cfg.tagline && typeof cfg.tagline === "object" ? cfg.tagline : { id: cfg.tagline || "" };
    $("setTagId").value = tag.id || "";
    $("setTagEn").value = tag.en || "";
    $("setTagMs").value = tag.ms || "";
    $("setTagZh").value = tag.zh || "";
    $("setTagTh").value = tag.th || "";
    $("setTagJa").value = tag.ja || "";
    $("setTagKo").value = tag.ko || "";
    $("setQrisMerchant").value = cfg.qris.merchantName || "";
  }

  function generateConfigJS() {
    const clean = clone(cfg);
    const json = JSON.stringify(clean, null, 2);
    return [
      "/* =========================================================",
      "   KONFIGURASI: cukup ubah bagian ini (atau export dari admin.html).",
      "   ========================================================= */",
      "const ACCOUNT_HOLDER = " + JSON.stringify(
        (clean.banks[0] && clean.banks[0].accountHolder) ||
        (clean.ewallets[0] && clean.ewallets[0].accountHolder) || ""
      ) + ";",
      "",
      "const PAYMENT_CONFIG = " + json + ";",
      ""
    ].join("\n");
  }

  function updateTabCounts() {
    ["qris", "bank", "ewallet"].forEach(kind => {
      const list = getList(kind);
      const maintCount = list.filter(x => x.enabled !== false && x.maintenance === true).length;
      const badge = $("cnt-" + kind);
      if (!badge) return;
      badge.textContent = maintCount ? list.length + " · " + maintCount + "!" : String(list.length);
      badge.classList.toggle("has-maint", maintCount > 0);
      badge.title = maintCount ? maintCount + " item sedang maintenance" : list.length + " item";
    });
  }

  function renderOverview() {
    const all = ["qris", "bank", "ewallet"].flatMap(getList);
    const n = { on: 0, maint: 0, off: 0 };
    all.forEach(x => n[getStatus(x)]++);
    const title = !n.on ? "Belum ada metode yang bisa dipakai"
      : n.maint ? n.maint + " metode sedang maintenance" : "Semua metode yang tampil siap dipakai";
    const bar = el("div", "ov-bar");
    const legend = el("div", "ov-legend");
    [["on", "Aktif"], ["maint", "Maintenance"], ["off", "Disembunyikan"]].forEach(([k, label]) => {
      const part = el("i", k);
      part.style.flexGrow = n[k];
      part.hidden = !n[k];
      bar.appendChild(part);
      const item = el("span", k);
      item.append(el("b", "", String(n[k])), label);
      legend.appendChild(item);
    });
    $("overview").replaceChildren(el("h2", "", title), bar, legend);
  }

  function renderAll() {
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const loginOpen = document.body.classList.contains("is-login-open") || !$("loginModal").hidden;
    if (hasRenderedOnce && !loginOpen && document.startViewTransition && !calm) {
      document.startViewTransition(paintAll);
    } else {
      paintAll();
    }
    hasRenderedOnce = true;
  }

  function paintAll() {
    renderOverview();
    $("admMono").textContent = cfg.monogram || "FH";
    $("setupNotice").hidden = sbEnabled;
    $("draftNotice").hidden = !hasDraft || (sbEnabled && Boolean(sbSession));
    $("liveBar").hidden = !(sbEnabled && sbSession);
    $("sideFoot").hidden = !(sbEnabled && sbSession);
    const pwForm = $("passwordForm");
    if (pwForm) {
      pwForm.hidden = !(sbEnabled && sbSession);
      if ($("pwEmail")) $("pwEmail").textContent = (sbSession && sbSession.email) || "-";
    }
    $("autoPublish").checked = autoPublish;
    updateTabCounts();
    renderList("qris");
    renderList("bank");
    renderList("ewallet");
    renderSettings();
    $("exportBox").value = generateConfigJS();
  }

  function makeField(labelText, name, value, opts = {}) {
    const lbl = el("label", opts.span2 ? "span-2" : "");
    lbl.append(labelText);
    let input;
    if (opts.type === "textarea") {
      input = el("textarea");
    } else if (opts.type === "select") {
      input = el("select");
      opts.options.forEach(([v, t]) => {
        const o = el("option", "", t);
        o.value = v;
        input.appendChild(o);
      });
    } else {
      input = el("input");
      input.type = opts.type || "text";
    }
    input.name = name;
    input.value = value == null ? "" : value;
    if (opts.placeholder) input.placeholder = opts.placeholder;
    if (opts.required) input.required = true;
    lbl.appendChild(input);
    if (opts.hint) lbl.appendChild(el("span", "form-hint", opts.hint));
    return lbl;
  }

  const PRESET_LOGOS = [
    ["Mandiri", "assets/logo-mandiri.png"],
    ["BRI", "assets/logo-bri.webp"],
    ["Jago", "assets/logo-jago.png"],
    ["Blu", "assets/logo-bca-digital.png"],
    ["GoPay", "assets/logo-gopay.png"],
    ["DANA", "assets/logo-dana.png"],
    ["ShopeePay", "assets/logo-shopeepay.png"],
    ["QRIS", "assets/logo-qris.png"]
  ];

  function fileToDataUrl(file, maxSize, mime, quality) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("Gagal membaca file"));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error("File bukan gambar valid"));
        img.onload = () => {
          const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
          const w = Math.max(1, Math.round(img.width * scale));
          const h = Math.max(1, Math.round(img.height * scale));
          const canvas = document.createElement("canvas");
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext("2d");
          if (mime === "image/jpeg") {
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(0, 0, w, h);
          }
          ctx.drawImage(img, 0, 0, w, h);
          resolve(canvas.toDataURL(mime, quality));
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  function makeImagePicker(opts) {
    const wrap = el("div", "span-2 picker-box");
    const lbl = el("label", "", opts.label);
    const input = el("input");
    input.type = "text";
    input.name = opts.name;
    input.value = opts.value || "";
    input.placeholder = opts.placeholder || "";
    if (opts.required) input.required = true;
    lbl.appendChild(input);
    wrap.appendChild(lbl);

    const uploadRow = el("div", "upload-row");
    const upBtn = el("label", "btn sm upload-btn", opts.uploadLabel || "Upload Gambar");
    const fileInput = el("input");
    fileInput.type = "file";
    fileInput.accept = "image/*";
    upBtn.appendChild(fileInput);
    uploadRow.appendChild(upBtn);

    const clearBtn = el("button", "btn sm", "Hapus Gambar");
    clearBtn.type = "button";
    clearBtn.addEventListener("click", () => {
      input.value = "";
      updatePreview();
    });
    uploadRow.appendChild(clearBtn);
    wrap.appendChild(uploadRow);

    let chipBtns = [];
    if (opts.presets && opts.presets.length) {
      const chips = el("div", "logo-chips");
      chipBtns = opts.presets.map(([name, path]) => {
        const b = el("button", "logo-chip");
        b.type = "button";
        const im = el("img");
        im.src = path;
        im.alt = name;
        b.append(im, el("span", "", name));
        b.addEventListener("click", () => {
          input.value = path;
          updatePreview();
        });
        chips.appendChild(b);
        return { b, path };
      });
      wrap.appendChild(chips);
    }

    const preview = el("div", "img-preview" + (opts.isLogo ? " logo-prev" : ""));
    const prevImg = el("img");
    prevImg.alt = "Preview";
    const prevText = el("span");
    preview.append(prevImg, prevText);
    wrap.appendChild(preview);

    function updatePreview() {
      const val = input.value.trim();
      clearBtn.hidden = !val;
      chipBtns.forEach(c => c.b.classList.toggle("selected", c.path === val));
      if (!val) {
        preview.hidden = true;
        return;
      }
      prevImg.src = val;
      prevText.textContent = val.startsWith("data:") ? "Gambar ter-upload (siap langsung LIVE tanpa GitHub)" : val;
      preview.hidden = false;
    }
    input.addEventListener("input", updatePreview);
    fileInput.addEventListener("change", async () => {
      const file = fileInput.files && fileInput.files[0];
      if (!file) return;
      try {
        toast("Memproses gambar...");
        const dataUrl = await fileToDataUrl(
          file,
          opts.isLogo ? 240 : 900,
          opts.isLogo ? "image/png" : "image/jpeg",
          opts.isLogo ? 0.9 : 0.85
        );
        input.value = dataUrl;
        updatePreview();
        toast("Gambar siap disimpan & langsung LIVE!");
      } catch (e) {
        toast("Gagal membaca gambar. Coba file PNG/JPG lain.");
      } finally {
        fileInput.value = "";
      }
    });
    if (opts.hint) wrap.appendChild(el("span", "form-hint", opts.hint));
    updatePreview();
    return wrap;
  }

  function openModal(kind, idx) {
    const isNew = idx === -1;
    const base = isNew
      ? { id: "", enabled: true, maintenance: false, maintenanceNote: "", accentColor: "#3538cd" }
      : clone(getList(kind)[idx]);
    editing = { kind, idx, base };
    $("modalTitle").textContent = (isNew ? "Tambah " : "Edit ") + (kind === "bank" ? "Rekening Bank" : kind === "ewallet" ? "E-Wallet" : "QRIS");

    const form = $("itemForm");
    form.replaceChildren();
    const stVal = getStatus(base);
    form.appendChild(makeField("Status", "status", stVal, {
      type: "select",
      options: [["on", "Aktif"], ["maint", "Maintenance (tampil label gangguan)"], ["off", "Disembunyikan"]]
    }));
    form.appendChild(makeField("Nama Lengkap", "name", base.name, { required: true, placeholder: kind === "qris" ? "mis. QRIS DANA" : kind === "ewallet" ? "mis. GoPay, DANA" : "mis. Bank Central Asia (BCA)" }));

    if (kind === "bank") {
      form.appendChild(makeField("Nomor Rekening (disalin)", "accountNumber", base.accountNumber, { required: true, placeholder: "Tanpa spasi" }));
      form.appendChild(makeField("Format Tampilan Nomor", "accountNumberDisplay", base.accountNumberDisplay, { placeholder: "Opsional (boleh spasi)" }));
      form.appendChild(makeField("Atas Nama", "accountHolder", base.accountHolder || ((cfg.banks[0] && cfg.banks[0].accountHolder) || ""), { required: true, span2: true }));
    } else if (kind === "ewallet") {
      form.appendChild(makeField("Nomor HP / Tujuan (disalin)", "phoneNumber", base.phoneNumber, { required: true, placeholder: "08xxxxxxxxxx" }));
      form.appendChild(makeField("Format Tampilan Nomor", "phoneNumberDisplay", base.phoneNumberDisplay, { placeholder: "Opsional (08xx xxxx xxxx)" }));
      form.appendChild(makeField("Atas Nama", "accountHolder", base.accountHolder || ((cfg.ewallets[0] && cfg.ewallets[0].accountHolder) || ""), { required: true, span2: true }));
    } else {
      form.appendChild(makeField("Nama Merchant", "merchantName", base.merchantName || cfg.qris.merchantName || cfg.businessName, { required: true, span2: true }));
      form.appendChild(makeImagePicker({
        label: "Gambar QRIS (Upload langsung dari HP/PC atau tempel link)",
        name: "imageSrc",
        value: base.imageSrc,
        required: true,
        uploadLabel: "📷 Upload Gambar QRIS",
        placeholder: "Klik tombol Upload atau tempel URL gambar",
        hint: "Gambar yang di-upload otomatis dikompres & langsung tersimpan live ke Supabase (tidak perlu upload ke GitHub)."
      }));
      form.appendChild(makeField("NMID (opsional)", "nmid", base.nmid, { span2: true, placeholder: "ID1025xxxxxxxxx" }));
    }

    form.appendChild(makeImagePicker({
      label: "Logo (pilih cepat, upload, atau tempel URL)",
      name: "logo",
      value: base.logo,
      isLogo: true,
      presets: PRESET_LOGOS,
      uploadLabel: "📁 Upload Logo",
      placeholder: "Pilih logo di bawah atau upload sendiri"
    }));

    const adv = el("details", "adv-box span-2");
    adv.appendChild(el("summary", "", "Opsi Lanjutan (opsional)"));
    const advGrid = el("div", "adv-grid");
    advGrid.appendChild(makeField("ID Unik (otomatis jika kosong)", "id", base.id, { placeholder: "otomatis dari nama" }));
    if (kind === "bank") {
      advGrid.appendChild(makeField("Label Pendek (di tombol)", "label", base.label || "", { placeholder: "otomatis dari nama" }));
    }
    advGrid.appendChild(makeField("Kode Singkat (fallback logo)", "shortCode", base.shortCode, { placeholder: "mis. BCA / QR" }));
    advGrid.appendChild(makeField("Warna Aksen", "accentColor", base.accentColor || "#3538cd", { type: "color" }));
    advGrid.appendChild(makeField("Catatan (opsional, ID)", "note", textOf(base.note), { type: "textarea", span2: true }));
    if (kind === "bank") {
      advGrid.appendChild(makeField("Link Catatan (opsional)", "noteLinkUrl", (base.noteLink && base.noteLink.url) || "", { placeholder: "https://..." }));
      advGrid.appendChild(makeField("Teks Link Catatan", "noteLinkLabel", textOf(base.noteLink && base.noteLink.label), { placeholder: "Download aplikasi" }));
    }
    advGrid.appendChild(makeField("Pesan Maintenance (opsional)", "maintenanceNote", textOf(base.maintenanceNote), {
      type: "textarea", span2: true, placeholder: "Kosongkan untuk menggunakan pesan maintenance bawaan (4 bahasa)."
    }));
    adv.appendChild(advGrid);
    form.appendChild(adv);

    const actions = el("div", "span-2 form-actions");
    const cancel = el("button", "btn", "Batal");
    cancel.type = "button";
    cancel.addEventListener("click", closeModal);
    const save = el("button", "btn primary", "Simpan");
    save.type = "submit";
    actions.append(cancel, save);
    form.appendChild(actions);

    $("editModal").hidden = false;
  }

  function closeModal() {
    $("editModal").hidden = true;
    editing = null;
  }

  $("itemForm").addEventListener("submit", e => {
    e.preventDefault();
    if (!editing) return;
    const fd = new FormData(e.target);
    const { kind, idx, base } = editing;
    const item = clone(base);

    const status = fd.get("status");
    item.enabled = status !== "off";
    item.maintenance = status === "maint";
    item.name = String(fd.get("name") || "").trim();
    const rawId = String(fd.get("id") || "").trim();
    item.id = rawId
      ? rawId.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "")
      : (item.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || (kind + "-" + Date.now().toString(36)));
    item.shortCode = String(fd.get("shortCode") || "").trim() || item.name.replace(/[^a-zA-Z0-9]/g, "").slice(0, 3).toUpperCase();
    item.accentColor = String(fd.get("accentColor") || "#3538cd").trim();
    item.logo = String(fd.get("logo") || "").trim();
    if (item.logo) delete item.logos;

    const noteVal = String(fd.get("note") || "").trim();
    if (base.note && typeof base.note === "object" && noteVal === (base.note.id || "")) {
      item.note = base.note;
    } else {
      item.note = noteVal;
    }

    const maintVal = String(fd.get("maintenanceNote") || "").trim();
    if (base.maintenanceNote && typeof base.maintenanceNote === "object" && maintVal === (base.maintenanceNote.id || "")) {
      item.maintenanceNote = base.maintenanceNote;
    } else {
      item.maintenanceNote = maintVal;
    }

    if (kind === "bank") {
      item.label = String(fd.get("label") || item.name).trim();
      item.accountNumber = String(fd.get("accountNumber") || "").replace(/\s+/g, "");
      item.accountNumberDisplay = String(fd.get("accountNumberDisplay") || item.accountNumber).trim();
      item.accountHolder = String(fd.get("accountHolder") || "").trim();
      const linkUrl = String(fd.get("noteLinkUrl") || "").trim();
      const linkLabel = String(fd.get("noteLinkLabel") || "").trim();
      if (linkUrl && linkLabel) {
        if (base.noteLink && base.noteLink.label && typeof base.noteLink.label === "object" && linkLabel === (base.noteLink.label.id || "")) {
          item.noteLink = { url: linkUrl, label: base.noteLink.label };
        } else {
          item.noteLink = { url: linkUrl, label: linkLabel };
        }
      } else {
        delete item.noteLink;
      }
    } else if (kind === "ewallet") {
      item.phoneNumber = String(fd.get("phoneNumber") || "").replace(/\s+/g, "");
      const disp = String(fd.get("phoneNumberDisplay") || "").trim();
      item.phoneNumberDisplay = disp || formatPhone(item.phoneNumber);
      item.accountHolder = String(fd.get("accountHolder") || "").trim();
    } else {
      item.merchantName = String(fd.get("merchantName") || "").trim();
      item.imageSrc = String(fd.get("imageSrc") || "").trim();
      item.nmid = String(fd.get("nmid") || "").trim();
    }

    const list = getList(kind);
    if (idx === -1) list.push(item);
    else list[idx] = item;

    closeModal();
    saveDraft(idx === -1 ? "Item baru ditambahkan" : "Perubahan disimpan");
  });

  $("settingsForm").addEventListener("submit", e => {
    e.preventDefault();
    cfg.businessName = $("setBizName").value.trim();
    cfg.monogram = $("setMonogram").value.trim();
    cfg.defaultTab = $("setDefaultTab").value || null;
    cfg.whatsappNumber = $("setWa").value.replace(/\D/g, "");
    cfg.tagline = {
      id: $("setTagId").value.trim(),
      en: $("setTagEn").value.trim() || $("setTagId").value.trim(),
      ms: $("setTagMs").value.trim() || $("setTagId").value.trim(),
      zh: $("setTagZh").value.trim() || $("setTagId").value.trim(),
      th: $("setTagTh").value.trim() || $("setTagId").value.trim(),
      ja: $("setTagJa").value.trim() || $("setTagId").value.trim(),
      ko: $("setTagKo").value.trim() || $("setTagId").value.trim()
    };
    cfg.qris.merchantName = $("setQrisMerchant").value.trim() || cfg.businessName;
    saveDraft("Pengaturan umum disimpan");
  });

  document.querySelectorAll(".adm-tabs [data-tab]").forEach(btn => {
    btn.addEventListener("click", () => {
      const tab = btn.dataset.tab;
      document.querySelectorAll(".adm-tabs [data-tab]").forEach(b => b.setAttribute("aria-selected", String(b === btn)));
      document.querySelectorAll(".adm-panel").forEach(p => p.hidden = p.id !== "panel-" + tab);
      if (tab === "export") $("exportBox").value = generateConfigJS();
    });
  });

  document.querySelectorAll("[data-add]").forEach(btn => {
    btn.addEventListener("click", () => openModal(btn.dataset.add, -1));
  });

  $("modalClose").addEventListener("click", closeModal);
  $("editModal").addEventListener("click", e => { if (e.target === $("editModal")) closeModal(); });
  $("qrPreviewClose").addEventListener("click", closeQrPreview);
  $("qrPreviewModal").addEventListener("click", e => { if (e.target === $("qrPreviewModal")) closeQrPreview(); });
  document.addEventListener("keydown", e => {
    if (e.key === "Escape") {
      if (!$("qrPreviewModal").hidden) closeQrPreview();
      else if (!$("editModal").hidden) closeModal();
    }
  });

  $("copyConfig").addEventListener("click", async () => {
    const text = generateConfigJS();
    try {
      await navigator.clipboard.writeText(text);
      toast("config.js berhasil disalin!");
    } catch (e) {
      $("exportBox").focus();
      $("exportBox").select();
      try { document.execCommand("copy"); toast("config.js berhasil disalin!"); }
      catch (err) { toast("Gagal menyalin otomatis. Salin manual dari kotak teks."); }
    }
  });

  $("downloadConfig").addEventListener("click", () => {
    const blob = new Blob([generateConfigJS()], { type: "text/javascript;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = el("a");
    a.href = url;
    a.download = "config.js";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    toast("File config.js diunduh!");
  });

  $("resetConfig").addEventListener("click", () => {
    if (!confirm("Hapus semua perubahan draf dan kembali ke isi js/config.js bawaan?")) return;
    try { localStorage.removeItem(DRAFT_KEY); } catch (e) {}
    cfg = normalizeConfig(clone(PAYMENT_CONFIG));
    hasDraft = false;
    renderAll();
    toast("Draf direset ke js/config.js bawaan");
  });

  $("autoPublish").addEventListener("change", e => {
    autoPublish = e.target.checked;
    try { localStorage.setItem(AUTO_PUB_KEY, autoPublish ? "1" : "0"); } catch (err) {}
    if (!autoPublish && pendingDelete) {
      clearPendingDeleteTimer();
      setLiveStatus("busy", "Auto-Live dimatikan · perubahan lokal belum dipublish");
    }
  });
  $("publishNow").addEventListener("click", () => {
    clearPendingDeleteTimer();
    pushToSupabase(false);
  });
  window.addEventListener("pagehide", () => {
    if (pendingDelete) flushPendingDelete({ silent: true, keepalive: true });
  });
  $("logoutBtn").addEventListener("click", () => performLogout("manual"));

  ["pointerdown", "keydown", "touchstart", "scroll", "mousemove", "click"].forEach(evt => {
    window.addEventListener(evt, () => touchActivity(false), { passive: true });
  });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) checkIdleTimeout();
  });
  window.addEventListener("focus", checkIdleTimeout);
  window.addEventListener("storage", e => {
    if (e.key === SESSION_KEY && !e.newValue && sbSession) {
      performLogout("manual");
    } else if (e.key === LAST_ACTIVE_KEY) {
      updateIdleUI(Date.now());
    }
  });
  $("togglePass").addEventListener("click", () => {
    const inp = $("loginPass");
    const show = inp.type === "password";
    inp.type = show ? "text" : "password";
    $("eyeOpen").hidden = show;
    $("eyeOff").hidden = !show;
    $("togglePass").setAttribute("aria-pressed", String(show));
    $("togglePass").setAttribute("aria-label", show ? "Sembunyikan kata sandi" : "Tampilkan kata sandi");
    inp.focus();
  });

  document.querySelectorAll("[data-pw-toggle]").forEach(btn => {
    btn.addEventListener("click", () => {
      const inp = $(btn.dataset.pwToggle);
      if (!inp) return;
      const show = inp.type === "password";
      inp.type = show ? "text" : "password";
      const openIco = btn.querySelector(".eye-open");
      const offIco = btn.querySelector(".eye-off");
      if (openIco) openIco.hidden = show;
      if (offIco) offIco.hidden = !show;
      btn.setAttribute("aria-pressed", String(show));
      btn.setAttribute("aria-label", show ? "Sembunyikan kata sandi" : "Tampilkan kata sandi");
      inp.focus();
    });
  });

  function resetPwToggles() {
    document.querySelectorAll("[data-pw-toggle]").forEach(btn => {
      const inp = $(btn.dataset.pwToggle);
      if (inp) inp.type = "password";
      const openIco = btn.querySelector(".eye-open");
      const offIco = btn.querySelector(".eye-off");
      if (openIco) openIco.hidden = false;
      if (offIco) offIco.hidden = true;
      btn.setAttribute("aria-pressed", "false");
      btn.setAttribute("aria-label", "Tampilkan kata sandi");
    });
  }

  function showPwMsg(msg, isOk) {
    const box = $("pwMsg");
    box.textContent = msg;
    box.classList.toggle("is-ok", Boolean(isOk));
    box.hidden = false;
  }

  $("passwordForm").addEventListener("submit", async e => {
    e.preventDefault();
    $("pwMsg").hidden = true;
    if (!sbEnabled || !sbSession || !sbSession.email) {
      showPwMsg("Silakan login ulang terlebih dahulu.", false);
      return;
    }
    const curPass = $("pwCurrent").value;
    const newPass = $("pwNew").value;
    const confirmPass = $("pwConfirm").value;
    if (newPass.length < 8) {
      showPwMsg("Kata sandi baru minimal 8 karakter.", false);
      $("pwNew").focus();
      return;
    }
    if (newPass !== confirmPass) {
      showPwMsg("Konfirmasi kata sandi baru tidak cocok.", false);
      $("pwConfirm").focus();
      return;
    }
    if (newPass === curPass) {
      showPwMsg("Kata sandi baru harus berbeda dari kata sandi saat ini.", false);
      $("pwNew").focus();
      return;
    }

    const btn = $("pwSubmit");
    btn.disabled = true;
    btn.textContent = "Memproses...";
    try {
      // 1. Verifikasi kata sandi saat ini ke Supabase Auth
      const authRes = await fetch(sbUrl + "/auth/v1/token?grant_type=password", {
        method: "POST",
        headers: { apikey: sbKey, "Content-Type": "application/json" },
        body: JSON.stringify({ email: sbSession.email, password: curPass })
      });
      const authData = await authRes.json();
      if (!authRes.ok || !authData.access_token) {
        showPwMsg("Kata sandi saat ini salah.", false);
        $("pwCurrent").focus();
        return;
      }
      saveSession({
        access_token: authData.access_token,
        refresh_token: authData.refresh_token,
        email: (authData.user && authData.user.email) || sbSession.email,
        expires_at: Date.now() + ((authData.expires_in || 3600) - 60) * 1000
      });

      // 2. Perbarui kata sandi melalui Supabase Auth /user
      const updRes = await fetch(sbUrl + "/auth/v1/user", {
        method: "PUT",
        headers: {
          apikey: sbKey,
          Authorization: "Bearer " + authData.access_token,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ password: newPass })
      });
      const updData = await updRes.json();
      if (!updRes.ok) {
        showPwMsg(updData.msg || updData.error_description || "Gagal mengubah kata sandi.", false);
        return;
      }

      e.target.reset();
      resetPwToggles();
      touchActivity(true);
      showPwMsg("Kata sandi berhasil diubah! Gunakan kata sandi baru saat login berikutnya.", true);
      toast("Kata sandi admin berhasil diubah!");
    } catch (err) {
      showPwMsg("Gagal menghubungi Supabase. Cek koneksi internet lalu coba lagi.", false);
    } finally {
      btn.disabled = false;
      btn.textContent = "Ubah Kata Sandi";
    }
  });

  $("loginForm").addEventListener("submit", async e => {
    e.preventDefault();
    const errEl = $("loginErr");
    errEl.classList.remove("is-warn");
    errEl.hidden = true;
    const btn = $("loginSubmit");
    btn.disabled = true;
    btn.textContent = "Memproses...";
    try {
      const res = await fetch(sbUrl + "/auth/v1/token?grant_type=password", {
        method: "POST",
        headers: { apikey: sbKey, "Content-Type": "application/json" },
        body: JSON.stringify({
          email: $("loginEmail").value.trim(),
          password: $("loginPass").value
        })
      });
      const data = await res.json();
      if (!res.ok || !data.access_token) {
        errEl.textContent = data.error_description || data.msg || "Email atau password salah.";
        errEl.hidden = false;
        return;
      }
      saveSession({
        access_token: data.access_token,
        refresh_token: data.refresh_token,
        email: (data.user && data.user.email) || $("loginEmail").value.trim(),
        expires_at: Date.now() + ((data.expires_in || 3600) - 60) * 1000
      });
      $("loginPass").value = "";
      $("loginPass").type = "password";
      $("eyeOpen").hidden = false;
      $("eyeOff").hidden = true;
      $("togglePass").setAttribute("aria-pressed", "false");
      setLoginVisible(false);
      touchActivity(true);
      startIdleWatch();
      renderAll();
      await pullFromSupabase();
      toast("Login berhasil! Perubahan sekarang otomatis LIVE.");
    } catch (err) {
      errEl.textContent = "Gagal menghubungi Supabase. Cek koneksi & URL.";
      errEl.hidden = false;
    } finally {
      btn.disabled = false;
      btn.textContent = "Masuk";
    }
  });

  const loaderStart = Date.now();
  let loaderHidden = false;
  function hidePageLoader() {
    if (loaderHidden) return;
    loaderHidden = true;
    const loader = $("pageLoader");
    if (!loader) return;
    const wait = Math.max(0, 480 - (Date.now() - loaderStart));
    setTimeout(() => {
      loader.classList.add("is-done");
      setTimeout(() => { loader.hidden = true; }, 420);
    }, wait);
  }
  const loaderFallback = setTimeout(hidePageLoader, 1600);

  applyTheme();
  if (sbEnabled) {
    if (sbSession && sbSession.access_token) {
      const last = getLastActive();
      if (last && Date.now() - last >= IDLE_TIMEOUT_MS) {
        performLogout("timeout");
        paintAll();
        clearTimeout(loaderFallback);
        hidePageLoader();
      } else {
        startIdleWatch();
        setLoginVisible(false);
        paintAll();
        setLiveStatus("busy", "Memuat data live...");
        pullFromSupabase().finally(() => {
          clearTimeout(loaderFallback);
          hidePageLoader();
        });
      }
    } else {
      setLoginVisible(true);
      paintAll();
      clearTimeout(loaderFallback);
      hidePageLoader();
    }
  } else {
    setLoginVisible(false);
    paintAll();
    clearTimeout(loaderFallback);
    hidePageLoader();
  }
})();

