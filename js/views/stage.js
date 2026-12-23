// 整場固定的舞台擺設：椅子、打擊樂器、打擊桌……整場演出都不動，每首只排「誰坐哪裡」
// 擺設記在資料夾上（piece_folders.layouts.tutti／sizhu）；每首的座位表照樣存在 seating_charts，
// 每個人多記一個 spot（坐哪個位置），x、y 直接用那個位置的座標，所以列印、曲目頁的小座位表都不用改。
import { sb, state, route, render, $, $$, esc, toast, empty, formDialog } from '../core.js';
import { seatSvg, seatLabel, standAngle, standDist } from './seating.js';
import { folderPieces, carryGuestSeats, percKey, percKeys, isPercPart, seatFootprint, instFootprint, guessSection, asgKey, STAGES, SECTIONS, canonInst, conductorAt } from '../logic.js';

const ENS = { tutti: '大團', sizhu: '絲竹' };
const rid = () => 's' + Math.random().toString(36).slice(2, 9);
const isX = (s) => String(s.k).startsWith('x:');

// ---------- 從某一首的座位表產生擺設 ----------
export function layoutFromSeats(seats, parts, stage) {
  const byId = new Map(parts.map((p) => [p.id, p]));
  const idOf = new Map(), spots = [];
  const sid = (s) => `${s.k}|${s.part}`;
  for (const s of seats) {
    const pt = byId.get(s.part), id = rid();
    idOf.set(sid(s), id);
    const base = { id, x: s.x, y: s.y, ...(typeof s.rot === 'number' ? { rot: s.rot } : {}), ...(s.noStand ? { noStand: true } : {}) };
    if (isX(s)) {
      const table = s.noPerson && (s.shape === 'table' || /桌/.test(s.inst || ''));
      const holder = /^(空位?|保留位?|預留位?)\d*$/.test(String(s.inst || '').trim());
      spots.push({ ...base, kind: table ? 'obj' : holder ? 'chair' : 'inst', label: s.inst || '', extra: !holder, ...(s.shape ? { shape: s.shape } : {}), section: guessSection(s.inst) || '' });
    } else if (isPercPart(pt)) {
      spots.push({ ...base, kind: 'inst', label: pt.name, section: '打擊', _seat: s });
    } else {
      spots.push({ ...base, kind: 'chair', label: pt?.name || '', section: pt?.section || guessSection(pt?.name) || '', _seat: s });
    }
  }
  // 共用譜架、打擊桌：改成指向擺設裡的位置
  seats.forEach((s) => {
    const sp = spots.find((x) => x.id === idOf.get(sid(s)));
    if (s.pair && idOf.has(s.pair)) sp.pair = idOf.get(s.pair);
    if (s.onTable && idOf.has(s.onTable)) sp.onTable = idOf.get(s.onTable);
  });
  // 這首的人坐哪裡（產生擺設的那首直接排好）
  const assigns = spots.filter((x) => x._seat).map((x) => ({ k: x._seat.k, part: x._seat.part, spot: x.id }));
  spots.forEach((x) => delete x._seat);
  return { layout: { stage: { preset: stage.preset, w: stage.w, d: stage.d }, spots }, assigns };
}

// ---------- 擺設的小工具：新增椅子／樂器、打擊桌 ----------
const SMALL_KINDS = ['table', 'cymbal', 'drum', 'smallgong', 'triangle', 'small'];
const spotFp = (sp) => seatFootprint({ inst: sp.label, shape: sp.shape }, sp.label);
// 小樂器：大鼓、大軍鼓這種大的鼓不算
// 吊鈸掛在自己的架子上，不放桌子
const isSmall = (sp) => { const f = spotFp(sp); return !!f && SMALL_KINDS.includes(f.kind) && !(f.kind === 'drum' && f.w > 0.6) && !/吊/.test(sp.label || ''); };
export function addChair(layout, S) { const sp = { id: rid(), kind: 'chair', label: '', section: '', x: 0, y: S.d / 2 }; layout.spots.push(sp); return sp; }
export async function askInst() {
  return formDialog({ title: '新增樂器', submit: '加進擺設', fields: [
    { name: 'label', label: '樂器名稱（例：定音鼓、打擊桌、鍵盤）', required: true, value: '' },
    { name: 'extra', label: '每首自己填誰打', type: 'toggle', text: '不是編制裡的聲部（例：打擊桌、鍵盤、外聘的樂器）', value: false }] });
}
export function addInst(layout, v, S) { const sp = { id: rid(), kind: /桌/.test(v.label) ? 'obj' : 'inst', label: v.label, section: '打擊', x: 0, y: S.d / 2, ...(v.extra || /桌/.test(v.label) ? { extra: true } : {}), ...(/桌/.test(v.label) ? { shape: 'table' } : {}) }; layout.spots.push(sp); return sp; }
// 小樂器放到附近（3 公尺內）的打擊桌；沒有就在旁邊新增一張；再按一次拿下來；選桌子是清空
export function toggleTable(layout, sid) {
  const sp = layout.spots.find((x) => x.id === sid); if (!sp) return null;
  if (sp.onTable) { delete sp.onTable; return '已從打擊桌拿下來'; }
  if (sp.kind === 'obj') { let n = 0; layout.spots.forEach((x) => { if (x.onTable === sid) { delete x.onTable; n++; } }); return n ? '打擊桌上的樂器都拿下來了' : '桌上沒有樂器'; }
  if (!isSmall(sp)) return '只有三角鐵、鈴鼓、木魚、鈸這類小樂器可以放打擊桌';
  let table = null, bd = 3;
  for (const x of layout.spots) if (x.kind === 'obj' && x.id !== sid) { const d = Math.hypot(x.x - sp.x, x.y - sp.y); if (d < bd) { bd = d; table = x; } }
  if (!table) { table = { id: rid(), kind: 'obj', label: '打擊桌', shape: 'table', extra: true, section: '打擊', x: sp.x, y: sp.y + 0.3 }; layout.spots.push(table); }
  sp.onTable = table.id;
  return '放到打擊桌上了';
}
export const canTable = (layout, sp) => !!sp && (!!sp.onTable || (sp.kind === 'obj' && layout.spots.some((x) => x.onTable === sp.id)) || (sp.kind !== 'chair' && isSmall(sp)));

