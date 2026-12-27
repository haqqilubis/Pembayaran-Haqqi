(function () {
  "use strict";
  const params = new URLSearchParams(location.search);
  const isEnabled = item => item && item.enabled !== false;
  const isMaint = item => item && item.maintenance === true;
  let isPreview = false;
  let activeConfig = PAYMENT_CONFIG;
  if (params.get("preview") === "1") {
    try {
      const draft = JSON.parse(localStorage.getItem("fh-config-draft") || "null");
      if (draft && typeof draft === "object" && draft.businessName) {
        activeConfig = draft;
        isPreview = true;
      }
    } catch (e) {}
  }
  let C = activeConfig, Q = C.qris || {};
  const TABS = ["bank", "ewallet", "qris"];
  const GROUPS = {
    bank:    { list: (C.banks || []).filter(isEnabled),    raw: "accountNumber", show: "accountNumberDisplay", label: "Nomor rekening", method: "Transfer Bank" },
    ewallet: { list: (C.ewallets || []).filter(isEnabled), raw: "phoneNumber",   show: "phoneNumberDisplay",   label: "Nomor tujuan",   method: "E-Wallet" }
  };
  const $ = id => document.getElementById(id);
  const timers = new WeakMap();
  const views = {};
  let toastTimer, opener = null, downloading = false, lastRemoteJson = "";

  // localStorage bisa diblokir (incognito / WebView)
  function store(value, key = "fh-theme") {
    try {
      if (value) localStorage.setItem(key, value);
      return localStorage.getItem(key);
    } catch (e) { return null; }
  }

  function makeQrisItems(qCfg, cCfg) {
    const raw = Array.isArray(qCfg.items) && qCfg.items.length ? qCfg.items : [{
      id: "qris-default",
      enabled: true,
      maintenance: false,
      name: "QRIS",
      shortCode: "QR",
      merchantName: qCfg.merchantName || cCfg.businessName,
      nmid: qCfg.nmid || "",
      imageSrc: qCfg.imageSrc || "",
      note: qCfg.note || ""
    }];
    return raw.filter(isEnabled);
  }
  let qrisItems = makeQrisItems(Q, C);
  const firstActive = list => (list.find(x => !isMaint(x)) || list[0] || {}).id;
  const currentQris = () => qrisItems.find(q => q.id === state.selectedQrisId) || qrisItems[0] || null;

  // Satu-satunya sumber kebenaran
  const state = {
    activeTab: TABS.includes(C.defaultTab) ? C.defaultTab : null,
    selectedProviderByTab: { bank: firstActive(GROUPS.bank.list), ewallet: firstActive(GROUPS.ewallet.list) },
    selectedQrisId: firstActive(qrisItems),
    theme: "light",
    lang: [params.get("lang"), store(null, "fh-lang")].find(l => LANGS.includes(l)) || "id",
    qris: "empty"   // empty | loading | ok | error
  };

  const t = key => {
    const row = I18N[key];
    return row ? (row[LANGS.indexOf(state.lang)] ?? row[0]) : key;
  };
  const BASE_CFG = PAYMENT_CONFIG;
  function findBaseItem(kind, id) {
    if (!BASE_CFG) return null;
    if (kind === "qris") return ((BASE_CFG.qris && BASE_CFG.qris.items) || []).find(x => x.id === id) || BASE_CFG.qris || null;
    const arr = kind === "bank" ? BASE_CFG.banks : BASE_CFG.ewallets;
    return (arr || []).find(x => x.id === id) || null;
  }
  const tx = (v, fallback) => {
    if (v && typeof v === "object") {
      if (v[state.lang]) return v[state.lang];
      if (fallback && typeof fallback === "object" && fallback[state.lang]) return fallback[state.lang];
      return v.id || v.en || "";
    }
    const str = v || "";
    if (str && fallback && typeof fallback === "object" && fallback[state.lang] && str.trim() === String(fallback.id || "").trim()) {
      return fallback[state.lang];
    }
    return str;
  };

  function applyLang() {
    document.documentElement.lang = state.lang === "zh" ? "zh-CN" : state.lang;
    document.title = t("title") + " " + C.businessName;
    document.querySelectorAll("[data-i18n]").forEach(n => n.textContent = t(n.dataset.i18n));
    $("lang").textContent = ["Indonesia", "English", "Melayu", "中文", "ไทย", "日本語", "한국어"][LANGS.indexOf(state.lang)] + " ▾";
    document.querySelectorAll("[data-label]").forEach(n => resetCopy(n.closest("button")));
    document.querySelector('[role="tablist"]').setAttribute("aria-label", t("methods"));
    $("bill").setAttribute("aria-label", t("total"));
    $("tagline").textContent = tx(C.tagline, BASE_CFG.tagline);
    const q = currentQris();
    const baseQ = q && findBaseItem("qris", q.id);
    if (q) {
      $("qrNote").textContent = isMaint(q) ? "" : tx(q.note || Q.note, (baseQ && baseQ.note) || (BASE_CFG.qris && BASE_CFG.qris.note));
      $("qrImg").alt = t("qrCode") + " " + (q.name || "QRIS") + " " + (q.merchantName || Q.merchantName || C.businessName);
    } else {
      $("qrNote").textContent = "";
      $("qrImg").alt = "QRIS";
    }
    const pv = $("previewBanner");
    if (pv) pv.textContent = t("previewBanner");
    document.querySelectorAll(".maint-tag").forEach(n => n.textContent = t("maintShort"));
    $("qrisProviders").setAttribute("aria-label", t("choose"));
    $("gateClose").setAttribute("aria-label", t("close"));
    Object.keys(views).forEach(k => {
      const v = views[k];
      if (!v) return;
      v.list.setAttribute("aria-label", t("choose"));
      v.numLabel.textContent = t(k === "bank" ? "accNo" : "phone");
      v.holderLabel.textContent = t("holder");
      v.key = null;
    });
    document.querySelectorAll(".empty-msg").forEach(n => n.textContent = t("none"));
    updateDeviceClock();
  }

  function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  }
  function icon(name) {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    const use = document.createElementNS(ns, "use");
    svg.setAttribute("aria-hidden", "true");
    use.setAttribute("href", "#i-" + name);
    svg.appendChild(use);
    return svg;
  }
  const color = c => /^#[0-9a-f]{3,8}$/i.test(c) ? c : "#334155";
  function parseHex(hex) {
    let h = String(hex || "").replace("#", "").trim();
    if (h.length === 3) h = h.split("").map(x => x + x).join("");
    if (!/^[0-9a-f]{6}$/i.test(h)) return null;
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }
  function luminance([r, g, b]) {
    const ch = [r, g, b].map(v => {
      v /= 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
  }
  function mixRgb([r, g, b], target, amount) {
    return [
      Math.round(r + (target[0] - r) * amount),
      Math.round(g + (target[1] - g) * amount),
      Math.round(b + (target[2] - b) * amount)
    ];
  }
  function toHex([r, g, b]) {
    return "#" + [r, g, b].map(v => v.toString(16).padStart(2, "0")).join("");
  }
  function applyBrandTheme() {
    const root = document.documentElement.style;
    const item = state.activeTab === "qris"
      ? currentQris()
      : (GROUPS[state.activeTab] ? current(state.activeTab) : null);
    const rgb = item && item.accentColor ? parseHex(item.accentColor) : null;
    if (!rgb) {
      root.removeProperty("--accent");
      root.removeProperty("--on");
      root.removeProperty("--tint");
      return;
    }
    const onColor = luminance(rgb) > 0.4 ? "#0f172a" : "#ffffff";
    const tint = "rgba(" + rgb.join(",") + ",0.10)";
    root.setProperty("--accent", toHex(rgb));
    root.setProperty("--on", onColor);
    root.setProperty("--tint", tint);
  }

  // Parameter tagihan (params sudah dibuat di atas)
  const rawAmount = (params.get("nominal") ?? params.get("amount") ?? "").trim();
  const amount = /^\d{1,10}$/.test(rawAmount) && +rawAmount >= 1 && +rawAmount <= 1e9 ? +rawAmount : null;
  const note = (params.get("catatan") ?? params.get("note") ?? "").replace(/[\u0000-\u001f\u007f\u202a-\u202e]/g, " ").trim().slice(0, 140);
  const rupiah = n => "Rp" + n.toLocaleString("id-ID");

  // Kerangka panel dibuat sekali, lalu hanya teksnya yang diperbarui (tanpa kedip/duplikasi)
  function isSafeImgSrc(src) {
    const s = String(src || "").trim();
    if (!s) return false;
    if (/^data:image\/(png|jpe?g|webp|gif);base64,/i.test(s)) return true;
    if (/^https?:\/\//i.test(s)) return true;
    return !/^[a-z][a-z0-9+.-]*:/i.test(s);
  }

  function logoImg(src, alt, cls) {
    const img = el("img", cls);
    img.src = isSafeImgSrc(src) ? src : "";
    img.alt = alt || "";
    img.loading = "eager";
    img.decoding = "async";
    return img;
  }
  function build(tab) {
    const g = GROUPS[tab], panel = $("panel-" + tab);
    if (!g.list.length) {
      const empty = el("p", "muted center empty-msg", t("none"));
      panel.appendChild(empty);
      return;
    }
    const list = el("div", "providers");
    list.setAttribute("role", "group");
    const buttons = g.list.map(p => {
      const b = el("button");
      b.type = "button";
      if (isMaint(p)) b.classList.add("is-maint");
      Object.assign(b.dataset, { action: "provider", tab: tab, id: p.id });
      if (p.logo) {
        const badge = el("span", "badge badge-logo");
        badge.appendChild(logoImg(p.logo, p.name, "provider-logo"));
        b.append(badge, el("span", "provider-name", p.label || p.name));
      } else {
        const badge = el("span", "badge", p.shortCode);
        badge.style.setProperty("--p", color(p.accentColor));
        b.append(badge, el("span", "provider-name", p.label || p.name));
      }
      if (isMaint(p)) b.appendChild(el("span", "maint-tag", t("maintShort")));
      list.appendChild(b);
      return b;
    });
    if (g.list.length === 1) list.hidden = true;
    const card = el("div", "detail"), info = el("div");
    info.setAttribute("aria-live", "polite");
    const head = el("div", "detail-head");
    const headText = el("div", "detail-head-text");
    const logoWrap = el("div", "detail-logos");
    const name = el("h2"), number = el("span", "number"), holder = el("b"), memo = el("p", "muted detail-memo");
    const numLabel = el("p", "muted"), holderLabel = el("span", "muted");
    const maintBox = el("div", "maint-box");
    maintBox.setAttribute("role", "status");
    maintBox.hidden = true;
    headText.append(name, numLabel);
    head.append(headText, logoWrap);
    info.append(head, maintBox, number);
    const copy = el("button", "primary copy");
    copy.type = "button";
    copy.dataset.action = "copy";
    const label = el("span");
    label.dataset.label = "copy";
    copy.append(icon("copy"), label);
    const who = el("div", "holder");
    who.append(holderLabel, holder);
    card.append(info, who, copy, memo);
    panel.append(list, card);
    views[tab] = { list, numLabel, holderLabel, buttons, card, logoWrap, name, number, holder, memo, maintBox, who, copy, key: null };
  }
  function buildQris() {
    const box = $("qrisProviders");
    box.replaceChildren();
    if (qrisItems.length <= 1) { box.hidden = true; return; }
    box.hidden = false;
    qrisItems.forEach(q => {
      const b = el("button");
      b.type = "button";
      if (isMaint(q)) b.classList.add("is-maint");
      Object.assign(b.dataset, { action: "qris", id: q.id });
      if (q.logo) {
        const badge = el("span", "badge badge-logo");
        badge.appendChild(logoImg(q.logo, q.name, "provider-logo"));
        b.append(badge, el("span", "provider-name", q.name));
      } else {
        const badge = el("span", "badge", q.shortCode || "QR");
        badge.style.setProperty("--p", color(q.accentColor));
        b.append(badge, el("span", "provider-name", q.name));
      }
      if (isMaint(q)) b.appendChild(el("span", "maint-tag", t("maintShort")));
      box.appendChild(b);
    });
  }
  function applyQris(force) {
    const q = currentQris(), img = $("qrImg");
    if (!q) {
      $("merchant").textContent = Q.merchantName || C.businessName;
      $("qrNote").textContent = "";
      $("nmidRow").hidden = true;
      state.qris = "none";
      img.removeAttribute("src");
      delete img.dataset.src;
      return;
    }
    $("merchant").textContent = q.merchantName || Q.merchantName || C.businessName;
    if (isMaint(q)) {
      $("qrNote").textContent = "";
      $("nmidRow").hidden = true;
      state.qris = "maint";
      img.removeAttribute("src");
      delete img.dataset.src;
      return;
    }
    const baseQ = findBaseItem("qris", q.id);
    $("qrNote").textContent = tx(q.note || Q.note, (baseQ && baseQ.note) || (BASE_CFG.qris && BASE_CFG.qris.note));
    if (q.nmid) {
      $("nmidRow").hidden = false;
      $("nmid").textContent = q.nmid;
      $("nmidCopy").copyValue = String(q.nmid).trim();
      $("nmidCopy").sourceEl = $("nmid");
      resetCopy($("nmidCopy"));
    } else {
      $("nmidRow").hidden = true;
    }
    const src = String(q.imageSrc || "").trim();
    img.alt = t("qrCode") + " " + (q.name || "QRIS") + " " + (q.merchantName || Q.merchantName || C.businessName);
    if (!force && img.dataset.src === src) return;
    img.dataset.src = src;
    if (!isSafeImgSrc(src)) {
      state.qris = "empty";
      img.removeAttribute("src");
      return;
    }
    state.qris = "loading";
    img.onload = () => { if (img.dataset.src === src) { state.qris = "ok"; render(); } };
    img.onerror = () => { if (img.dataset.src === src) { state.qris = "error"; render(); } };
    img.src = src;
    if (img.complete && img.naturalWidth > 0) state.qris = "ok";
  }

  const current = tab => GROUPS[tab].list.find(p => p.id === state.selectedProviderByTab[tab]) || GROUPS[tab].list[0];

  function render() {
    document.documentElement.dataset.theme = "light";
    TABS.forEach((t, i) => {
      const on = state.activeTab === t, tabEl = $("tab-" + t);
      tabEl.setAttribute("aria-selected", String(on));
      tabEl.tabIndex = on || (!state.activeTab && i === 0) ? 0 : -1;
      $("panel-" + t).hidden = !on;
    });
    $("hint").hidden = !!state.activeTab;
    const tabs = document.querySelector(".tabs");
    tabs.classList.toggle("none", !state.activeTab);
    tabs.style.setProperty("--i", Math.max(0, TABS.indexOf(state.activeTab)));

    Object.keys(views).forEach(tab => {
      const v = views[tab], g = GROUPS[tab], p = current(tab);
      v.buttons.forEach(b => b.setAttribute("aria-pressed", String(b.dataset.id === p.id)));
      const key = p.id + "|" + state.lang;
      if (v.key === key) return;
      if (v.key && v.key.split("|")[0] !== p.id) {
        v.card.classList.remove("swap");
        void v.card.offsetWidth;   // ulangi animasi
        v.card.classList.add("swap");
      }
      v.key = key;
      resetCopy(v.copy);
      v.card.style.setProperty("--p", color(p.accentColor));
      if (p.logo) {
        v.logoWrap.replaceChildren(logoImg(p.logo, p.name, "detail-logo"));
        v.logoWrap.hidden = false;
      } else if (Array.isArray(p.logos) && p.logos.length) {
        v.logoWrap.replaceChildren(...p.logos.map(l => logoImg(l.src, l.alt, "detail-logo")));
        v.logoWrap.hidden = false;
      } else {
        v.logoWrap.replaceChildren();
        v.logoWrap.hidden = true;
      }
      v.name.textContent = p.name;
      const maint = isMaint(p);
      v.card.classList.toggle("is-maint", maint);
      v.maintBox.hidden = !maint;
      v.maintBox.replaceChildren();
      if (maint) {
        const strong = el("strong", "", t("maintWarn"));
        const msg = el("span", "", tx(p.maintenanceNote) || t("maintMsg"));
        v.maintBox.append(strong, msg);
      }
      v.number.hidden = maint;
      v.who.hidden = maint;
      v.copy.hidden = maint;
      v.numLabel.hidden = maint;
      v.number.textContent = p[g.show] || p[g.raw];
      v.holder.textContent = p.accountHolder;
      const baseItem = findBaseItem(tab, p.id);
      const memoText = maint ? "" : tx(p.note, baseItem && baseItem.note);
      v.memo.replaceChildren();
      if (memoText) {
        v.memo.append(memoText);
        if (p.noteLink && /^https?:\/\//i.test(p.noteLink.url)) {
          const link = el("a", "detail-memo-link", tx(p.noteLink.label, baseItem && baseItem.noteLink && baseItem.noteLink.label));
          link.href = p.noteLink.url;
          link.target = "_blank";
          link.rel = "noopener noreferrer";
          v.memo.append(" ", link);
        }
      }
      v.memo.hidden = !memoText;
      v.copy.copyValue = maint ? "" : String(p[g.raw]).replace(/\D/g, "");
      v.copy.sourceEl = v.number;
      v.copy.setAttribute("aria-label", t("copy") + " " + t(tab === "bank" ? "accNo" : "phone") + " " + p.name);
    });

    const curQ = currentQris();
    $("qrisProviders").querySelectorAll("button").forEach(b => {
      b.setAttribute("aria-pressed", String(curQ && b.dataset.id === curQ.id));
    });
    const ok = state.qris === "ok";
    const isQMaint = state.qris === "maint";
    $("qrFrame").hidden = !ok;
    $("qrFallback").hidden = ok;
    $("qrFallback").classList.toggle("is-maint", isQMaint);
    $("zoomBtn").disabled = $("dlBtn").disabled = !ok;
    $("qrMsg").textContent = ok ? "" : isQMaint ? (tx(curQ && curQ.maintenanceNote) || t("maintQrisMsg")) : t(state.qris);
    applyBrandTheme();
    renderWhatsApp();
  }

  const LOCALES = { id: "id-ID", en: "en-GB", ms: "ms-MY", zh: "zh-CN", th: "th-TH", ja: "ja-JP", ko: "ko-KR" };
  function getDeviceLocale() {
    return LOCALES[state.lang] || navigator.language || "id-ID";
  }
  function formatDeviceClock(now) {
    const loc = getDeviceLocale();
    try {
      const timeStr = new Intl.DateTimeFormat(loc, {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: false
      }).format(now);
      const dateParts = new Intl.DateTimeFormat(loc, {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZoneName: "short"
      }).formatToParts(now);
      const tz = (dateParts.find(p => p.type === "timeZoneName") || {}).value || "";
      const dateOnly = new Intl.DateTimeFormat(loc, {
        day: "numeric",
        month: "short",
        year: "numeric"
      }).format(now);
      return {
        time: timeStr,
        date: dateOnly + (tz ? " · " + tz : ""),
        full: dateOnly + ", " + timeStr + (tz ? " " + tz : "")
      };
    } catch (e) {
      return {
        time: now.toLocaleTimeString(),
        date: now.toLocaleDateString(),
        full: now.toLocaleString()
      };
    }
  }
  function updateDeviceClock() {
    const box = $("deviceClock");
    if (!box) return;
    const f = formatDeviceClock(new Date());
    $("clockTime").textContent = f.time;
    $("clockDate").textContent = f.date;
    box.title = f.full;
    box.hidden = false;
  }

  function renderWhatsApp() {
    const wa = $("wa"), num = String(C.whatsappNumber || "").trim(), tab = state.activeTab;
    wa.hidden = !/^62\d{7,15}$/.test(num) || !tab;
    if (wa.hidden) { wa.removeAttribute("href"); return; }
    const p = GROUPS[tab] && current(tab);
    const lines = [t("hello") + C.businessName, t("method") + ": " + (GROUPS[tab] ? t(tab) : t("qrPayment"))];
    if (p) lines.push(t("provider") + ": " + p.name);
    else if (tab === "qris" && currentQris() && currentQris().name) lines.push(t("provider") + ": " + currentQris().name);
    if (amount) lines.push(t("amount") + ": " + rupiah(amount));
    if (note) lines.push(t("note") + ": " + note);
    lines.push(t("time") + ": " + formatDeviceClock(new Date()).full);
    wa.href = "https://wa.me/" + num + "?text=" + encodeURIComponent(lines.join("\n"));
  }

  function toast(message) {
    clearTimeout(toastTimer);
    $("toast").textContent = message;
    $("toast").classList.add("show");
    toastTimer = setTimeout(() => $("toast").classList.remove("show"), 3500);
  }

  /* ---------- Salin ---------- */
  function resetCopy(btn) {
    clearTimeout(timers.get(btn));
    const label = btn.querySelector("[data-label]");
    label.textContent = t(label.dataset.label);
    btn.classList.remove("done");
    btn.querySelector("use").setAttribute("href", "#i-copy");
  }
  function legacyCopy(text) {
    const previous = document.activeElement;
    const area = el("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.cssText = "position:fixed;top:0;left:-9999px;font-size:16px";
    document.body.appendChild(area);
    let ok = false;
    try {
      area.focus({ preventScroll: true });
      area.select();
      area.setSelectionRange(0, 999999);
      ok = document.execCommand("copy");
    } catch (e) { ok = false; }
    area.remove();
    if (previous && previous.focus) previous.focus({ preventScroll: true });
    return ok;
  }
  async function copy(btn) {
    const value = btn.copyValue;
    if (!value) return;
    let ok = false;
    if (window.isSecureContext && navigator.clipboard) {
      try { await navigator.clipboard.writeText(value); ok = true; }
      catch (e) { ok = legacyCopy(value); }
    } else ok = legacyCopy(value);

    if (btn.copyValue !== value) return;   // penyedia sudah berganti
    resetCopy(btn);
    if (ok) {
      btn.querySelector("[data-label]").textContent = t("copied");
      btn.querySelector("use").setAttribute("href", "#i-check");
      btn.classList.add("done");
      timers.set(btn, setTimeout(() => resetCopy(btn), 2000));
      toast(t("copiedToast") + value);
    } else {
      const range = document.createRange(), sel = window.getSelection();
      range.selectNodeContents(btn.sourceEl);
      sel.removeAllRanges();
      sel.addRange(range);
      toast(t("copyFail"));
    }
  }

  /* ---------- QRIS ---------- */
  function openZoom(trigger) {
    if (state.qris !== "ok") return;
    opener = trigger;
    $("modalImg").src = $("qrImg").src;
    $("modal").hidden = false;
    document.body.style.overflow = "hidden";
    $("closeBtn").focus();
  }
  function closeZoom() {
    $("modal").hidden = true;
    document.body.style.overflow = "";
    if (opener) opener.focus();
  }
  async function download(trigger) {
    if (downloading || state.qris !== "ok") return;
    const manual = () => { openZoom(trigger); toast(t("hold")); };
    // WebView in-app sering mengabaikan unduhan tanpa pesan error
    if (/FBAN|FBAV|Instagram|WhatsApp|Telegram|Line\/|; wv\)/i.test(navigator.userAgent)) return manual();
    downloading = true;
    try {
      const res = await fetch($("qrImg").src);
      if (!res.ok) throw new Error("HTTP " + res.status);
      const blob = await res.blob();
      if (!blob.type.startsWith("image/")) throw new Error("Bukan gambar");
      const url = URL.createObjectURL(blob), a = el("a");
      a.href = url;
      const qName = (currentQris().name || "QRIS").replace(/[^a-zA-Z0-9]+/g, "-");
      a.download = qName + "-Fotokopi-Haqqineering." + blob.type.split("/")[1].split("+")[0].replace("jpeg", "jpg");
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
      toast(t("dl"));
    } catch (e) { manual(); }
    finally { downloading = false; }
  }

  /* ---------- Event (delegasi, dipasang sekali) ---------- */
  function setTab(tab) {
    state.activeTab = tab;
    try { history.replaceState(null, "", "#" + tab); } catch (e) {}
    render();
  }
  document.addEventListener("click", e => {
    if (e.target === $("modal")) return closeZoom();
    const btn = e.target.closest("[data-action]");
    if (!btn) return;
    const { action, tab, id } = btn.dataset;
    if (action === "tab") setTab(tab);
    else if (action === "provider") { state.selectedProviderByTab[tab] = id; render(); }
    else if (action === "qris") { state.selectedQrisId = id; applyQris(false); render(); }
    else if (action === "copy") copy(btn);
    else if (action === "zoom") openZoom(btn);
    else if (action === "download") download(btn);
    else if (action === "close") closeZoom();
  });
  document.addEventListener("keydown", e => {
    if (!$("modal").hidden) {
      if (e.key === "Escape") closeZoom();
      if (e.key === "Tab") { e.preventDefault(); $("closeBtn").focus(); }
      return;
    }
    if (!e.target.matches('[role="tab"]')) return;
    const i = TABS.indexOf(e.target.dataset.tab);
    const next = { ArrowRight: (i + 1) % 3, ArrowLeft: (i + 2) % 3, ArrowDown: (i + 1) % 3, ArrowUp: (i + 2) % 3, Home: 0, End: 2 }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    setTab(TABS[next]);
    $("tab-" + TABS[next]).focus();
  });
  function readHash() {
    const h = location.hash.slice(1);
    if (TABS.includes(h)) state.activeTab = h;
  }
  window.addEventListener("hashchange", () => { readHash(); render(); });

  /* ---------- Inisialisasi ---------- */
  if (isPreview) {
    const pv = el("div", "preview-banner", t("previewBanner"));
    pv.id = "previewBanner";
    document.body.prepend(pv);
  }
  $("monogram").textContent = C.monogram;
  $("bizName").textContent = C.businessName;
  
  $("merchant").textContent = Q.merchantName || C.businessName;
  
  if (amount) {
    $("bill").hidden = false;
    $("billAmount").textContent = rupiah(amount);
    $("billNote").textContent = note;
    $("billCopy").copyValue = String(amount);
    $("billCopy").sourceEl = $("billAmount");
  }
  if (isSafeImgSrc(Q.logo)) {
    $("qrisBrand").src = Q.logo;
    $("qrisBrand").hidden = false;
  }
  build("bank");
  build("ewallet");
  buildQris();
  applyQris(true);
  readHash();
  applyLang();
  render();
  updateDeviceClock();
  setInterval(updateDeviceClock, 1000);

  // Popup pilih bahasa: muncul otomatis hanya saat kunjungan pertama.
  // Klik bahasa = langsung simpan & masuk (tanpa langkah Lanjutkan yang memperlambat).
  const gate = $("gate"), wrap = document.querySelector(".wrap"), gateClose = $("gateClose");
  function openGate(canDismiss) {
    gateClose.hidden = !canDismiss;
    gate.classList.remove("closing");
    gate.hidden = false;
    wrap.inert = true;
    gate.querySelectorAll("[data-pick]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.pick === state.lang)));
    const focusTarget = gate.querySelector('[data-pick="' + state.lang + '"]') || gate.querySelector("[data-pick]");
    if (focusTarget) focusTarget.focus();
  }
  function closeGate(focusLang) {
    if (gate.hidden) return;
    gate.classList.add("closing");
    wrap.inert = false;
    setTimeout(() => {
      gate.hidden = true;
      gate.classList.remove("closing");
      if (focusLang) $("lang").focus();
    }, 180);
  }
  gate.addEventListener("click", e => {
    if (e.target === gate && !gateClose.hidden) return closeGate(true);
    const btn = e.target.closest("[data-pick]");
    if (!btn) return;
    state.lang = btn.dataset.pick;
    store(state.lang, "fh-lang");
    gate.querySelectorAll("[data-pick]").forEach(b => b.setAttribute("aria-pressed", String(b === btn)));
    applyLang();
    render();
    closeGate(true);
  });
  gateClose.addEventListener("click", () => closeGate(true));
  gate.addEventListener("keydown", e => {
    if (e.key === "Escape" && !gateClose.hidden) closeGate(true);
  });
  // Tombol bahasa di kepala halaman membuka popup yang bisa ditutup kapan saja
  $("lang").addEventListener("click", () => openGate(true));

  const savedLang = [params.get("lang"), store(null, "fh-lang")].find(l => LANGS.includes(l));
  if (!savedLang) openGate(false);

  /* ---------- Sinkronisasi Live dari Supabase ---------- */
  function applyRemoteConfig(newCfg) {
    C = newCfg;
    Q = C.qris || {};
    GROUPS.bank.list = (C.banks || []).filter(isEnabled);
    GROUPS.ewallet.list = (C.ewallets || []).filter(isEnabled);
    qrisItems = makeQrisItems(Q, C);

    ["bank", "ewallet"].forEach(tab => {
      const list = GROUPS[tab].list;
      if (!list.some(x => x.id === state.selectedProviderByTab[tab])) {
        state.selectedProviderByTab[tab] = firstActive(list);
      }
      $("panel-" + tab).replaceChildren();
      delete views[tab];
      build(tab);
    });
    if (!qrisItems.some(q => q.id === state.selectedQrisId)) {
      state.selectedQrisId = firstActive(qrisItems);
    }
    buildQris();
    $("monogram").textContent = C.monogram;
    $("bizName").textContent = C.businessName;
    if (isSafeImgSrc(Q.logo)) { $("qrisBrand").src = Q.logo; $("qrisBrand").hidden = false; }
    else { $("qrisBrand").hidden = true; }
    applyQris(true);
    applyLang();
    render();
  }

  let lastRemoteStamp = "";
  let syncing = false;
  async function syncFromSupabase(forceFull) {
    if (syncing || isPreview || typeof SUPABASE_CONFIG === "undefined") return;
    const url = String(SUPABASE_CONFIG.url || "").trim().replace(/\/rest\/v1\/?$/i, "").replace(/\/+$/, "");
    const key = String(SUPABASE_CONFIG.anonKey || "").trim();
    if (!url || !key || !/^https:\/\//i.test(url)) return;
    syncing = true;
    try {
      const headers = { apikey: key, Authorization: "Bearer " + key };
      if (!forceFull && lastRemoteStamp) {
        const chk = await fetch(url + "/rest/v1/payment_settings?id=eq.main&select=updated_at", {
          cache: "no-store",
          headers
        });
        if (!chk.ok) return;
        const meta = await chk.json();
        const stamp = meta && meta[0] && meta[0].updated_at;
        if (!stamp || stamp === lastRemoteStamp) return;
        lastRemoteStamp = stamp;
      }
      const res = await fetch(url + "/rest/v1/payment_settings?id=eq.main&select=config,updated_at", {
        cache: "no-store",
        headers
      });
      if (!res.ok) return;
      const rows = await res.json();
      const row = rows && rows[0];
      const remoteCfg = row && row.config;
      if (!remoteCfg || typeof remoteCfg !== "object" || !remoteCfg.businessName) return;
      if (row.updated_at) lastRemoteStamp = row.updated_at;
      const json = JSON.stringify(remoteCfg);
      if (json === lastRemoteJson) return;
      lastRemoteJson = json;
      applyRemoteConfig(remoteCfg);
    } catch (e) { /* tetap pakai js/config.js lokal */ }
    finally { syncing = false; }
  }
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
  syncFromSupabase(true).finally(() => {
    clearTimeout(loaderFallback);
    hidePageLoader();
  });
  setInterval(() => {
    if (document.visibilityState === "visible") syncFromSupabase(false);
  }, 5000);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") syncFromSupabase(false);
  });
  window.addEventListener("focus", () => syncFromSupabase(false));
})();
