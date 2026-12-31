/**
 * 拼車管理網站 ⇄ Google Sheets 免費雙向同步橋樑（公開範本）
 *
 * 部署方式：
 * 1. 打開你的私人總表 Google 試算表 ➔ 擴充功能 ➔ Apps Script
 * 2. 貼上程式碼，填入你的試算表 ID 與自訂長密碼 API_TOKEN
 * 3. 右上角「部署 ➔ 新增部署 ➔ 網頁應用程式」
 *    - 執行身分：我
 *    - 誰可以存取：所有人（由 API_TOKEN 保護）
 * 4. 複製產生的網址，貼到網站「登入 / 同步 & 存檔」頁面即可！
 */

const CONFIG = {
  MASTER_SHEET_ID: 'YOUR_PRIVATE_MASTER_SHEET_ID',
  PUBLIC_CARPOOL_ID: 'YOUR_PUBLIC_CARPOOL_SHEET_ID',
  PUBLIC_BINGBING_ID: 'YOUR_PUBLIC_BINGBING_SHEET_ID',
  // ⚠️ 部署前請改成你自己的長密碼（至少 8 碼英數），並妥善保管
  API_TOKEN: 'CHANGE_ME_TO_YOUR_SECRET_TOKEN',
  MAX_ITEMS: 98,      // 🚗通路主檔 A3:T100
  MAX_SUPPLIES: 298,  // 🚚進貨明細 A3:G300
  MAX_ORDERS: 348,    // 🚗訂單明細 A3:M350
};

function jsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function isTokenConfigured() {
  return Boolean(
    CONFIG.API_TOKEN &&
    CONFIG.API_TOKEN !== 'CHANGE_ME_TO_YOUR_SECRET_TOKEN' &&
    CONFIG.API_TOKEN !== '請改成你自己的專屬密碼'
  );
}

function verifyTokenValue(token) {
  return isTokenConfigured() && String(token || '') === CONFIG.API_TOKEN;
}

function strVal(v) {
  return v === null || v === undefined ? '' : String(v).trim();
}

function numOrNull(v) {
  if (v === null || v === undefined || v === '') return null;
  const s = String(v).replace(/,/g, '').trim();
  if (s === '' || s === '-') return null;
  const n = Number(s);
  return isFinite(n) ? n : null;
}

function buildLinks() {
  return {
    privateMasterUrl: `https://docs.google.com/spreadsheets/d/${CONFIG.MASTER_SHEET_ID}/edit`,
    publicCarpoolUrl: `https://docs.google.com/spreadsheets/d/${CONFIG.PUBLIC_CARPOOL_ID}/edit`,
    publicBingbingUrl: `https://docs.google.com/spreadsheets/d/${CONFIG.PUBLIC_BINGBING_ID}/edit`,
  };
}

/**
 * GET ?action=ping|pull&token=xxx
 */
function doGet(e) {
  const params = (e && e.parameter) || {};
  if (!verifyTokenValue(params.token)) {
    return jsonResponse({ ok: false, error: 'Unauthorized：密碼錯誤或尚未設定 API_TOKEN' });
  }
  const action = params.action || 'ping';
  if (action === 'ping') {
    return jsonResponse({
      ok: true,
      time: new Date().toISOString(),
      projectName: 'DEAD:ALIVE 拼車管理',
    });
  }
  if (action === 'pull') {
    try {
      const state = readMasterState();
      return jsonResponse({
        ok: true,
        syncedAt: new Date().toISOString(),
        links: buildLinks(),
        state: state,
      });
    } catch (err) {
      return jsonResponse({ ok: false, error: String(err) });
    }
  }
  return jsonResponse({ ok: false, error: 'Unknown action: ' + action });
}

/**
 * POST text/plain JSON: { token, action: "pushMaster" | "pushPublic", state?, payload? }
 */
function doPost(e) {
  let lock = null;
  try {
    const raw = (e && e.postData && e.postData.contents) || '{}';
    const body = JSON.parse(raw);
    if (!verifyTokenValue(body.token)) {
      return jsonResponse({ ok: false, error: 'Unauthorized：密碼錯誤或尚未設定 API_TOKEN' });
    }

    lock = LockService.getScriptLock();
    lock.waitLock(15000);

    if (body.action === 'pushMaster') {
      writeMasterState(body.state || {});
      return jsonResponse({ ok: true, syncedAt: new Date().toISOString() });
    }
    if (body.action === 'pushPublic') {
      pushToPublicCarpool(body.payload || {});
      pushToPublicBingbing(body.payload || {});
      return jsonResponse({ ok: true, syncedAt: new Date().toISOString() });
    }
    return jsonResponse({ ok: false, error: 'Unknown action: ' + body.action });
  } catch (err) {
    return jsonResponse({ ok: false, error: String(err) });
  } finally {
    if (lock) {
      try { lock.releaseLock(); } catch (_) {}
    }
  }
}