// 共用譜架：擺設裡兩個位置互相記 pair；譜架畫在兩人原本譜架的中間，有沒有人坐都一樣
export function pairStands(spots) {
  const byId = new Map(spots.map((s) => [s.id, s])), out = [];
  for (const a of spots) {
    const b = a.pair && byId.get(a.pair);
    if (!b || b.pair !== a.id || a.id > b.id || a.noStand || b.noStand) continue;
    const c = conductorAt(), ra = (standAngle(a, c) * Math.PI) / 180, rb = (standAngle(b, c) * Math.PI) / 180;
    const da = standDist(a.kind === 'chair' ? null : spotFp(a)), db = standDist(b.kind === 'chair' ? null : spotFp(b));
    out.push({ x: (a.x + Math.cos(ra) * da + b.x + Math.cos(rb) * db) / 2, y: (a.y - Math.sin(ra) * da + b.y - Math.sin(rb) * db) / 2, ang: (Math.atan2(Math.sin(ra) + Math.sin(rb), Math.cos(ra) + Math.cos(rb)) * 180) / Math.PI, a: a.id, b: b.id });
  }
  return out;
}
const pairedIds = (spots) => new Set(pairStands(spots).flatMap((t) => [t.a, t.b]));
// 跟最近（椅子 1.6 公尺、樂器 2.6 公尺內）還沒共用的位置一組；已經共用就拆開
export function togglePair(layout, sid) {
  const sp = layout.spots.find((x) => x.id === sid); if (!sp) return null;
  const old = sp.pair && layout.spots.find((x) => x.id === sp.pair);
  if (old) { delete sp.pair; if (old.pair === sp.id) delete old.pair; return '改回各自一個譜架'; }
  let best = null, bd = sp.kind === 'chair' ? 1.6 : 2.6;
  for (const x of layout.spots) {
    if (x.id === sid || x.pair || x.noStand || x.kind === 'obj' || x.onTable) continue;
    const d = Math.hypot(x.x - sp.x, x.y - sp.y); if (d < bd) { bd = d; best = x; }
  }
  if (!best) return '旁邊沒有可以一起用的位置（要在附近、還沒跟別人共用）';
  sp.pair = best.id; best.pair = sp.id; delete sp.noStand;
  return '兩個位置共用一個譜架';
}

// ---------- 自動把還沒排的人放進空位 ----------
export function autoFill(assigns, spots, parts) {
  const byId = new Map(parts.map((p) => [p.id, p]));
  const used = new Set(assigns.filter((a) => a.spot).map((a) => a.spot));
  const free = (f) => spots.filter((s) => !used.has(s.id) && f(s));
  for (const a of assigns) {
    if (a.spot) continue;
    const pt = byId.get(a.part); if (!pt) continue;
    let cand;
    if (isPercPart(pt)) {
      // 打擊：先找同一樣樂器；擺設裡沒有這樣樂器，而且這個人已經有別的樂器位置，就算他已經在台上了
      const keys = percKeys(pt.name);
      cand = free((s) => s.kind === 'inst' && !s.extra && keys.includes(percKey(s.label)));
      if (!cand.length && assigns.some((b) => b !== a && b.k === a.k && b.spot)) continue;
      if (!cand.length) {
        // 都沒有：放到離打擊區最近、這首沒人打的樂器，再不然放最近的空椅子
        const inst = spots.filter((s) => s.kind !== 'chair'), cx = inst.reduce((t, s) => t + s.x, 0) / (inst.length || 1), cy = inst.reduce((t, s) => t + s.y, 0) / (inst.length || 1);
        const near = (list) => list.sort((p, q) => Math.hypot(p.x - cx, p.y - cy) - Math.hypot(q.x - cx, q.y - cy));
        cand = near(free((s) => s.kind === 'inst' && !s.extra));
        if (!cand.length) cand = near(free((s) => s.kind === 'chair'));
      }
    } else {
      cand = free((s) => s.kind === 'chair' && canonInst(s.label, true) === canonInst(pt.name, true));
      if (!cand.length) { const sec = pt.section || guessSection(pt.name); cand = free((s) => s.kind === 'chair' && s.section === sec); }
      if (!cand.length) cand = free((s) => s.kind === 'chair');
    }
    if (cand.length) { a.spot = cand[0].id; used.add(cand[0].id); }
  }
  return assigns;
}

