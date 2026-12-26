(function () {
  "use strict";
  const DRAFT_KEY = "fh-config-draft";
  const THEME_KEY = "fh-theme";
  const $ = id => document.getElementById(id);
  const clone = obj => JSON.parse(JSON.stringify(obj));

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
  let theme = "light";
  try { theme = localStorage.getItem(THEME_KEY) === "dark" ? "dark" : "light"; } catch (e) {}
  let toastTimer, editing = null;

  function toast(msg) {
    clearTimeout(toastTimer);
    $("admToast").textContent = msg;
    $("admToast").classList.add("show");
    toastTimer = setTimeout(() => $("admToast").classList.remove("show"), 3200);
  }

  function saveDraft(msg) {
    hasDraft = true;
    try { localStorage.setItem(DRAFT_KEY, JSON.stringify(cfg)); } catch (e) {}
    renderAll();
    if (msg) toast(msg);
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

  function applyTheme() {
    document.documentElement.dataset.theme = theme;
    $("admTheme").textContent = theme === "dark" ? "☀️" : "🌙";
  }

  function renderList(kind) {
    const box = $("list-" + kind);
    const list = getList(kind);
    box.replaceChildren();
    if (!list.length) {
      box.appendChild(el("div", "empty-state", "Belum ada item. Klik tombol + Tambah di atas."));
      return;
    }
    list.forEach((item, idx) => {
      const st = getStatus(item);
      const card = el("div", "item-card status-" + st);
      card.style.setProperty("--p", /^#[0-9a-f]{3,8}$/i.test(item.accentColor) ? item.accentColor : "#3538cd");

      const head = el("div", "item-head");
      const title = el("div", "item-title");
      if (item.logo) {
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
      const del = el("button", "btn sm danger", "Hapus");
      del.type = "button";
      del.addEventListener("click", () => {
        if (!confirm("Hapus \"" + (item.name || item.id) + "\"?")) return;
        list.splice(idx, 1);
        saveDraft("Item dihapus");
      });
      btns.append(up, down, edit, del);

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

  function renderAll() {
    $("admMono").textContent = cfg.monogram || "FH";
    $("draftNotice").hidden = !hasDraft;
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

  function openModal(kind, idx) {
    const isNew = idx === -1;
    const base = isNew
      ? { id: kind + "-" + Date.now().toString(36), enabled: true, maintenance: false, maintenanceNote: "", accentColor: "#3538cd" }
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
    form.appendChild(makeField("ID Unik", "id", base.id, { required: true, placeholder: "mis. bca, qris-dana" }));
    form.appendChild(makeField("Nama Lengkap", "name", base.name, { required: true, span2: kind === "qris", placeholder: kind === "qris" ? "mis. QRIS DANA" : "mis. Bank Central Asia (BCA)" }));
    if (kind === "bank") {
      form.appendChild(makeField("Label Pendek (di tombol)", "label", base.label || base.name, { placeholder: "mis. BCA" }));
    }
    form.appendChild(makeField("Kode Singkat (fallback logo)", "shortCode", base.shortCode, { placeholder: "mis. BCA / QR" }));
    form.appendChild(makeField("Warna Aksen", "accentColor", base.accentColor || "#3538cd", { type: "color" }));
    form.appendChild(makeField("Path / URL Logo", "logo", base.logo, { span2: true, placeholder: "assets/logo-bca.png atau https://..." }));

    if (kind === "bank") {
      form.appendChild(makeField("Nomor Rekening (disalin)", "accountNumber", base.accountNumber, { required: true, placeholder: "Tanpa spasi" }));
      form.appendChild(makeField("Format Tampilan Nomor", "accountNumberDisplay", base.accountNumberDisplay, { placeholder: "Boleh pakai spasi" }));
      form.appendChild(makeField("Atas Nama", "accountHolder", base.accountHolder || ((cfg.banks[0] && cfg.banks[0].accountHolder) || ""), { required: true, span2: true }));
    } else if (kind === "ewallet") {
      form.appendChild(makeField("Nomor HP / Tujuan (disalin)", "phoneNumber", base.phoneNumber, { required: true, placeholder: "08xxxxxxxxxx" }));
      form.appendChild(makeField("Format Tampilan Nomor", "phoneNumberDisplay", base.phoneNumberDisplay, { placeholder: "08xx xxxx xxxx" }));
      form.appendChild(makeField("Atas Nama", "accountHolder", base.accountHolder || ((cfg.ewallets[0] && cfg.ewallets[0].accountHolder) || ""), { required: true, span2: true }));
    } else {
      form.appendChild(makeField("Nama Merchant", "merchantName", base.merchantName || cfg.qris.merchantName || cfg.businessName, { required: true, span2: true }));
      form.appendChild(makeField("Path / URL Gambar QRIS", "imageSrc", base.imageSrc, { required: true, span2: true, placeholder: "assets/qris-baru.png atau https://...", hint: "Jika file lokal, upload gambar tersebut ke folder assets/ di GitHub." }));
      form.appendChild(makeField("NMID (opsional)", "nmid", base.nmid, { span2: true, placeholder: "ID1025xxxxxxxxx" }));
    }

    form.appendChild(makeField("Catatan (opsional, ID)", "note", textOf(base.note), { type: "textarea", span2: true }));
    if (kind === "bank") {
      form.appendChild(makeField("Link Catatan (opsional)", "noteLinkUrl", (base.noteLink && base.noteLink.url) || "", { placeholder: "https://..." }));
      form.appendChild(makeField("Teks Link Catatan", "noteLinkLabel", textOf(base.noteLink && base.noteLink.label), { placeholder: "Download aplikasi" }));
    }
    form.appendChild(makeField("Pesan Maintenance (opsional)", "maintenanceNote", textOf(base.maintenanceNote), {
      type: "textarea", span2: true, placeholder: "Kosongkan untuk menggunakan pesan maintenance bawaan (4 bahasa)."
    }));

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
    item.id = String(fd.get("id") || "").trim().replace(/\s+/g, "-");
    item.name = String(fd.get("name") || "").trim();
    item.shortCode = String(fd.get("shortCode") || "").trim();
    item.accentColor = String(fd.get("accentColor") || "#3538cd").trim();
    item.logo = String(fd.get("logo") || "").trim();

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
      item.phoneNumberDisplay = String(fd.get("phoneNumberDisplay") || item.phoneNumber).trim();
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
      zh: $("setTagZh").value.trim() || $("setTagId").value.trim()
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
  document.addEventListener("keydown", e => { if (e.key === "Escape" && !$("editModal").hidden) closeModal(); });

  $("admTheme").addEventListener("click", () => {
    theme = theme === "dark" ? "light" : "dark";
    try { localStorage.setItem(THEME_KEY, theme); } catch (e) {}
    applyTheme();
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

  applyTheme();
  renderAll();
})();