function readMasterState() {
  const ss = SpreadsheetApp.openById(CONFIG.MASTER_SHEET_ID);
  const shMaster = ss.getSheetByName('🚗通路主檔');
  const shSupply = ss.getSheetByName('🚚進貨明細');
  const shOrders = ss.getSheetByName('🚗訂單明細');
  if (!shMaster || !shSupply || !shOrders) {
    throw new Error('找不到必要分頁（🚗通路主檔 / 🚚進貨明細 / 🚗訂單明細）');
  }

  const masterRows = shMaster.getRange('A3:T100').getValues();
  const items = [];
  masterRows.forEach((r, i) => {
    const name = strVal(r[0]);
    if (!name) return;
    items.push({
      id: 'item_' + String(i + 1).padStart(3, '0'),
      name: name,
      erbu: strVal(r[3]) === '需二補' ? '需二補' : '免二補',
      source: strVal(r[15]),
      category: strVal(r[16]) || '彬solo簽售特典',
      note: strVal(r[17]),
      groupPrice: numOrNull(r[18]),
      socialPrice: numOrNull(r[19]),
    });
  });

  const supplyRows = shSupply.getRange('A3:G300').getValues();
  const supplies = [];
  supplyRows.forEach((r, i) => {
    const itemName = strVal(r[0]);
    if (!itemName) return;
    supplies.push({
      id: 'sup_' + String(i + 1).padStart(3, '0'),
      itemName: itemName,
      supplier: strVal(r[1]) || '其他',
      qty: numOrNull(r[2]) || 1,
      status: strVal(r[3]) || '已下單',
      rmbPrice: numOrNull(r[4]),
      note: strVal(r[6]),
    });
  });

  const orderRows = shOrders.getRange('A3:M350').getValues();
  const orders = [];
  orderRows.forEach((r, i) => {
    const itemName = strVal(r[0]);
    const buyer = strVal(r[2]);
    if (!itemName && !buyer) return;
    orders.push({
      id: 'ord_' + String(i + 1).padStart(3, '0'),
      itemName: itemName,
      channel: strVal(r[1]) || '社群',
      buyer: buyer,
      qty: numOrNull(r[3]) || 1,
      payStatus: strVal(r[4]) || '已付',
      due: numOrNull(r[5]),
      domShipping: numOrNull(r[6]),
      intlShipping: numOrNull(r[7]),
      shipStatus: strVal(r[8]) || '未出貨',
      spec: strVal(r[11]),
      note: strVal(r[12]),
    });
  });

  return {
    meta: {
      projectName: 'DEAD:ALIVE 拼車管理',
      exchangeRate: 4.73,
      defaultPkgFee: 20,
      exportedAt: new Date().toISOString().slice(0, 10),
      version: 1,
    },
    items: items,
    supplies: supplies,
    orders: orders,
  };
}

function padRows(rows, totalRows, colCount) {
  const out = rows.slice(0, totalRows);
  while (out.length < totalRows) {
    out.push(new Array(colCount).fill(''));
  }
  return out;
}

/**
 * Formula-safe write: NEVER overwrites formula columns
 * - 🚗通路主檔: writes only A, D, P:T (skips B:C, E:O, U:W)
 * - 🚚進貨明細: writes only A:E, G (skips F)
 * - 🚗訂單明細: writes only A:I, L:M (skips J:K, N)
 */