// 畫面用：把擺設＋這首誰坐哪裡，換成座位表的格式
function toSeats(layout, assigns, extraNames) {
  const spots = layout.spots, byId = new Map(spots.map((s) => [s.id, s]));
  const seats = [], empties = [], ghosts = [];
  const seatOfSpot = new Map(), paired = pairedIds(spots);
  for (const a of assigns) {
    const sp = a.spot && byId.get(a.spot); if (!sp) continue;
    // 樂器跟著位置，不跟著人：坐椅子的人不畫樂器；站在樂器位置的人畫那個位置的樂器
    // 樂器大小照位置的樂器名稱算（不管誰站上去、這首有沒有人打，都一樣大）
    const fp = sp.kind === 'chair' ? { shape: 'none' } : sp.shape ? { shape: sp.shape } : instFootprint(sp.label) ? { fpName: sp.label } : { shape: 'none' };
    const s = { k: a.k, part: a.part, x: sp.x, y: sp.y, spot: sp.id, ...fp, ...(sp.kind !== 'chair' && typeof a.px === 'number' ? { px: a.px, py: a.py } : {}), ...(sp.kind !== 'chair' ? { label: sp.label } : {}), ...(typeof sp.rot === 'number' ? { rot: sp.rot } : {}), ...(sp.noStand || paired.has(sp.id) ? { noStand: true } : {}) };
    seats.push(s); seatOfSpot.set(sp.id, s);
  }
  for (const sp of spots) {
    if (seatOfSpot.has(sp.id)) continue;
    if (sp.kind === 'obj' || (sp.kind === 'inst' && sp.extra)) {
      const nm = extraNames[sp.id] || '';
      const s = { k: 'x:' + sp.id, part: null, inst: sp.label, x: sp.x, y: sp.y, spot: sp.id, ...(sp.shape ? { shape: sp.shape } : {}), ...(typeof sp.rot === 'number' ? { rot: sp.rot } : {}), ...(nm ? { name: nm } : { noPerson: true }), ...(sp.noStand ? { noStand: true } : {}) };
      seats.push(s); seatOfSpot.set(sp.id, s);
    } else if (sp.kind === 'inst' && sp.onTable) {
      // 放在打擊桌上、這首沒人打的：名稱照樣寫在桌上
      const s = { k: 'x:' + sp.id, part: null, inst: sp.label, noPerson: true, x: sp.x, y: sp.y, spot: sp.id, onTable: `x:${sp.onTable}|null` };
      seats.push(s); seatOfSpot.set(sp.id, s);
    } else if (sp.kind === 'inst') ghosts.push({ name: sp.label, x: sp.x, y: sp.y, spot: sp.id, ...(typeof sp.rot === 'number' ? { rot: sp.rot } : {}) });
    // 椅子：每首坐的人、拿的樂器都不一樣；這首沒人坐就只是一張空椅子（不寫樂器、不分組顏色）
    else empties.push({ spot: sp.id, x: sp.x, y: sp.y, label: '', section: '', noStand: sp.noStand || paired.has(sp.id), mark: '空', ...(typeof sp.rot === 'number' ? { rot: sp.rot } : {}) });
  }
  // 共用譜架、打擊桌
  for (const sp of spots) {
    const s = seatOfSpot.get(sp.id); if (!s) continue;
    if (sp.onTable && seatOfSpot.has(sp.onTable)) { const t = seatOfSpot.get(sp.onTable); s.onTable = `${t.k}|${t.part}`; }
  }
  return { seats, empties, ghosts, stands: pairStands(spots) };
}

// 按的地方最近的擺設位置（樂器也看樂器本身的位置）
function nearestSpot(spots, x, y, parts) {
  let best = null, bd = 0.6;
  for (const sp of spots) {
    let d = Math.hypot(sp.x - x, sp.y - y);
    const f = sp.kind !== 'chair' ? seatFootprint({ inst: sp.label, shape: sp.shape }, sp.label) : null;
    if (f) { const r = (standAngle(sp, conductorAt()) * Math.PI) / 180, ic = f.kind === 'timpani' ? 0.9 : f.kind === 'paigu' ? 0.68 : 0.42 + f.d / 2; d = Math.min(d, Math.hypot(sp.x + Math.cos(r) * ic - x, sp.y - Math.sin(r) * ic - y)); }
    if (d < bd) { bd = d; best = sp; }
  }
  return best;
}
const svgPoint = (svg, ev) => { const pt = svg.createSVGPoint(); pt.x = ev.clientX; pt.y = ev.clientY; return pt.matrixTransform(svg.getScreenCTM().inverse()); };

