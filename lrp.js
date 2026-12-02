// =====================================================================
//  lrp.js：批次需求計劃（LRP）計算核心
//  ---------------------------------------------------------------
//  輸入：產品料號、訂單數量、交期、模擬日期、料件主檔、BOM、預設前置天數
//  步驟：
//    1. 檢查 BOM（料件是否存在、是否循環、用量是否大於 0）
//    2. 計算低階碼（料件在 BOM 中出現的最低階次）
//    3. 依低階碼由上往下逐階展開：
//         毛需求 → 淨需求 ＝ 毛需求 − 庫存（小於 0 取 0）
//         建議量 ＝ 淨需求套用最低採購量、批量倍數
//         開工／下單日 ＝ 需用日 − 前置天數
//         下階毛需求 ＋＝ 建議量 × 用量；下階需用日 ＝ 上階開工日（取最早）
//  本計算為教學簡化版：日曆天、不排除假日、不考慮在途量與安全存量
// =====================================================================

export const TYPE = { FG: "成品", MAKE: "自製", BUY: "採購" };

export function addDays(dateStr, days) {
  const d = new Date(dateStr + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
export function diffDays(a, b) {   // a − b（天）
  return Math.round((new Date(a + "T00:00:00Z") - new Date(b + "T00:00:00Z")) / 86400000);
}
const round4 = n => Math.round(n * 10000) / 10000;

/** 依參數決定建議量：先補足淨需求，再套最低採購量與批量倍數，最後取整數 */
export function plannedQty(net, moq = 0, lot = 1) {
  if (net <= 0) return 0;
  let q = Math.max(net, moq || 0);
  const l = lot && lot > 0 ? lot : 1;
  q = Math.ceil(round4(q / l)) * l;
  return Math.ceil(round4(q));
}

export function runLRP({ productCode, orderQty, dueDate, simDate, items, bom, defaults = {} }) {
  const errors = [], warnings = [];
  const leadBuy = Number(defaults.leadBuy ?? 7), leadMake = Number(defaults.leadMake ?? 2);
  const itemMap = new Map(items.map(i => [i.code, i]));
  const children = new Map();

  if (!productCode || !itemMap.has(productCode)) {
    errors.push(`找不到成品料號 ${productCode || "（未設定）"}，請先在料件主檔建立成品`);
  }
  for (const b of bom) {
    if (!itemMap.has(b.parent)) errors.push(`BOM 的上階料號 ${b.parent} 不在料件主檔`);
    if (!itemMap.has(b.child)) errors.push(`BOM 的下階料號 ${b.child} 不在料件主檔`);
    if (!(Number(b.qty) > 0)) errors.push(`${b.parent} → ${b.child} 的用量必須大於 0`);
    if (b.parent === b.child) errors.push(`${b.parent} 不能是自己的下階`);
    if (!children.has(b.parent)) children.set(b.parent, []);
    children.get(b.parent).push({ child: b.child, qty: Number(b.qty) });
  }
  if (errors.length) return { rows: [], errors, warnings };

  // 低階碼：用深度優先走訪，記錄每個料件出現的最深階次；同時檢查循環
  const llc = new Map();
  let cycle = null;
  (function dfs(code, level, path) {
    if (cycle) return;
    if (path.includes(code)) { cycle = [...path, code]; return; }
    if ((llc.get(code) ?? -1) < level) llc.set(code, level);
    for (const c of children.get(code) || []) dfs(c.child, level + 1, [...path, code]);
  })(productCode, 0, []);
  if (cycle) return { rows: [], errors: ["BOM 有循環：" + cycle.join(" → ")], warnings };

  for (const i of items) {
    if (!llc.has(i.code)) warnings.push(`${i.code} ${i.name} 沒有出現在 ${productCode} 的 BOM 中，不會計算`);
    if (i.type === TYPE.BUY && (children.get(i.code) || []).length) {
      warnings.push(`${i.code} 是採購件卻有下階料件，下階仍會依它的建議量展開`);
    }
    if (i.type === TYPE.MAKE && !(children.get(i.code) || []).length && llc.has(i.code)) {
      warnings.push(`${i.code} ${i.name} 是自製件但沒有下階料件，請確認是否應改為採購件`);
    }
  }

  // 依低階碼由上往下逐階計算
  const gross = new Map([[productCode, Number(orderQty)]]);
  const need = new Map([[productCode, dueDate]]);
  const order = [...llc.entries()].sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0]));
  const rows = [];

  for (const [code, level] of order) {
    const it = itemMap.get(code);
    const isBuy = it.type === TYPE.BUY;
    const g = round4(gross.get(code) || 0);
    const stock = Number(it.stock ?? 0);
    const lead = Number(it.leadTime ?? (isBuy ? leadBuy : leadMake));
    const moq = Number(it.moq ?? 0), lot = Number(it.lot ?? 1);
    const net = round4(Math.max(0, g - stock));
    const planned = plannedQty(net, moq, lot);
    const needDate = need.get(code) || dueDate;
    const startDate = addDays(needDate, -lead);

    if (planned > 0) {
      for (const c of children.get(code) || []) {
        gross.set(c.child, round4((gross.get(c.child) || 0) + planned * c.qty));
        const cur = need.get(c.child);
        if (!cur || startDate < cur) need.set(c.child, startDate);
      }
    }

    let status = "正常";
    if (planned === 0) status = "庫存足夠";
    else if (startDate < simDate) status = "已過期";
    else if (diffDays(startDate, simDate) <= 3) status = "緊急";

    rows.push({
      code, name: it.name, unit: it.unit, type: it.type, level,
      gross: g, stock, net, planned, lead, moq, lot,
      needDate: planned > 0 ? needDate : "", startDate: planned > 0 ? startDate : "",
      action: planned === 0 ? "—" : (isBuy ? "下單採購" : "開立製令"),
      status
    });
  }
  return { rows, errors, warnings };
}

// =====================================================================
//  練習模式：批改學生自己算的答案
//  sub = { productCode, qty, due, simDate, defaults, snapshot:{items,bom}, answers:{料號:{gross,net,planned,start}} }
//  每個料件批改 4 格：毛需求、淨需求、建議量、下單／開工日（不用下單＝空白）
// =====================================================================
export const PRACTICE_FIELDS = [
  ["gross", "毛需求"], ["net", "淨需求"], ["planned", "建議量"], ["start", "下單／開工日"]
];
export function practiceKey(p) {
  return runLRP({
    productCode: p.productCode, orderQty: p.qty, dueDate: p.due, simDate: p.simDate,
    items: p.snapshot.items, bom: p.snapshot.bom, defaults: p.defaults
  });
}
export function gradePractice(sub) {
  const key = practiceKey(sub);
  let correct = 0, total = 0;
  const rows = key.rows.map(r => {
    const mine = (sub.answers || {})[r.code] || {};
    const ans = { gross: r.gross, net: r.net, planned: r.planned, start: r.startDate };
    const cells = {};
    for (const [f] of PRACTICE_FIELDS) {
      const m = mine[f];
      let ok;
      if (f === "start") ok = (m || "") === ans.start;
      else ok = m !== "" && m !== null && m !== undefined && Math.abs(Number(m) - ans[f]) < 1e-6;
      cells[f] = { mine: m ?? "", ans: ans[f], ok };
      total++; if (ok) correct++;
    }
    return { ...r, cells };
  });
  return { rows, correct, total, errors: key.errors };
}