function writeMasterState(state) {
  const items = Array.isArray(state.items) ? state.items : [];
  const supplies = Array.isArray(state.supplies) ? state.supplies : [];
  const orders = Array.isArray(state.orders) ? state.orders : [];

  if (items.length > CONFIG.MAX_ITEMS) {
    throw new Error('通路數量超過試算表上限（' + CONFIG.MAX_ITEMS + '），請先擴充列數');
  }
  if (supplies.length > CONFIG.MAX_SUPPLIES) {
    throw new Error('進貨明細超過試算表上限（' + CONFIG.MAX_SUPPLIES + '），請先擴充列數');
  }
  if (orders.length > CONFIG.MAX_ORDERS) {
    throw new Error('訂單明細超過試算表上限（' + CONFIG.MAX_ORDERS + '），請先擴充列數');
  }

  const ss = SpreadsheetApp.openById(CONFIG.MASTER_SHEET_ID);
  const shMaster = ss.getSheetByName('🚗通路主檔');
  const shSupply = ss.getSheetByName('🚚進貨明細');
  const shOrders = ss.getSheetByName('🚗訂單明細');
  if (!shMaster || !shSupply || !shOrders) {
    throw new Error('找不到必要分頁（🚗通路主檔 / 🚚進貨明細 / 🚗訂單明細）');
  }

  // 1) 🚗通路主檔
  const mA = items.map((it) => [it.name || '']);
  const mD = items.map((it) => [it.erbu === '需二補' ? '需二補' : '免二補']);
  const mPT = items.map((it) => [
    it.source || '',
    it.category || '',
    it.note || '',
    it.groupPrice === null || it.groupPrice === undefined ? '' : it.groupPrice,
    it.socialPrice === null || it.socialPrice === undefined ? '' : it.socialPrice,
  ]);
  shMaster.getRange('A3:A100').setValues(padRows(mA, CONFIG.MAX_ITEMS, 1));
  shMaster.getRange('D3:D100').setValues(padRows(mD, CONFIG.MAX_ITEMS, 1));
  shMaster.getRange('P3:T100').setValues(padRows(mPT, CONFIG.MAX_ITEMS, 5));

  // 2) 🚚進貨明細
  const sAE = supplies.map((s) => [
    s.itemName || '',
    s.supplier || '',
    s.qty === null || s.qty === undefined ? '' : s.qty,
    s.status || '',
    s.rmbPrice === null || s.rmbPrice === undefined ? '' : s.rmbPrice,
  ]);
  const sG = supplies.map((s) => [s.note || '']);
  shSupply.getRange('A3:E300').setValues(padRows(sAE, CONFIG.MAX_SUPPLIES, 5));
  shSupply.getRange('G3:G300').setValues(padRows(sG, CONFIG.MAX_SUPPLIES, 1));

  // 3) 🚗訂單明細
  const oAI = orders.map((o) => [
    o.itemName || '',
    o.channel || '',
    o.buyer || '',
    o.qty === null || o.qty === undefined ? 1 : o.qty,
    o.payStatus || '已付',
    o.due === null || o.due === undefined ? '' : o.due,
    o.domShipping === null || o.domShipping === undefined ? '' : o.domShipping,
    o.intlShipping === null || o.intlShipping === undefined ? '' : o.intlShipping,
    o.shipStatus || '未出貨',
  ]);
  const oLM = orders.map((o) => [o.spec || '', o.note || '']);
  shOrders.getRange('A3:I350').setValues(padRows(oAI, CONFIG.MAX_ORDERS, 9));
  shOrders.getRange('L3:M350').setValues(padRows(oLM, CONFIG.MAX_ORDERS, 2));

  SpreadsheetApp.flush();
}

function pushToPublicCarpool(payload) {
  const ss = SpreadsheetApp.openById(CONFIG.PUBLIC_CARPOOL_ID);
  const sh = ss.getSheetByName('進度表') || ss.insertSheet('進度表');
  const rows = [['通路', '來源', '目前進度', '二補', '分類']];
  (payload.djItems || []).forEach((r) => {
    rows.push([r.name, r.source, r.status, r.erbu, r.category]);
  });
  sh.clearContents();
  sh.getRange(1, 1, rows.length, 5).setValues(rows);
}

function pushToPublicBingbing(payload) {
  const ss = SpreadsheetApp.openById(CONFIG.PUBLIC_BINGBING_ID);
  const sh = ss.getSheetByName('DEADALIVE ') || ss.insertSheet('DEADALIVE ');
  const rows = [['誰', '總喊單', '已到貨', '境內二補', '國際二補', '二補總計', '未付貨款', '已到貨待領品項']];
  (payload.bbSummary || []).forEach((b) => {
    rows.push([b.buyer, b.totalQty, b.arrivedQty, b.domTotal || '', b.intlTotal || '', b.erbuTotal || '', b.unpaidTotal || '', (b.arrivedItems || []).join('、')]);
  });
  rows.push(['', '', '', '', '', '', '', '']);
  rows.push(['通路', '規格', '誰', '數量', '收錢', '境內二補', '國際二補', '到貨進度']);
  (payload.bbOrders || []).forEach((o) => {
    rows.push([o.itemName, o.spec, o.buyer, o.qty, o.payStatus, o.domShipping || '', o.intlShipping || '', o.progress]);
  });
  sh.clearContents();
  sh.getRange(1, 1, rows.length, 8).setValues(rows);
}