// ---------- 每首：誰坐哪裡（椅子、樂器不動，只動人） ----------
export async function fixedSeatingView({ id, pc, folder, navName, ens, order, pts, myAsg, rs, saved, canEdit }) {
  const layout = folder.layouts[ens];
  const st = { preset: 'hall', ...STAGES.hall, ...(layout.stage || {}) };
  const spotIds = new Set(layout.spots.map((s) => s.id));
  // 本來用名字排、後來加入網站的人：位置接到帳號上
  const carried = carryGuestSeats(saved?.seats || [], myAsg, state.people, rs);
  const savedSpot = new Map(carried.filter((s) => s.spot && spotIds.has(s.spot)).map((s) => [`${s.k}|${s.part}`, s.spot]));
  const savedPos = new Map(carried.filter((s) => typeof s.px === 'number').map((s) => [`${s.k}|${s.part}`, s]));
  let assigns = myAsg.map((a) => { const key = `${asgKey(a)}|${a.part_id}`, ps = savedPos.get(key); return { k: asgKey(a), part: a.part_id, spot: savedSpot.get(key) || null, ...(ps ? { px: ps.px, py: ps.py } : {}) }; });
  // 同一個位置不能兩個人：後面的人先拿下來
  { const seen = new Set(); for (const a of assigns) { if (a.spot && seen.has(a.spot)) a.spot = null; if (a.spot) seen.add(a.spot); } }
  const before = JSON.stringify(assigns);
  autoFill(assigns, layout.spots, pts);
  let dirty = !saved || JSON.stringify(assigns) !== before || saved?.stage?.fixed !== folder.id;
  const extraNames = { ...(saved?.stage?.extraNames || {}) };
  let pick = null, pickSpot = null;  // 選取的人（assigns 的位置）、選取的空位
  const at = order.findIndex((x) => x.id === id);
  const prev = at > 0 ? order[at - 1] : null, next = at >= 0 && at < order.length - 1 ? order[at + 1] : null;
  const name = (a) => seatLabel(a.k, rs, a) || a.k.slice(2);
  const partName = (a) => pts.find((p) => p.id === a.part)?.name || '';
  const spotOf = (sid) => layout.spots.find((s) => s.id === sid);

  const draw = () => {
    const { seats, empties, ghosts, stands } = toSeats(layout, assigns, extraNames);
    const selI = pick != null ? seats.findIndex((s) => s.k === assigns[pick].k && s.part === assigns[pick].part) : -1;
    $('#fx-box').innerHTML = seatSvg({ stage: st, seats, parts: pts, ringers: rs, sel: selI, empties, ghosts, selSpot: pickSpot, stands });
    // 打擊的人另一個聲部在擺設裡沒有那樣樂器：他已經在台上了，不列在「還沒排位置」
    const onStage = new Set(assigns.filter((a) => a.spot).map((a) => a.k));
    const isPercA = (a) => isPercPart(pts.find((p) => p.id === a.part));
    const un = assigns.map((a, i) => (a.spot || (isPercA(a) && onStage.has(a.k)) ? -1 : i)).filter((i) => i >= 0);
    $('#fx-tray').innerHTML = un.length ? un.map((i) => `<button data-a="${i}" class="${pick === i ? 'on' : ''}">${esc(name(assigns[i]))}・${esc(partName(assigns[i]))}</button>`).join('') : '<span class="small muted">每個人都有位置了</span>';
    $('#fx-untitle').textContent = `還沒排位置（${un.length}）`;
    const bar = $('#fx-bar');
    if (pick != null) {
      const a = assigns[pick];
      bar.hidden = false;
      $('#fx-what').textContent = `${name(a)}・${partName(a)}：再點一個位置（空的椅子、樂器，或別人的位置＝交換）`;
      $('#fx-off').hidden = !a.spot; $('#fx-who').hidden = true;
      const tsp = a.spot && spotOf(a.spot), tb = $('#fx-table'); tb.hidden = !(canEdit && canTable(layout, tsp)); if (tsp) tb.textContent = tsp.onTable ? '從打擊桌拿下來' : '放到打擊桌';
    } else if (pickSpot) {
      const sp = spotOf(pickSpot);
      bar.hidden = false;
      $('#fx-what').textContent = sp.kind === 'chair' ? '空椅子（點下面「還沒排位置」的人，再點這裡）' : `${sp.label}${extraNames[sp.id] ? `：${extraNames[sp.id]} 打` : ''}`;
      $('#fx-off').hidden = true; $('#fx-who').hidden = !(canEdit && (sp.extra || sp.kind === 'obj'));
      const tb = $('#fx-table'); tb.hidden = !(canEdit && canTable(layout, sp)); tb.textContent = sp.onTable ? '從打擊桌拿下來' : sp.kind === 'obj' ? '清空打擊桌' : '放到打擊桌';
    } else bar.hidden = true;
    { const sid = pickSpot || (pick != null && assigns[pick].spot), sp = sid && spotOf(sid), pb = $('#fx-pair'), sb2 = $('#fx-stand');
      pb.hidden = sb2.hidden = !(canEdit && sp && sp.kind !== 'obj' && !sp.onTable);
      if (sp) { pb.textContent = sp.pair ? '各自一個譜架' : '和旁邊共用譜架'; sb2.textContent = sp.noStand ? '加回譜架' : '刪除譜架'; } }
    $('#fx-state').textContent = dirty ? '尚未儲存' : '已儲存';
    bind();
  };
  const bind = () => {
    if (!canEdit) return;
    const svg = $('#fx-box svg');
    // 打擊的人：長按半秒拖，可以調整他這首站在樂器旁邊的哪裡（樂器不動）
    let justDragged = false;
    svg.addEventListener('pointerdown', (e) => {
      const q0 = svgPoint(svg, e), x0 = q0.x, y0 = st.d - q0.y;
      let best = -1, bd = 0.45;
      assigns.forEach((a, i) => {
        const sp = a.spot && spotOf(a.spot); if (!sp || sp.kind === 'chair') return;
        if (assigns.some((b, j) => j < i && b.k === a.k && b.spot && spotOf(b.spot)?.kind !== 'chair')) return;  // 同一個人打好幾樣：人只畫在第一樣
        const px = typeof a.px === 'number' ? a.px : sp.x, py = typeof a.py === 'number' ? a.py : sp.y, d = Math.hypot(px - x0, py - y0);
        if (d < bd) { bd = d; best = i; }
      });
      if (best < 0) return;
      const a = assigns[best], sp = spotOf(a.spot);
      const P0 = { x: typeof a.px === 'number' ? a.px : sp.x, y: typeof a.py === 'number' ? a.py : sp.y };
      const ox = P0.x - x0, oy = P0.y - y0, sx0 = e.clientX, sy0 = e.clientY;
      if (e.pointerType === 'mouse') e.preventDefault();
      let armed = false, gone = false;
      const els = () => $$(`#fx-box .seat[data-spot="${sp.id}"]`);
      const timer = setTimeout(() => { if (!gone) { armed = true; try { svg.setPointerCapture(e.pointerId); } catch { } els().forEach((g) => g.classList.add('on')); navigator.vibrate?.(15); } }, 350);
      const move = (ev) => {
        if (!armed) { if (Math.hypot(ev.clientX - sx0, ev.clientY - sy0) > 8) off(); return; }
        const q = svgPoint(svg, ev);
        a.px = Math.round((q.x + ox) * 20) / 20; a.py = Math.round((st.d - q.y + oy) * 20) / 20;
        els().forEach((g) => g.setAttribute('transform', `translate(${a.px} ${st.d - a.py})`));
        dirty = true;
      };
      const off = () => { gone = true; clearTimeout(timer); svg.removeEventListener('pointermove', move); svg.removeEventListener('pointerup', up); svg.removeEventListener('pointercancel', off); };
      const up = () => { const was = armed; off(); if (was) { justDragged = true; setTimeout(() => { justDragged = false; }, 50); draw(); } };
      svg.addEventListener('pointermove', move); svg.addEventListener('pointerup', up); svg.addEventListener('pointercancel', off);
    });
    svg.addEventListener('touchmove', (e) => { if (e.cancelable && svg.querySelector('.seat.on')) e.preventDefault(); }, { passive: false });
    svg.addEventListener('click', (e) => {
      if (justDragged) return;
      const q = svgPoint(svg, e), sp = nearestSpot(layout.spots, q.x, st.d - q.y, pts);
      if (!sp) { pick = null; pickSpot = null; return draw(); }
      const occ = assigns.findIndex((a) => a.spot === sp.id);
      if (pick != null) {
        if (sp.kind === 'obj' || sp.extra) { toast('這是手動加的樂器或打擊桌，點它可以填誰打'); return; }
        const a = assigns[pick];
        if (occ === pick) { pick = null; return draw(); }
        if (occ >= 0) assigns[occ].spot = a.spot;  // 交換位置（原本沒位置的就換到下面）
        if (occ >= 0) { delete assigns[occ].px; delete assigns[occ].py; }
        a.spot = sp.id; delete a.px; delete a.py; pick = null; pickSpot = null; dirty = true; return draw();
      }
      if (occ >= 0) { pick = occ; pickSpot = null; } else { pickSpot = pickSpot === sp.id ? null : sp.id; }
      draw();
    });
    $$('#fx-tray [data-a]').forEach((b) => b.addEventListener('click', () => {
      const i = +b.dataset.a;
      if (pickSpot && !spotOf(pickSpot).extra && spotOf(pickSpot).kind !== 'obj') { assigns[i].spot = pickSpot; pickSpot = null; pick = null; dirty = true; return draw(); }
      pick = pick === i ? null : i; pickSpot = null; draw();
    }));
  };
  setTimeout(() => {
    draw();
    // 即時同步：別台裝置（手機／電腦）按儲存、或改了舞台擺設，這邊自動更新；自己還有沒存的就先提醒
    let mySave = 0;
    if (sb.channel) {
      const refresh = () => { if (Date.now() - mySave < 2500) return; if (dirty && canEdit) return toast('別台裝置剛改了座位表或舞台擺設，你這邊還沒儲存；重新整理就會看到新的', 'bad'); render(); };
      const ch = sb.channel('fx-' + id)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'seating_charts', filter: `piece_id=eq.${id}` }, refresh)
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'piece_folders', filter: `id=eq.${folder.id}` }, refresh)
        .subscribe();
      const off = () => { sb.removeChannel(ch); document.removeEventListener('routed', off); };
      document.addEventListener('routed', off);
    }
    $('#fx-x')?.addEventListener('click', () => { pick = null; pickSpot = null; draw(); });
    $('#fx-off')?.addEventListener('click', () => { if (pick != null) { assigns[pick].spot = null; pick = null; dirty = true; draw(); } });
    $('#fx-who')?.addEventListener('click', async () => {
      const sp = spotOf(pickSpot); if (!sp) return;
      const v = await formDialog({ title: `${sp.label}：這首誰打？`, submit: '儲存', fields: [{ name: 'n', label: '名字（空白＝這首沒人打）', value: extraNames[sp.id] || '' }] });
      if (!v) return;
      if (v.n.trim()) extraNames[sp.id] = v.n.trim(); else delete extraNames[sp.id];
      dirty = true; draw();
    });
    // 改擺設（整場一起變）：馬上存到資料夾
    const saveLayout = async (msg) => { mySave = Date.now(); const r = await sb.rpc('save_folder_layout', { fid: folder.id, ens, layout }); if (r.error) return toast('儲存失敗：' + r.error.message, 'bad'); toast(msg + '（整場擺設一起改了）', 'ok'); draw(); };
    $('#fx-table')?.addEventListener('click', async () => {
      const sid = pickSpot || (pick != null && assigns[pick].spot); if (!sid) return;
      const m = toggleTable(layout, sid); if (!m) return;
      if (m.startsWith('只有')) return toast(m, 'bad');
      await saveLayout(m);
    });
    $('#fx-pair')?.addEventListener('click', async () => {
      const sid = pickSpot || (pick != null && assigns[pick].spot); if (!sid) return;
      const m = togglePair(layout, sid); if (!m) return;
      if (m.startsWith('旁邊')) return toast(m, 'bad');
      await saveLayout(m);
    });
    $('#fx-stand')?.addEventListener('click', async () => {
      const sid = pickSpot || (pick != null && assigns[pick].spot), sp = sid && spotOf(sid); if (!sp) return;
      if (sp.noStand) delete sp.noStand; else { sp.noStand = true; const o = sp.pair && spotOf(sp.pair); if (o) delete o.pair; delete sp.pair; }
      await saveLayout(sp.noStand ? '刪除了這個位置的譜架' : '加回譜架');
    });
    $('#fx-addchair')?.addEventListener('click', async () => { pickSpot = addChair(layout, st).id; pick = null; await saveLayout('加了一張椅子在舞台中間，要移位置請到「編輯舞台擺設」長按拖'); });
    $('#fx-addinst')?.addEventListener('click', async () => { const v = await askInst(); if (!v) return; pickSpot = addInst(layout, v, st).id; pick = null; await saveLayout('加了樂器在舞台中間，要移位置請到「編輯舞台擺設」長按拖'); });
    $('#fx-auto')?.addEventListener('click', () => { autoFill(assigns, layout.spots, pts); dirty = true; draw(); toast('已把還沒排的人放進空位'); });
    $('#fx-save')?.addEventListener('click', async () => {
      // 存的時候不帶「這個位置畫什麼樂器」（那是擺設的事），之後取消固定擺設也不會怪
      const seats = toSeats(layout, assigns, extraNames).seats.map((q) => { if (String(q.k).startsWith('x:')) return q; const { shape, label, fpName, ...r } = q; return r; });
      const stage = { ...(saved?.stage || {}), preset: st.preset, w: st.w, d: st.d, fixed: folder.id, extraNames };
      mySave = Date.now();
      const r = await sb.from('seating_charts').upsert({ piece_id: id, stage, seats });
      if (r.error) return toast('儲存失敗：' + r.error.message, 'bad');
      dirty = false; saved = { ...(saved || {}), stage, seats }; draw(); toast('座位表已儲存', 'ok');
    });
    $('#fx-print')?.addEventListener('click', () => window.print());
    $('#fx-link')?.addEventListener('click', async () => {
      const url = location.href.split('#')[0] + `#/pieces/${id}/seating`;
      try { await navigator.clipboard.writeText(url); toast('已複製連結', 'ok'); } catch { window.prompt('複製這個連結：', url); }
    });
    $$('[data-goto]').forEach((a) => a.addEventListener('click', (e) => {
      if (dirty && canEdit && !a.dataset.armed) { e.preventDefault(); a.dataset.armed = 1; toast('這首還沒儲存，再按一次直接換（不儲存）', 'bad'); }
    }));
  });
  const nav = `<div class="seat-nav no-print">${prev ? `<a class="btn sm ghost" data-goto href="#/pieces/${prev.id}/seating">← ${esc(prev.title)}</a>` : '<span></span>'}
      <span class="small muted">📁 ${esc(navName)}・${ENS[ens]}${at < 0 ? '' : `・第 ${at + 1}／${order.length} 首`}</span>
      ${next ? `<a class="btn sm ghost" data-goto href="#/pieces/${next.id}/seating">${esc(next.title)} →</a>` : '<span></span>'}</div>`;
  return `<a class="back no-print" href="#/pieces/${id}">← ${esc(pc.title)}</a>${nav}
    <div class="page-head"><div><h1>座位表</h1><div class="sub">${esc(pc.title)}・整場固定擺設（椅子、樂器不動，只排人）<span id="fx-state" class="chip"></span></div></div>
      <div class="actions no-print">${canEdit ? `<button class="btn ghost" id="fx-addchair">＋ 椅子</button><button class="btn ghost" id="fx-addinst">＋ 樂器</button><a class="btn ghost" href="#/folder/${folder.id}/layout/${ens}">編輯舞台擺設</a><button class="btn ghost" id="fx-auto">自動排進空位</button>` : ''}<button class="btn ghost" id="fx-link">複製連結</button><button class="btn" id="fx-print">列印</button>${canEdit ? '<button class="btn pri" id="fx-save">儲存</button>' : ''}</div></div>
    ${canEdit ? '<p class="small muted fx-hint no-print">換位置：<b>點一個人，再點要去的位置</b>（空椅子或樂器）；點到別人的位置就是兩人交換。打擊的人可以<b>長按半秒拖</b>，調整他站在樂器旁邊的哪裡。椅子、打擊樂器整場都在同樣的地方，要改擺設請按「編輯舞台擺設」。</p>' : ''}
    <div id="fx-bar" class="fx-bar no-print" hidden><b id="fx-what"></b><button class="btn sm ghost" id="fx-off">移到「還沒排位置」</button><button class="btn sm ghost" id="fx-who">填誰打</button><button class="btn sm ghost" id="fx-table">放到打擊桌</button><button class="btn sm ghost" id="fx-pair">和旁邊共用譜架</button><button class="btn sm ghost" id="fx-stand">刪除譜架</button><button class="btn sm ghost" id="fx-x">取消</button></div>
    <div id="fx-box" class="seat-box"></div>
    <div class="no-print"><h3 class="small" id="fx-untitle" style="margin:10px 0 0"></h3><div id="fx-tray" class="fx-tray"></div></div>`;
}

