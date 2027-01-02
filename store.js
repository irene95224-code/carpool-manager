/* store.js — LocalStorage state store + exact community-first waterfall logic */
(function () {
  const STORAGE_KEY = "carpool_manager_v1";
  const CONFIG_KEY = "carpool_manager_config_v1";

  const STATUS_ORDER = [
    "已到貨",
    "部分到貨",
    "集運處理中",
    "賣家處理中",
    "已下單",
    "已喊單",
    "已發貨完畢",
    "-",
  ];

  const SUPPLY_STATUSES = [
    "已喊單",
    "已下單",
    "賣家已收",
    "已申請在路上",
    "已到貨",
  ];

  const SUPPLIERS = ["🐑", "呼呼睡", "冰團子", "Nitzanit", "閑魚", "其他"];
  const CHANNELS = ["社群", "冰冰群", "koca", "自留"];
  const PAY_STATUSES = ["已付", "貨付", "未付", "免付"];
  const SHIP_STATUSES = ["未出貨", "單筆已到", "已下單", "已出貨"];
  const ZB1_SET_MEMBERS = ["彬", "來", "雄", "修", "旭"];
  const CATEGORIES = ["ZB1", "彬solo簽售特典", "彬solo預售", "彬solo其他", "雜誌 / 週邊", "其他"];

  function parseSetConfig(note) {
    const raw = String(note || "");
    const members = {};
    ZB1_SET_MEMBERS.forEach((m) => {
      members[m] = { qty: 0, price: null };
    });
    const match = raw.match(/\[套組:([^\]]*)\]/);
    let enabled = false;
    if (match) {
      enabled = true;
      const body = String(match[1] || "").trim();
      if (body) {
        body.split(",").forEach((tok) => {
          const t = tok.trim();
          const m = t.match(/^(彬|來|雄|修|旭)(?:\*(\d+))?(?:=(\d+(?:\.\d+)?))?$/);
          if (!m) return;
          const mem = m[1];
          const qty = m[2] !== undefined ? Number(m[2]) : 1;
          const price = m[3] !== undefined ? Number(m[3]) : null;
          members[mem] = {
            qty: Number.isFinite(qty) && qty >= 0 ? Math.floor(qty) : 0,
            price: Number.isFinite(price) ? price : null,
          };
        });
      }
    }
    const cleanNote = raw.replace(/\s*\[套組:[^\]]*\]\s*/g, " ").trim();
    return { enabled, members, cleanNote };
  }

  function encodeSetNote(cleanNote, setConfig) {
    const clean = String(cleanNote || "").replace(/\s*\[套組:[^\]]*\]\s*/g, " ").trim();
    if (!setConfig || !setConfig.enabled) return clean;
    const tokens = [];
    ZB1_SET_MEMBERS.forEach((m) => {
      const entry = setConfig.members && setConfig.members[m];
      if (!entry) return;
      const q = Math.floor(Number(entry.qty) || 0);
      if (q <= 0) return;
      const p = toNumOrNull(entry.price);
      if (q === 1) {
        tokens.push(p !== null ? `${m}=${p}` : m);
      } else {
        tokens.push(p !== null ? `${m}*${q}=${p}` : `${m}*${q}`);
      }
    });
    const tag = `[套組:${tokens.join(",")}]`;
    return clean ? `${clean} ${tag}` : tag;
  }

  function isZb1SetItem(item) {
    return Boolean(item && String(item.category || "").trim() === "ZB1" && parseSetConfig(item.note).enabled);
  }

  function extractOrderMembers(spec) {
    const s = String(spec || "");
    return ZB1_SET_MEMBERS.filter((m) => s.includes(m));
  }

  function orderMemberUnitQty(order, matchedMembers) {
    if (!matchedMembers || matchedMembers.length === 0) return 0;
    if (matchedMembers.length === 1) return Math.max(1, Number(order.qty) || 1);
    const q = Math.max(1, Number(order.qty) || matchedMembers.length);
    return q >= matchedMembers.length * 2 ? Math.round(q / matchedMembers.length) : 1;
  }

  function deepClone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function makeId(prefix) {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  }

  function toNumOrNull(val) {
    if (val === null || val === undefined || val === "") return null;
    const s = String(val).replace(/,/g, "").trim();
    if (s === "" || s === "-") return null;
    const n = Number(s);
    return Number.isFinite(n) ? n : null;
  }

  function statusRank(st) {
    const idx = STATUS_ORDER.indexOf(st);
    return idx === -1 ? 99 : idx;
  }

  function emptyState() {
    return {
      meta: {
        projectName: "小哈比車車",
        exchangeRate: 4.73,
        defaultPkgFee: 20,
        version: 1,
      },
      items: [],
      supplies: [],
      orders: [],
    };
  }

  function toBase64Url(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = "";
    for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  }

  function fromBase64Url(b64u) {
    const b64 = b64u.replace(/-/g, "+").replace(/_/g, "/");
    const padded = b64 + "===".slice((b64.length + 3) % 4);
    const bin = atob(padded);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  function isLocalHost() {
    return (
      typeof location !== "undefined" &&
      (location.hostname === "localhost" || location.hostname === "127.0.0.1")
    );
  }

  class CarpoolStore {
    constructor() {
      this.state = this.loadState();
      this.config = this.loadConfig();
      this.undoSnapshot = null;
      this.listeners = new Set();
      this.syncStatus = this.isCloudConnected() ? "synced" : "local";
      this.lastError = "";
      this._pushTimer = null;
    }

    loadState() {
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && Array.isArray(parsed.items) && Array.isArray(parsed.supplies) && Array.isArray(parsed.orders)) {
            return parsed;
          }
        }
      } catch (err) {
        console.warn("Failed to load localStorage state:", err);
      }
      return window.SEED_DATA ? deepClone(window.SEED_DATA) : emptyState();
    }

    loadConfig() {
      const defaults = {
        gasUrl: "",
        apiToken: "",
        autoSync: true,
        offlineDemoMode: false,
        publicCarpoolUrl: "",
        publicBingbingUrl: "",
        privateMasterUrl: "",
        lastSyncAt: null,
      };
      try {
        const raw = localStorage.getItem(CONFIG_KEY);
        if (raw) {
          return { ...defaults, ...JSON.parse(raw) };
        }
      } catch (err) {
        console.warn("Failed to load config:", err);
      }
      return defaults;
    }

    isCloudConnected() {
      return Boolean(this.config.gasUrl && this.config.apiToken);
    }

    needsSetup() {
      return !this.isCloudConnected() && !this.config.offlineDemoMode && this.state.items.length === 0;
    }

    async loadLocalSeedIfAvailable() {
      if (!isLocalHost() || this.isCloudConnected() || this.state.items.length > 0) {
        return false;
      }
      try {
        const res = await fetch("./seed-data.local.json", { cache: "no-store" });
        if (!res.ok) return false;
        const parsed = await res.json();
        if (parsed && Array.isArray(parsed.items) && Array.isArray(parsed.supplies) && Array.isArray(parsed.orders)) {
          this.state = parsed;
          this.persist();
          this.syncStatus = "local";
          this.emit();
          return true;
        }
      } catch {
        // Local seed file not present; ignore cleanly
      }
      return false;
    }

    saveConfig(patch) {
      this.config = { ...this.config, ...patch };
      localStorage.setItem(CONFIG_KEY, JSON.stringify(this.config));
      if (!this.isCloudConnected()) {
        this.syncStatus = "local";
      }
      this.emit();
    }

    persist() {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
      } catch (err) {
        console.error("Failed to save state:", err);
      }
    }

    subscribe(fn) {
      this.listeners.add(fn);
      return () => this.listeners.delete(fn);
    }

    emit() {
      this.listeners.forEach((fn) => fn(this.state));
    }

    setSyncStatus(status, error = "") {
      this.syncStatus = status;
      this.lastError = error;
      this.emit();
    }

    scheduleAutoPush() {
      if (!this.isCloudConnected() || !this.config.autoSync) return;
      if (this._pushTimer) clearTimeout(this._pushTimer);
      this.syncStatus = "syncing";
      this._pushTimer = setTimeout(() => {
        this._pushTimer = null;
        this.pushToCloud().catch(() => {
          // Error state already captured on store.syncStatus & store.lastError
        });
      }, 1200);
    }

    async testAndConnect(gasUrl, apiToken) {
      const cleanUrl = String(gasUrl || "").trim();
      const cleanToken = String(apiToken || "").trim();
      if (!cleanUrl || !cleanUrl.startsWith("https://")) {
        throw new Error("請輸入有效的 https:// Apps Script 網頁應用程式網址");
      }
      if (!cleanToken) {
        throw new Error("請輸入你的專屬存取密碼（API_TOKEN）");
      }
      const prevConfig = { ...this.config };
      this.config = {
        ...this.config,
        gasUrl: cleanUrl,
        apiToken: cleanToken,
        offlineDemoMode: false,
      };
      try {
        await this.pullFromCloud();
        localStorage.setItem(CONFIG_KEY, JSON.stringify(this.config));
        return true;
      } catch (err) {
        this.config = prevConfig;
        this.syncStatus = this.isCloudConnected() ? "error" : "local";
        this.lastError = err.message || String(err);
        this.emit();
        throw err;
      }
    }

    async pullFromCloud() {
      if (!this.isCloudConnected()) {
        throw new Error("尚未設定雲端同步網址與密碼");
      }
      this.setSyncStatus("syncing");
      try {
        const sep = this.config.gasUrl.includes("?") ? "&" : "?";
        const url = `${this.config.gasUrl}${sep}action=pull&token=${encodeURIComponent(this.config.apiToken)}`;
        const res = await fetch(url, { method: "GET", cache: "no-store" });
        const json = await res.json();
        if (!json || !json.ok) {
          throw new Error((json && json.error) || "雲端讀取失敗，請檢查網址與密碼");
        }
        if (!json.state || !Array.isArray(json.state.items)) {
          throw new Error("雲端回傳格式不正確，請確認 Apps Script 已貼上新版程式碼");
        }
        if (this.state.items.length > 0) this.snapshotForUndo();
        this.state = json.state;
        this.persist();
        const links = json.links || {};
        this.config = {
          ...this.config,
          publicCarpoolUrl: links.publicCarpoolUrl || this.config.publicCarpoolUrl || "",
          publicBingbingUrl: links.publicBingbingUrl || this.config.publicBingbingUrl || "",
          privateMasterUrl: links.privateMasterUrl || this.config.privateMasterUrl || "",
          lastSyncAt: json.syncedAt || new Date().toISOString(),
          offlineDemoMode: false,
        };
        localStorage.setItem(CONFIG_KEY, JSON.stringify(this.config));
        this.setSyncStatus("synced");
        return json;
      } catch (err) {
        this.setSyncStatus("error", err.message || "連線失敗");
        throw err;
      }
    }

    async pushToCloud() {
      if (!this.isCloudConnected()) {
        throw new Error("尚未設定雲端同步網址與密碼");
      }
      this.setSyncStatus("syncing");
      try {
        const res = await fetch(this.config.gasUrl, {
          method: "POST",
          headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify({
            token: this.config.apiToken,
            action: "pushMaster",
            state: this.state,
          }),
        });
        const json = await res.json();
        if (!json || !json.ok) {
          throw new Error((json && json.error) || "寫回試算表失敗");
        }
        this.config = {
          ...this.config,
          lastSyncAt: json.syncedAt || new Date().toISOString(),
        };
        localStorage.setItem(CONFIG_KEY, JSON.stringify(this.config));
        this.setSyncStatus("synced");
        return json;
      } catch (err) {
        this.setSyncStatus("error", err.message || "同步失敗");
        throw err;
      }
    }

    async pushPublicToCloud() {
      if (!this.isCloudConnected()) {
        throw new Error("尚未設定雲端同步網址與密碼");
      }
      this.setSyncStatus("syncing");
      try {
        const res = await fetch(this.config.gasUrl, {
          method: "POST",
          headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify({
            token: this.config.apiToken,
            action: "pushPublic",
            payload: this.getPublicPreviewData(),
          }),
        });
        const json = await res.json();
        if (!json || !json.ok) {
          throw new Error((json && json.error) || "發布對外公告失敗");
        }
        this.config = {
          ...this.config,
          lastSyncAt: json.syncedAt || new Date().toISOString(),
        };
        localStorage.setItem(CONFIG_KEY, JSON.stringify(this.config));
        this.setSyncStatus("synced");
        return json;
      } catch (err) {
        this.setSyncStatus("error", err.message || "發布失敗");
        throw err;
      }
    }

    disconnectCloud(clearLocalData = true) {
      if (this._pushTimer) {
        clearTimeout(this._pushTimer);
        this._pushTimer = null;
      }
      this.config = {
        gasUrl: "",
        apiToken: "",
        autoSync: true,
        offlineDemoMode: false,
        publicCarpoolUrl: "",
        publicBingbingUrl: "",
        privateMasterUrl: "",
        lastSyncAt: null,
      };
      localStorage.removeItem(CONFIG_KEY);
      if (clearLocalData) {
        this.state = emptyState();
        this.undoSnapshot = null;
        localStorage.removeItem(STORAGE_KEY);
      }
      this.setSyncStatus("local");
    }

    enterOfflineDemo() {
      this.saveConfig({ offlineDemoMode: true });
    }

    buildMagicSetupUrl() {
      if (!this.isCloudConnected()) return "";
      const payload = JSON.stringify({
        gasUrl: this.config.gasUrl,
        apiToken: this.config.apiToken,
      });
      const encoded = toBase64Url(payload);
      return `${location.origin}${location.pathname}#setup=${encoded}`;
    }

    tryConsumeMagicSetupHash() {
      if (typeof location === "undefined" || !location.hash.startsWith("#setup=")) {
        return false;
      }
      const raw = location.hash.slice("#setup=".length);
      try {
        history.replaceState(null, "", location.pathname + location.search);
      } catch {
        // Ignore history restriction if any
      }
      try {
        const parsed = JSON.parse(fromBase64Url(raw));
        if (parsed && parsed.gasUrl && parsed.apiToken) {
          this.config = {
            ...this.config,
            gasUrl: String(parsed.gasUrl).trim(),
            apiToken: String(parsed.apiToken).trim(),
            offlineDemoMode: false,
          };
          localStorage.setItem(CONFIG_KEY, JSON.stringify(this.config));
          return true;
        }
      } catch (err) {
        console.warn("Invalid setup hash:", err);
      }
      return false;
    }

    snapshotForUndo() {
      this.undoSnapshot = deepClone(this.state);
    }

    canUndo() {
      return this.undoSnapshot !== null;
    }

    undo() {
      if (!this.undoSnapshot) return false;
      this.state = this.undoSnapshot;
      this.undoSnapshot = null;
      this.persist();
      this.scheduleAutoPush();
      this.emit();
      return true;
    }

    getExchangeRate() {
      return this.state.meta?.exchangeRate || 4.73;
    }

    getPkgFee() {
      return this.state.meta?.defaultPkgFee ?? 20;
    }

    // ---- Computations ----
    computeItemStats(itemName) {
      const item = this.state.items.find((it) => it.name === itemName) || {
        name: itemName,
        erbu: "免二補",
        source: "",
        category: "",
        note: "",
        groupPrice: null,
        socialPrice: null,
      };
      const supplies = this.state.supplies.filter((s) => s.itemName === itemName);
      const orders = this.state.orders.filter((o) => o.itemName === itemName);
      const rate = this.getExchangeRate();

      const totalSupply = supplies.reduce((acc, s) => acc + (Number(s.qty) || 0), 0);
      const arrived = supplies
        .filter((s) => s.status === "已到貨")
        .reduce((acc, s) => acc + (Number(s.qty) || 0), 0);
      const inTransit = supplies
        .filter((s) => s.status === "已申請在路上")
        .reduce((acc, s) => acc + (Number(s.qty) || 0), 0);
      const atSeller = supplies
        .filter((s) => s.status === "賣家已收")
        .reduce((acc, s) => acc + (Number(s.qty) || 0), 0);
      const ordered = supplies
        .filter((s) => s.status === "已下單")
        .reduce((acc, s) => acc + (Number(s.qty) || 0), 0);
      const requested = supplies
        .filter((s) => s.status === "已喊單")
        .reduce((acc, s) => acc + (Number(s.qty) || 0), 0);

      // Cumulative quantities matching Google Sheets LET waterfall formulas
      const arr = arrived;
      const way = arr + inTransit;
      const sel = way + atSeller;
      const ord = sel + ordered;

      const grpQty = orders
        .filter((o) => o.channel === "冰冰群")
        .reduce((acc, o) => acc + (Number(o.qty) || 0), 0);
      const socQty = orders
        .filter((o) => o.channel === "社群" || o.channel === "koca")
        .reduce((acc, o) => acc + (Number(o.qty) || 0), 0);
      const remaining = totalSupply > 0 ? totalSupply - grpQty - socQty : null;

      const socUnshipped = orders
        .filter((o) => (o.channel === "社群" || o.channel === "koca") && o.shipStatus !== "已出貨")
        .reduce((acc, o) => acc + (Number(o.qty) || 0), 0);
      const grpUnshipped = orders
        .filter((o) => o.channel === "冰冰群" && o.shipStatus !== "已出貨")
        .reduce((acc, o) => acc + (Number(o.qty) || 0), 0);
      const shippedQty = orders
        .filter((o) => o.channel !== "自留" && o.shipStatus === "已出貨")
        .reduce((acc, o) => acc + (Number(o.qty) || 0), 0);
      const unshippedBuyerQty = socUnshipped + grpUnshipped;
      const onHandTotal = Math.max(0, arr - shippedQty);
      const onHandBuyerQty = Math.min(onHandTotal, unshippedBuyerQty);
      const onHandSelfQty = Math.max(0, onHandTotal - onHandBuyerQty);

      // Community-first waterfall
      let socStatus = "-";
      if (socQty > 0) {
        if (socUnshipped === 0) socStatus = "已發貨完畢";
        else if (arr >= socQty) socStatus = "已到貨";
        else if (arr > 0) socStatus = "部分到貨";
        else if (way >= socQty) socStatus = "集運處理中";
        else if (sel >= socQty) socStatus = "賣家處理中";
        else if (ord >= socQty) socStatus = "已下單";
        else if (totalSupply > 0) socStatus = "已喊單";
      }

      const need = socQty + grpQty;
      let grpStatus = "-";
      if (grpQty > 0) {
        if (grpUnshipped === 0) grpStatus = "已發貨完畢";
        else if (arr >= need) grpStatus = "已到貨";
        else if (arr > socQty) grpStatus = "部分到貨";
        else if (way >= need) grpStatus = "集運處理中";
        else if (sel >= need) grpStatus = "賣家處理中";
        else if (ord >= need) grpStatus = "已下單";
        else if (totalSupply > 0) grpStatus = "已喊單";
      }

      const bestRank = Math.min(statusRank(socStatus), statusRank(grpStatus));

      // Self-keep (自留) tracking: after 社群 & 冰冰群 priority
      const selfOrderQty = orders
        .filter((o) => o.channel === "自留")
        .reduce((acc, o) => acc + (Number(o.qty) || 0), 0);
      const selfQty = Math.max(selfOrderQty, remaining !== null && remaining > 0 ? remaining : 0);
      const selfArrivedQty = selfQty > 0 ? Math.min(selfQty, Math.max(0, arr - need)) : 0;
      let selfStatus = "-";
      if (selfQty > 0) {
        const selfNeed = need + selfQty;
        if (arr >= selfNeed) selfStatus = "已到貨";
        else if (arr > need) selfStatus = "部分到貨";
        else if (way >= selfNeed) selfStatus = "集運處理中";
        else if (sel >= selfNeed) selfStatus = "賣家處理中";
        else if (ord >= selfNeed) selfStatus = "已下單";
        else if (totalSupply > 0) selfStatus = "已喊單";
      }
      const selfRank = statusRank(selfStatus);

      // Sales / Cost / Profit
      const hasAnyPrice = item.groupPrice !== null || item.socialPrice !== null;
      const sales = hasAnyPrice
        ? grpQty * (item.groupPrice || 0) + socQty * (item.socialPrice || 0)
        : null;
      const costRaw = supplies.reduce((acc, s) => {
        if (s.rmbPrice === null || s.rmbPrice === undefined || s.rmbPrice === "") return acc;
        return acc + Math.round(Number(s.qty) * Number(s.rmbPrice) * rate * 10) / 10;
      }, 0);
      const cost = costRaw > 0 ? Math.round(costRaw * 10) / 10 : null;
      const profit = sales !== null && cost !== null ? Math.round((sales - cost) * 10) / 10 : null;

      // Supplier tracking text
      const pendingSupplies = supplies.filter((s) => s.status !== "已到貨");
      const supplySummary =
        totalSupply === 0
          ? ""
          : arr >= totalSupply
          ? "全到"
          : pendingSupplies.map((s) => `${s.supplier}${s.qty}(${s.status})`).join("、");

      const canFulfillSocialNow =
        socQty > 0 && arr >= socQty && socStatus !== "已發貨完畢";

      return {
        item,
        supplies,
        orders,
        totalSupply,
        arrived,
        inTransit,
        atSeller,
        ordered,
        requested,
        grpQty,
        socQty,
        remaining,
        socUnshipped,
        grpUnshipped,
        shippedQty,
        onHandTotal,
        onHandBuyerQty,
        onHandSelfQty,
        socStatus,
        grpStatus,
        bestRank,
        selfOrderQty,
        selfQty,
        selfArrivedQty,
        selfStatus,
        selfRank,
        sales,
        cost,
        profit,
        pendingSupplies,
        supplySummary,
        canFulfillSocialNow,
      };
    }

    getAllItemStatsMap() {
      const map = new Map();
      for (const it of this.state.items) {
        map.set(it.name, this.computeItemStats(it.name));
      }
      return map;
    }

    getSortedItemStats() {
      return this.state.items
        .map((it) => this.computeItemStats(it.name))
        .sort((a, b) => {
          if (a.bestRank !== b.bestRank) return a.bestRank - b.bestRank;
          return a.item.name.localeCompare(b.item.name, "zh-Hant");
        });
    }

    effectiveOrderProgress(order, statsMap) {
      if (order.shipStatus === "已出貨") return "已出貨";
      if (order.shipStatus === "單筆已到") return "已到貨";
      const st = statsMap ? statsMap.get(order.itemName) : this.computeItemStats(order.itemName);
      if (!st) return "-";
      return order.channel === "冰冰群" ? st.grpStatus : st.socStatus;
    }

    parseSetConfig(note) {
      return parseSetConfig(note);
    }

    encodeSetNote(cleanNote, setConfig) {
      return encodeSetNote(cleanNote, setConfig);
    }

    isZb1SetItem(item) {
      return isZb1SetItem(item);
    }

    extractOrderMembers(spec) {
      return extractOrderMembers(spec);
    }

    computeSetMemberPrice(itemName, members) {
      const item = this.state.items.find((it) => it.name === itemName);
      if (!isZb1SetItem(item) || !Array.isArray(members) || members.length === 0) {
        return { total: null, pricedCount: 0, missingCount: Array.isArray(members) ? members.length : 0, allPriced: false };
      }
      const cfg = parseSetConfig(item.note);
      let sum = 0;
      let pricedCount = 0;
      members.forEach((m) => {
        const entry = cfg.members[m];
        if (entry && entry.price !== null && entry.price !== undefined) {
          sum += Number(entry.price);
          pricedCount += 1;
        }
      });
      return {
        total: pricedCount > 0 ? Math.round(sum * 10) / 10 : null,
        pricedCount,
        missingCount: members.length - pricedCount,
        allPriced: members.length > 0 && pricedCount === members.length,
      };
    }

    computeSetBoard(itemName) {
      const item = this.state.items.find((it) => it.name === itemName);
      if (!isZb1SetItem(item)) return null;
      const cfg = parseSetConfig(item.note);
      const orders = this.state.orders.filter((o) => o.itemName === itemName);
      const rowMap = new Map();
      const rows = ZB1_SET_MEMBERS.map((member) => {
        const entry = cfg.members[member] || { qty: 0, price: null };
        const row = {
          member,
          boughtQty: entry.qty,
          price: entry.price,
          soldQty: 0,
          buyers: [],
          selfQty: 0,
          selfOrderIds: [],
          remainingQty: 0,
          overSold: false,
          status: "未買",
        };
        rowMap.set(member, row);
        return row;
      });

      let unassignedCount = 0;
      orders.forEach((o) => {
        const ms = extractOrderMembers(o.spec);
        if (ms.length === 0) {
          unassignedCount += 1;
          return;
        }
        const perM = orderMemberUnitQty(o, ms);
        ms.forEach((m) => {
          const row = rowMap.get(m);
          if (!row) return;
          if (o.channel === "自留") {
            row.selfQty += perM;
            row.selfOrderIds.push(o.id);
          } else {
            row.soldQty += perM;
            row.buyers.push({
              id: o.id,
              buyer: o.buyer,
              channel: o.channel,
              qty: perM,
              shipped: o.shipStatus === "已出貨",
            });
          }
        });
      });

      let totalBought = 0;
      let totalSold = 0;
      let totalSelf = 0;
      let totalRemaining = 0;
      rows.forEach((row) => {
        row.remainingQty = Math.max(0, row.boughtQty - row.soldQty - row.selfQty);
        row.overSold = row.soldQty + row.selfQty > row.boughtQty;
        if (row.boughtQty === 0 && row.soldQty === 0 && row.selfQty === 0) {
          row.status = "未買";
        } else if (row.remainingQty > 0) {
          row.status = "待出";
        } else if (row.soldQty > 0 && row.selfQty > 0) {
          row.status = "已售／自留";
        } else if (row.soldQty > 0) {
          row.status = "已售";
        } else if (row.selfQty > 0) {
          row.status = "自留";
        } else {
          row.status = "待出";
        }
        totalBought += row.boughtQty;
        totalSold += row.soldQty;
        totalSelf += row.selfQty;
        totalRemaining += row.remainingQty;
      });

      return {
        enabled: true,
        rows,
        totalBought,
        totalSold,
        totalSelf,
        totalRemaining,
        unassignedCount,
      };
    }

    toggleSetMemberSelf(itemName, member) {
      const existing = this.state.orders.find((o) => {
        if (o.itemName !== itemName || o.channel !== "自留") return false;
        const ms = extractOrderMembers(o.spec);
        return ms.length === 1 && ms[0] === member;
      });
      if (existing) {
        this.deleteOrder(existing.id);
        return { action: "removed", orderId: existing.id };
      }
      const created = this.addOrder({
        itemName,
        channel: "自留",
        buyer: "自留",
        qty: 1,
        payStatus: "免付",
        spec: member,
      });
      return { action: "added", orderId: created.id };
    }

    getEffectiveDue(order, statsMap) {
      if (order.due !== null && order.due !== undefined && order.due !== "") {
        return { amount: Number(order.due), source: "manual", unitPrice: null };
      }
      if (order.payStatus === "未付" || order.payStatus === "貨付") {
        const st = statsMap ? statsMap.get(order.itemName) : null;
        const item = st ? st.item : this.state.items.find((it) => it.name === order.itemName);
        if (isZb1SetItem(item)) {
          const ms = extractOrderMembers(order.spec);
          if (ms.length > 0) {
            const cfg = parseSetConfig(item.note);
            const allPriced = ms.every((m) => cfg.members[m] && cfg.members[m].price !== null && cfg.members[m].price !== undefined);
            if (allPriced) {
              const sum = ms.reduce((acc, m) => acc + Number(cfg.members[m].price), 0);
              const perM = orderMemberUnitQty(order, ms);
              return {
                amount: Math.round(sum * perM * 10) / 10,
                source: "auto",
                unitPrice: null,
              };
            }
          }
        }
        const unitPrice = item
          ? order.channel === "冰冰群"
            ? item.groupPrice
            : item.socialPrice
          : null;
        if (unitPrice !== null && unitPrice !== undefined && unitPrice !== "") {
          const qty = Number(order.qty) || 1;
          return {
            amount: Math.round(Number(unitPrice) * qty * 10) / 10,
            source: "auto",
            unitPrice: Number(unitPrice),
          };
        }
        return { amount: null, source: "missing", unitPrice: null };
      }
      return { amount: 0, source: "none", unitPrice: null };
    }

    getUnpaidOrders(statsMap) {
      const map = statsMap || this.getAllItemStatsMap();
      return this.state.orders
        .filter((o) => o.payStatus === "未付")
        .map((o) => {
          const dueInfo = this.getEffectiveDue(o, map);
          return {
            ...o,
            progress: this.effectiveOrderProgress(o, map),
            effectiveDue: dueInfo.amount,
            dueSource: dueInfo.source,
            missingAmount: dueInfo.source === "missing",
          };
        });
    }

    getBingbingSummary(statsMap) {
      const map = statsMap || this.getAllItemStatsMap();
      const byBuyer = new Map();
      for (const o of this.state.orders) {
        if (o.channel !== "冰冰群" || !o.buyer) continue;
        if (!byBuyer.has(o.buyer)) {
          byBuyer.set(o.buyer, {
            buyer: o.buyer,
            totalQty: 0,
            arrivedQty: 0,
            arrivedItems: [],
            arrivedOrderIds: [],
            domTotal: 0,
            intlTotal: 0,
            erbuTotal: 0,
            erbuOrders: [],
            unpaidTotal: 0,
            unpaidMissingCount: 0,
            unpaidOrders: [],
            unarrivedQty: 0,
          });
        }
        const entry = byBuyer.get(o.buyer);
        const prog = this.effectiveOrderProgress(o, map);
        const qty = Number(o.qty) || 0;
        entry.totalQty += qty;

        if (prog === "已到貨" && o.shipStatus !== "已出貨") {
          entry.arrivedQty += qty;
          entry.arrivedItems.push(o.itemName);
          entry.arrivedOrderIds.push(o.id);
        } else if (prog !== "已到貨" && prog !== "已發貨完畢" && prog !== "已出貨") {
          entry.unarrivedQty += qty;
        }

        const dom = Number(o.domShipping) || 0;
        const intl = Number(o.intlShipping) || 0;
        if (dom > 0 || intl > 0) {
          entry.domTotal += dom;
          entry.intlTotal += intl;
          entry.erbuTotal += dom + intl;
          entry.erbuOrders.push(o);
        }

        if (o.payStatus === "未付") {
          const dueInfo = this.getEffectiveDue(o, map);
          if (dueInfo.amount !== null) entry.unpaidTotal += dueInfo.amount;
          if (dueInfo.source === "missing") entry.unpaidMissingCount += 1;
          entry.unpaidOrders.push({
            ...o,
            effectiveDue: dueInfo.amount,
            dueSource: dueInfo.source,
          });
        }
      }
      return Array.from(byBuyer.values()).sort((a, b) => {
        if (b.erbuTotal !== a.erbuTotal) return b.erbuTotal - a.erbuTotal;
        if (b.arrivedQty !== a.arrivedQty) return b.arrivedQty - a.arrivedQty;
        return a.buyer.localeCompare(b.buyer, "zh-Hant");
      });
    }

    getSocialShippingSummary(statsMap) {
      const map = statsMap || this.getAllItemStatsMap();
      const pkgDefault = this.getPkgFee();
      const buyersReady = new Set();

      for (const o of this.state.orders) {
        if ((o.channel === "社群" || o.channel === "koca") && o.buyer && o.shipStatus !== "已出貨") {
          const prog = this.effectiveOrderProgress(o, map);
          if (prog === "已到貨" || prog === "已發貨完畢") {
            buyersReady.add(o.buyer);
          }
        }
      }

      const list = [];
      for (const buyer of buyersReady) {
        const buyerOrders = this.state.orders.filter(
          (o) => (o.channel === "社群" || o.channel === "koca") && o.buyer === buyer
        );
        const readyOrders = buyerOrders.filter((o) => {
          if (o.shipStatus === "已出貨") return false;
          const prog = this.effectiveOrderProgress(o, map);
          return prog === "已到貨" || prog === "已發貨完畢";
        });
        const qty = readyOrders.reduce((acc, o) => acc + (Number(o.qty) || 0), 0);
        let missingDueCount = 0;
        const netDue = readyOrders.reduce((acc, o) => {
          const d = this.getEffectiveDue(o, map);
          if (d.source === "missing") missingDueCount += 1;
          return acc + (d.amount || 0);
        }, 0);
        const erbu = buyerOrders.reduce(
          (acc, o) => acc + (Number(o.domShipping) || 0) + (Number(o.intlShipping) || 0),
          0
        );
        const pkgFee = buyer === "koca" ? 0 : qty > 0 ? pkgDefault : 0;
        const waitingUnarrivedQty = buyerOrders
          .filter((o) => {
            if (o.channel !== "社群") return false;
            const prog = this.effectiveOrderProgress(o, map);
            return prog !== "已到貨" && prog !== "已發貨完畢" && prog !== "已出貨";
          })
          .reduce((acc, o) => acc + (Number(o.qty) || 0), 0);

        list.push({
          buyer,
          qty,
          items: readyOrders.map((o) => o.itemName),
          readyOrders,
          pkgFee,
          netDue,
          missingDueCount,
          erbu,
          grandTotal: pkgFee + netDue + erbu,
          waitingUnarrivedQty,
        });
      }

      return list.sort((a, b) => {
        if (b.grandTotal !== a.grandTotal) return b.grandTotal - a.grandTotal;
        if (b.qty !== a.qty) return b.qty - a.qty;
        return a.buyer.localeCompare(b.buyer, "zh-Hant");
      });
    }

    getPublicPreviewData() {
      const statsMap = this.getAllItemStatsMap();
      const djItems = this.state.items
        .map((it) => statsMap.get(it.name))
        .filter((st) => st && st.socStatus !== "-" && st.orders.some((o) => o.channel === "社群" && String(o.buyer || "").trim().toLowerCase() !== "koca"))
        .sort((a, b) => {
          const rA = statusRank(a.socStatus);
          const rB = statusRank(b.socStatus);
          if (rA !== rB) return rA - rB;
          return a.item.name.localeCompare(b.item.name, "zh-Hant");
        })
        .map((st) => ({
          name: st.item.name,
          source: st.item.source,
          status: st.socStatus,
          erbu: st.item.erbu,
          category: st.item.category,
        }));

      const pkgDefault = this.getPkgFee();
      const djOrders = this.state.orders
        .filter((o) => o.channel === "社群" && String(o.buyer || "").trim().toLowerCase() !== "koca")
        .map((o) => {
          const st = statsMap.get(o.itemName);
          const itemSt = st ? st.socStatus : "-";
          const eff = this.effectiveOrderProgress(o, statsMap);
          const dueInfo = this.getEffectiveDue(o, statsMap);
          const domShipping = Number(o.domShipping) || 0;
          const intlShipping = Number(o.intlShipping) || 0;
          return {
            itemName: o.itemName,
            category: st ? st.item.category : "",
            buyer: o.buyer,
            qty: Number(o.qty) || 1,
            spec: o.spec || "",
            payStatus: o.payStatus || "已付",
            due: dueInfo.source === "none" ? null : dueInfo.amount,
            missingDue: dueInfo.source === "missing",
            domShipping,
            intlShipping,
            erbuTotal: domShipping + intlShipping,
            shipStatus: o.shipStatus || "未出貨",
            progress: eff,
            _grk: statusRank(itemSt),
            _rrk: statusRank(eff === "已出貨" ? "已發貨完畢" : eff),
          };
        })
        .sort((a, b) => {
          if (a._grk !== b._grk) return a._grk - b._grk;
          if (a.itemName !== b.itemName) return a.itemName.localeCompare(b.itemName, "zh-Hant");
          if (a._rrk !== b._rrk) return a._rrk - b._rrk;
          return String(a.buyer || "").localeCompare(String(b.buyer || ""), "zh-Hant");
        });

      const djBuyerMap = new Map();
      for (const o of djOrders) {
        if (!o.buyer) continue;
        if (!djBuyerMap.has(o.buyer)) {
          djBuyerMap.set(o.buyer, {
            buyer: o.buyer,
            totalQty: 0,
            arrivedQty: 0,
            waitingQty: 0,
            shippedQty: 0,
            activeQty: 0,
            arrivedItems: [],
            waitingItems: [],
            shippedItems: [],
            dueTotal: 0,
            missingDueCount: 0,
            domTotal: 0,
            intlTotal: 0,
            erbuTotal: 0,
            pkgFee: 0,
            totalToPay: 0,
          });
        }
        const entry = djBuyerMap.get(o.buyer);
        const base = o.qty > 1 ? `${o.itemName}×${o.qty}` : o.itemName;
        const tags = [];
        const specTxt = String(o.spec || "").trim();
        if (specTxt) tags.push(specTxt);
        if (o.shipStatus !== "已出貨") {
          if (o.missingDue) {
            tags.push(`${o.payStatus || "未付"}・缺套價`);
          } else if (o.due !== null && o.due !== 0) {
            if (o.due < 0) {
              tags.push(`內退$${Math.abs(o.due)}`);
            } else {
              const payTag = o.payStatus === "貨付" ? "貨付" : o.payStatus === "未付" ? "未付" : "待收";
              tags.push(`${payTag}$${o.due}`);
            }
          }
          if (o.erbuTotal > 0) {
            tags.push(`二補$${o.erbuTotal}`);
          }
        }
        const label = tags.length ? `${base}（${tags.join("・")}）` : base;
        entry.totalQty += o.qty;

        if (o.shipStatus === "已出貨") {
          entry.shippedQty += o.qty;
          entry.shippedItems.push(label);
        } else {
          if (o.progress === "已到貨" || o.progress === "已發貨完畢") {
            entry.arrivedQty += o.qty;
            entry.arrivedItems.push(label);
          } else {
            entry.waitingQty += o.qty;
            entry.waitingItems.push(label);
          }
          entry.dueTotal += Number(o.due) || 0;
          if (o.missingDue) entry.missingDueCount += 1;
          entry.domTotal += o.domShipping;
          entry.intlTotal += o.intlShipping;
          entry.erbuTotal += o.erbuTotal;
        }
      }

      const djBuyers = Array.from(djBuyerMap.values())
        .map((entry) => {
          entry.activeQty = entry.arrivedQty + entry.waitingQty;
          entry.dueTotal = Math.round(entry.dueTotal * 10) / 10;
          entry.domTotal = Math.round(entry.domTotal * 10) / 10;
          entry.intlTotal = Math.round(entry.intlTotal * 10) / 10;
          entry.erbuTotal = Math.round(entry.erbuTotal * 10) / 10;
          entry.pkgFee = entry.arrivedQty > 0 ? pkgDefault : 0;
          entry.totalToPay = Math.round((entry.dueTotal + entry.erbuTotal + entry.pkgFee) * 10) / 10;
          return entry;
        })
        .sort((a, b) => {
          const aActive = a.activeQty > 0 ? 1 : 0;
          const bActive = b.activeQty > 0 ? 1 : 0;
          if (bActive !== aActive) return bActive - aActive;
          const aArr = a.arrivedQty > 0 ? 1 : 0;
          const bArr = b.arrivedQty > 0 ? 1 : 0;
          if (bArr !== aArr) return bArr - aArr;
          if (b.totalToPay !== a.totalToPay) return b.totalToPay - a.totalToPay;
          if (b.activeQty !== a.activeQty) return b.activeQty - a.activeQty;
          return a.buyer.localeCompare(b.buyer, "zh-Hant");
        });

      const bbSummary = this.getBingbingSummary(statsMap);
      const bbOrders = this.state.orders
        .filter((o) => o.channel === "冰冰群")
        .map((o) => {
          const st = statsMap.get(o.itemName);
          const itemSt = st ? st.grpStatus : "-";
          const eff = this.effectiveOrderProgress(o, statsMap);
          return {
            itemName: o.itemName,
            spec: o.spec,
            buyer: o.buyer,
            qty: o.qty,
            payStatus: o.payStatus,
            domShipping: o.domShipping,
            intlShipping: o.intlShipping,
            progress: eff,
            _grk: statusRank(itemSt),
            _rrk: statusRank(eff === "已出貨" ? "已發貨完畢" : eff),
          };
        })
        .sort((a, b) => {
          if (a._grk !== b._grk) return a._grk - b._grk;
          if (a.itemName !== b.itemName) return a.itemName.localeCompare(b.itemName, "zh-Hant");
          return a._rrk - b._rrk;
        });

      return { djItems, djBuyers, djOrders, bbSummary, bbOrders };
    }

    getProfitSummary() {
      const all = this.getSortedItemStats();
      const priced = all.filter((st) => st.sales !== null || st.cost !== null);
      const totalSales = priced.reduce((acc, st) => acc + (st.sales || 0), 0);
      const totalCost = priced.reduce((acc, st) => acc + (st.cost || 0), 0);
      const completeProfit = all
        .filter((st) => st.profit !== null)
        .reduce((acc, st) => acc + st.profit, 0);
      return {
        pricedItems: priced,
        totalSales: Math.round(totalSales),
        totalCost: Math.round(totalCost * 10) / 10,
        completeProfit: Math.round(completeProfit * 10) / 10,
      };
    }

    // ---- CRUD ----
    addItem(data) {
      const name = String(data.name || "").trim();
      if (!name) throw new Error("請輸入通路名稱");
      if (this.state.items.some((it) => it.name === name)) {
        throw new Error("此通路名稱已存在");
      }
      this.snapshotForUndo();
      const item = {
        id: makeId("item"),
        name,
        erbu: data.erbu === "需二補" ? "需二補" : "免二補",
        source: String(data.source || "").trim(),
        category: String(data.category || "").trim() || "彬solo簽售特典",
        note: String(data.note || "").trim(),
        groupPrice: toNumOrNull(data.groupPrice),
        socialPrice: toNumOrNull(data.socialPrice),
      };
      this.state.items.push(item);
      this.persist();
      this.scheduleAutoPush();
      this.emit();
      return item;
    }

    updateItem(itemId, patch) {
      const idx = this.state.items.findIndex((it) => it.id === itemId);
      if (idx === -1) return null;
      this.snapshotForUndo();
      const prev = this.state.items[idx];
      const nextName = patch.name !== undefined ? String(patch.name).trim() : prev.name;
      if (!nextName) return null;
      if (nextName !== prev.name && this.state.items.some((it) => it.name === nextName)) {
        throw new Error("此通路名稱已存在");
      }
      const updated = {
        ...prev,
        ...patch,
        name: nextName,
        groupPrice: patch.groupPrice !== undefined ? toNumOrNull(patch.groupPrice) : prev.groupPrice,
        socialPrice: patch.socialPrice !== undefined ? toNumOrNull(patch.socialPrice) : prev.socialPrice,
      };
      this.state.items[idx] = updated;
      // Cascade rename across supplies and orders
      if (nextName !== prev.name) {
        this.state.supplies.forEach((s) => {
          if (s.itemName === prev.name) s.itemName = nextName;
        });
        this.state.orders.forEach((o) => {
          if (o.itemName === prev.name) o.itemName = nextName;
        });
      }
      this.persist();
      this.scheduleAutoPush();
      this.emit();
      return updated;
    }

    deleteItem(itemId) {
      const it = this.state.items.find((x) => x.id === itemId);
      if (!it) return;
      this.snapshotForUndo();
      this.state.items = this.state.items.filter((x) => x.id !== itemId);
      this.state.supplies = this.state.supplies.filter((s) => s.itemName !== it.name);
      this.state.orders = this.state.orders.filter((o) => o.itemName !== it.name);
      this.persist();
      this.scheduleAutoPush();
      this.emit();
    }

    addSupply(data) {
      const itemName = String(data.itemName || "").trim();
      const qty = toNumOrNull(data.qty);
      if (!itemName) throw new Error("請選擇通路");
      if (!qty || qty <= 0) throw new Error("張數需大於 0");
      this.snapshotForUndo();
      const sup = {
        id: makeId("sup"),
        itemName,
        supplier: String(data.supplier || "其他").trim(),
        qty,
        status: SUPPLY_STATUSES.includes(data.status) ? data.status : "已下單",
        rmbPrice: toNumOrNull(data.rmbPrice),
        note: String(data.note || "").trim(),
      };
      this.state.supplies.push(sup);
      this.persist();
      this.scheduleAutoPush();
      this.emit();
      return sup;
    }

    updateSupply(supId, patch) {
      const idx = this.state.supplies.findIndex((s) => s.id === supId);
      if (idx === -1) return null;
      this.snapshotForUndo();
      const prev = this.state.supplies[idx];
      const updated = {
        ...prev,
        ...patch,
        qty: patch.qty !== undefined ? (toNumOrNull(patch.qty) ?? prev.qty) : prev.qty,
        rmbPrice: patch.rmbPrice !== undefined ? toNumOrNull(patch.rmbPrice) : prev.rmbPrice,
      };
      this.state.supplies[idx] = updated;
      this.persist();
      this.scheduleAutoPush();
      this.emit();
      return updated;
    }

    splitSupply(supId, splitQty, newStatus, newNote) {
      const idx = this.state.supplies.findIndex((s) => s.id === supId);
      if (idx === -1) throw new Error("找不到該筆進貨");
      const orig = this.state.supplies[idx];
      const q = Number(splitQty);
      if (!q || q <= 0 || q >= orig.qty) {
        throw new Error(`拆出張數需介於 1 到 ${orig.qty - 1} 之間`);
      }
      this.snapshotForUndo();
      this.state.supplies[idx] = { ...orig, qty: orig.qty - q };
      const created = {
        id: makeId("sup"),
        itemName: orig.itemName,
        supplier: orig.supplier,
        qty: q,
        status: SUPPLY_STATUSES.includes(newStatus) ? newStatus : "已到貨",
        rmbPrice: orig.rmbPrice,
        note: newNote !== undefined ? String(newNote).trim() : orig.note,
      };
      this.state.supplies.splice(idx + 1, 0, created);
      this.persist();
      this.scheduleAutoPush();
      this.emit();
      return created;
    }

    deleteSupply(supId) {
      this.snapshotForUndo();
      this.state.supplies = this.state.supplies.filter((s) => s.id !== supId);
      this.persist();
      this.scheduleAutoPush();
      this.emit();
    }

    markItemAllArrived(itemName) {
      const targets = this.state.supplies.filter((s) => s.itemName === itemName && s.status !== "已到貨");
      if (targets.length === 0) return 0;
      this.snapshotForUndo();
      targets.forEach((s) => {
        s.status = "已到貨";
      });
      this.persist();
      this.scheduleAutoPush();
      this.emit();
      return targets.length;
    }

    addOrder(data) {
      const itemName = String(data.itemName || "").trim();
      const buyer = String(data.buyer || "").trim();
      const qty = toNumOrNull(data.qty) ?? 1;
      if (!itemName) throw new Error("請選擇通路");
      if (!buyer) throw new Error("請輸入車員名稱");
      this.snapshotForUndo();
      const ord = {
        id: makeId("ord"),
        itemName,
        channel: CHANNELS.includes(data.channel) ? data.channel : "社群",
        buyer,
        qty: qty > 0 ? qty : 1,
        payStatus: PAY_STATUSES.includes(data.payStatus) ? data.payStatus : "已付",
        due: toNumOrNull(data.due),
        domShipping: toNumOrNull(data.domShipping),
        intlShipping: toNumOrNull(data.intlShipping),
        shipStatus: SHIP_STATUSES.includes(data.shipStatus) ? data.shipStatus : "未出貨",
        spec: String(data.spec || "").trim(),
        note: String(data.note || "").trim(),
      };
      this.state.orders.push(ord);
      this.persist();
      this.scheduleAutoPush();
      this.emit();
      return ord;
    }

    addOrdersBatch({ itemName, channel, payStatus, spec, rawText }) {
      const name = String(itemName || "").trim();
      if (!name) throw new Error("請選擇通路");
      const lines = String(rawText || "")
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      if (lines.length === 0) throw new Error("請至少輸入一位車員名稱");
      this.snapshotForUndo();
      const created = [];
      for (const line of lines) {
        // Support optional "姓名*2" or "姓名 2" syntax
        let buyer = line;
        let qty = 1;
        const m = line.match(/^(.+?)[\s\*×xX]+(\d+)$/);
        if (m) {
          buyer = m[1].trim();
          qty = Number(m[2]) || 1;
        }
        const ord = {
          id: makeId("ord"),
          itemName: name,
          channel: CHANNELS.includes(channel) ? channel : "社群",
          buyer,
          qty,
          payStatus: PAY_STATUSES.includes(payStatus) ? payStatus : "已付",
          due: null,
          domShipping: null,
          intlShipping: null,
          shipStatus: "未出貨",
          spec: String(spec || "").trim(),
          note: "",
        };
        this.state.orders.push(ord);
        created.push(ord);
      }
      this.persist();
      this.scheduleAutoPush();
      this.emit();
      return created;
    }

    updateOrder(ordId, patch) {
      const idx = this.state.orders.findIndex((o) => o.id === ordId);
      if (idx === -1) return null;
      this.snapshotForUndo();
      const prev = this.state.orders[idx];
      const updated = {
        ...prev,
        ...patch,
        qty: patch.qty !== undefined ? (toNumOrNull(patch.qty) ?? prev.qty) : prev.qty,
        due: patch.due !== undefined ? toNumOrNull(patch.due) : prev.due,
        domShipping: patch.domShipping !== undefined ? toNumOrNull(patch.domShipping) : prev.domShipping,
        intlShipping: patch.intlShipping !== undefined ? toNumOrNull(patch.intlShipping) : prev.intlShipping,
      };
      this.state.orders[idx] = updated;
      this.persist();
      this.scheduleAutoPush();
      this.emit();
      return updated;
    }

    deleteOrder(ordId) {
      this.snapshotForUndo();
      this.state.orders = this.state.orders.filter((o) => o.id !== ordId);
      this.persist();
      this.scheduleAutoPush();
      this.emit();
    }

    bulkUpdateOrders(orderIds, patch) {
      const idSet = new Set(Array.isArray(orderIds) ? orderIds : []);
      if (idSet.size === 0) return 0;
      this.snapshotForUndo();
      let count = 0;
      this.state.orders.forEach((o, idx) => {
        if (!idSet.has(o.id)) return;
        const next = { ...o, ...patch };
        if (patch.payStatus === "已付" && patch.due === undefined) {
          next.due = null;
        }
        this.state.orders[idx] = next;
        count += 1;
      });
      if (count === 0) return 0;
      this.persist();
      this.scheduleAutoPush();
      this.emit();
      return count;
    }

    markBuyerShipped(buyer, channelGroup) {
      const statsMap = this.getAllItemStatsMap();
      this.snapshotForUndo();
      let count = 0;
      this.state.orders.forEach((o) => {
        if (o.buyer !== buyer || o.shipStatus === "已出貨") return;
        const isTargetChannel =
          channelGroup === "冰冰群"
            ? o.channel === "冰冰群"
            : o.channel === "社群" || o.channel === "koca";
        if (!isTargetChannel) return;
        const prog = this.effectiveOrderProgress(o, statsMap);
        if (prog === "已到貨" || prog === "已發貨完畢") {
          o.shipStatus = "已出貨";
          count += 1;
        }
      });
      this.persist();
      this.scheduleAutoPush();
      this.emit();
      return count;
    }

    clearBuyerErbu(buyer) {
      this.snapshotForUndo();
      let count = 0;
      this.state.orders.forEach((o) => {
        if (o.channel === "冰冰群" && o.buyer === buyer) {
          if ((Number(o.domShipping) || 0) > 0 || (Number(o.intlShipping) || 0) > 0) {
            o.domShipping = null;
            o.intlShipping = null;
            count += 1;
          }
        }
      });
      this.persist();
      this.scheduleAutoPush();
      this.emit();
      return count;
    }

    async resetToSeed() {
      if (this.isCloudConnected()) {
        await this.pullFromCloud();
        return;
      }
      if (isLocalHost()) {
        try {
          const res = await fetch("./seed-data.local.json", { cache: "no-store" });
          if (res.ok) {
            const parsed = await res.json();
            this.snapshotForUndo();
            this.state = parsed;
            this.persist();
            this.emit();
            return;
          }
        } catch {
          // Fall through
        }
      }
      this.snapshotForUndo();
      this.state = window.SEED_DATA ? deepClone(window.SEED_DATA) : emptyState();
      this.persist();
      this.emit();
    }

    exportJSON() {
      return JSON.stringify(
        {
          ...this.state,
          meta: {
            ...this.state.meta,
            backedUpAt: new Date().toISOString(),
          },
        },
        null,
        2
      );
    }

    importJSON(rawText) {
      const parsed = JSON.parse(rawText);
      if (!parsed || !Array.isArray(parsed.items) || !Array.isArray(parsed.supplies) || !Array.isArray(parsed.orders)) {
        throw new Error("備份檔格式不正確（需包含 items、supplies、orders）");
      }
      this.snapshotForUndo();
      this.state = parsed;
      this.persist();
      this.scheduleAutoPush();
      this.emit();
    }
  }

  window.CARPOOL_CONSTS = {
    STATUS_ORDER,
    SUPPLY_STATUSES,
    SUPPLIERS,
    CHANNELS,
    PAY_STATUSES,
    SHIP_STATUSES,
    CATEGORIES,
    ZB1_SET_MEMBERS,
  };
  window.store = new CarpoolStore();
})();
