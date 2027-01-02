/* app.js — Zero-dependency responsive SPA for 小哈比車車 carpool management */
(function () {
  const {
    SUPPLY_STATUSES,
    SUPPLIERS,
    CHANNELS,
    PAY_STATUSES,
    SHIP_STATUSES,
    CATEGORIES,
    ZB1_SET_MEMBERS,
  } = window.CARPOOL_CONSTS;
  const store = window.store;

  const ui = {
    tab: "overview",
    overviewSearch: "",
    overviewFilter: "all", // all | self | arrived | action | pending | done
    overviewCategory: "all",
    overviewView: "table", // table | cards
    supplySearch: "",
    supplyStatus: "all",
    supplySupplier: "all",
    shippingSub: "social", // social | bingbing | unpaid
    orderSearch: "",
    orderChannel: "all",
    orderPay: "all",
    orderShip: "all",
    selectedOrderIds: new Set(),
    syncPreview: "dj", // dj | dj_buyers | bb
    syncPreviewSearch: "",
    activeDrawerItem: null,
  };

  // Global IME (注音/組字) guard so background re-renders never break character selection
  let isImeComposing = false;
  let pendingRenderAfterIme = false;
  document.addEventListener("compositionstart", () => {
    isImeComposing = true;
  });
  document.addEventListener("compositionend", () => {
    isImeComposing = false;
    if (pendingRenderAfterIme) {
      pendingRenderAfterIme = false;
      render();
    }
  });

  // ---- Utilities ----
  function wireSearchInput(inputEl, onValueChange) {
    if (!inputEl) return;
    let localComposing = false;
    const commit = () => {
      const val = inputEl.value;
      const pos = inputEl.selectionStart;
      const id = inputEl.id;
      onValueChange(val);
      render();
      const next = document.getElementById(id);
      if (next) {
        next.focus();
        if (typeof pos === "number") {
          try { next.setSelectionRange(pos, pos); } catch {}
        }
      }
    };
    inputEl.addEventListener("compositionstart", () => {
      localComposing = true;
    });
    inputEl.addEventListener("compositionend", () => {
      localComposing = false;
      commit();
    });
    inputEl.addEventListener("input", (e) => {
      if (localComposing || (e && e.isComposing)) return;
      commit();
    });
  }

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function fmtNum(n, dash = "-") {
    if (n === null || n === undefined || n === "" || Number.isNaN(Number(n))) return dash;
    const v = Number(n);
    return v === 0 ? dash : v.toLocaleString("zh-Hant-TW");
  }

  function formatHandSummary(st) {
    const parts = [];
    if (st.shippedQty > 0) parts.push(`寄 ${st.shippedQty}`);
    if (st.onHandBuyerQty > 0) parts.push(`待寄 ${st.onHandBuyerQty}`);
    if (st.onHandSelfQty > 0) parts.push(`自留 ${st.onHandSelfQty}`);
    return parts.join(" · ");
  }

  function fmtMoney(n, dash = "-") {
    if (n === null || n === undefined || n === "" || Number.isNaN(Number(n))) return dash;
    return `$${Number(n).toLocaleString("zh-Hant-TW")}`;
  }

  function statusBadge(st) {
    if (!st || st === "-") return `<span class="badge badge-dash">-</span>`;
    return `<span class="badge badge-${esc(st)}">${esc(st)}</span>`;
  }

  function getNextSupplyStatus(status) {
    const idx = SUPPLY_STATUSES.indexOf(status);
    if (idx < 0 || idx >= SUPPLY_STATUSES.length - 1) return null;
    return SUPPLY_STATUSES[idx + 1];
  }

  function shortSupplyStage(status) {
    return status === "已申請在路上" ? "在路上" : status;
  }

  function supplyStageControlHtml(s) {
    const nextSt = getNextSupplyStatus(s.status);
    return `
      <div class="sup-stage-ctrl">
        <select class="sup-status-select st-${esc(s.status)}" data-sup-sel="${esc(s.id)}" aria-label="${esc(s.itemName)} 貨源進度">
          ${SUPPLY_STATUSES.map((lbl) => `<option value="${esc(lbl)}" ${s.status === lbl ? "selected" : ""}>${esc(lbl)}</option>`).join("")}
        </select>
        ${nextSt ? `<button type="button" class="btn btn-soft btn-sm" data-adv-sup="${esc(s.id)}" data-adv-st="${esc(nextSt)}">→ ${esc(shortSupplyStage(nextSt))}</button>` : ""}
      </div>
    `;
  }

  function supBadge(st) {
    return `<span class="badge sup-badge-${esc(st)}">${esc(st)}</span>`;
  }

  function svgIcon(name) {
    const icons = {
      search: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>`,
      plus: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14"/><path d="M5 12h14"/></svg>`,
      grid: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>`,
      list: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M8 6h13"/><path d="M8 12h13"/><path d="M8 18h13"/><path d="M3 6h.01"/><path d="M3 12h.01"/><path d="M3 18h.01"/></svg>`,
      package: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="m7.5 4.27 9 5.15"/><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/></svg>`,
      alert: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 8v4"/><path d="M12 16h.01"/></svg>`,
      heart: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20.5s-7.5-4.7-9.2-9A5.4 5.4 0 0 1 12 6.8a5.4 5.4 0 0 1 9.2 4.7c-1.7 4.3-9.2 9-9.2 9Z"/></svg>`,
      truck: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2"/><path d="M15 18H9"/><path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.624l-3.48-4.35A1 1 0 0 0 17.52 8H14"/><circle cx="17" cy="18" r="2"/><circle cx="7" cy="18" r="2"/></svg>`,
      sparkle: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3z"/></svg>`,
      copy: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`,
      arrowRight: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/><path d="m13 6 6 6-6 6"/></svg>`,
      edit: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z"/></svg>`,
      trash: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>`,
      users: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>`,
      scissors: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M20 4 8.12 15.88"/><path d="M14.47 14.48 20 20"/><path d="M8.12 8.12 12 12"/></svg>`,
    };
    return icons[name] || "";
  }

  function showToast(message, { undoable = false } = {}) {
    const container = document.getElementById("toastContainer");
    const el = document.createElement("div");
    el.className = "toast";
    el.innerHTML = `<span>${esc(message)}</span>${
      undoable && store.canUndo()
        ? `<button class="toast-undo" type="button">復原</button>`
        : ""
    }`;
    container.appendChild(el);
    const undoBtn = el.querySelector(".toast-undo");
    if (undoBtn) {
      undoBtn.addEventListener("click", () => {
        if (store.undo()) {
          el.remove();
          showToast("已復原上一步操作");
        }
      });
    }
    setTimeout(() => {
      el.remove();
    }, undoable ? 4500 : 2600);
  }

  async function copyText(text, okMsg = "已複製到剪貼簿") {
    try {
      await navigator.clipboard.writeText(text);
      showToast(okMsg);
      return true;
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand("copy");
        showToast(okMsg);
        return true;
      } catch {
        showToast("複製失敗，請手動選取複製");
        return false;
      } finally {
        ta.remove();
      }
    }
  }

  // ---- Modal helper (native <dialog> with light dismiss) ----
  const modal = document.getElementById("appModal");
  const modalTitle = document.getElementById("modalTitle");
  const modalBody = document.getElementById("modalBody");
  const modalFoot = document.getElementById("modalFoot");
  const modalForm = document.getElementById("modalForm");
  let currentModalSubmit = null;

  document.getElementById("modalCloseBtn").addEventListener("click", () => modal.close());
  modal.addEventListener("click", (e) => {
    const rect = modal.getBoundingClientRect();
    const inDialog =
      e.clientX >= rect.left &&
      e.clientX <= rect.right &&
      e.clientY >= rect.top &&
      e.clientY <= rect.bottom;
    if (!inDialog) modal.close();
  });
  modalForm.addEventListener("submit", (e) => {
    e.preventDefault();
    if (currentModalSubmit) {
      try {
        const keepOpen = currentModalSubmit(new FormData(modalForm));
        if (!keepOpen) modal.close();
      } catch (err) {
        showToast(err.message || "輸入資料有誤");
      }
    }
  });

  function openModal({ title, bodyHtml, submitLabel = "儲存", dangerBtnHtml = "", onSubmit }) {
    modalTitle.textContent = title;
    modalBody.innerHTML = bodyHtml;
    modalFoot.innerHTML = `
      ${dangerBtnHtml}
      <button type="button" class="btn btn-secondary" id="modalCancelBtn">取消</button>
      <button type="submit" class="btn btn-primary">${esc(submitLabel)}</button>
    `;
    modalFoot.querySelector("#modalCancelBtn").addEventListener("click", () => modal.close());
    currentModalSubmit = onSubmit;
    if (typeof modal.showModal === "function") modal.showModal();
    else modal.setAttribute("open", "");
  }

  function itemOptionsHtml(selected = "") {
    return store.state.items
      .map((it) => `<option value="${esc(it.name)}" ${it.name === selected ? "selected" : ""}>${esc(it.name)}</option>`)
      .join("");
  }

  // ---- Modals ----
  function openQuickAddChooser() {
    openModal({
      title: "快速新增",
      bodyHtml: `
        <div style="display:flex;flex-direction:column;gap:10px;">
          <button type="button" class="btn btn-secondary" style="justify-content:flex-start;padding:12px 14px;" id="qaItem">新增通路（開新簽售 / 預售）</button>
          <button type="button" class="btn btn-secondary" style="justify-content:flex-start;padding:12px 14px;" id="qaSupply">新增進貨批次（跟賣家下單）</button>
          <button type="button" class="btn btn-secondary" style="justify-content:flex-start;padding:12px 14px;" id="qaOrder">新增單筆喊單</button>
          <button type="button" class="btn btn-soft" style="justify-content:flex-start;padding:12px 14px;" id="qaBatch">批次貼上喊單名單（一次建多筆）</button>
        </div>
      `,
      submitLabel: "關閉",
      onSubmit: () => false,
    });
    modalFoot.innerHTML = `<button type="button" class="btn btn-secondary" onclick="document.getElementById('appModal').close()">關閉</button>`;
    modalBody.querySelector("#qaItem").onclick = () => { modal.close(); openAddItemModal(); };
    modalBody.querySelector("#qaSupply").onclick = () => { modal.close(); openAddSupplyModal(); };
    modalBody.querySelector("#qaOrder").onclick = () => { modal.close(); openAddOrderModal(); };
    modalBody.querySelector("#qaBatch").onclick = () => { modal.close(); openBatchOrdersModal(); };
  }

  function zb1SetEditorHtml(setConfig) {
    const cfg = setConfig || { enabled: false, members: {} };
    return `
      <div class="zb1-set-box" id="zb1SetSection" hidden>
        <div class="zb1-set-head">
          <label class="toggle-line">
            <input type="checkbox" id="zb1SetToggle" ${cfg.enabled ? "checked" : ""} />
            <span>套組拆卡（彬・來・雄・修・旭）</span>
          </label>
          <button type="button" class="btn btn-soft btn-sm" id="zb1FillFullSetBtn" ${cfg.enabled ? "" : "hidden"}>整套 5 人各 +1</button>
        </div>
        <div class="zb1-set-rows" id="zb1SetRows" ${cfg.enabled ? "" : "hidden"}>
          ${ZB1_SET_MEMBERS.map((m) => {
            const entry = (cfg.members && cfg.members[m]) || { qty: 0, price: null };
            const q = Number(entry.qty) || 0;
            const p = entry.price !== null && entry.price !== undefined ? entry.price : "";
            return `
              <div class="zb1-set-row ${q === 0 ? "is-zero" : ""}" data-set-row="${m}">
                <span class="zb1-set-member">${m}</span>
                <div class="qty-stepper">
                  <button type="button" class="qty-step-btn" data-set-step="${m}" data-delta="-1" aria-label="${m} 減 1">−</button>
                  <input type="number" min="0" step="1" class="set-qty-input" name="set_qty_${m}" value="${q}" aria-label="${m} 數量" />
                  <button type="button" class="qty-step-btn" data-set-step="${m}" data-delta="1" aria-label="${m} 加 1">+</button>
                </div>
                <input type="number" step="1" class="set-price-input" name="set_price_${m}" value="${p}" placeholder="單價 NT（未填留空）" aria-label="${m} 單價" />
              </div>
            `;
          }).join("")}
        </div>
      </div>
    `;
  }

  function wireZb1SetEditor(modalBodyEl) {
    const section = modalBodyEl.querySelector("#zb1SetSection");
    const toggle = modalBodyEl.querySelector("#zb1SetToggle");
    const rowsWrap = modalBodyEl.querySelector("#zb1SetRows");
    const fillBtn = modalBodyEl.querySelector("#zb1FillFullSetBtn");
    const picker = modalBodyEl.querySelector("#catPickerSel");
    const catInput = modalBodyEl.querySelector("#catTextInput");
    if (!section || !toggle || !rowsWrap || !picker || !catInput) return;

    const getEffectiveCat = () =>
      (picker.value === "__new__" ? catInput.value : picker.value).trim();

    const syncVisibility = () => {
      section.hidden = getEffectiveCat() !== "ZB1";
    };

    const syncRowStates = () => {
      ZB1_SET_MEMBERS.forEach((m) => {
        const inp = modalBodyEl.querySelector(`input[name="set_qty_${m}"]`);
        const row = modalBodyEl.querySelector(`[data-set-row="${m}"]`);
        if (!inp || !row) return;
        const val = Math.max(0, Math.floor(Number(inp.value) || 0));
        row.classList.toggle("is-zero", val === 0);
      });
    };

    const syncEnabled = () => {
      const on = toggle.checked;
      rowsWrap.hidden = !on;
      if (fillBtn) fillBtn.hidden = !on;
    };

    picker.addEventListener("change", syncVisibility);
    catInput.addEventListener("input", syncVisibility);
    toggle.addEventListener("change", syncEnabled);

    if (fillBtn) {
      fillBtn.addEventListener("click", () => {
        ZB1_SET_MEMBERS.forEach((m) => {
          const inp = modalBodyEl.querySelector(`input[name="set_qty_${m}"]`);
          if (!inp) return;
          inp.value = Math.max(0, Math.floor(Number(inp.value) || 0)) + 1;
        });
        syncRowStates();
      });
    }

    modalBodyEl.querySelectorAll("[data-set-step]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const m = btn.dataset.setStep;
        const delta = Number(btn.dataset.delta) || 0;
        const inp = modalBodyEl.querySelector(`input[name="set_qty_${m}"]`);
        if (!inp) return;
        const next = Math.max(0, Math.floor(Number(inp.value) || 0) + delta);
        inp.value = next;
        syncRowStates();
      });
    });

    ZB1_SET_MEMBERS.forEach((m) => {
      const inp = modalBodyEl.querySelector(`input[name="set_qty_${m}"]`);
      if (inp) inp.addEventListener("input", syncRowStates);
    });

    syncVisibility();
    syncEnabled();
    syncRowStates();
  }

  function readZb1SetConfigFromModal(modalBodyEl, category) {
    const toggle = modalBodyEl.querySelector("#zb1SetToggle");
    if (String(category || "").trim() !== "ZB1" || !toggle || !toggle.checked) {
      return { enabled: false };
    }
    const members = {};
    ZB1_SET_MEMBERS.forEach((m) => {
      const qInp = modalBodyEl.querySelector(`input[name="set_qty_${m}"]`);
      const pInp = modalBodyEl.querySelector(`input[name="set_price_${m}"]`);
      const qty = Math.max(0, Math.floor(Number(qInp ? qInp.value : 0) || 0));
      const pRaw = pInp ? String(pInp.value).trim() : "";
      const price = pRaw === "" ? null : Number(pRaw);
      members[m] = {
        qty,
        price: Number.isFinite(price) ? price : null,
      };
    });
    return { enabled: true, members };
  }

  function extractItemPayload(fd, modalBodyEl) {
    const raw = Object.fromEntries(fd.entries());
    const clean = {};
    Object.keys(raw).forEach((k) => {
      if (k.startsWith("set_qty_") || k.startsWith("set_price_")) return;
      clean[k] = raw[k];
    });
    const setConfig = readZb1SetConfigFromModal(modalBodyEl, clean.category);
    clean.note = store.encodeSetNote(clean.note, setConfig);
    return clean;
  }

  function getAllCategories() {
    const set = new Set(CATEGORIES);
    store.state.items.forEach((it) => {
      const c = String(it.category || "").trim();
      if (c) set.add(c);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, "zh-Hant"));
  }

  function categoryPickerOptionsHtml(selectedCat = "") {
    const cats = getAllCategories();
    const sel = String(selectedCat || "").trim();
    const isCustom = sel !== "" && !cats.includes(sel);
    return `
      ${cats.map((c) => `<option value="${esc(c)}" ${sel === c ? "selected" : ""}>${esc(c)}</option>`).join("")}
      <option value="__new__" ${isCustom ? "selected" : ""}>＋ 新增專輯／分類...</option>
    `;
  }

  function wireCategoryPicker(modalBodyEl, initialCat = "") {
    const picker = modalBodyEl.querySelector("#catPickerSel");
    const input = modalBodyEl.querySelector("#catTextInput");
    if (!picker || !input) return;

    const applyState = (isInit = false) => {
      if (picker.value === "__new__") {
        input.hidden = false;
        input.required = true;
        if (!isInit) {
          input.value = "";
          input.focus();
        } else {
          input.value = initialCat;
        }
      } else {
        input.hidden = true;
        input.required = false;
        input.value = picker.value;
      }
    };
    picker.addEventListener("change", () => applyState(false));
    applyState(true);
  }

  function openAddItemModal() {
    const defaultCat = ui.overviewCategory !== "all" ? ui.overviewCategory : (CATEGORIES[0] || "其他");
    openModal({
      title: "新增通路",
      bodyHtml: `
        <div class="field">
          <label>通路名稱 *</label>
          <input name="name" required placeholder="例如：amd 愛彬才會贏" />
        </div>
        <div class="field-row">
          <div class="field">
            <label>專輯／分類</label>
            <select id="catPickerSel">${categoryPickerOptionsHtml(defaultCat)}</select>
            <input name="category" id="catTextInput" placeholder="例如：迷你6 / 新專輯 / 雜誌" hidden />
          </div>
          <div class="field">
            <label>二補</label>
            <select name="erbu">
              <option value="免二補" selected>免二補</option>
              <option value="需二補">需二補</option>
            </select>
          </div>
        </div>
        ${zb1SetEditorHtml(store.parseSetConfig(""))}
        <div class="field">
          <label>對外來源標示（選填）</label>
          <input name="source" placeholder="例如：中國簽售姐(團子)" />
        </div>
        <div class="field-row">
          <div class="field">
            <label>群組套價 NT（選填）</label>
            <input name="groupPrice" type="number" step="1" placeholder="留空不計" />
          </div>
          <div class="field">
            <label>社群套價 NT（選填）</label>
            <input name="socialPrice" type="number" step="1" placeholder="留空不計" />
          </div>
        </div>
        <div class="field">
          <label>內部備註</label>
          <input name="note" placeholder="選填" />
        </div>
      `,
      submitLabel: "建立通路",
      onSubmit: (fd) => {
        const it = store.addItem(extractItemPayload(fd, modalBody));
        showToast(`已新增通路：${it.name}`, { undoable: true });
        openDrawer(it.name);
      },
    });
    wireCategoryPicker(modalBody, defaultCat);
    wireZb1SetEditor(modalBody);
  }

  function openEditItemModal(item) {
    const parsedSet = store.parseSetConfig(item.note);
    openModal({
      title: `編輯通路：${item.name}`,
      bodyHtml: `
        <div class="field">
          <label>通路名稱 *</label>
          <input name="name" required value="${esc(item.name)}" />
        </div>
        <div class="field-row">
          <div class="field">
            <label>專輯／分類</label>
            <select id="catPickerSel">${categoryPickerOptionsHtml(item.category)}</select>
            <input name="category" id="catTextInput" value="${esc(item.category)}" placeholder="例如：迷你6 / 新專輯 / 雜誌" hidden />
          </div>
          <div class="field">
            <label>二補</label>
            <select name="erbu">
              <option value="免二補" ${item.erbu === "免二補" ? "selected" : ""}>免二補</option>
              <option value="需二補" ${item.erbu === "需二補" ? "selected" : ""}>需二補</option>
            </select>
          </div>
        </div>
        ${zb1SetEditorHtml(parsedSet)}
        <div class="field">
          <label>對外來源標示</label>
          <input name="source" value="${esc(item.source)}" />
        </div>
        <div class="field-row">
          <div class="field">
            <label>群組套價 NT</label>
            <input name="groupPrice" type="number" step="1" value="${item.groupPrice ?? ""}" />
          </div>
          <div class="field">
            <label>社群套價 NT</label>
            <input name="socialPrice" type="number" step="1" value="${item.socialPrice ?? ""}" />
          </div>
        </div>
        <div class="field">
          <label>內部備註</label>
          <input name="note" value="${esc(parsedSet.cleanNote)}" />
        </div>
      `,
      submitLabel: "儲存修改",
      dangerBtnHtml: `<button type="button" class="btn btn-danger-soft" id="delItemBtn" style="margin-right:auto;">刪除通路</button>`,
      onSubmit: (fd) => {
        const updated = store.updateItem(item.id, extractItemPayload(fd, modalBody));
        if (ui.activeDrawerItem === item.name && updated) ui.activeDrawerItem = updated.name;
        showToast("已更新通路設定", { undoable: true });
      },
    });
    wireCategoryPicker(modalBody, item.category);
    wireZb1SetEditor(modalBody);
    const delBtn = modalFoot.querySelector("#delItemBtn");
    if (delBtn) {
      delBtn.onclick = () => {
        if (confirm(`確定要刪除「${item.name}」以及它底下所有進貨與訂單嗎？（刪除後可立即復原）`)) {
          store.deleteItem(item.id);
          if (ui.activeDrawerItem === item.name) closeDrawer();
          modal.close();
          showToast(`已刪除「${item.name}」`, { undoable: true });
        }
      };
    }
  }

  function openAddSupplyModal(defaultItem = "") {
    openModal({
      title: "新增進貨批次",
      bodyHtml: `
        <div class="field">
          <label>通路名稱 *</label>
          <select name="itemName" required>${itemOptionsHtml(defaultItem)}</select>
        </div>
        <div class="field-row">
          <div class="field">
            <label>賣家來源</label>
            <select name="supplier">
              ${SUPPLIERS.map((s) => `<option value="${esc(s)}">${esc(s)}</option>`).join("")}
            </select>
          </div>
          <div class="field">
            <label>張數 *</label>
            <input name="qty" type="number" min="1" step="1" required value="1" />
          </div>
        </div>
        <div class="field-row">
          <div class="field">
            <label>貨源進度</label>
            <select name="status">
              ${SUPPLY_STATUSES.map((s) => `<option value="${esc(s)}" ${s === "已下單" ? "selected" : ""}>${esc(s)}</option>`).join("")}
            </select>
          </div>
          <div class="field">
            <label>RMB 單價（選填）</label>
            <input name="rmbPrice" type="number" step="0.1" placeholder="選填" />
          </div>
        </div>
        <div class="field">
          <label>備註</label>
          <input name="note" placeholder="例如：賣家A / 帶專" />
        </div>
      `,
      submitLabel: "新增進貨",
      onSubmit: (fd) => {
        store.addSupply(Object.fromEntries(fd.entries()));
        showToast("已新增進貨批次", { undoable: true });
      },
    });
  }

  function openSplitSupplyModal(sup) {
    if (sup.qty <= 1) {
      showToast("只有 1 張無法再拆批");
      return;
    }
    const defaultSplit = Math.floor(sup.qty / 2) || 1;
    openModal({
      title: `拆批：${sup.itemName}（${sup.supplier} 共 ${sup.qty} 張）`,
      bodyHtml: `
        <div class="field-hint">原本這筆保留剩下的張數（維持「${esc(sup.status)}」），拆出去的新列會套用以下新狀態：</div>
        <div class="field-row">
          <div class="field">
            <label>拆出張數（1～${sup.qty - 1}）*</label>
            <input name="splitQty" type="number" min="1" max="${sup.qty - 1}" required value="${defaultSplit}" />
          </div>
          <div class="field">
            <label>拆出批的新狀態</label>
            <select name="newStatus">
              ${SUPPLY_STATUSES.map((s) => `<option value="${esc(s)}" ${s === "已到貨" ? "selected" : ""}>${esc(s)}</option>`).join("")}
            </select>
          </div>
        </div>
        <div class="field">
          <label>新批備註（選填）</label>
          <input name="newNote" placeholder="例如：第一批先到 / 閑魚賣家A" value="${esc(sup.note)}" />
        </div>
      `,
      submitLabel: "確認拆批",
      onSubmit: (fd) => {
        const q = Number(fd.get("splitQty"));
        const st = fd.get("newStatus");
        const note = fd.get("newNote");
        store.splitSupply(sup.id, q, st, note);
        showToast(`已拆出 ${q} 張為「${st}」`, { undoable: true });
      },
    });
  }

  const CORE_BINGBING_BUYERS = ["羊", "姐", "姊", "信瑋", "姿螢", "軒", "寒", "溜", "綵"];

  function getGroupedBuyers() {
    const bbSet = new Set();
    const socSet = new Set();
    const kocaSet = new Set();
    const otherSet = new Set();
    store.state.orders.forEach((o) => {
      const name = String(o.buyer || "").trim();
      if (!name) return;
      if (o.channel === "冰冰群") bbSet.add(name);
      else if (o.channel === "社群") socSet.add(name);
      else if (o.channel === "koca") kocaSet.add(name);
      else otherSet.add(name);
    });
    // Ensure 冰冰群 members never leak into 社群 dropdown/chips even if a row was mis-tagged
    for (const n of bbSet) socSet.delete(n);
    for (const n of CORE_BINGBING_BUYERS) socSet.delete(n);
    const sortZh = (arr) => arr.sort((a, b) => a.localeCompare(b, "zh-Hant"));
    return {
      bingbing: sortZh(Array.from(bbSet)),
      social: sortZh(Array.from(socSet)),
      koca: sortZh(Array.from(kocaSet)),
      other: sortZh(Array.from(otherSet)),
    };
  }

  function getBuyersForChannel(channel) {
    const g = getGroupedBuyers();
    if (channel === "冰冰群") return g.bingbing;
    if (channel === "社群") return g.social;
    if (channel === "koca") return g.koca;
    return g.other;
  }

  function buyerPickerOptionsHtml(selectedBuyer = "", channel = "社群") {
    const list = getBuyersForChannel(channel);
    const sel = String(selectedBuyer || "").trim();
    const isCustom = sel !== "" && !list.includes(sel);
    return `
      <option value="">-- 請選擇${esc(channel)}成員 --</option>
      ${list.map((name) => `<option value="${esc(name)}" ${sel === name ? "selected" : ""}>${esc(name)}</option>`).join("")}
      <option value="__new__" ${isCustom ? "selected" : ""}>＋ 手動輸入新成員...</option>
    `;
  }

  function wireBuyerPicker(modalBodyEl, { initialBuyer = "", preserveOnChannelChange = false } = {}) {
    const picker = modalBodyEl.querySelector("#buyerPickerSel");
    const input = modalBodyEl.querySelector("#buyerTextInput");
    const chSel = modalBodyEl.querySelector('select[name="channel"]');
    if (!picker || !input) return;

    const applyState = (isInit = false, keepText = null) => {
      const val = picker.value;
      if (val === "__new__") {
        input.hidden = false;
        input.required = true;
        if (keepText !== null) {
          input.value = keepText;
        } else if (!isInit) {
          input.value = "";
          input.focus();
        } else {
          input.value = initialBuyer;
        }
      } else if (val === "") {
        input.hidden = true;
        input.required = false;
        input.value = "";
      } else {
        input.hidden = true;
        input.required = false;
        input.value = val;
      }
      if (!isInit) {
        input.dispatchEvent(new Event("input"));
      }
    };

    picker.addEventListener("change", () => applyState(false));

    if (chSel) {
      chSel.addEventListener("change", () => {
        const nextCh = chSel.value;
        const currentName =
          picker.value === "__new__"
            ? String(input.value || "").trim()
            : String(picker.value || "").trim();
        const chList = getBuyersForChannel(nextCh);

        if (preserveOnChannelChange && currentName) {
          picker.innerHTML = buyerPickerOptionsHtml(currentName, nextCh);
          const stillListed = chList.includes(currentName);
          picker.value = stillListed ? currentName : "__new__";
          applyState(false, stillListed ? null : currentName);
        } else {
          const keep = currentName && chList.includes(currentName) ? currentName : "";
          picker.innerHTML = buyerPickerOptionsHtml(keep, nextCh);
          picker.value = keep;
          applyState(false);
        }
      });
    }

    applyState(true);
  }

  function wireBatchMemberChips(modalBodyEl) {
    const box = modalBodyEl.querySelector("#batchMemberChips");
    const listEl = modalBodyEl.querySelector("#batchChipsList");
    const toggleAllBtn = modalBodyEl.querySelector("#batchShowAllChipsBtn");
    const chSel = modalBodyEl.querySelector('select[name="channel"]');
    const ta = modalBodyEl.querySelector('textarea[name="rawText"]');
    if (!box || !listEl || !ta || !chSel) return;

    let showAll = false;
    const grouped = getGroupedBuyers();

    const getLines = () =>
      String(ta.value || "")
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);

    const lineMatchesName = (line, name) => {
      const stripped = line.replace(/[\s\*×xX]+\d+$/, "").trim();
      return stripped === name;
    };

    const renderChips = () => {
      const ch = chSel.value;
      let items = [];
      if (showAll) {
        items = [
          ...grouped.bingbing.map((n) => ({ name: n, isBb: true })),
          ...grouped.social.map((n) => ({ name: n, isBb: false })),
          ...grouped.other.map((n) => ({ name: n, isBb: false })),
        ];
      } else if (ch === "冰冰群") {
        items = grouped.bingbing.map((n) => ({ name: n, isBb: true }));
      } else if (ch === "社群" || ch === "koca") {
        items = grouped.social.map((n) => ({ name: n, isBb: false }));
      } else {
        items = [...grouped.bingbing.map((n) => ({ name: n, isBb: true })), ...grouped.social.map((n) => ({ name: n, isBb: false }))];
      }

      if (items.length === 0) {
        box.hidden = true;
        return;
      }
      box.hidden = false;
      const currentLines = getLines();
      listEl.innerHTML = items
        .map(({ name, isBb }) => {
          const active = currentLines.some((l) => lineMatchesName(l, name));
          return `<button type="button" class="member-chip ${isBb ? "bb" : ""} ${active ? "active" : ""}" data-chip-name="${esc(name)}">${esc(name)}</button>`;
        })
        .join("");

      listEl.querySelectorAll("[data-chip-name]").forEach((btn) => {
        btn.onclick = () => {
          const name = btn.dataset.chipName;
          const lines = getLines();
          const idx = lines.findIndex((l) => lineMatchesName(l, name));
          if (idx >= 0) lines.splice(idx, 1);
          else lines.push(name);
          ta.value = lines.join("\n");
          ta.dispatchEvent(new Event("input"));
          renderChips();
        };
      });

      if (toggleAllBtn) {
        toggleAllBtn.textContent = showAll ? "只看目前管道" : "顯示全部成員";
      }
    };

    chSel.addEventListener("change", renderChips);
    ta.addEventListener("compositionend", renderChips);
    ta.addEventListener("input", (e) => {
      if (e && e.isComposing) return;
      renderChips();
    });
    if (toggleAllBtn) {
      toggleAllBtn.onclick = () => {
        showAll = !showAll;
        renderChips();
      };
    }
    renderChips();
  }

  function getBingbingBuyers() {
    const set = new Set();
    store.state.orders.forEach((o) => {
      if (o.channel === "冰冰群" && o.buyer) set.add(String(o.buyer).trim());
    });
    return set;
  }

  function wireSmartChannelHint(modalBodyEl, nameSelector, isMultiline) {
    const chSel = modalBodyEl.querySelector('select[name="channel"]');
    const nameInput = modalBodyEl.querySelector(nameSelector);
    const hintBar = modalBodyEl.querySelector("#channelSmartHint");
    const hintText = modalBodyEl.querySelector("#channelSmartHintText");
    const switchBtn = modalBodyEl.querySelector("#channelSmartSwitchBtn");
    if (!chSel || !nameInput || !hintBar || !hintText || !switchBtn) return;

    const bbBuyers = getBingbingBuyers();
    const check = () => {
      if (chSel.value !== "社群") {
        hintBar.hidden = true;
        return;
      }
      const raw = String(nameInput.value || "");
      const names = isMultiline
        ? raw.split(/\r?\n/).map((l) => l.trim().replace(/[\s\*×xX]+\d+$/, "").trim()).filter(Boolean)
        : [raw.trim()].filter(Boolean);
      const matched = [...new Set(names.filter((n) => bbBuyers.has(n)))];
      if (matched.length > 0) {
        const preview = matched.slice(0, 4).join("、") + (matched.length > 4 ? ` 等 ${matched.length} 人` : "");
        hintText.textContent = `偵測到冰冰群成員（${preview}），要改為「冰冰群」嗎？`;
        hintBar.hidden = false;
      } else {
        hintBar.hidden = true;
      }
    };
    nameInput.addEventListener("compositionend", check);
    nameInput.addEventListener("input", (e) => {
      if (e && e.isComposing) return;
      check();
    });
    chSel.addEventListener("change", check);
    switchBtn.onclick = () => {
      chSel.value = "冰冰群";
      hintBar.hidden = true;
    };
  }

  function wireOrderSetMemberPicker(modalBodyEl, { initialMembers = [], isEdit = false } = {}) {
    const box = modalBodyEl.querySelector("#orderSetMemberBox");
    const itemSel = modalBodyEl.querySelector('select[name="itemName"]');
    const paySel = modalBodyEl.querySelector('select[name="payStatus"]');
    const specInput = modalBodyEl.querySelector('input[name="spec"]');
    const qtyInput = modalBodyEl.querySelector('input[name="qty"]');
    const dueInput = modalBodyEl.querySelector('input[name="due"]');
    if (!box || !itemSel || !paySel || !specInput || !qtyInput || !dueInput) return;

    let selected = new Set(Array.isArray(initialMembers) ? initialMembers : []);
    let dueManuallyEdited = Boolean(isEdit && dueInput.value !== "");
    dueInput.addEventListener("input", () => {
      dueManuallyEdited = true;
    });

    const syncDueFromSelection = (itemName, ordered) => {
      if (dueManuallyEdited) return;
      const pay = paySel.value;
      if ((pay === "未付" || pay === "貨付") && ordered.length > 0) {
        const info = store.computeSetMemberPrice(itemName, ordered);
        if (info.total !== null) dueInput.value = info.total;
        else dueInput.value = "";
      } else {
        dueInput.value = "";
      }
    };

    const renderChips = (applyFields = false) => {
      const itemName = itemSel.value;
      const item = store.state.items.find((it) => it.name === itemName);
      if (!store.isZb1SetItem(item)) {
        box.hidden = true;
        box.innerHTML = "";
        return;
      }
      const board = store.computeSetBoard(itemName);
      if (!board) {
        box.hidden = true;
        box.innerHTML = "";
        return;
      }
      box.hidden = false;
      const ordered = ZB1_SET_MEMBERS.filter((m) => selected.has(m));
      const priceInfo = store.computeSetMemberPrice(itemName, ordered);
      const summaryTxt =
        ordered.length === 0
          ? "點選成員自動帶入規格、數量與金額"
          : `已選：${ordered.join("、")}（${ordered.length} 張${priceInfo.total !== null ? `・合計 $${priceInfo.total}` : ""}${priceInfo.missingCount > 0 && priceInfo.pricedCount > 0 ? "，部分未填單價" : ""}）`;

      box.innerHTML = `
        <div class="order-set-label">選擇認領成員（可複選，會合併成同一筆訂單）</div>
        <div class="set-member-chips">
          ${board.rows.map((row) => {
            const active = selected.has(row.member);
            const metaParts = [];
            if (row.price !== null) metaParts.push(`$${row.price}`);
            if (row.boughtQty === 0) metaParts.push("未買");
            else if (row.remainingQty > 0) metaParts.push(`餘${row.remainingQty}`);
            else metaParts.push("已滿");
            return `
              <button type="button" class="set-member-chip ${active ? "active" : ""} ${row.boughtQty === 0 ? "is-unbought" : ""}" data-ord-set-m="${row.member}">
                <span>${row.member}</span>
                <span class="set-chip-meta">${metaParts.join("・")}</span>
              </button>
            `;
          }).join("")}
        </div>
        <div class="order-set-summary" id="orderSetSummary">${esc(summaryTxt)}</div>
      `;

      box.querySelectorAll("[data-ord-set-m]").forEach((btn) => {
        btn.onclick = () => {
          const m = btn.dataset.ordSetM;
          if (selected.has(m)) selected.delete(m);
          else selected.add(m);
          const nextOrdered = ZB1_SET_MEMBERS.filter((x) => selected.has(x));
          specInput.value = nextOrdered.join("、");
          qtyInput.value = Math.max(1, nextOrdered.length);
          syncDueFromSelection(itemName, nextOrdered);
          renderChips(false);
        };
      });

      if (applyFields && ordered.length > 0) {
        specInput.value = ordered.join("、");
        qtyInput.value = Math.max(1, ordered.length);
        syncDueFromSelection(itemName, ordered);
      }
    };

    itemSel.addEventListener("change", () => {
      selected = new Set();
      dueManuallyEdited = false;
      renderChips(false);
    });
    paySel.addEventListener("change", () => {
      const itemName = itemSel.value;
      const item = store.state.items.find((it) => it.name === itemName);
      if (!store.isZb1SetItem(item)) return;
      const ordered = ZB1_SET_MEMBERS.filter((m) => selected.has(m));
      if (ordered.length > 0) syncDueFromSelection(itemName, ordered);
    });

    renderChips(!isEdit && initialMembers.length > 0);
  }

  function openAddOrderModal(defaultItem = "", preselectMembers = []) {
    openModal({
      title: "新增單筆喊單",
      bodyHtml: `
        <div class="field">
          <label>通路名稱 *</label>
          <select name="itemName" required>${itemOptionsHtml(defaultItem)}</select>
        </div>
        <div class="order-set-box" id="orderSetMemberBox" hidden></div>
        <div class="field-row">
          <div class="field">
            <label>管道</label>
            <select name="channel">
              ${CHANNELS.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join("")}
            </select>
          </div>
          <div class="field">
            <label>車員名稱 *</label>
            <select id="buyerPickerSel" required>${buyerPickerOptionsHtml("", "社群")}</select>
            <input name="buyer" id="buyerTextInput" placeholder="輸入新成員名稱" hidden />
          </div>
        </div>
        <div class="field-row">
          <div class="field">
            <label>數量</label>
            <input name="qty" type="number" min="1" step="1" value="1" />
          </div>
          <div class="field">
            <label>付款狀態</label>
            <select name="payStatus">
              ${PAY_STATUSES.map((p) => `<option value="${esc(p)}" ${p === "未付" ? "selected" : ""}>${esc(p)}</option>`).join("")}
            </select>
          </div>
        </div>
        <div class="smart-hint-bar" id="channelSmartHint" hidden>
          <span id="channelSmartHintText"></span>
          <button type="button" class="btn btn-soft btn-sm" id="channelSmartSwitchBtn">切為冰冰群</button>
        </div>
        <div class="field-row">
          <div class="field">
            <label>待收 / 內退</label>
            <input name="due" type="number" step="1" placeholder="留空自動帶套價" />
          </div>
          <div class="field">
            <label>車次 / 規格</label>
            <input name="spec" placeholder="例如：一車 / 雙卡" />
          </div>
        </div>
        <div class="field-row">
          <div class="field">
            <label>境內二補（選填）</label>
            <input name="domShipping" type="number" step="1" placeholder="留空" />
          </div>
          <div class="field">
            <label>國際二補（選填）</label>
            <input name="intlShipping" type="number" step="1" placeholder="留空" />
          </div>
        </div>
        <div class="field">
          <label>備註</label>
          <input name="note" placeholder="選填" />
        </div>
      `,
      submitLabel: "新增喊單",
      onSubmit: (fd) => {
        store.addOrder(Object.fromEntries(fd.entries()));
        showToast("已新增喊單", { undoable: true });
      },
    });
    wireBuyerPicker(modalBody, { initialBuyer: "", preserveOnChannelChange: false });
    wireSmartChannelHint(modalBody, 'input[name="buyer"]', false);
    wireOrderSetMemberPicker(modalBody, { initialMembers: preselectMembers, isEdit: false });
  }

  function openEditOrderModal(ord) {
    openModal({
      title: `編輯訂單：${ord.buyer}`,
      bodyHtml: `
        <div class="field">
          <label>通路名稱 *</label>
          <select name="itemName" required>${itemOptionsHtml(ord.itemName)}</select>
        </div>
        <div class="order-set-box" id="orderSetMemberBox" hidden></div>
        <div class="field-row">
          <div class="field">
            <label>管道</label>
            <select name="channel">
              ${CHANNELS.map((c) => `<option value="${esc(c)}" ${ord.channel === c ? "selected" : ""}>${esc(c)}</option>`).join("")}
            </select>
          </div>
          <div class="field">
            <label>車員名稱 *</label>
            <select id="buyerPickerSel" required>${buyerPickerOptionsHtml(ord.buyer, ord.channel)}</select>
            <input name="buyer" id="buyerTextInput" value="${esc(ord.buyer)}" placeholder="輸入新成員名稱" hidden />
          </div>
        </div>
        <div class="field-row">
          <div class="field">
            <label>數量</label>
            <input name="qty" type="number" min="1" step="1" value="${esc(ord.qty)}" />
          </div>
          <div class="field">
            <label>付款狀態</label>
            <select name="payStatus">
              ${PAY_STATUSES.map((p) => `<option value="${esc(p)}" ${ord.payStatus === p ? "selected" : ""}>${esc(p)}</option>`).join("")}
            </select>
          </div>
        </div>
        <div class="field-row">
          <div class="field">
            <label>待收 / 內退</label>
            <input name="due" type="number" step="1" value="${ord.due ?? ""}" placeholder="留空自動帶套價" />
          </div>
          <div class="field">
            <label>出貨狀態</label>
            <select name="shipStatus">
              ${SHIP_STATUSES.map((s) => `<option value="${esc(s)}" ${ord.shipStatus === s ? "selected" : ""}>${esc(s)}</option>`).join("")}
            </select>
          </div>
        </div>
        <div class="field-row">
          <div class="field">
            <label>境內二補</label>
            <input name="domShipping" type="number" step="1" value="${ord.domShipping ?? ""}" placeholder="留空" />
          </div>
          <div class="field">
            <label>國際二補</label>
            <input name="intlShipping" type="number" step="1" value="${ord.intlShipping ?? ""}" placeholder="留空" />
          </div>
        </div>
        <div class="field-row">
          <div class="field">
            <label>車次 / 規格</label>
            <input name="spec" value="${esc(ord.spec)}" />
          </div>
          <div class="field">
            <label>備註</label>
            <input name="note" value="${esc(ord.note)}" />
          </div>
        </div>
      `,
      submitLabel: "儲存修改",
      dangerBtnHtml: `<button type="button" class="btn btn-danger-soft" id="delOrdBtn" style="margin-right:auto;">刪除</button>`,
      onSubmit: (fd) => {
        store.updateOrder(ord.id, Object.fromEntries(fd.entries()));
        showToast("已更新訂單", { undoable: true });
      },
    });
    wireBuyerPicker(modalBody, { initialBuyer: ord.buyer, preserveOnChannelChange: true });
    wireOrderSetMemberPicker(modalBody, { initialMembers: store.extractOrderMembers(ord.spec), isEdit: true });
    modalFoot.querySelector("#delOrdBtn").onclick = () => {
      store.deleteOrder(ord.id);
      modal.close();
      showToast(`已刪除 ${ord.buyer} 的訂單`, { undoable: true });
    };
  }

  function openBatchOrdersModal(defaultItem = "") {
    openModal({
      title: "批次貼上喊單名單",
      bodyHtml: `
        <div class="field">
          <label>通路名稱 *</label>
          <select name="itemName" required>${itemOptionsHtml(defaultItem)}</select>
        </div>
        <div class="field-row">
          <div class="field">
            <label>管道</label>
            <select name="channel">
              ${CHANNELS.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join("")}
            </select>
          </div>
          <div class="field">
            <label>付款狀態</label>
            <select name="payStatus">
              ${PAY_STATUSES.map((p) => `<option value="${esc(p)}" ${p === "未付" ? "selected" : ""}>${esc(p)}</option>`).join("")}
            </select>
          </div>
        </div>
        <div class="smart-hint-bar" id="channelSmartHint" hidden>
          <span id="channelSmartHintText"></span>
          <button type="button" class="btn btn-soft btn-sm" id="channelSmartSwitchBtn">切為冰冰群</button>
        </div>
        <div class="field">
          <label>車次 / 規格（選填）</label>
          <input name="spec" placeholder="例如：一車 / 雙卡" />
        </div>
        <div class="member-chips-box" id="batchMemberChips" hidden>
          <div class="member-chips-head">
            <span>點選快速加入成員</span>
            <button type="button" class="btn btn-secondary btn-sm" id="batchShowAllChipsBtn" style="min-height:24px;padding:2px 8px;font-size:11px;">顯示全部成員</button>
          </div>
          <div class="member-chips-list" id="batchChipsList"></div>
        </div>
        <div class="field">
          <label>車員名單 *</label>
          <textarea name="rawText" required placeholder="藍嵐&#10;陳芊妤&#10;郭乃竹*2"></textarea>
        </div>
      `,
      submitLabel: "一次建立全部",
      onSubmit: (fd) => {
        const created = store.addOrdersBatch(Object.fromEntries(fd.entries()));
        showToast(`已一次建立 ${created.length} 筆喊單`, { undoable: true });
      },
    });
    wireBatchMemberChips(modalBody);
    wireSmartChannelHint(modalBody, 'textarea[name="rawText"]', true);
  }

  // ---- Notification Text Builders ----
  function channelBadgeHtml(o) {
    if (o.channel === "社群" || o.channel === "冰冰群") {
      return `<button type="button" class="badge badge-tap ch-badge-${esc(o.channel)}" data-toggle-ch="${esc(o.id)}" title="點一下切換 社群 / 冰冰群">${esc(o.channel)}</button>`;
    }
    return `<span class="badge ch-badge-${esc(o.channel)}">${esc(o.channel)}</span>`;
  }

  function payBadgeHtml(o) {
    return `<button type="button" class="badge badge-tap pay-badge-${esc(o.payStatus)}" data-toggle-pay="${esc(o.id)}" title="點一下切換 未付 / 已付">${esc(o.payStatus)}</button>`;
  }

  function wireOrderBadgeToggles(container) {
    container.querySelectorAll("[data-toggle-ch]").forEach((btn) => {
      btn.onclick = () => {
        const o = store.state.orders.find((x) => x.id === btn.dataset.toggleCh);
        if (!o) return;
        const next = o.channel === "冰冰群" ? "社群" : "冰冰群";
        store.updateOrder(o.id, { channel: next });
        showToast(`${o.buyer} 管道已改為「${next}」`, { undoable: true });
      };
    });
    container.querySelectorAll("[data-toggle-pay]").forEach((btn) => {
      btn.onclick = () => {
        const o = store.state.orders.find((x) => x.id === btn.dataset.togglePay);
        if (!o) return;
        if (o.payStatus === "未付" || o.payStatus === "貨付") {
          store.updateOrder(o.id, { payStatus: "已付", due: null });
          showToast(`${o.buyer} 已標記為「已付」`, { undoable: true });
        } else {
          store.updateOrder(o.id, { payStatus: "未付" });
          showToast(`${o.buyer} 已改為「未付」`, { undoable: true });
        }
      };
    });
  }

  function buildSocialNotifyText(entry) {
    const lines = [
      `${entry.buyer} 您好～您喊的拼車商品已到貨囉 📦`,
      `本次可出貨（共 ${entry.qty} 件）：`,
      ...entry.items.map((it) => `・${it}`),
      "",
      `包手費：$${entry.pkgFee}（同一包只收一次）`,
    ];
    if (entry.netDue > 0) lines.push(`貨付/待收：$${entry.netDue}`);
    if (entry.netDue < 0) lines.push(`內退折抵：-$${Math.abs(entry.netDue)}`);
    if (entry.erbu > 0) lines.push(`二補：$${entry.erbu}`);
    lines.push(`本次總應收：$${entry.grandTotal}`);
    if (entry.waitingUnarrivedQty > 0) {
      lines.push(`\n（您另外還有 ${entry.waitingUnarrivedQty} 件未到貨，想先出這批或等齊再一起寄都可以跟我說～）`);
    }
    return lines.join("\n");
  }

  function buildBingbingNotifyText(entry) {
    const lines = [`${entry.buyer} 冰冰群對帳通知 🐹`];
    if (entry.arrivedItems.length > 0) {
      lines.push(`已到貨待領（共 ${entry.arrivedQty} 件）：${entry.arrivedItems.join("、")}`);
    }
    if (entry.erbuTotal > 0) {
      lines.push(`待付二補：$${entry.erbuTotal}（境內 $${entry.domTotal} ＋ 國際 $${entry.intlTotal}）`);
    }
    if (entry.unpaidTotal > 0) {
      lines.push(`未付貨款：$${entry.unpaidTotal}`);
    }
    if (entry.unarrivedQty > 0) {
      lines.push(`尚有 ${entry.unarrivedQty} 件未到貨`);
    }
    return lines.join("\n");
  }

  // ---- Slide-over Item Detail Drawer ----
  const drawer = document.getElementById("itemDrawer");
  const drawerBackdrop = document.getElementById("drawerBackdrop");
  const drawerTitle = document.getElementById("drawerTitle");
  const drawerSub = document.getElementById("drawerSub");
  const drawerBody = document.getElementById("drawerBody");

  function openDrawer(itemName) {
    ui.activeDrawerItem = itemName;
    renderDrawer();
    drawer.classList.add("open");
    drawerBackdrop.classList.add("open");
    drawer.setAttribute("aria-hidden", "false");
  }

  function closeDrawer() {
    ui.activeDrawerItem = null;
    drawer.classList.remove("open");
    drawerBackdrop.classList.remove("open");
    drawer.setAttribute("aria-hidden", "true");
  }

  drawerBackdrop.addEventListener("click", closeDrawer);
  document.getElementById("drawerCloseBtn").addEventListener("click", closeDrawer);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && ui.activeDrawerItem && !modal.open) closeDrawer();
  });

  function renderDrawer() {
    if (!ui.activeDrawerItem) return;
    const st = store.computeItemStats(ui.activeDrawerItem);
    const statsMap = store.getAllItemStatsMap();
    drawerTitle.textContent = st.item.name;
    const editBtn = document.getElementById("drEditItemBtn");
    if (editBtn) {
      editBtn.innerHTML = `${svgIcon("edit")}<span>編輯</span>`;
      editBtn.onclick = () => openEditItemModal(st.item);
    }
    const subParts = [];
    if (st.item.category) subParts.push(`<span class="drawer-cat-chip">${esc(st.item.category)}</span>`);
    if (st.socQty > 0) subParts.push(`<span class="drawer-sub-item">社群 ${statusBadge(st.socStatus)}</span>`);
    if (st.grpQty > 0) subParts.push(`<span class="drawer-sub-item">群組 ${statusBadge(st.grpStatus)}</span>`);
    if (st.socQty === 0 && st.grpQty === 0 && st.selfQty > 0) subParts.push(`<span class="drawer-sub-item">自留 ${statusBadge(st.selfStatus)}</span>`);
    if (st.item.erbu === "需二補") subParts.push(`<span class="erbu-flag">需二補</span>`);
    drawerSub.innerHTML = subParts.join("");

    const remClass = st.remaining === null ? "rem-zero" : st.remaining < 0 ? "rem-neg" : st.remaining === 0 ? "rem-zero" : "rem-pos";
    const setBoard = store.computeSetBoard(st.item.name);
    const setBoardHtml = setBoard
      ? `
        <section>
          <div class="drawer-section-head">
            <h3 class="drawer-section-title">成員分配</h3>
            <span class="field-hint tabular">已售 ${setBoard.totalSold} · 自留 ${setBoard.totalSelf} · 待出 ${setBoard.totalRemaining}</span>
          </div>
          <div class="set-board">
            ${setBoard.rows.map((row) => {
              const infoParts = [];
              if (row.boughtQty === 0 && row.soldQty === 0 && row.selfQty === 0) {
                infoParts.push(`<span class="set-state-muted">未買</span>`);
              } else {
                if (row.buyers.length > 0) {
                  infoParts.push(row.buyers.map((b) => `<span class="set-buyer-name ${b.shipped ? "strike" : ""}">${esc(b.buyer)}${b.qty > 1 ? `×${b.qty}` : ""}</span>`).join("、"));
                }
                if (row.selfQty > 0) {
                  infoParts.push(`<span class="set-state-self">自留${row.selfQty > 1 ? `×${row.selfQty}` : ""}</span>`);
                }
                if (row.remainingQty > 0) {
                  infoParts.push(`<span class="set-state-avail">${row.boughtQty > 1 ? `待出 ${row.remainingQty}` : "待出"}</span>`);
                }
                if (row.overSold) {
                  infoParts.push(`<span class="set-state-warn">超售</span>`);
                }
              }
              return `
                <div class="set-board-row ${row.boughtQty === 0 ? "is-unbought" : ""}">
                  <div class="set-member-head">
                    <span class="set-member-name">${row.member}</span>
                    ${row.boughtQty > 1 ? `<span class="field-hint">×${row.boughtQty}</span>` : ""}
                    <span class="set-member-price tabular">${row.price !== null ? `$${row.price}` : ""}</span>
                  </div>
                  <div class="set-member-info">${infoParts.join(" ")}</div>
                  ${row.boughtQty > 0 ? `
                    <div class="set-member-actions">
                      <button type="button" class="btn ${row.selfQty > 0 ? "btn-soft" : "btn-secondary"} btn-sm set-act-btn" data-set-self="${row.member}">${row.selfQty > 0 ? "取消自留" : "自留"}</button>
                      ${row.remainingQty > 0 ? `<button type="button" class="btn btn-soft btn-sm set-act-btn" data-set-order="${row.member}">+ 喊單</button>` : ""}
                    </div>
                  ` : ""}
                </div>
              `;
            }).join("")}
          </div>
          ${setBoard.unassignedCount > 0 ? `<div class="field-hint" style="margin-top:6px;">另有 ${setBoard.unassignedCount} 筆訂單尚未指定成員</div>` : ""}
        </section>
      `
      : "";

    drawerBody.innerHTML = `
      <div class="detail-stats">
        <div class="detail-stat"><div class="detail-stat-label">進 / 到</div><div class="detail-stat-val">${st.totalSupply} / ${st.arrived}</div></div>
        <div class="detail-stat"><div class="detail-stat-label">社群</div><div class="detail-stat-val">${st.socQty}</div></div>
        <div class="detail-stat"><div class="detail-stat-label">群組</div><div class="detail-stat-val">${st.grpQty}</div></div>
        <div class="detail-stat"><div class="detail-stat-label">自留</div><div class="detail-stat-val ${remClass}">${st.remaining ?? "-"}</div></div>
      </div>

      ${(() => {
        const hs = formatHandSummary(st);
        return hs
          ? `<div class="field-hint tabular" style="margin-top:-10px;padding:0 2px;font-weight:600;color:var(--ink-secondary);">${esc(hs)}</div>`
          : "";
      })()}

      ${st.item.groupPrice !== null || st.item.socialPrice !== null || st.sales !== null || st.cost !== null ? `
        <div class="m-card-metrics" style="justify-content:space-between;flex-wrap:wrap;gap:6px 12px;">
          ${st.item.groupPrice !== null ? `<span>群組套價 <b>${fmtMoney(st.item.groupPrice)}</b></span>` : ""}
          ${st.item.socialPrice !== null ? `<span>社群套價 <b>${fmtMoney(st.item.socialPrice)}</b></span>` : ""}
          <span>銷售額 <b>${fmtMoney(st.sales)}</b></span>
          <span>成本 <b>${fmtMoney(st.cost)}</b></span>
          <span>獲利 <b>${fmtMoney(st.profit)}</b></span>
        </div>
      ` : ""}

      ${setBoardHtml}

      <section>
        <div class="drawer-section-head">
          <h3 class="drawer-section-title">貨源批次 <span class="pill-count">${st.supplies.length}</span></h3>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            ${st.pendingSupplies.length > 0 ? `<button class="btn btn-success btn-sm" id="drAllArrivedBtn">全部已到貨</button>` : ""}
            <button class="btn btn-soft btn-sm" id="drAddSupBtn">${svgIcon("plus")}<span>新增進貨</span></button>
          </div>
        </div>
        ${st.supplies.length === 0 ? `<div class="field-hint">尚未新增任何貨源批次</div>` : `<div class="drawer-card-list">${st.supplies.map((s) => `
          <div class="drawer-item-row">
            <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px;">
              <div style="min-width:0;">
                <strong>${esc(s.supplier)}</strong> · <span class="tabular"><b>${s.qty}</b> 張</span>
                ${s.rmbPrice ? `<span class="field-hint">· ${s.rmbPrice} RMB</span>` : ""}
                ${s.note ? `<div class="field-hint" style="margin-top:2px;">${esc(s.note)}</div>` : ""}
              </div>
              <div style="display:flex;gap:6px;flex-shrink:0;align-items:center;">
                ${s.qty > 1 ? `<button class="btn btn-secondary btn-sm" data-split-sup="${esc(s.id)}">拆批</button>` : ""}
                <button class="drawer-icon-btn danger" data-del-sup="${esc(s.id)}" aria-label="刪除此批" title="刪除此批">${svgIcon("trash")}</button>
              </div>
            </div>
            ${supplyStageControlHtml(s)}
          </div>
        `).join("")}</div>`}
      </section>

      <section>
        <div class="drawer-section-head">
          <h3 class="drawer-section-title">車員名單 <span class="pill-count">${st.orders.length}</span></h3>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <button class="btn btn-secondary btn-sm" id="drBatchOrdBtn">貼上名單</button>
            <button class="btn btn-soft btn-sm" id="drAddOrdBtn">${svgIcon("plus")}<span>喊單</span></button>
          </div>
        </div>
        ${st.orders.length === 0 ? `<div class="field-hint">尚無車員認領</div>` : `<div class="drawer-card-list">${st.orders.map((o) => {
          const eff = store.effectiveOrderProgress(o, statsMap);
          const dueInfo = store.getEffectiveDue(o, statsMap);
          const dueHtml =
            dueInfo.source === "manual"
              ? `<span>待收/內退 <b style="color:${dueInfo.amount < 0 ? "var(--refund-fg)" : "var(--warn-fg)"};">${dueInfo.amount}</b></span>`
              : dueInfo.source === "auto"
              ? `<span>待收 <b style="color:var(--warn-fg);">$${dueInfo.amount}</b></span>`
              : dueInfo.source === "missing"
              ? `<span style="color:var(--danger-fg);font-weight:700;">未填${o.channel === "冰冰群" ? "群組" : "社群"}套價</span>`
              : "";
          return `
            <div class="drawer-item-row" style="padding:10px 12px;gap:6px;">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
                <div style="min-width:0;display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                  ${channelBadgeHtml(o)}
                  <strong class="${o.shipStatus === "已出貨" ? "strike" : ""}">${esc(o.buyer)}</strong>
                  ${o.qty > 1 ? `<span class="field-hint">×${o.qty}</span>` : ""}
                  ${o.spec ? `<span class="field-hint">(${esc(o.spec)})</span>` : ""}
                </div>
                <div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">
                  ${statusBadge(eff)}
                  <button class="drawer-icon-btn" data-edit-ord="${esc(o.id)}" aria-label="編輯訂單" title="編輯">${svgIcon("edit")}</button>
                </div>
              </div>
              <div class="drawer-order-foot">
                <div style="display:flex;gap:8px;flex-wrap:wrap;font-size:12px;color:var(--ink-secondary);align-items:center;min-width:0;">
                  ${payBadgeHtml(o)}
                  ${dueHtml}
                  ${o.domShipping ? `<span style="color:var(--danger-fg);">境內二補 ${o.domShipping}</span>` : ""}
                  ${o.intlShipping ? `<span style="color:var(--danger-fg);">國際二補 ${o.intlShipping}</span>` : ""}
                  ${o.shipStatus === "單筆已到" ? `<span class="badge badge-部分到貨">單筆已到</span>` : ""}
                  ${o.note ? `<span class="field-hint">${esc(o.note)}</span>` : ""}
                </div>
                <button class="btn ${o.shipStatus === "已出貨" ? "btn-secondary" : "btn-soft"} btn-sm" data-toggle-ship="${esc(o.id)}" style="flex-shrink:0;">${o.shipStatus === "已出貨" ? "復原未出" : "標記已出貨"}</button>
              </div>
            </div>
          `;
        }).join("")}</div>`}
      </section>
    `;

    drawerBody.querySelector("#drAddSupBtn").onclick = () => openAddSupplyModal(st.item.name);
    const drAllBtn = drawerBody.querySelector("#drAllArrivedBtn");
    if (drAllBtn) {
      drAllBtn.onclick = () => {
        const cnt = store.markItemAllArrived(st.item.name);
        if (cnt > 0) showToast(`已將 ${cnt} 批標記為「已到貨」`, { undoable: true });
      };
    }
    drawerBody.querySelector("#drAddOrdBtn").onclick = () => openAddOrderModal(st.item.name);
    drawerBody.querySelector("#drBatchOrdBtn").onclick = () => openBatchOrdersModal(st.item.name);

    drawerBody.querySelectorAll("[data-set-self]").forEach((btn) => {
      btn.onclick = () => {
        const m = btn.dataset.setSelf;
        const res = store.toggleSetMemberSelf(st.item.name, m);
        showToast(res.action === "added" ? `已標記 ${m} 為自留` : `已取消 ${m} 自留`, { undoable: true });
      };
    });
    drawerBody.querySelectorAll("[data-set-order]").forEach((btn) => {
      btn.onclick = () => {
        const m = btn.dataset.setOrder;
        openAddOrderModal(st.item.name, [m]);
      };
    });

    drawerBody.querySelectorAll("[data-adv-sup]").forEach((btn) => {
      btn.onclick = () => {
        const nextSt = btn.dataset.advSt;
        store.updateSupply(btn.dataset.advSup, { status: nextSt });
        showToast(`貨源進度已推進為「${nextSt}」`, { undoable: true });
      };
    });

    drawerBody.querySelectorAll("[data-sup-sel]").forEach((sel) => {
      sel.onchange = () => {
        store.updateSupply(sel.dataset.supSel, { status: sel.value });
        showToast(`貨源進度已更新為「${sel.value}」`, { undoable: true });
      };
    });
    drawerBody.querySelectorAll("[data-split-sup]").forEach((btn) => {
      btn.onclick = () => {
        const sup = store.state.supplies.find((x) => x.id === btn.dataset.splitSup);
        if (sup) openSplitSupplyModal(sup);
      };
    });
    drawerBody.querySelectorAll("[data-del-sup]").forEach((btn) => {
      btn.onclick = () => {
        store.deleteSupply(btn.dataset.delSup);
        showToast("已刪除該筆進貨", { undoable: true });
      };
    });
    drawerBody.querySelectorAll("[data-toggle-ship]").forEach((btn) => {
      btn.onclick = () => {
        const ord = store.state.orders.find((x) => x.id === btn.dataset.toggleShip);
        if (!ord) return;
        const next = ord.shipStatus === "已出貨" ? "未出貨" : "已出貨";
        store.updateOrder(ord.id, { shipStatus: next });
        showToast(`${ord.buyer} 標記為「${next}」`, { undoable: true });
      };
    });
    drawerBody.querySelectorAll("[data-edit-ord]").forEach((btn) => {
      btn.onclick = () => {
        const ord = store.state.orders.find((x) => x.id === btn.dataset.editOrd);
        if (ord) openEditOrderModal(ord);
      };
    });
    wireOrderBadgeToggles(drawerBody);
  }

  // ---- View Renderers ----
  function renderOverview(root) {
    const statsMap = store.getAllItemStatsMap();
    const allStats = store.getSortedItemStats();
    const socialShip = store.getSocialShippingSummary(statsMap);
    const bbSummary = store.getBingbingSummary(statsMap);
    const unpaid = store.getUnpaidOrders(statsMap);
    const atSellerList = store.state.supplies.filter((s) => s.status === "賣家已收");

    const socPeople = socialShip.length;
    const socCards = socialShip.reduce((a, b) => a + b.qty, 0);
    const socAmt = socialShip.reduce((a, b) => a + b.grandTotal, 0);
    const unpaidAmt = unpaid.reduce((a, b) => a + (b.effectiveDue || 0), 0);
    const missingUnpaid = unpaid.filter((o) => o.missingAmount).length;
    const bbErbu = bbSummary.reduce((a, b) => a + b.erbuTotal, 0);
    const bbArr = bbSummary.reduce((a, b) => a + b.arrivedQty, 0);

    const existingCats = Array.from(
      new Set(allStats.map((st) => String(st.item.category || "").trim() || "未分類"))
    ).sort((a, b) => a.localeCompare(b, "zh-Hant"));
    if (ui.overviewCategory !== "all" && !existingCats.includes(ui.overviewCategory)) {
      ui.overviewCategory = "all";
    }

    const selfCount = allStats.filter((st) => st.selfQty > 0).length;
    const q = ui.overviewSearch.trim().toLowerCase();
    const filtered = allStats.filter((st) => {
      if (ui.overviewCategory !== "all" && (String(st.item.category || "").trim() || "未分類") !== ui.overviewCategory) {
        return false;
      }
      if (q) {
        const buyerHit = st.orders.some((o) => String(o.buyer || "").toLowerCase().includes(q));
        const hit =
          st.item.name.toLowerCase().includes(q) ||
          st.item.source.toLowerCase().includes(q) ||
          st.item.category.toLowerCase().includes(q) ||
          st.supplySummary.toLowerCase().includes(q) ||
          buyerHit;
        if (!hit) return false;
      }
      const isDone =
        (st.socStatus === "已發貨完畢" || st.socStatus === "-") &&
        (st.grpStatus === "已發貨完畢" || st.grpStatus === "-") &&
        (st.socStatus === "已發貨完畢" || st.grpStatus === "已發貨完畢");
      const isArrived =
        !isDone &&
        (st.socStatus === "已到貨" ||
          st.grpStatus === "已到貨" ||
          st.socStatus === "部分到貨" ||
          st.grpStatus === "部分到貨");
      const isInProgress = !isDone && !isArrived && (st.atSeller > 0 || st.inTransit > 0);
      const isPending =
        !isDone &&
        !isArrived &&
        !isInProgress &&
        (st.socStatus === "已下單" ||
          st.grpStatus === "已下單" ||
          st.socStatus === "已喊單" ||
          st.grpStatus === "已喊單" ||
          st.ordered > 0 ||
          st.requested > 0);
      if (ui.overviewFilter === "self") return st.selfQty > 0;
      if (ui.overviewFilter === "arrived") return isArrived;
      if (ui.overviewFilter === "action") return isInProgress;
      if (ui.overviewFilter === "pending") return isPending;
      if (ui.overviewFilter === "done") return isDone;
      return true;
    });
    const isSelfView = ui.overviewFilter === "self";
    if (isSelfView) {
      filtered.sort((a, b) => {
        if (a.selfRank !== b.selfRank) return a.selfRank - b.selfRank;
        return a.item.name.localeCompare(b.item.name, "zh-Hant");
      });
    }
    const selfTotalQty = isSelfView ? filtered.reduce((acc, st) => acc + st.selfQty, 0) : 0;
    const selfTotalArr = isSelfView ? filtered.reduce((acc, st) => acc + st.selfArrivedQty, 0) : 0;

    root.innerHTML = `
      <div class="section-banner overview-top-banner">
        <div class="section-banner-left">
          <span class="section-banner-title">拼車總覽</span>
          <span class="section-banner-meta">· ${allStats.length} 個通路</span>
        </div>
        <div class="section-banner-actions">
          <button class="btn btn-secondary btn-sm" id="ovAddItemBtn">${svgIcon("plus")}<span>新通路</span></button>
          <button class="btn btn-primary btn-sm" id="ovAddOrdBtn">${svgIcon("plus")}<span>新增喊單</span></button>
        </div>
      </div>

      <section class="kpi-grid">
        <button class="kpi-card green" data-go-ship="social">
          <div class="kpi-label"><span>待出貨（社群）</span></div>
          <div class="kpi-value">${socPeople} 人</div>
          <div class="kpi-meta tabular">${socCards} 張 · 預計應收 ${fmtMoney(socAmt, "$0")}</div>
        </button>
        <button class="kpi-card red" data-go-ship="unpaid">
          <div class="kpi-label"><span>未付追款</span></div>
          <div class="kpi-value">${unpaid.length} 筆</div>
          <div class="kpi-meta tabular">待收總計 ${fmtMoney(unpaidAmt, "$0")}</div>
        </button>
        <button class="kpi-card amber" data-go-ship="bingbing">
          <div class="kpi-label"><span>冰冰群二補</span></div>
          <div class="kpi-value">${fmtMoney(bbErbu, "$0")}</div>
          <div class="kpi-meta tabular">已到貨待領 ${bbArr} 件</div>
        </button>
        <button class="kpi-card blue" id="kpiSellerCard">
          <div class="kpi-label"><span>待申請出貨</span></div>
          <div class="kpi-value">${atSellerList.length} 批</div>
          <div class="kpi-meta">點進篩選並申請出貨</div>
        </button>
      </section>

      <section class="unified-list-panel">
        <div class="control-deck-top">
          <div class="deck-tabs deck-tabs-grid">
            ${[
              ["all", "全部"],
              ["self", "自留"],
              ["arrived", "已到貨"],
              ["action", "處理中"],
              ["pending", "已下單"],
              ["done", "已結案"],
            ].map(([k, lbl]) => `
              <button class="filter-pill ${ui.overviewFilter === k ? "active" : ""}" data-ov-filter="${k}">${lbl}${k === "self" ? ` <span class="pill-count">${selfCount}</span>` : ""}</button>
            `).join("")}
          </div>
          <div class="view-toggle" role="group" aria-label="檢視模式">
            <button class="view-toggle-btn ${ui.overviewView === "table" ? "active" : ""}" data-ov-view="table">${svgIcon("list")}<span>表格</span></button>
            <button class="view-toggle-btn ${ui.overviewView === "cards" ? "active" : ""}" data-ov-view="cards">${svgIcon("grid")}<span>卡片</span></button>
          </div>
        </div>
        <div class="control-deck-bottom">
          <div class="search-box">
            <span class="search-icon">${svgIcon("search")}</span>
            <input type="search" id="ovSearchInput" placeholder="搜尋通路、買家、貨源、專輯..." value="${esc(ui.overviewSearch)}" />
          </div>
          <div class="deck-actions">
            <select class="filter-select" id="ovCategorySel" aria-label="篩選專輯或分類">
              <option value="all">所有專輯／分類</option>
              ${existingCats.map((c) => `<option value="${esc(c)}" ${ui.overviewCategory === c ? "selected" : ""}>${esc(c)}</option>`).join("")}
            </select>
            <span class="field-hint" style="font-weight:600;">${isSelfView ? `${filtered.length} 項 · ${selfTotalQty} 張（已到 ${selfTotalArr}）` : `${filtered.length} / ${allStats.length} 項`}</span>
          </div>
        </div>

      ${ui.overviewView === "cards" ? `
        <div class="items-grid-wrap">
          ${filtered.length === 0 ? `<div class="panel empty-state">找不到符合條件的通路</div>` : `
            <div class="items-grid">
              ${filtered.map((st) => {
                if (isSelfView) {
                  const isArr = st.selfStatus === "已到貨";
                  const isPart = st.selfStatus === "部分到貨";
                  const capCls = isArr ? "arrived" : isPart ? "partial" : "";
                  return `
                    <button class="item-tile" data-open-item="${esc(st.item.name)}" type="button">
                      <div class="item-tile-cap ${capCls}">
                        <span class="item-tile-cat">${esc(st.item.category || "未分類")}</span>
                        ${st.item.erbu === "需二補" ? `<span class="erbu-flag">需二補</span>` : statusBadge(st.selfStatus)}
                      </div>
                      <div class="item-tile-body">
                        <div class="item-tile-title">${esc(st.item.name)}</div>
                        ${q ? (() => {
                          const buyers = [...new Set(st.orders.filter((o) => String(o.buyer || "").toLowerCase().includes(q)).map((o) => o.buyer))];
                          return buyers.length ? `<div class="buyer-match-hint">符合買家：${esc(buyers.join("、"))}</div>` : "";
                        })() : ""}
                        <div class="item-tile-statuses">
                          <span>自留 ${statusBadge(st.selfStatus)}</span>
                        </div>
                        <div class="item-tile-metrics">
                          <span>自留 <b>${st.selfQty} 張</b></span>
                          <span>已到 <b>${st.selfArrivedQty} 張</b></span>
                        </div>
                        <div class="item-tile-foot">
                          ${st.supplySummary === "全到" ? `<span style="color:var(--mint-fg);font-weight:700;">全部到貨</span>` : esc(st.supplySummary || "點擊檢視或新增貨源")}
                        </div>
                      </div>
                    </button>
                  `;
                }
                const isDone = st.socStatus === "已發貨完畢" && (st.grpStatus === "已發貨完畢" || st.grpStatus === "-");
                const isArrived = st.socStatus === "已到貨" || st.grpStatus === "已到貨";
                const isPartial = st.socStatus === "部分到貨" || st.grpStatus === "部分到貨";
                const capCls = isDone ? "done" : isArrived ? "arrived" : isPartial ? "partial" : "";
                const remCls = st.remaining === null ? "rem-zero" : st.remaining < 0 ? "rem-neg" : st.remaining === 0 ? "rem-zero" : "rem-pos";
                return `
                  <button class="item-tile ${isDone ? "faded" : ""}" data-open-item="${esc(st.item.name)}" type="button">
                    <div class="item-tile-cap ${capCls}">
                      <span class="item-tile-cat">${esc(st.item.category || "未分類")}</span>
                      ${st.item.erbu === "需二補" ? `<span class="erbu-flag">需二補</span>` : statusBadge(st.socStatus !== "-" ? st.socStatus : st.grpStatus)}
                    </div>
                    <div class="item-tile-body">
                      <div class="item-tile-title">${esc(st.item.name)}</div>
                      ${q ? (() => {
                        const buyers = [...new Set(st.orders.filter((o) => String(o.buyer || "").toLowerCase().includes(q)).map((o) => o.buyer))];
                        return buyers.length ? `<div class="buyer-match-hint">符合買家：${esc(buyers.join("、"))}</div>` : "";
                      })() : ""}
                      <div class="item-tile-statuses">
                        <span>社群 ${statusBadge(st.socStatus)}</span>
                        <span>群組 ${statusBadge(st.grpStatus)}</span>
                      </div>
                      <div class="item-tile-metrics">
                        <span>進/到 <b>${st.totalSupply || 0}/${st.arrived || 0}</b></span>
                        <span>群 <b>${st.grpQty}</b></span>
                        <span>社 <b>${st.socQty}</b></span>
                        <span>餘 <b class="${remCls}">${st.remaining ?? "-"}</b></span>
                      </div>
                      ${(() => {
                        const hs = formatHandSummary(st);
                        return hs ? `<div class="field-hint tabular" style="font-weight:600;color:var(--ink-secondary);">${esc(hs)}</div>` : "";
                      })()}
                      <div class="item-tile-foot">
                        ${st.supplySummary === "全到" ? `<span style="color:var(--mint-fg);font-weight:700;">全部到貨</span>` : esc(st.supplySummary || "點擊檢視或新增貨源")}
                      </div>
                    </div>
                  </button>
                `;
              }).join("")}
            </div>
          `}
        </div>
      ` : isSelfView ? `
        <!-- Desktop Self-Keep Table -->
        <div class="panel desktop-table-panel">
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>通路名稱</th>
                  <th>專輯／分類</th>
                  <th class="center">自留進度</th>
                  <th class="center">自留張數</th>
                  <th>貨源追蹤</th>
                </tr>
              </thead>
              <tbody>
                ${filtered.length === 0 ? `<tr><td colspan="5" class="empty-state">找不到符合條件的自留品項</td></tr>` : filtered.map((st) => `
                  <tr class="clickable" data-open-item="${esc(st.item.name)}">
                    <td>
                      <div class="item-cell-name">
                        <span>${esc(st.item.name)}</span>
                        ${st.item.erbu === "需二補" ? `<span class="erbu-flag">需二補</span>` : ""}
                      </div>
                      ${q ? (() => {
                        const buyers = [...new Set(st.orders.filter((o) => String(o.buyer || "").toLowerCase().includes(q)).map((o) => o.buyer))];
                        return buyers.length ? `<div class="buyer-match-hint">符合買家：${esc(buyers.join("、"))}</div>` : "";
                      })() : ""}
                    </td>
                    <td style="font-size:12px;color:var(--ink-secondary);">${esc(st.item.category || "未分類")}</td>
                    <td class="center">${statusBadge(st.selfStatus)}</td>
                    <td class="center"><b>${st.selfArrivedQty}</b> / ${st.selfQty}</td>
                    <td style="font-size:12px;color:var(--ink-secondary);max-width:280px;">
                      ${st.supplySummary === "全到" ? `<span style="color:var(--mint-fg);font-weight:700;">全到</span>` : esc(st.supplySummary)}
                    </td>
                  </tr>
                `).join("")}
              </tbody>
            </table>
          </div>
        </div>
      ` : `
        <!-- Desktop Table -->
        <div class="panel desktop-table-panel">
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>通路名稱</th>
                  <th class="center">社群進度</th>
                  <th class="center">群組進度</th>
                  <th class="num">總進/已到</th>
                  <th class="num">群/社</th>
                  <th class="center">餘數</th>
                  <th>手上 / 已寄</th>
                  <th>貨源進度追蹤</th>
                </tr>
              </thead>
              <tbody>
                ${filtered.length === 0 ? `<tr><td colspan="8" class="empty-state">找不到符合條件的通路</td></tr>` : filtered.map((st) => {
                  const isDone = st.socStatus === "已發貨完畢" && (st.grpStatus === "已發貨完畢" || st.grpStatus === "-");
                  const remCls = st.remaining === null ? "rem-zero" : st.remaining < 0 ? "rem-neg" : st.remaining === 0 ? "rem-zero" : "rem-pos";
                  const hs = formatHandSummary(st);
                  return `
                    <tr class="clickable ${isDone ? "faded" : ""}" data-open-item="${esc(st.item.name)}">
                      <td>
                        <div class="item-cell-name">
                          <span>${esc(st.item.name)}</span>
                          ${st.item.erbu === "需二補" ? `<span class="erbu-flag">需二補</span>` : ""}
                        </div>
                        ${q ? (() => {
                          const buyers = [...new Set(st.orders.filter((o) => String(o.buyer || "").toLowerCase().includes(q)).map((o) => o.buyer))];
                          return buyers.length ? `<div class="buyer-match-hint">符合買家：${esc(buyers.join("、"))}</div>` : "";
                        })() : ""}
                      </td>
                      <td class="center">${statusBadge(st.socStatus)}</td>
                      <td class="center">${statusBadge(st.grpStatus)}</td>
                      <td class="num">${st.totalSupply || "-"} / <b>${st.arrived || "-"}</b></td>
                      <td class="num">${st.grpQty || "-"} / ${st.socQty || "-"}</td>
                      <td class="center ${remCls}">${st.remaining === null ? "-" : st.remaining}</td>
                      <td class="tabular" style="font-size:12px;color:var(--ink-secondary);white-space:nowrap;">${hs ? esc(hs) : `<span class="badge-dash">-</span>`}</td>
                      <td style="font-size:12px;color:var(--ink-secondary);max-width:260px;">
                        ${st.supplySummary === "全到" ? `<span style="color:var(--mint-fg);font-weight:700;">全到</span>` : esc(st.supplySummary)}
                      </td>
                    </tr>
                  `;
                }).join("")}
              </tbody>
            </table>
          </div>
        </div>
      `}

      <!-- Mobile Cards -->
      <div class="mobile-cards">
        ${filtered.length === 0 ? `<div class="panel empty-state">找不到符合條件的通路</div>` : filtered.map((st) => {
          if (isSelfView) {
            return `
              <div class="m-card" data-open-item="${esc(st.item.name)}" style="cursor:pointer;">
                <div class="m-card-top">
                  <div class="m-card-title">${esc(st.item.name)} ${st.item.erbu === "需二補" ? `<span class="erbu-flag">需二補</span>` : ""}</div>
                  <span class="field-hint">›</span>
                </div>
                ${q ? (() => {
                  const buyers = [...new Set(st.orders.filter((o) => String(o.buyer || "").toLowerCase().includes(q)).map((o) => o.buyer))];
                  return buyers.length ? `<div class="buyer-match-hint">符合買家：${esc(buyers.join("、"))}</div>` : "";
                })() : ""}
                <div class="m-card-row" style="justify-content:flex-start;gap:8px;">
                  <span>自留 ${statusBadge(st.selfStatus)}</span>
                </div>
                <div class="m-card-metrics">
                  <span>自留 <b>${st.selfQty} 張</b> · 已到 <b>${st.selfArrivedQty} 張</b></span>
                </div>
                ${st.supplySummary ? `<div style="font-size:12px;color:var(--ink-secondary);">${st.supplySummary === "全到" ? `<span style="color:var(--mint-fg);font-weight:700;">全到</span>` : esc(st.supplySummary)}</div>` : ""}
              </div>
            `;
          }
          const isDone = st.socStatus === "已發貨完畢" && (st.grpStatus === "已發貨完畢" || st.grpStatus === "-");
          const remCls = st.remaining === null ? "rem-zero" : st.remaining < 0 ? "rem-neg" : st.remaining === 0 ? "rem-zero" : "rem-pos";
          return `
            <div class="m-card ${isDone ? "faded" : ""}" data-open-item="${esc(st.item.name)}" style="cursor:pointer;">
              <div class="m-card-top">
                <div class="m-card-title">${esc(st.item.name)} ${st.item.erbu === "需二補" ? `<span class="erbu-flag">需二補</span>` : ""}</div>
                <span class="field-hint">›</span>
              </div>
              ${q ? (() => {
                const buyers = [...new Set(st.orders.filter((o) => String(o.buyer || "").toLowerCase().includes(q)).map((o) => o.buyer))];
                return buyers.length ? `<div class="buyer-match-hint">符合買家：${esc(buyers.join("、"))}</div>` : "";
              })() : ""}
              <div class="m-card-row" style="justify-content:flex-start;gap:8px;">
                <span>社群 ${statusBadge(st.socStatus)}</span>
                <span>群組 ${statusBadge(st.grpStatus)}</span>
              </div>
              <div class="m-card-metrics">
                <span>進/到 <b>${st.totalSupply || 0}/${st.arrived || 0}</b></span>
                <span>群 <b>${st.grpQty}</b></span>
                <span>社 <b>${st.socQty}</b></span>
                <span>餘 <b class="${remCls}">${st.remaining ?? "-"}</b></span>
              </div>
              ${(() => {
                const hs = formatHandSummary(st);
                return hs ? `<div class="field-hint tabular" style="font-weight:600;color:var(--ink-secondary);">${esc(hs)}</div>` : "";
              })()}
              ${st.supplySummary ? `<div style="font-size:12px;color:var(--ink-secondary);">${st.supplySummary === "全到" ? `<span style="color:var(--mint-fg);font-weight:700;">全到</span>` : esc(st.supplySummary)}</div>` : ""}
            </div>
          `;
        }).join("")}
      </div>
      </section>
    `;

    root.querySelector("#ovAddItemBtn").onclick = openAddItemModal;
    root.querySelector("#ovAddOrdBtn").onclick = () => openAddOrderModal();
    root.querySelectorAll("[data-ov-view]").forEach((btn) => {
      btn.onclick = () => { ui.overviewView = btn.dataset.ovView; render(); };
    });
    root.querySelectorAll("[data-go-ship]").forEach((el) => {
      el.onclick = () => {
        ui.shippingSub = el.dataset.goShip;
        switchTab("shipping");
      };
    });
    const goSeller = () => {
      ui.supplyStatus = "賣家已收";
      ui.supplySupplier = "all";
      switchTab("supply");
    };
    root.querySelector("#kpiSellerCard").onclick = goSeller;
    wireSearchInput(root.querySelector("#ovSearchInput"), (v) => { ui.overviewSearch = v; });
    root.querySelectorAll("[data-ov-filter]").forEach((btn) => {
      btn.onclick = () => { ui.overviewFilter = btn.dataset.ovFilter; render(); };
    });
    const ovCatSel = root.querySelector("#ovCategorySel");
    if (ovCatSel) {
      ovCatSel.onchange = (e) => { ui.overviewCategory = e.target.value; render(); };
    }
    root.querySelectorAll("[data-open-item]").forEach((el) => {
      el.onclick = () => openDrawer(el.dataset.openItem);
    });
  }

  function renderSupply(root) {
    const q = ui.supplySearch.trim().toLowerCase();
    const list = store.state.supplies.filter((s) => {
      if (ui.supplyStatus !== "all" && s.status !== ui.supplyStatus) return false;
      if (ui.supplySupplier !== "all" && s.supplier !== ui.supplySupplier) return false;
      if (q && !(s.itemName.toLowerCase().includes(q) || s.supplier.toLowerCase().includes(q) || s.note.toLowerCase().includes(q))) return false;
      return true;
    });

    const stCounts = {};
    SUPPLY_STATUSES.forEach((st) => {
      stCounts[st] = store.state.supplies.filter((s) => s.status === st).length;
    });

    root.innerHTML = `
      <div class="section-banner">
        <div class="section-banner-left">
          <span class="section-banner-title">貨源明細</span>
        </div>
        <div class="section-banner-actions">
          <button class="btn btn-primary btn-sm" id="supAddBtn">${svgIcon("plus")}<span>新增進貨</span></button>
        </div>
      </div>

      <section class="unified-list-panel">
        <div class="control-deck-top">
          <div class="deck-tabs">
            <button class="filter-pill ${ui.supplyStatus === "all" ? "active" : ""}" data-sup-filter="all">全部 <span class="pill-count">${store.state.supplies.length}</span></button>
            ${SUPPLY_STATUSES.map((st) => `
              <button class="filter-pill ${ui.supplyStatus === st ? "active" : ""}" data-sup-filter="${esc(st)}">${esc(st)} <span class="pill-count">${stCounts[st]}</span></button>
            `).join("")}
          </div>
        </div>
        <div class="control-deck-bottom">
          <div class="search-box">
            <span class="search-icon">${svgIcon("search")}</span>
            <input type="search" id="supSearchInput" placeholder="搜尋通路或備註..." value="${esc(ui.supplySearch)}" />
          </div>
          <div class="deck-actions">
            <select class="filter-select" id="supSupplierSel">
              <option value="all">所有賣家</option>
              ${SUPPLIERS.map((s) => `<option value="${esc(s)}" ${ui.supplySupplier === s ? "selected" : ""}>${esc(s)}</option>`).join("")}
            </select>
          </div>
        </div>

      <div class="panel desktop-table-panel">
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>通路名稱</th>
                <th class="center">來源</th>
                <th class="center">張數</th>
                <th>貨源進度</th>
                <th class="num">RMB單價</th>
                <th class="num">成本NT</th>
                <th>備註</th>
                <th class="center">操作</th>
              </tr>
            </thead>
            <tbody>
              ${list.length === 0 ? `<tr><td colspan="8" class="empty-state">找不到符合的貨源批次</td></tr>` : list.map((s, idx) => {
                const isRepeat = idx > 0 && list[idx - 1].itemName === s.itemName;
                const cost = s.rmbPrice ? Math.round(s.qty * s.rmbPrice * store.getExchangeRate() * 10) / 10 : null;
                return `
                  <tr class="${s.status === "已到貨" ? "faded" : ""}">
                    <td><button class="${isRepeat ? "repeat-fade" : ""}" style="font-weight:${isRepeat ? 400 : 600};text-align:left;" data-open-item="${esc(s.itemName)}">${esc(s.itemName)}</button></td>
                    <td class="center">${esc(s.supplier)}</td>
                    <td class="center tabular"><b>${s.qty}</b></td>
                    <td>${supplyStageControlHtml(s)}</td>
                    <td class="num">${s.rmbPrice ?? ""}</td>
                    <td class="num">${cost ? fmtNum(cost) : ""}</td>
                    <td style="font-size:12px;color:var(--ink-secondary);">${esc(s.note)}</td>
                    <td class="center" style="white-space:nowrap;">
                      <div style="display:inline-flex;align-items:center;gap:6px;">
                        ${s.qty > 1 ? `<button class="btn btn-secondary btn-sm" data-split-sup="${esc(s.id)}">拆批</button>` : ""}
                        <button class="drawer-icon-btn danger" data-del-sup="${esc(s.id)}" aria-label="刪除" title="刪除">${svgIcon("trash")}</button>
                      </div>
                    </td>
                  </tr>
                `;
              }).join("")}
            </tbody>
          </table>
        </div>
      </div>

      <div class="mobile-cards">
        ${list.length === 0 ? `<div class="panel empty-state">找不到符合的貨源批次</div>` : list.map((s) => `
          <div class="m-card ${s.status === "已到貨" ? "faded" : ""}">
            <div class="m-card-top">
              <div>
                <div class="m-card-title" data-open-item="${esc(s.itemName)}" style="cursor:pointer;">${esc(s.itemName)}</div>
                <div class="field-hint">${esc(s.supplier)} · <b>${s.qty}</b> 張${s.rmbPrice ? ` · ${s.rmbPrice} RMB` : ""}${s.note ? ` · ${esc(s.note)}` : ""}</div>
              </div>
              ${s.qty > 1 ? `<button class="btn btn-secondary btn-sm" data-split-sup="${esc(s.id)}">拆批</button>` : ""}
            </div>
            ${supplyStageControlHtml(s)}
          </div>
        `).join("")}
      </div>
      </section>
    `;

    root.querySelector("#supAddBtn").onclick = () => openAddSupplyModal();
    wireSearchInput(root.querySelector("#supSearchInput"), (v) => { ui.supplySearch = v; });
    root.querySelector("#supSupplierSel").onchange = (e) => { ui.supplySupplier = e.target.value; render(); };
    root.querySelectorAll("[data-sup-filter]").forEach((btn) => {
      btn.onclick = () => { ui.supplyStatus = btn.dataset.supFilter; render(); };
    });
    root.querySelectorAll("[data-open-item]").forEach((el) => {
      el.onclick = () => openDrawer(el.dataset.openItem);
    });
    root.querySelectorAll("[data-sup-sel]").forEach((sel) => {
      sel.onchange = () => {
        store.updateSupply(sel.dataset.supSel, { status: sel.value });
        showToast(`進度已改為「${sel.value}」`, { undoable: true });
      };
    });
    root.querySelectorAll("[data-adv-sup]").forEach((btn) => {
      btn.onclick = () => {
        const nextSt = btn.dataset.advSt;
        store.updateSupply(btn.dataset.advSup, { status: nextSt });
        showToast(`進度已推進為「${nextSt}」`, { undoable: true });
      };
    });
    root.querySelectorAll("[data-split-sup]").forEach((btn) => {
      btn.onclick = () => {
        const s = store.state.supplies.find((x) => x.id === btn.dataset.splitSup);
        if (s) openSplitSupplyModal(s);
      };
    });
    root.querySelectorAll("[data-del-sup]").forEach((btn) => {
      btn.onclick = () => {
        store.deleteSupply(btn.dataset.delSup);
        showToast("已刪除進貨批次", { undoable: true });
      };
    });
  }

  function renderShipping(root) {
    const statsMap = store.getAllItemStatsMap();
    const socialList = store.getSocialShippingSummary(statsMap);
    const bbList = store.getBingbingSummary(statsMap);
    const unpaidList = store.getUnpaidOrders(statsMap);

    let contentHtml = "";
    if (ui.shippingSub === "social") {
      const totalCards = socialList.reduce((a, b) => a + b.qty, 0);
      const totalAmt = socialList.reduce((a, b) => a + b.grandTotal, 0);
      contentHtml = `
        <div class="m-card-metrics" style="margin-bottom:14px;">
          <span>待出貨 <b>${socialList.length} 人</b></span>
          <span>可出總張數 <b>${totalCards} 張</b></span>
          <span>本次總應收 <b>${fmtMoney(totalAmt, "$0")}</b></span>
        </div>
        ${socialList.length === 0 ? `<div class="panel empty-state">社群已到貨品項都出貨完畢</div>` : `
          <div class="cards-grid">
            ${socialList.map((e) => `
              <div class="ship-card">
                <div class="ship-card-head">
                  <div>
                    <div class="ship-buyer">${esc(e.buyer)}</div>
                    <div class="field-hint">${e.qty} 張可出${e.waitingUnarrivedQty > 0 ? ` · 另有 ${e.waitingUnarrivedQty} 件未到` : ""}</div>
                  </div>
                  <div class="ship-total ${e.grandTotal > 20 ? "warn" : ""}">${fmtMoney(e.grandTotal, "$0")}</div>
                </div>
                <div class="ship-items">${e.items.map(esc).join("、")}</div>
                <div class="ship-breakdown tabular">
                  <span>包手 <b>$${e.pkgFee}</b></span>
                  ${e.netDue ? `<span>待收/內退 <b>$${e.netDue}</b></span>` : ""}
                  ${e.missingDueCount > 0 ? `<span style="color:var(--danger-fg);font-weight:700;">${e.missingDueCount} 筆缺社群套價</span>` : ""}
                  ${e.erbu ? `<span>二補 <b>$${e.erbu}</b></span>` : ""}
                </div>
                <div class="ship-actions">
                  <button class="btn btn-soft btn-sm" data-copy-soc="${esc(e.buyer)}">${svgIcon("copy")}<span>複製通知</span></button>
                  <button class="btn btn-success btn-sm" data-ship-soc="${esc(e.buyer)}">全部已出貨</button>
                </div>
              </div>
            `).join("")}
          </div>
        `}
      `;
    } else if (ui.shippingSub === "bingbing") {
      const totalErbu = bbList.reduce((a, b) => a + b.erbuTotal, 0);
      const totalArr = bbList.reduce((a, b) => a + b.arrivedQty, 0);
      const totalUnpaid = bbList.reduce((a, b) => a + b.unpaidTotal, 0);
      contentHtml = `
        <div class="m-card-metrics" style="margin-bottom:14px;">
          <span>群員 <b>${bbList.length} 人</b></span>
          <span>已到貨待領 <b>${totalArr} 件</b></span>
          <span>待收二補 <b>${fmtMoney(totalErbu, "$0")}</b></span>
          <span>未付貨款 <b>${fmtMoney(totalUnpaid, "$0")}</b></span>
        </div>
        <div class="cards-grid">
          ${bbList.map((e) => `
            <div class="ship-card">
              <div class="ship-card-head">
                <div>
                  <div class="ship-buyer">${esc(e.buyer)}</div>
                  <div class="field-hint">總喊單 ${e.totalQty} · 已到 ${e.arrivedQty} · 未到 ${e.unarrivedQty}</div>
                </div>
                <div class="ship-total ${e.erbuTotal > 0 ? "danger" : ""}">${e.erbuTotal > 0 ? `二補 $${e.erbuTotal}` : "無二補"}</div>
              </div>
              <div class="ship-items">${e.arrivedItems.length ? e.arrivedItems.map(esc).join("、") : `<span style="color:var(--ink-muted);">目前尚無已到貨待領品項</span>`}</div>
              <div class="ship-breakdown tabular">
                ${e.domTotal > 0 ? `<span>境內二補 <b style="color:var(--danger-fg);">$${e.domTotal}</b></span>` : ""}
                ${e.intlTotal > 0 ? `<span>國際二補 <b style="color:var(--danger-fg);">$${e.intlTotal}</b></span>` : ""}
                ${e.unpaidTotal > 0 ? `<span>未付貨款 <b style="color:var(--warn-fg);">$${e.unpaidTotal}</b></span>` : ""}
                ${e.unpaidMissingCount > 0 ? `<span style="color:var(--danger-fg);font-weight:700;">${e.unpaidMissingCount} 筆未付缺群組套價</span>` : ""}
              </div>
              <div class="ship-actions">
                <button class="btn btn-soft btn-sm" data-copy-bb="${esc(e.buyer)}">${svgIcon("copy")}<span>複製對帳</span></button>
                ${e.erbuTotal > 0 ? `<button class="btn btn-success btn-sm" data-clear-erbu="${esc(e.buyer)}">結清二補</button>` : ""}
              </div>
            </div>
          `).join("")}
        </div>
      `;
    } else {
      const knownSum = unpaidList.reduce((a, b) => a + (b.effectiveDue || 0), 0);
      contentHtml = `
        <div class="m-card-metrics" style="margin-bottom:14px;">
          <span>未付筆數 <b>${unpaidList.length} 筆</b></span>
          <span>已知待收總額 <b>${fmtMoney(knownSum, "$0")}</b></span>
        </div>
        ${unpaidList.length === 0 ? `<div class="panel empty-state">目前沒有未付欠款</div>` : `
          <div class="panel">
            ${unpaidList.map((o) => {
              const amtCtrl =
                o.dueSource === "auto"
                  ? `<span style="font-size:12px;font-weight:700;color:var(--warn-fg);">待收 $${o.effectiveDue}</span><input class="inline-num" type="number" step="1" data-unpaid-amt="${esc(o.id)}" value="" placeholder="${o.effectiveDue}" />`
                  : o.dueSource === "manual"
                  ? `<label style="font-size:12px;color:var(--ink-secondary);">手動 $</label><input class="inline-num" type="number" step="1" data-unpaid-amt="${esc(o.id)}" value="${o.due}" placeholder="補金額" />`
                  : `<span style="font-size:12px;color:var(--danger-fg);font-weight:700;">缺套價</span><input class="inline-num" type="number" step="1" data-unpaid-amt="${esc(o.id)}" value="" placeholder="補金額" style="border-color:var(--danger-fg);background:var(--danger-bg);" />`;
              return `
                <div class="quick-row" style="padding:13px 16px;flex-wrap:wrap;">
                  <div class="quick-row-main" style="min-width:180px;">
                    <div class="quick-row-title">
                      <span class="badge ch-badge-${esc(o.channel)}">${esc(o.channel)}</span>
                      ${esc(o.buyer)} · <button style="font-weight:600;text-align:left;text-decoration:underline;text-decoration-color:var(--border-strong);text-underline-offset:2px;" data-open-item="${esc(o.itemName)}">${esc(o.itemName)}</button>
                    </div>
                    <div class="quick-row-sub">${statusBadge(o.progress)} ${o.spec ? `· ${esc(o.spec)}` : ""} ${o.note ? `· ${esc(o.note)}` : ""}</div>
                  </div>
                  <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                    ${amtCtrl}
                    <button class="btn btn-success btn-sm" data-mark-paid="${esc(o.id)}">標記已付</button>
                  </div>
                </div>
              `;
            }).join("")}
          </div>
        `}
      `;
    }

    root.innerHTML = `
      <div class="section-banner">
        <div class="section-banner-left">
          <span class="section-banner-title">出貨 &amp; 追款</span>
        </div>
      </div>

      <div class="subtab-bar">
        <button class="subtab-btn ${ui.shippingSub === "social" ? "active" : ""}" data-ship-sub="social">
          社群待出貨 <span class="subtab-count">${socialList.length}</span>
        </button>
        <button class="subtab-btn ${ui.shippingSub === "bingbing" ? "active" : ""}" data-ship-sub="bingbing">
          冰冰群二補 <span class="subtab-count">${bbList.filter((b) => b.erbuTotal > 0).length}</span>
        </button>
        <button class="subtab-btn ${ui.shippingSub === "unpaid" ? "active" : ""}" data-ship-sub="unpaid">
          未付追款 <span class="subtab-count">${unpaidList.length}</span>
        </button>
      </div>

      ${contentHtml}
    `;

    root.querySelectorAll("[data-ship-sub]").forEach((btn) => {
      btn.onclick = () => { ui.shippingSub = btn.dataset.shipSub; render(); };
    });
    root.querySelectorAll("[data-open-item]").forEach((el) => {
      el.onclick = () => openDrawer(el.dataset.openItem);
    });
    root.querySelectorAll("[data-copy-soc]").forEach((btn) => {
      btn.onclick = () => {
        const e = socialList.find((x) => x.buyer === btn.dataset.copySoc);
        if (e) copyText(buildSocialNotifyText(e), `已複製 ${e.buyer} 的出貨通知文案`);
      };
    });
    root.querySelectorAll("[data-ship-soc]").forEach((btn) => {
      btn.onclick = () => {
        const buyer = btn.dataset.shipSoc;
        const cnt = store.markBuyerShipped(buyer, "社群");
        showToast(`${buyer} 的 ${cnt} 筆商品已標記為已出貨`, { undoable: true });
      };
    });
    root.querySelectorAll("[data-copy-bb]").forEach((btn) => {
      btn.onclick = () => {
        const e = bbList.find((x) => x.buyer === btn.dataset.copyBb);
        if (e) copyText(buildBingbingNotifyText(e), `已複製 ${e.buyer} 的對帳通知`);
      };
    });
    root.querySelectorAll("[data-clear-erbu]").forEach((btn) => {
      btn.onclick = () => {
        const buyer = btn.dataset.clearErbu;
        store.clearBuyerErbu(buyer);
        showToast(`已結清 ${buyer} 的二補金額`, { undoable: true });
      };
    });
    root.querySelectorAll("[data-unpaid-amt]").forEach((inp) => {
      inp.addEventListener("change", () => {
        store.updateOrder(inp.dataset.unpaidAmt, { due: inp.value });
        showToast("已更新待收金額");
      });
    });
    root.querySelectorAll("[data-mark-paid]").forEach((btn) => {
      btn.onclick = () => {
        store.updateOrder(btn.dataset.markPaid, { payStatus: "已付", due: null });
        showToast("已標記為已付並移出追款清單", { undoable: true });
      };
    });
  }

  function renderOrders(root) {
    const statsMap = store.getAllItemStatsMap();
    const q = ui.orderSearch.trim().toLowerCase();
    const list = store.state.orders.filter((o) => {
      if (ui.orderChannel !== "all" && o.channel !== ui.orderChannel) return false;
      if (ui.orderPay !== "all" && o.payStatus !== ui.orderPay) return false;
      if (ui.orderShip !== "all" && o.shipStatus !== ui.orderShip) return false;
      if (q && !(o.buyer.toLowerCase().includes(q) || o.itemName.toLowerCase().includes(q) || o.note.toLowerCase().includes(q))) return false;
      return true;
    });
    const validIds = new Set(store.state.orders.map((o) => o.id));
    for (const id of ui.selectedOrderIds) {
      if (!validIds.has(id)) ui.selectedOrderIds.delete(id);
    }
    const selCount = ui.selectedOrderIds.size;
    const allVisibleSelected = list.length > 0 && list.every((o) => ui.selectedOrderIds.has(o.id));

    root.innerHTML = `
      <div class="section-banner">
        <div class="section-banner-left">
          <span class="section-banner-title">訂單明細</span>
        </div>
        <div class="section-banner-actions">
          <button class="btn btn-soft btn-sm" id="ordBatchBtn">批次貼上</button>
          <button class="btn btn-primary btn-sm" id="ordAddBtn">${svgIcon("plus")}<span>新增喊單</span></button>
        </div>
      </div>

      <section class="unified-list-panel">
        <div class="control-deck-top">
          <div class="search-box">
            <span class="search-icon">${svgIcon("search")}</span>
            <input type="search" id="ordSearchInput" placeholder="搜尋車員姓名或通路..." value="${esc(ui.orderSearch)}" />
          </div>
          <span class="field-hint" style="font-weight:600;">${list.length} 筆</span>
        </div>
        <div class="control-deck-bottom">
          <div class="deck-actions">
            <select class="filter-select" id="ordChannelSel">
              <option value="all">所有管道</option>
              ${CHANNELS.map((c) => `<option value="${esc(c)}" ${ui.orderChannel === c ? "selected" : ""}>${esc(c)}</option>`).join("")}
            </select>
            <select class="filter-select" id="ordPaySel">
              <option value="all">付款狀態</option>
              ${PAY_STATUSES.map((p) => `<option value="${esc(p)}" ${ui.orderPay === p ? "selected" : ""}>${esc(p)}</option>`).join("")}
            </select>
            <select class="filter-select" id="ordShipSel">
              <option value="all">出貨狀態</option>
              ${SHIP_STATUSES.map((s) => `<option value="${esc(s)}" ${ui.orderShip === s ? "selected" : ""}>${esc(s)}</option>`).join("")}
            </select>
            ${list.length > 0 ? `
              <label class="ord-select-all-label">
                <input type="checkbox" class="ord-chk" id="ordSelectAllMobile" ${allVisibleSelected ? "checked" : ""} />
                <span>全選</span>
              </label>
            ` : ""}
          </div>
        </div>
        ${selCount > 0 ? `
          <div class="ord-bulk-bar" id="ordBulkBar">
            <span class="ord-bulk-count">已選 ${selCount} 筆</span>
            <div class="ord-bulk-actions">
              <button type="button" class="btn btn-soft btn-sm" id="ordBulkPaidBtn">標記已付</button>
              <button type="button" class="btn btn-success btn-sm" id="ordBulkShipBtn">標記已出貨</button>
              <button type="button" class="btn btn-secondary btn-sm" id="ordBulkClearBtn">取消勾選</button>
            </div>
          </div>
        ` : ""}

      <div class="panel desktop-table-panel">
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th class="center" style="width:36px;">
                  <input type="checkbox" class="ord-chk" id="ordSelectAll" aria-label="全選目前篩選結果" ${allVisibleSelected ? "checked" : ""} />
                </th>
                <th>通路名稱</th>
                <th class="center">管道</th>
                <th>車員</th>
                <th class="center">量</th>
                <th class="center">付款</th>
                <th class="num">待收/內退</th>
                <th class="num">境內/國際二補</th>
                <th class="center">目前進度</th>
                <th class="center">操作</th>
              </tr>
            </thead>
            <tbody>
              ${list.length === 0 ? `<tr><td colspan="10" class="empty-state">找不到符合條件的訂單</td></tr>` : list.map((o, idx) => {
                const eff = store.effectiveOrderProgress(o, statsMap);
                const dueInfo = store.getEffectiveDue(o, statsMap);
                const isRepeat = idx > 0 && list[idx - 1].itemName === o.itemName;
                const erbuTxt = [o.domShipping ? `境${o.domShipping}` : "", o.intlShipping ? `國${o.intlShipping}` : ""].filter(Boolean).join("/");
                const dueCell =
                  dueInfo.source === "manual"
                    ? `<td class="num" style="color:${dueInfo.amount < 0 ? "var(--refund-fg)" : dueInfo.amount > 0 ? "var(--warn-fg)" : ""};font-weight:700;">${dueInfo.amount}</td>`
                    : dueInfo.source === "auto"
                    ? `<td class="num" style="color:var(--warn-fg);font-weight:700;">$${dueInfo.amount}</td>`
                    : dueInfo.source === "missing"
                    ? `<td class="num"><span style="color:var(--danger-fg);font-weight:700;">缺套價</span></td>`
                    : `<td class="num"></td>`;
                const checked = ui.selectedOrderIds.has(o.id);
                return `
                  <tr class="${o.shipStatus === "已出貨" ? "faded" : ""} ${checked ? "is-selected" : ""}">
                    <td class="center">
                      <input type="checkbox" class="ord-chk" data-ord-chk="${esc(o.id)}" aria-label="選取 ${esc(o.buyer)} 的訂單" ${checked ? "checked" : ""} />
                    </td>
                    <td><button class="${isRepeat ? "repeat-fade" : ""}" style="font-weight:${isRepeat ? 400 : 600};text-align:left;" data-open-item="${esc(o.itemName)}">${esc(o.itemName)}</button></td>
                    <td class="center">${channelBadgeHtml(o)}</td>
                    <td><strong class="${o.shipStatus === "已出貨" ? "strike" : ""}">${esc(o.buyer)}</strong>${o.spec ? ` <span class="field-hint">${esc(o.spec)}</span>` : ""}</td>
                    <td class="center tabular">${o.qty}</td>
                    <td class="center">${payBadgeHtml(o)}</td>
                    ${dueCell}
                    <td class="num" style="color:${erbuTxt ? "var(--danger-fg)" : ""};font-weight:${erbuTxt ? 700 : 400};">${erbuTxt}</td>
                    <td class="center">${statusBadge(eff)}</td>
                    <td class="center" style="white-space:nowrap;">
                      <div style="display:inline-flex;align-items:center;gap:6px;">
                        <button class="btn btn-secondary btn-sm" data-toggle-ship="${esc(o.id)}">${o.shipStatus === "已出貨" ? "復原" : "已出"}</button>
                        <button class="drawer-icon-btn" data-edit-ord="${esc(o.id)}" aria-label="編輯訂單" title="編輯">${svgIcon("edit")}</button>
                      </div>
                    </td>
                  </tr>
                `;
              }).join("")}
            </tbody>
          </table>
        </div>
      </div>

      <div class="mobile-cards">
        ${list.length === 0 ? `<div class="panel empty-state">找不到符合條件的訂單</div>` : list.slice(0, 120).map((o) => {
          const eff = store.effectiveOrderProgress(o, statsMap);
          const dueInfo = store.getEffectiveDue(o, statsMap);
          const dueMobile =
            dueInfo.source === "manual"
              ? `<span style="font-weight:700;color:${dueInfo.amount < 0 ? "var(--refund-fg)" : "var(--warn-fg)"};">待收 ${dueInfo.amount}</span>`
              : dueInfo.source === "auto"
              ? `<span style="font-weight:700;color:var(--warn-fg);">待收 $${dueInfo.amount}</span>`
              : dueInfo.source === "missing"
              ? `<span style="font-weight:700;color:var(--danger-fg);">缺套價</span>`
              : "";
          const checked = ui.selectedOrderIds.has(o.id);
          return `
            <div class="m-card ${o.shipStatus === "已出貨" ? "faded" : ""} ${checked ? "is-selected" : ""}">
              <div class="m-card-top">
                <div style="display:flex;align-items:flex-start;gap:8px;min-width:0;">
                  <input type="checkbox" class="ord-chk" data-ord-chk="${esc(o.id)}" aria-label="選取 ${esc(o.buyer)} 的訂單" ${checked ? "checked" : ""} style="margin-top:3px;flex-shrink:0;" />
                  <div style="min-width:0;">
                    ${channelBadgeHtml(o)}
                    <strong class="${o.shipStatus === "已出貨" ? "strike" : ""}" style="margin-left:4px;">${esc(o.buyer)}</strong>
                    ${o.qty > 1 ? `<span class="field-hint">×${o.qty}</span>` : ""}
                    <div class="field-hint" style="margin-top:2px;" data-open-item="${esc(o.itemName)}">${esc(o.itemName)} ${o.spec ? `(${esc(o.spec)})` : ""}</div>
                  </div>
                </div>
                ${statusBadge(eff)}
              </div>
              <div class="m-card-row">
                <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
                  ${payBadgeHtml(o)}
                  ${dueMobile}
                  ${(o.domShipping || o.intlShipping) ? `<span style="font-weight:700;color:var(--danger-fg);">二補 ${(o.domShipping || 0) + (o.intlShipping || 0)}</span>` : ""}
                </div>
                <div style="display:flex;gap:6px;">
                  <button class="btn btn-secondary btn-sm" data-toggle-ship="${esc(o.id)}">${o.shipStatus === "已出貨" ? "復原" : "已出貨"}</button>
                  <button class="drawer-icon-btn" data-edit-ord="${esc(o.id)}" aria-label="編輯訂單">${svgIcon("edit")}</button>
                </div>
              </div>
            </div>
          `;
        }).join("")}
      </div>
      </section>
    `;

    root.querySelector("#ordAddBtn").onclick = () => openAddOrderModal();
    root.querySelector("#ordBatchBtn").onclick = () => openBatchOrdersModal();
    wireSearchInput(root.querySelector("#ordSearchInput"), (v) => { ui.orderSearch = v; });
    root.querySelector("#ordChannelSel").onchange = (e) => { ui.orderChannel = e.target.value; render(); };
    root.querySelector("#ordPaySel").onchange = (e) => { ui.orderPay = e.target.value; render(); };
    root.querySelector("#ordShipSel").onchange = (e) => { ui.orderShip = e.target.value; render(); };

    const toggleSelectAll = (checked) => {
      if (checked) {
        list.forEach((o) => ui.selectedOrderIds.add(o.id));
      } else {
        list.forEach((o) => ui.selectedOrderIds.delete(o.id));
      }
      render();
    };
    const selAllDesk = root.querySelector("#ordSelectAll");
    if (selAllDesk) selAllDesk.onchange = (e) => toggleSelectAll(e.target.checked);
    const selAllMob = root.querySelector("#ordSelectAllMobile");
    if (selAllMob) selAllMob.onchange = (e) => toggleSelectAll(e.target.checked);
    root.querySelectorAll("[data-ord-chk]").forEach((chk) => {
      chk.onchange = (e) => {
        const id = chk.dataset.ordChk;
        if (e.target.checked) ui.selectedOrderIds.add(id);
        else ui.selectedOrderIds.delete(id);
        render();
      };
    });
    const bulkPaidBtn = root.querySelector("#ordBulkPaidBtn");
    if (bulkPaidBtn) {
      bulkPaidBtn.onclick = () => {
        const ids = Array.from(ui.selectedOrderIds);
        const cnt = store.bulkUpdateOrders(ids, { payStatus: "已付" });
        ui.selectedOrderIds.clear();
        showToast(`已將 ${cnt} 筆訂單標記為「已付」`, { undoable: true });
      };
    }
    const bulkShipBtn = root.querySelector("#ordBulkShipBtn");
    if (bulkShipBtn) {
      bulkShipBtn.onclick = () => {
        const ids = Array.from(ui.selectedOrderIds);
        const cnt = store.bulkUpdateOrders(ids, { shipStatus: "已出貨" });
        ui.selectedOrderIds.clear();
        showToast(`已將 ${cnt} 筆訂單標記為「已出貨」`, { undoable: true });
      };
    }
    const bulkClearBtn = root.querySelector("#ordBulkClearBtn");
    if (bulkClearBtn) {
      bulkClearBtn.onclick = () => {
        ui.selectedOrderIds.clear();
        render();
      };
    }

    root.querySelectorAll("[data-open-item]").forEach((el) => {
      el.onclick = () => openDrawer(el.dataset.openItem);
    });
    root.querySelectorAll("[data-toggle-ship]").forEach((btn) => {
      btn.onclick = () => {
        const o = store.state.orders.find((x) => x.id === btn.dataset.toggleShip);
        if (!o) return;
        const next = o.shipStatus === "已出貨" ? "未出貨" : "已出貨";
        store.updateOrder(o.id, { shipStatus: next });
        showToast(`${o.buyer} 標記為「${next}」`, { undoable: true });
      };
    });
    root.querySelectorAll("[data-edit-ord]").forEach((btn) => {
      btn.onclick = () => {
        const o = store.state.orders.find((x) => x.id === btn.dataset.editOrd);
        if (o) openEditOrderModal(o);
      };
    });
    wireOrderBadgeToggles(root);
  }

  function formatSyncTime(iso) {
    if (!iso) return "尚未同步";
    try {
      const d = new Date(iso);
      return d.toLocaleString("zh-Hant-TW", {
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      });
    } catch {
      return String(iso);
    }
  }

  function renderAuthGate(root) {
    document.body.classList.add("auth-locked");
    root.innerHTML = `
      <div class="auth-gate-wrap">
        <div class="auth-gate-card">
          <div class="auth-gate-head">
            <div class="auth-gate-icon"><img src="./icon.png?v=30" alt="小哈比車車" /></div>
            <h1 class="auth-gate-title">小哈比車車</h1>
            <p class="auth-gate-sub">私人拼車後台</p>
          </div>
          <form class="auth-gate-body" id="authGateForm">
            <div class="field">
              <label>Google Apps Script 網頁應用程式網址</label>
              <input name="gasUrl" type="url" required placeholder="https://script.google.com/macros/s/.../exec" value="${esc(store.config.gasUrl)}" />
            </div>
            <div class="field">
              <label>專屬存取密碼（API_TOKEN）</label>
              <input name="apiToken" type="password" required placeholder="你在 Code.gs 設定的密碼" autocomplete="current-password" />
            </div>
            <div id="authGateErr" class="field-hint" style="color:var(--danger-fg);font-weight:700;" hidden></div>
            <button type="submit" class="btn btn-primary" id="authGateSubmitBtn" style="min-height:42px;width:100%;">連線並同步資料</button>
            <div class="auth-gate-divider">或</div>
            <div style="display:flex;gap:8px;">
              <button type="button" class="btn btn-secondary" id="gateImportBtn" style="flex:1;">匯入 JSON</button>
              <input type="file" id="gateImportInput" accept=".json" hidden />
              <button type="button" class="btn btn-soft" id="gateOfflineBtn" style="flex:1;">先離線使用</button>
            </div>
          </form>
        </div>
      </div>
    `;

    const form = root.querySelector("#authGateForm");
    const errEl = root.querySelector("#authGateErr");
    const submitBtn = root.querySelector("#authGateSubmitBtn");
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      errEl.hidden = true;
      submitBtn.disabled = true;
      submitBtn.textContent = "連線驗證中...";
      try {
        const fd = new FormData(form);
        await store.testAndConnect(fd.get("gasUrl"), fd.get("apiToken"));
        showToast("已成功連線並同步最新試算表資料");
      } catch (err) {
        errEl.textContent = err.message || "連線失敗，請檢查網址與密碼";
        errEl.hidden = false;
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = "連線並同步資料";
      }
    });
    root.querySelector("#gateImportBtn").onclick = () => root.querySelector("#gateImportInput").click();
    root.querySelector("#gateImportInput").onchange = async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        store.importJSON(text);
        showToast("已匯入備份檔並開啟離線模式");
      } catch (err) {
        errEl.textContent = err.message || "匯入失敗";
        errEl.hidden = false;
      }
    };
    root.querySelector("#gateOfflineBtn").onclick = () => {
      store.enterOfflineDemo();
      showToast("已進入離線空白模式（可隨時到「同步 & 存檔」連線）");
    };
  }

  function renderSync(root) {
    const pub = store.getPublicPreviewData();
    const profit = store.getProfitSummary();
    const connected = store.isCloudConnected();
    const statusCls = !connected ? "" : store.syncStatus === "error" ? "error" : "connected";
    const statusMsg = !connected
      ? "尚未連線雲端"
      : store.syncStatus === "syncing"
      ? "正在與 ⭐️✨🌟💫 同步中..."
      : store.syncStatus === "error"
      ? `同步失敗：${esc(store.lastError || "請檢查網路或密碼")}`
      : `已連線雲端｜上次同步：${formatSyncTime(store.config.lastSyncAt)}`;
    const hasSheetLinks = store.config.publicCarpoolUrl || store.config.publicBingbingUrl || store.config.privateMasterUrl;
    const prevQ = ui.syncPreviewSearch.trim().toLowerCase();
    const filteredDjBuyers = !prevQ
      ? pub.djBuyers
      : pub.djBuyers.filter((b) =>
          [b.buyer, ...b.arrivedItems, ...b.waitingItems, ...b.shippedItems]
            .some((txt) => String(txt || "").toLowerCase().includes(prevQ))
        );
    const pkgDefault = store.getPkgFee();

    root.innerHTML = `
      <div class="section-banner">
        <div class="section-banner-left">
          <span class="section-banner-title">同步 &amp; 存檔</span>
        </div>
      </div>

      <div class="sync-grid">
        <div class="panel">
          <div class="panel-header"><h2 class="panel-title">雲端同步（Google 試算表）</h2></div>
          <div class="panel-body" style="display:flex;flex-direction:column;gap:12px;">
            <div class="cloud-status-banner ${statusCls}">
              <span>${statusMsg}</span>
            </div>

            ${connected ? `
              <div style="display:flex;gap:8px;flex-wrap:wrap;">
                <button class="btn btn-primary btn-sm" id="cloudPullBtn">從試算表拉取最新</button>
                <button class="btn btn-soft btn-sm" id="cloudPushBtn">立即寫回 ⭐️✨🌟💫</button>
                <button class="btn btn-secondary btn-sm" id="copyMagicLinkBtn">複製手機快速登入連結</button>
              </div>
              <label class="toggle-line">
                <input type="checkbox" id="autoSyncChk" ${store.config.autoSync ? "checked" : ""} />
                <span>修改後自動同步</span>
              </label>
              <div style="display:flex;gap:8px;flex-wrap:wrap;padding-top:10px;border-top:1px solid var(--border-tile);">
                <button class="btn btn-success btn-sm" id="cloudPushPublicBtn">一鍵發布到對外公開表</button>
                <button class="btn btn-danger-soft btn-sm" id="cloudLogoutBtn">登出此裝置</button>
              </div>
            ` : `
              <form id="cloudConnectForm" style="display:flex;flex-direction:column;gap:10px;">
                <div class="field">
                  <label>Apps Script 網頁應用程式網址</label>
                  <input name="gasUrl" type="url" required placeholder="https://script.google.com/macros/s/.../exec" value="${esc(store.config.gasUrl)}" />
                </div>
                <div class="field">
                  <label>專屬存取密碼（API_TOKEN）</label>
                  <input name="apiToken" type="password" required placeholder="你在 Code.gs 設定的密碼" autocomplete="current-password" />
                </div>
                <button type="submit" class="btn btn-primary btn-sm" id="cloudConnectBtn" style="align-self:flex-start;">連線並拉取最新資料</button>
              </form>
            `}
          </div>
        </div>

        <div class="panel">
          <div class="panel-header"><h2 class="panel-title">獲利總覽 &amp; JSON 永久備份</h2></div>
          <div class="panel-body" style="display:flex;flex-direction:column;gap:12px;">
            <div class="profit-kpis">
              <div class="profit-box">
                <div class="profit-box-label">總銷售額</div>
                <div class="profit-box-val">${fmtMoney(profit.totalSales, "$0")}</div>
              </div>
              <div class="profit-box">
                <div class="profit-box-label">已記成本</div>
                <div class="profit-box-val">${fmtMoney(profit.totalCost, "$0")}</div>
              </div>
              <div class="profit-box">
                <div class="profit-box-label">預估淨獲利</div>
                <div class="profit-box-val" style="color:var(--mint-fg);">${fmtMoney(profit.completeProfit, "$0")}</div>
              </div>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;padding-top:10px;border-top:1px solid var(--border-tile);">
              <button class="btn btn-primary btn-sm" id="exportJsonBtn">下載 JSON 備份</button>
              <button class="btn btn-secondary btn-sm" id="importJsonBtn">匯入還原</button>
              <input type="file" id="importFileInput" accept=".json" hidden />
              <button class="btn btn-danger-soft btn-sm" id="resetSeedBtn">${connected ? "重新從試算表載入" : "重置回本地快照"}</button>
            </div>
            ${hasSheetLinks ? `
              <div style="display:flex;gap:10px;flex-wrap:wrap;font-size:12px;padding-top:6px;">
                ${store.config.publicCarpoolUrl ? `<a href="${esc(store.config.publicCarpoolUrl)}" target="_blank" rel="noopener">↗ 咚囧漢拼車進度</a>` : ""}
                ${store.config.publicBingbingUrl ? `<a href="${esc(store.config.publicBingbingUrl)}" target="_blank" rel="noopener">↗ 冰冰群進度</a>` : ""}
                ${store.config.privateMasterUrl ? `<a href="${esc(store.config.privateMasterUrl)}" target="_blank" rel="noopener">↗ 私人後台 ⭐️✨🌟💫</a>` : ""}
              </div>
            ` : ""}
          </div>
        </div>
      </div>

      <div class="panel">
        <div class="panel-header" style="flex-wrap:wrap;">
          <div class="deck-tabs">
            <button class="filter-pill ${ui.syncPreview === "dj" ? "active" : ""}" data-sync-prev="dj">咚囧漢・商品進度 <span class="pill-count">${pub.djItems.length}</span></button>
            <button class="filter-pill ${ui.syncPreview === "dj_buyers" ? "active" : ""}" data-sync-prev="dj_buyers">咚囧漢・車員核對總覽 <span class="pill-count">${pub.djBuyers.length}</span></button>
            <button class="filter-pill ${ui.syncPreview === "bb" ? "active" : ""}" data-sync-prev="bb">冰冰群・對外預覽 <span class="pill-count">${pub.bbSummary.length}</span></button>
          </div>
          <button class="btn btn-soft btn-sm" id="copyTsvBtn">${svgIcon("copy")}<span>複製表格</span></button>
        </div>
        ${ui.syncPreview === "dj_buyers" ? `
          <div class="control-deck-bottom" style="border-bottom:1px solid var(--border-tile);">
            <div class="search-box">
              <span class="search-icon">${svgIcon("search")}</span>
              <input id="syncPreviewSearch" type="search" placeholder="搜尋車員或通路核對..." value="${esc(ui.syncPreviewSearch)}" />
            </div>
          </div>
        ` : ""}
        <div class="table-wrap">
          ${ui.syncPreview === "dj" ? `
            <table class="data-table">
              <thead><tr><th>通路</th><th>來源</th><th class="center">目前進度</th><th class="center">二補</th><th>分類</th></tr></thead>
              <tbody>
                ${pub.djItems.map((r) => `
                  <tr>
                    <td><strong>${esc(r.name)}</strong></td>
                    <td>${esc(r.source)}</td>
                    <td class="center">${statusBadge(r.status)}</td>
                    <td class="center">${r.erbu === "需二補" ? `<span class="erbu-flag">需二補</span>` : `<span style="color:#CBD5E1;">免二補</span>`}</td>
                    <td>${esc(r.category)}</td>
                  </tr>
                `).join("")}
              </tbody>
            </table>
          ` : ui.syncPreview === "dj_buyers" ? `
            <table class="data-table">
              <thead><tr><th>車員</th><th>認領品項</th><th class="center">到貨／未到</th><th class="num">待收／內退</th><th class="num">二補</th><th class="num">包手</th><th class="num">預估應補</th></tr></thead>
              <tbody>
                ${filteredDjBuyers.length === 0 ? `
                  <tr><td colspan="7" class="center" style="color:var(--ink-secondary);padding:20px;">找不到符合「${esc(ui.syncPreviewSearch)}」的車員紀錄</td></tr>
                ` : filteredDjBuyers.map((b) => {
                  const itemLines = [];
                  if (b.arrivedItems.length) itemLines.push(`<div><strong>已到貨：</strong>${esc(b.arrivedItems.join("、"))}</div>`);
                  if (b.waitingItems.length) itemLines.push(`<div style="color:var(--ink-secondary);">未到貨：${esc(b.waitingItems.join("、"))}</div>`);
                  if (b.shippedItems.length) itemLines.push(`<div style="color:#94A3B8;">已出貨：${esc(b.shippedItems.join("、"))}</div>`);
                  const statusSummary = b.activeQty === 0
                    ? `<span class="badge badge-已出貨">已出清</span>`
                    : `${b.arrivedQty ? `<strong>已到 ${b.arrivedQty}</strong>` : `<span style="color:var(--ink-secondary);">已到 0</span>`}${b.waitingQty ? `<br><span style="font-size:11.5px;color:var(--ink-secondary);">未到 ${b.waitingQty}</span>` : ""}`;
                  const dueHtml = b.missingDueCount > 0 && b.dueTotal === 0
                    ? `<span style="color:var(--danger-fg);font-weight:700;font-size:12px;">缺套價</span>`
                    : b.dueTotal > 0
                    ? `<span style="color:var(--danger-fg);font-weight:700;">${fmtMoney(b.dueTotal)}</span>`
                    : b.dueTotal < 0
                    ? `<span style="color:var(--mint-fg);font-weight:700;">${fmtMoney(b.dueTotal)}</span>`
                    : "-";
                  const erbuSub = b.domTotal > 0 && b.intlTotal > 0
                    ? `<div style="font-size:10.5px;color:var(--ink-secondary);">境${b.domTotal}/國${b.intlTotal}</div>`
                    : "";
                  const pkgHtml = b.pkgFee
                    ? fmtMoney(b.pkgFee)
                    : (b.activeQty === 0 ? "-" : `<span style="font-size:11px;color:var(--ink-secondary);">出貨時$${pkgDefault}</span>`);
                  const totalColor = b.totalToPay > 0 ? "var(--danger-fg)" : b.totalToPay < 0 ? "var(--mint-fg)" : "";
                  return `
                    <tr>
                      <td style="white-space:nowrap;"><strong>${esc(b.buyer)}</strong></td>
                      <td style="font-size:12px;line-height:1.5;min-width:220px;">${itemLines.join("")}</td>
                      <td class="center" style="white-space:nowrap;">${statusSummary}</td>
                      <td class="num" style="white-space:nowrap;">${dueHtml}</td>
                      <td class="num" style="white-space:nowrap;">${b.erbuTotal ? `<strong>${fmtMoney(b.erbuTotal)}</strong>${erbuSub}` : "-"}</td>
                      <td class="num" style="white-space:nowrap;">${pkgHtml}</td>
                      <td class="num" style="white-space:nowrap;">
                        ${b.totalToPay !== 0 ? `<strong style="color:${totalColor};">${fmtMoney(b.totalToPay)}</strong>` : "-"}
                        ${b.missingDueCount > 0 ? `<div style="font-size:10.5px;color:var(--danger-fg);">含缺套價</div>` : ""}
                      </td>
                    </tr>
                  `;
                }).join("")}
              </tbody>
            </table>
          ` : `
            <table class="data-table">
              <thead><tr><th>誰</th><th class="center">總喊單</th><th class="center">已到貨</th><th class="num">境內二補</th><th class="num">國際二補</th><th class="num">二補總計</th><th>已到貨待領品項</th></tr></thead>
              <tbody>
                ${pub.bbSummary.map((b) => `
                  <tr>
                    <td><strong>${esc(b.buyer)}</strong></td>
                    <td class="center">${b.totalQty}</td>
                    <td class="center">${b.arrivedQty || "-"}</td>
                    <td class="num">${b.domTotal || "-"}</td>
                    <td class="num">${b.intlTotal || "-"}</td>
                    <td class="num" style="color:${b.erbuTotal ? "var(--danger-fg)" : ""};font-weight:${b.erbuTotal ? 700 : 400};">${b.erbuTotal || "-"}</td>
                    <td style="font-size:12px;color:var(--ink-secondary);">${esc(b.arrivedItems.join("、"))}</td>
                  </tr>
                `).join("")}
              </tbody>
            </table>
          `}
        </div>
      </div>
    `;

    const connForm = root.querySelector("#cloudConnectForm");
    if (connForm) {
      connForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const btn = root.querySelector("#cloudConnectBtn");
        btn.disabled = true;
        btn.textContent = "連線驗證中...";
        try {
          const fd = new FormData(connForm);
          await store.testAndConnect(fd.get("gasUrl"), fd.get("apiToken"));
          showToast("已成功連線並同步最新試算表資料");
        } catch (err) {
          showToast(err.message || "連線失敗");
        } finally {
          btn.disabled = false;
          btn.textContent = "連線並拉取最新資料";
        }
      });
    }
    const pullBtn = root.querySelector("#cloudPullBtn");
    if (pullBtn) {
      pullBtn.onclick = async () => {
        try {
          await store.pullFromCloud();
          showToast("已從 ⭐️✨🌟💫 拉取最新資料");
        } catch (err) {
          showToast(err.message || "拉取失敗");
        }
      };
    }
    const pushBtn = root.querySelector("#cloudPushBtn");
    if (pushBtn) {
      pushBtn.onclick = async () => {
        try {
          await store.pushToCloud();
          showToast("已寫回 ⭐️✨🌟💫");
        } catch (err) {
          showToast(err.message || "寫回失敗");
        }
      };
    }
    const magicBtn = root.querySelector("#copyMagicLinkBtn");
    if (magicBtn) {
      magicBtn.onclick = () => {
        const url = store.buildMagicSetupUrl();
        copyText(url, "已複製手機快速登入連結");
      };
    }
    const autoChk = root.querySelector("#autoSyncChk");
    if (autoChk) {
      autoChk.onchange = () => {
        store.saveConfig({ autoSync: autoChk.checked });
        showToast(autoChk.checked ? "已開啟自動同步" : "已改為手動同步");
      };
    }
    const pubBtn = root.querySelector("#cloudPushPublicBtn");
    if (pubBtn) {
      pubBtn.onclick = async () => {
        if (!confirm("確定要把目前「純進度預覽（不含成本／獲利）」發布到對外兩份公開試算表嗎？")) return;
        try {
          await store.pushPublicToCloud();
          showToast("已發布到兩份對外公開進度表");
        } catch (err) {
          showToast(err.message || "發布失敗");
        }
      };
    }
    const logoutBtn = root.querySelector("#cloudLogoutBtn");
    if (logoutBtn) {
      logoutBtn.onclick = () => {
        if (confirm("確定要登出此裝置並清除本機快取嗎？（不會影響 Google 試算表資料）")) {
          store.disconnectCloud(true);
          showToast("已安全登出此裝置");
        }
      };
    }

    root.querySelectorAll("[data-sync-prev]").forEach((btn) => {
      btn.onclick = () => { ui.syncPreview = btn.dataset.syncPrev; render(); };
    });
    wireSearchInput(root.querySelector("#syncPreviewSearch"), (v) => { ui.syncPreviewSearch = v; });
    root.querySelector("#copyTsvBtn").onclick = () => {
      let tsv = "";
      if (ui.syncPreview === "dj") {
        tsv = ["通路\t來源\t目前進度\t二補\t分類"]
          .concat(pub.djItems.map((r) => [r.name, r.source, r.status, r.erbu, r.category].join("\t")))
          .join("\n");
      } else if (ui.syncPreview === "dj_buyers") {
        tsv = ["車員\t總件數\t已到貨待出\t未到貨\t已到貨品項\t未到貨品項\t待收／內退\t境內二補\t國際二補\t包手\t預估應補"]
          .concat(filteredDjBuyers.map((b) => [
            b.buyer,
            b.totalQty,
            b.arrivedQty,
            b.waitingQty,
            b.arrivedItems.join("、"),
            b.waitingItems.join("、"),
            b.dueTotal || "",
            b.domTotal || "",
            b.intlTotal || "",
            b.pkgFee || "",
            b.totalToPay || "",
          ].join("\t")))
          .join("\n");
      } else {
        tsv = ["誰\t總喊單\t已到貨\t境內二補\t國際二補\t二補總計\t未付貨款\t已到貨待領品項"]
          .concat(pub.bbSummary.map((b) => [b.buyer, b.totalQty, b.arrivedQty, b.domTotal || "", b.intlTotal || "", b.erbuTotal || "", b.unpaidTotal || "", b.arrivedItems.join("、")].join("\t")))
          .join("\n");
      }
      copyText(tsv, "已複製 TSV 表格！直接到 Google 試算表貼上即可");
    };
    root.querySelector("#exportJsonBtn").onclick = () => {
      const blob = new Blob([store.exportJSON()], { type: "application/json;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `carpool-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast("已下載 JSON 備份檔");
    };
    root.querySelector("#importJsonBtn").onclick = () => root.querySelector("#importFileInput").click();
    root.querySelector("#importFileInput").onchange = async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        store.importJSON(text);
        showToast("已成功匯入備份檔", { undoable: true });
      } catch (err) {
        showToast(err.message || "匯入失敗");
      }
    };
    root.querySelector("#resetSeedBtn").onclick = async () => {
      const msg = connected
        ? "確定重新從 ⭐️✨🌟💫 拉取覆蓋目前畫面資料？（可立即復原）"
        : "確定重置回本地快照？（可立即復原）";
      if (confirm(msg)) {
        try {
          await store.resetToSeed();
          showToast(connected ? "已重新從試算表載入" : "已重置回本地快照", { undoable: true });
        } catch (err) {
          showToast(err.message || "重置失敗");
        }
      }
    };
  }

  // ---- Navigation & Master Render ----
  function switchTab(tab) {
    ui.tab = tab;
    render();
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  function updateBadges() {
    const unpaidCount = store.state.orders.filter((o) => o.payStatus === "未付").length;
    const atSellerCount = store.state.supplies.filter((s) => s.status === "賣家已收").length;

    const ub = document.getElementById("sbUnpaidBadge");
    if (ub) { ub.textContent = unpaidCount; ub.hidden = unpaidCount === 0; }
    const sb = document.getElementById("sbSupplyBadge");
    if (sb) { sb.textContent = atSellerCount; sb.hidden = atSellerCount === 0; }
    const md = document.getElementById("mbUnpaidDot");
    if (md) md.hidden = unpaidCount === 0;

    const dot = document.getElementById("syncDot");
    const stxt = document.getElementById("syncStatusText");
    const chip = document.getElementById("syncStatusChip");
    if (dot && stxt) {
      dot.classList.remove("local", "syncing", "error");
      let label = "雲端已同步";
      if (!store.isCloudConnected()) {
        dot.classList.add("local");
        label = "本機離線";
      } else if (store.syncStatus === "syncing") {
        dot.classList.add("syncing");
        label = "同步中...";
      } else if (store.syncStatus === "error") {
        dot.classList.add("error");
        label = "同步失敗";
      }
      stxt.textContent = label;
      if (chip) {
        chip.setAttribute("aria-label", label);
        chip.setAttribute("title", `${label}（點一下同步）`);
      }
    }

    document.querySelectorAll("[data-tab]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.tab === ui.tab);
    });
    const titles = {
      overview: "小哈比車車",
      supply: "貨源明細",
      shipping: "出貨 & 追款",
      orders: "訂單明細",
      sync: "同步 & 存檔",
    };
    const mt = document.getElementById("mobileHeaderTitle");
    if (mt) mt.textContent = titles[ui.tab] || "拼車管理";
  }

  function render() {
    updateBadges();
    const root = document.getElementById("mainContent");
    const previewLock = new URLSearchParams(location.search).get("previewLock") === "1";
    if (previewLock || store.needsSetup()) {
      closeDrawer();
      renderAuthGate(root);
      return;
    }
    document.body.classList.remove("auth-locked");
    if (ui.tab === "overview") renderOverview(root);
    else if (ui.tab === "supply") renderSupply(root);
    else if (ui.tab === "shipping") renderShipping(root);
    else if (ui.tab === "orders") renderOrders(root);
    else if (ui.tab === "sync") renderSync(root);

    if (ui.activeDrawerItem) {
      renderDrawer();
    }
  }

  document.querySelectorAll("[data-tab]").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  });
  const qab = document.getElementById("quickAddBtn");
  if (qab) qab.addEventListener("click", openQuickAddChooser);
  const sqab = document.getElementById("sbQuickAddBtn");
  if (sqab) sqab.addEventListener("click", openQuickAddChooser);
  const mqab = document.getElementById("mobileQuickAddBtn");
  if (mqab) mqab.addEventListener("click", openQuickAddChooser);

  const syncChip = document.getElementById("syncStatusChip");
  if (syncChip) {
    syncChip.addEventListener("click", async () => {
      if (!store.isCloudConnected()) {
        switchTab("sync");
        return;
      }
      try {
        await store.pullFromCloud();
        showToast("已同步最新試算表資料");
      } catch (err) {
        showToast(err.message || "同步失敗");
        switchTab("sync");
      }
    });
  }

  store.subscribe(() => {
    if (isImeComposing) {
      pendingRenderAfterIme = true;
      updateBadges();
      return;
    }
    render();
  });

  async function boot() {
    const consumedMagic = store.tryConsumeMagicSetupHash();
    if (consumedMagic) {
      render();
      try {
        await store.pullFromCloud();
        showToast("已自動連線並同步最新試算表資料");
      } catch (err) {
        showToast(err.message || "快速登入失敗，請檢查連結或密碼");
      }
      return;
    }

    if (store.isCloudConnected()) {
      render(); // Instant render from local cache
      store.pullFromCloud().catch(() => {
        // Keep cached view usable offline; header chip shows error dot
      });
      return;
    }

    await store.loadLocalSeedIfAvailable();
    render();
  }

  boot();
})();