// ---------- 編輯舞台擺設（只有椅子和樂器，沒有人） ----------
route('/folder/:fid/layout/:ens', async ({ fid, ens }) => {
  const p = state.p;
  if (!p.seatEdit) return empty('只有幹部、組長、指導老師可以編輯舞台擺設');
  const [{ data: folder }, { data: items }, { data: allP }] = await Promise.all([
    sb.from('piece_folders').select('id,name,layouts,archived').eq('id', fid).maybeSingle(),
    sb.from('piece_folder_items').select('folder_id,piece_id,sort').eq('folder_id', fid),
    sb.from('pieces').select('id,title,ensemble,archived'),
  ]);
  if (!folder) return empty('找不到這個資料夾', '', '<a class="btn" href="#/pieces">回曲目</a>');
  const mine = folderPieces(folder, allP || [], items || []).filter((x) => (x.ensemble || 'tutti') === ens);
  let layout = folder.layouts?.[ens] ? JSON.parse(JSON.stringify(folder.layouts[ens])) : null;
  let sel = null, dirty = false;
  const st = () => ({ preset: 'hall', ...STAGES.hall, ...(layout?.stage || {}) });
  try { sessionStorage.setItem('seatFolder', fid); } catch { }  // 按「← 座位表」回去時，上一首／下一首照這個資料夾
  const back = mine[0] ? `#/pieces/${mine[0].id}/seating` : '#/pieces';

  // 從某一首產生（或重新產生）擺設
  const generate = async (pid) => {
    const [{ data: ch }, { data: pp }, { data: asg }] = await Promise.all([
      sb.from('seating_charts').select('*').eq('piece_id', pid).maybeSingle(),
      sb.from('piece_parts').select('*').eq('piece_id', pid),
      sb.from('part_assignments').select('*'),
    ]);
    if (!ch?.seats?.length) return toast('這首還沒有存過座位表，請先在那首排好、按儲存', 'bad');
    const r = layoutFromSeats(ch.seats, pp || [], { preset: 'hall', ...STAGES.hall, ...(ch.stage || {}) });
    const sv = await sb.rpc('save_folder_layout', { fid, ens, layout: r.layout });
    if (sv.error) return toast('儲存失敗：' + sv.error.message, 'bad');
    // 產生擺設的那首：人直接坐在原本的位置
    const seats = r.assigns.map((a) => { const sp = r.layout.spots.find((x) => x.id === a.spot); return { k: a.k, part: a.part, spot: a.spot, x: sp.x, y: sp.y, ...(typeof sp.rot === 'number' ? { rot: sp.rot } : {}) }; });
    await sb.from('seating_charts').upsert({ piece_id: pid, stage: { ...(ch.stage || {}), fixed: fid }, seats });
    toast(`已用這首建立「${folder.name}」${ENS[ens]}的舞台擺設`, 'ok');
    try { sessionStorage.setItem('seatFolder', fid); } catch { }
    location.hash = `#/pieces/${pid}/seating`;
  };
  const pickSource = () => `<div class="card"><h2>用哪一首的座位表當整場的擺設？</h2>
      <p class="small muted">選一首已經排好的座位表，網站會把裡面的椅子、打擊樂器、打擊桌、手動加的樂器變成「${esc(folder.name)}」${ENS[ens]}整場固定的擺設。其他首只要排誰坐哪裡。</p>
      <div class="fx-tray">${mine.map((x) => `<button data-gen="${x.id}">${esc(x.title)}</button>`).join('') || `<span class="muted">這個資料夾還沒有${ENS[ens]}的曲目</span>`}</div></div>`;

  if (!layout) {
    setTimeout(() => $$('[data-gen]').forEach((b) => b.addEventListener('click', () => generate(b.dataset.gen))));
    return `<a class="back" href="${back}">← 座位表</a><div class="page-head"><div><h1>舞台擺設</h1><div class="sub">${esc(folder.name)}・${ENS[ens]}</div></div></div>${pickSource()}`;
  }

  const spotSeats = () => {
    const seats = [], empties = [], paired = pairedIds(layout.spots);
    for (const sp of layout.spots) {
      if (sp.kind === 'chair') empties.push({ spot: sp.id, x: sp.x, y: sp.y, label: '', section: '', noStand: sp.noStand || paired.has(sp.id), mark: '椅', ...(typeof sp.rot === 'number' ? { rot: sp.rot } : {}) });
      else seats.push({ k: 'x:' + sp.id, part: null, inst: sp.label, shape: sp.shape, x: sp.x, y: sp.y, noPerson: true, spot: sp.id, ...(paired.has(sp.id) ? { noStand: true } : {}), ...(typeof sp.rot === 'number' ? { rot: sp.rot } : {}), ...(sp.onTable ? { onTable: `x:${sp.onTable}|null` } : {}) });
    }
    return { seats, empties };
  };
  const draw = () => {
    const { seats, empties } = spotSeats();
    const selI = seats.findIndex((s) => s.spot === sel);
    $('#ly-box').innerHTML = seatSvg({ stage: st(), seats, parts: [], ringers: [], sel: selI, empties, selSpot: sel, stands: pairStands(layout.spots) });
    const sp = layout.spots.find((x) => x.id === sel), bar = $('#ly-bar');
    bar.hidden = !sp;
    if (sp) { $('#ly-what').textContent = sp.kind === 'chair' ? '椅子' : `${sp.kind === 'obj' ? '桌子' : '樂器'}：${sp.label || ''}`; $('#ly-stand').textContent = sp.noStand ? '加回譜架' : '刪除譜架'; $('#ly-name').hidden = sp.kind === 'chair'; const pb = $('#ly-pair'); pb.hidden = sp.kind === 'obj' || !!sp.onTable; pb.textContent = sp.pair ? '各自一個譜架' : '和旁邊共用譜架'; const tb = $('#ly-table'); tb.hidden = !canTable(layout, sp); tb.textContent = sp.onTable ? '從打擊桌拿下來' : sp.kind === 'obj' ? '清空打擊桌' : '放到打擊桌'; }
    $('#ly-state').textContent = dirty ? '尚未儲存' : '已儲存';
    $('#ly-n').textContent = `椅子 ${layout.spots.filter((x) => x.kind === 'chair').length} 張・樂器 ${layout.spots.filter((x) => x.kind === 'inst').length} 樣`;
    bindDrag();
  };
  // 長按約 0.35 秒再拖；點一下是選取
  const bindDrag = () => {
    const svg = $('#ly-box svg');
    svg.addEventListener('pointerdown', (e) => {
      const q0 = svgPoint(svg, e), sp = nearestSpot(layout.spots, q0.x, st().d - q0.y, []);
      if (!sp) { sel = null; return draw(); }
      if (e.pointerType === 'mouse') e.preventDefault();
      const ox = sp.x - q0.x, oy = sp.y - (st().d - q0.y), sx0 = e.clientX, sy0 = e.clientY;
      let armed = false, gone = false;
      const timer = setTimeout(() => { if (!gone) { armed = true; try { svg.setPointerCapture(e.pointerId); } catch { } $$(`#ly-box [data-spot="${sp.id}"]`).forEach((g) => g.classList.add('dragging', 'on')); navigator.vibrate?.(15); } }, 350);
      const move = (ev) => {
        if (!armed) { if (Math.hypot(ev.clientX - sx0, ev.clientY - sy0) > 8) off(); return; }
        const q = svgPoint(svg, ev), S = st();
        sp.x = Math.round(Math.max(-S.w / 2 - 1, Math.min(S.w / 2 + 1, q.x + ox)) * 20) / 20;
        sp.y = Math.round(Math.max(-0.5, Math.min(S.d + 1, S.d - q.y + oy)) * 20) / 20;
        dirty = true;
        $$(`#ly-box [data-spot="${sp.id}"]`).forEach((g) => g.setAttribute('transform', `translate(${sp.x} ${S.d - sp.y})`));
      };
      const off = () => { gone = true; clearTimeout(timer); svg.removeEventListener('pointermove', move); svg.removeEventListener('pointerup', up); svg.removeEventListener('pointercancel', off); };
      const up = (ev) => { const tap = !armed && Math.hypot(ev.clientX - sx0, ev.clientY - sy0) <= 8; const was = armed; off(); if (tap) { sel = sel === sp.id ? null : sp.id; draw(); } else if (was) { sel = sp.id; draw(); } };
      svg.addEventListener('pointermove', move); svg.addEventListener('pointerup', up); svg.addEventListener('pointercancel', off);
    });
    svg.addEventListener('touchmove', (e) => { if (e.cancelable && svg.querySelector('.dragging')) e.preventDefault(); }, { passive: false });
  };
  const selSpot = () => layout.spots.find((x) => x.id === sel);
  const rotate = (deg) => { const sp = selSpot(); if (!sp) return; const cur = typeof sp.rot === 'number' ? sp.rot : standAngle(sp, { x: 0, y: -0.1 }); if (deg == null) delete sp.rot; else sp.rot = (((cur + deg) % 360) + 360) % 360; dirty = true; draw(); };
  const addSpot = async (kind) => {
    if (kind === 'chair') { sel = addChair(layout, st()).id; dirty = true; draw(); return toast('加了一張椅子在舞台中間，長按拖到要放的地方'); }
    const v = await askInst(); if (!v) return;
    sel = addInst(layout, v, st()).id; dirty = true; draw(); toast('加在舞台中間了，長按拖到要放的地方');
  };
  setTimeout(() => {
    draw();
    $('#ly-chair').addEventListener('click', () => addSpot('chair'));
    $('#ly-inst').addEventListener('click', () => addSpot('inst'));
    $('#ly-l').addEventListener('click', () => rotate(-15));
    $('#ly-r').addEventListener('click', () => rotate(15));
    $('#ly-c').addEventListener('click', () => rotate(null));
    $('#ly-x').addEventListener('click', () => { sel = null; draw(); });
    $('#ly-pair').addEventListener('click', () => { const m = togglePair(layout, sel); if (m) toast(m, m.startsWith('旁邊') ? 'bad' : 'ok'); dirty = true; draw(); });
    $('#ly-table').addEventListener('click', () => { const m = toggleTable(layout, sel); if (m) toast(m); dirty = true; draw(); });
    $('#ly-stand').addEventListener('click', () => { const sp = selSpot(); if (!sp) return; if (sp.noStand) delete sp.noStand; else { sp.noStand = true; const o = sp.pair && layout.spots.find((x) => x.id === sp.pair); if (o) delete o.pair; delete sp.pair; } dirty = true; draw(); });
    $('#ly-name').addEventListener('click', async () => {
      const sp = selSpot(); if (!sp) return;
      const v = await formDialog({ title: '改名稱', submit: '儲存', fields: [{ name: 'label', label: sp.kind === 'chair' ? '聲部' : '樂器名稱', value: sp.label || '' }] });
      if (!v) return; sp.label = v.label; dirty = true; draw();
    });
    $('#ly-del').addEventListener('click', (e) => {
      const b = e.currentTarget, sp = selSpot(); if (!sp) return;
      if (!b.dataset.armed) { b.dataset.armed = 1; b.textContent = '確定刪除？'; return; }
      delete b.dataset.armed; b.textContent = '刪除';
      layout.spots = layout.spots.filter((x) => x.id !== sp.id).map((x) => { const y = { ...x }; if (y.pair === sp.id) delete y.pair; if (y.onTable === sp.id) delete y.onTable; return y; });
      sel = null; dirty = true; draw();
    });
    $('#ly-save').addEventListener('click', async () => {
      const r = await sb.rpc('save_folder_layout', { fid, ens, layout });
      if (r.error) return toast('儲存失敗：' + r.error.message, 'bad');
      dirty = false; draw(); toast('舞台擺設已儲存，資料夾裡每一首都會用這個擺設', 'ok');
    });
    $('#ly-regen').addEventListener('click', () => { $('#ly-src').hidden = !$('#ly-src').hidden; });
    $$('[data-gen]').forEach((b) => b.addEventListener('click', (e) => {
      if (!b.dataset.armed) { b.dataset.armed = 1; b.textContent = '確定？會蓋掉現在的擺設'; return; }
      generate(b.dataset.gen);
    }));
    $('#ly-off')?.addEventListener('click', async (e) => {
      const b = e.currentTarget;
      if (!b.dataset.armed) { b.dataset.armed = 1; b.textContent = '確定不用整場固定擺設？'; return; }
      const r = await sb.rpc('save_folder_layout', { fid, ens, layout: null });
      if (r.error) return toast('失敗：' + r.error.message, 'bad');
      toast('已取消整場固定擺設，各首回到自己排的座位表', 'ok'); location.hash = back;
    });
  });
  return `<a class="back no-print" href="${back}">← 座位表</a>
    <div class="page-head"><div><h1>舞台擺設</h1><div class="sub">${esc(folder.name)}・${ENS[ens]}・<span id="ly-n"></span><span id="ly-state" class="chip"></span></div></div>
      <div class="actions"><button class="btn ghost" id="ly-chair">＋ 椅子</button><button class="btn ghost" id="ly-inst">＋ 樂器</button><button class="btn ghost" id="ly-regen">用某一首重新產生</button><button class="btn pri" id="ly-save">儲存</button></div></div>
    <p class="small muted fx-hint">這裡只擺椅子和樂器，整場演出（資料夾裡每一首${ENS[ens]}）都用這個擺設。<b>長按</b>椅子或樂器半秒再拖；點一下選取，可以轉方向、改名稱、刪除。</p>
    <div id="ly-src" class="card" hidden>${pickSource()}<button class="btn sm ghost danger" id="ly-off">不用整場固定擺設</button></div>
    <div id="ly-bar" class="fx-bar" hidden><b id="ly-what"></b><button class="btn sm" id="ly-l">⟲ 左轉</button><button class="btn sm" id="ly-r">右轉 ⟳</button><button class="btn sm ghost" id="ly-c">朝指揮</button><button class="btn sm ghost" id="ly-table">放到打擊桌</button><button class="btn sm ghost" id="ly-pair">和旁邊共用譜架</button><button class="btn sm ghost" id="ly-name">改名稱</button><button class="btn sm ghost" id="ly-stand">刪除譜架</button><button class="btn sm ghost danger" id="ly-del">刪除</button><button class="btn sm ghost" id="ly-x">完成</button></div>
    <div id="ly-box" class="seat-box"></div>`;
});
