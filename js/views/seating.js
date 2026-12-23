// 座位表：依編制自動排位，拖曳微調；可以手動加樂器（打名字）；大團／絲竹可以一首一首往下排；幹部與組長可以儲存
import { sb, state, route, go, esc, run, toast, empty, nameOf, formDialog, $, $$, loadFolders } from '../core.js';
import { fixedSeatingView } from './stage.js';
import { byTitle, folderPieces, pieceTitles, carryGuestSeats, asgKey, copySeats, percLayout, applyPercLayout, percGhosts, syncStageExtras, stageShape, onStage, instFootprint, seatFootprint, INST_SHAPES, percLead, isPercPart, STAGES, SEAT_STYLES, SECTIONS, autoSeat, reconcileSeats, conductorAt, guessSection, STAND_AHEAD } from '../logic.js';

export const ENSEMBLE = { tutti: '大團', sizhu: '絲竹' };
const isExtra = (s) => String(s.k).startsWith('x:');
const isGuest = (s) => String(s.k).startsWith('g:');
// 譜架方向（度，0＝右、順時針為正）：有存 rot 用 rot，沒有就朝指揮
export function standAngle(s, c) { if (typeof s.rot === 'number') return s.rot; return (Math.atan2(-(c.y - s.y), c.x - s.x) * 180) / Math.PI; }

const SEC_VAR = { 吹管: '--s-wind', 拉弦: '--s-bow', 彈撥: '--s-pluck', 打擊: '--s-perc', 低音: '--s-bass' };
const shortName = (s) => { const t = String(s || ''); return t.length > 3 ? t.slice(-2) : t; };

export function seatLabel(k, ringers, s = null) {
  if (k.startsWith('x:')) return s?.name || '';
  if (k.startsWith('g:')) return k.slice(2);
  if (k.startsWith('u:')) return nameOf(k.slice(2));
  return ringers.find((r) => r.id === k.slice(2))?.name || '槍手';
}

// 畫出座位表（預覽與編輯共用）
// 雲鑼：方框裡 3×3＋1 面小鑼；鋼片琴：外框裡一排長短不一的金屬片（cy＝左右位移）
const yunluoSvg = (cy) => `<rect class="ins" x="${X0}" y="${(cy - 0.35).toFixed(2)}" width="0.5" height="0.7" rx="0.04" />` +
  [[0.12, -0.2], [0.12, 0], [0.12, 0.2], [0.25, -0.2], [0.25, 0], [0.25, 0.2], [0.38, -0.2], [0.38, 0], [0.38, 0.2]].map(([x, y]) => `<circle class="ins-l" cx="${(X0 + x).toFixed(2)}" cy="${(cy + y).toFixed(2)}" r="0.065" />`).join('');
const glockSvg = (cy) => `<rect class="ins" x="${X0}" y="${(cy - 0.45).toFixed(2)}" width="0.45" height="0.9" rx="0.04" />` +
  Array.from({ length: 9 }, (_, j) => { const y = cy - 0.38 + j * 0.095, L = 0.36 - j * 0.025; return `<line class="ins-l bar" x1="${(X0 + 0.225 - L / 2).toFixed(2)}" y1="${y.toFixed(2)}" x2="${(X0 + 0.225 + L / 2).toFixed(2)}" y2="${y.toFixed(2)}" />`; }).join('');
// 樂器的俯視圖（朝 +x 方向演奏，人在原點）：古箏、揚琴、打擊樂器比一般人佔更多地方
const X0 = 0.42;
function instShape(f) {
  if (!f) return '';
  const fx = (n) => n.toFixed(2);
  switch (f.kind) {
    case 'zheng': return `<rect class="ins" x="${X0}" y="-1.25" width="${f.d}" height="${f.w}" rx="0.12" /><line class="ins-l" x1="${fx(X0 + 0.08)}" y1="-1.1" x2="${fx(X0 + f.d - 0.08)}" y2="0.25" />`;
    case 'yangqin': return `<polygon class="ins" points="${X0},${-f.w / 2} ${X0},${f.w / 2} ${fx(X0 + f.d)},${fx(f.w / 2 - 0.15)} ${fx(X0 + f.d)},${fx(-f.w / 2 + 0.15)}" />`;
    // 定音鼓四顆、排鼓五顆：圍著人排成弧形（往人的方向彎）
    case 'timpani': return [[-66, 0.36], [-22, 0.34], [22, 0.31], [66, 0.28]].map(([a, r]) => `<circle class="ins" cx="${fx(Math.cos(a * Math.PI / 180) * 0.95)}" cy="${fx(Math.sin(a * Math.PI / 180) * 0.95)}" r="${r}" />`).join('');
    case 'paigu': return [-56, -28, 0, 28, 56].map((a, j) => `<circle class="ins" cx="${fx(Math.cos(a * Math.PI / 180) * 0.68)}" cy="${fx(Math.sin(a * Math.PI / 180) * 0.68)}" r="${[0.12, 0.13, 0.14, 0.15, 0.16][j]}" />`).join('');
    case 'drum': return `<circle class="ins" cx="${fx(X0 + f.d / 2)}" cy="0" r="${fx(f.d / 2)}" />`;
    case 'gong': return `<line class="ins-l frame" x1="${fx(X0 + 0.25)}" y1="-0.5" x2="${fx(X0 + 0.25)}" y2="0.5" /><ellipse class="ins" cx="${fx(X0 + 0.25)}" cy="0" rx="0.07" ry="0.38" />`;
    case 'triangle': return `<polygon class="ins" points="${fx(X0 + 0.04)},-0.2 ${fx(X0 + 0.04)},0.2 ${fx(X0 + 0.38)},0" />`;
    case 'small': return `<rect class="ins" x="${X0}" y="-0.17" width="0.35" height="0.34" rx="0.08" />`;
    case 'smallgong': return `<circle class="ins" cx="${fx(X0 + 0.22)}" cy="0" r="0.21" /><circle class="ins-l" cx="${fx(X0 + 0.22)}" cy="0" r="0.13" />`;
    case 'cymbal': return `<circle class="ins" cx="${fx(X0 + 0.22)}" cy="0" r="0.22" /><circle class="ins-l" cx="${fx(X0 + 0.22)}" cy="0" r="0.04" />`;
    case 'keys': return `<rect class="ins" x="${X0}" y="${-f.w / 2}" width="${f.d}" height="${f.w}" rx="0.04" />` + Array.from({ length: 13 }, (_, j) => `<line class="ins-l" x1="${X0}" y1="${(-f.w / 2 + (j + 1) * f.w / 14).toFixed(2)}" x2="${(X0 + 0.22).toFixed(2)}" y2="${(-f.w / 2 + (j + 1) * f.w / 14).toFixed(2)}" />`).join('');
    case 'yunluo': return yunluoSvg(0);
    case 'glock': return glockSvg(0);
    default: return `<rect class="ins" x="${X0}" y="${-f.w / 2}" width="${f.d}" height="${f.w}" rx="0.05" />`;
  }
}
// 譜架（或樂器＋譜架）：整組依方向旋轉；拖靠外側的把手可以轉
export const standDist = (f) => (f ? (f.kind === 'timpani' ? 1.45 : f.kind === 'paigu' ? 0.98 : X0 + f.d + 0.12) : STAND_AHEAD);
const instCenter = (f) => (f.kind === 'timpani' ? 0.9 : f.kind === 'paigu' ? 0.68 : X0 + f.d / 2);
const standSvg = (ang, interactive, f = null, noStand = false) => {
  const sx = standDist(f);
  return `<g class="stand" transform="rotate(${ang.toFixed(1)})">${instShape(f)}${noStand ? '' : `<line x1="${sx.toFixed(2)}" y1="-0.22" x2="${sx.toFixed(2)}" y2="0.22" />`}${interactive ? `<rect class="rot" x="${(sx - 0.18).toFixed(2)}" y="-0.32" width="0.36" height="0.64" />` : ''}</g>`;
};
// 打擊：樂器、譜架固定在原地，人可以另外移動（人的位置記在 px、py；沒記就跟樂器同一點）
export const personAt = (s) => ({ x: typeof s.px === 'number' ? s.px : s.x, y: typeof s.py === 'number' ? s.py : s.y });
// 小樂器放在打擊桌上：seat.onTable＝那張桌子（座位表上的一個位置）的 seatId；樂器名稱改寫在桌上，自己不畫形狀
export function tableOf(seats, i) {
  const t = seats[i]?.onTable; if (!t) return -1;
  const j = seats.findIndex((q) => seatId(q) === t);
  return j >= 0 && j !== i && !seats[j].onTable ? j : -1;
}
// 兩個人共用一個譜架：seat.pair＝對方的「k|聲部」，兩邊互相記；畫在兩人中間前方
export const seatId = (s) => `${s.k}|${s.part}`;
export function pairOf(seats, i) {
  const s = seats[i]; if (!s?.pair) return -1;
  const j = seats.findIndex((q) => seatId(q) === s.pair);
  return j >= 0 && seats[j].pair === seatId(s) ? j : -1;
}
export const standCount = (seats, parts) => {
  // 每個人一個譜架（古箏、打擊的人也算）；打擊同一個人的第二樣以後不算；兩人共用的算一個
  const lead = percLead(seats, parts);
  let n = 0;
  seats.forEach((s, i) => {
    if (s.noPerson && seats.some((q, j) => tableOf(seats, j) === i && !q.noPerson && !q.noStand)) { n++; return; }  // 打擊桌的譜架
    if (lead[i] >= 0 || s.noPerson || s.noStand || tableOf(seats, i) >= 0) return; const j = pairOf(seats, i); if (j < 0 || i < j) n++; });
  return n;
};
// 超出舞台：有人坐的位置看人；只畫樂器的位置（打擊同一人的第二樣以後）看樂器中心
export function seatIsOut(stage, s, fp, follow) {
  if (follow && fp) {
    const r = (standAngle(s, conductorAt()) * Math.PI) / 180, ic = instCenter(fp);
    return !onStage(stage, s.x + Math.cos(r) * ic, s.y - Math.sin(r) * ic);
  }
  return !onStage(stage, s.x, s.y);
}
// vis(i)：'on' 正常、'dim' 淡淡顯示且不能拖（已固定的聲部）、'hide' 不畫
// empties：固定擺設裡這首沒人坐的椅子（淡淡的圓圈、寫聲部）；selSpot：被選取的擺設位置
export function seatSvg({ stage, seats, parts, ringers, interactive = false, compact = false, sel = -1, vis = null, ghosts = [], empties = [], selSpot = null, stands = [] }) {
  const w = stage.w, d = stage.d, pad = 0.6;
  const partOf = new Map(parts.map((p) => [p.id, p]));
  const c = conductorAt();
  const Y = (y) => d - y; // 觀眾在下方
  const grid = [];
  for (let x = Math.ceil(-w / 2); x <= w / 2; x++) grid.push(`<line x1="${x}" y1="0" x2="${x}" y2="${d}" />`);
  for (let y = 1; y < d; y++) grid.push(`<line x1="${-w / 2}" y1="${y}" x2="${w / 2}" y2="${y}" />`);
  // 打擊同一個人負責好幾樣：人只畫一次，樂器都畫在他旁邊並標名稱
  const lead = percLead(seats, parts);
  const seat = (s, i) => {
    const pt = partOf.get(s.part); const sec = pt?.section || guessSection(pt?.name || s.inst) || '';
    const L = lead[i], at = s, perc = isPercPart(pt) || (isExtra(s) && !!seatFootprint(s) && !['zheng', 'yangqin', 'keys'].includes(seatFootprint(s).kind));
    const name = seatLabel(s.k, ringers, s) || (isExtra(s) ? '（未填）' : '');
    const inst = s.label || (isExtra(s) ? (s.inst || '') : (pt?.name || ''));  // label：固定擺設裡樂器位置的名稱
    // 譜架：座位前方（朝指揮）STAND_AHEAD 公尺的一條短線
    const pj = pairOf(seats, i);
    const tj = tableOf(seats, i), onT = tj >= 0;
    const ang = standAngle({ ...s, x: at.x, y: at.y }, c), fp = onT ? null : seatFootprint(s, pt?.name);
    const solo = !!s.noPerson;  // 只放樂器、不坐人
    const out = seatIsOut(stage, at, fp, L >= 0 || solo);
    // 打擊的樂器名稱寫在樂器上（不寫在人頭上）
    const r = (ang * Math.PI) / 180, ic = fp ? instCenter(fp) : 0;
    // 打擊桌：桌上所有樂器的名稱一行一行寫在桌上
    const onIt = seats.map((q, j) => (tableOf(seats, j) === i ? j : -1)).filter((j) => j >= 0);
    const names = [...(onIt.length && !s.noPerson ? [inst] : onIt.length ? [] : [inst]), ...onIt.map((j) => { const q = seats[j]; return isExtra(q) ? q.inst || '' : partOf.get(q.part)?.name || ''; })];
    // 打擊桌上有人在打（不是只放著）：譜架畫在桌子前面，跟著桌子；打的人自己不再畫譜架
    const hostStand = onIt.some((j) => !seats[j].noPerson && !seats[j].noStand);
    const instLbl = (((perc || solo) && fp && !compact) || onIt.length ? names.map((nm, k) => `<text class="it" x="${(Math.cos(r) * ic).toFixed(2)}" y="${(Math.sin(r) * ic + 0.05 + (k - (names.length - 1) / 2) * 0.17).toFixed(2)}">${esc(String(nm).slice(0, 6))}</text>`).join('') : '')
      // 打擊樂器下面小字寫這首是誰打
      + (perc && fp && !solo && !onIt.length && !compact && name ? `<text class="it-p" x="${(Math.cos(r) * ic).toFixed(2)}" y="${(Math.sin(r) * ic + 0.22).toFixed(2)}">${esc(name.slice(0, 4))}</text>` : '');
    const detach = perc && L < 0 && !solo;  // 打擊的人：圓圈畫在人的位置，樂器留在原地
    const pp = detach ? personAt(s) : at;
    const body = solo && onT ? '' : solo ? (fp ? '' : `<rect class="solo-mk" x="-0.3" y="-0.2" width="0.6" height="0.4" rx="0.06" /><text class="it" y="0.05">${esc(inst.slice(0, 5))}</text>`) : L >= 0 ? '' : `<circle r="0.36" /><text class="nm" y="0.06">${esc(compact ? shortName(name) : name.slice(0, 4))}</text>
      ${compact || (perc && fp) || onT ? '' : `<text class="pt" y="-0.46">${esc(inst.slice(0, 5))}</text>`}`;
    const cls = `${interactive ? 'drag' : ''} ${isExtra(s) || isGuest(s) ? 'extra' : ''} ${sel === i ? 'sel' : ''} ${out ? 'out' : ''} ${L >= 0 ? 'follow' : ''} ${vis && vis(i) === 'dim' ? 'dim' : ''}`;
    const attrs = `data-i="${i}" ${s.spot ? `data-spot="${s.spot}"` : ''} transform="translate(${at.x} ${Y(at.y)})" style="--c: var(${SEC_VAR[sec] || '--muted'})"`;
    const title = `<title>${esc(name)}・${esc(inst)}${isGuest(s) ? '（還沒加入網站）' : ''}${out ? '・超出舞台' : ''}</title>`;
    // 分兩層：譜架、樂器在下層；人的圓圈在上層，所以點人一定點得到，不會點到旁邊的譜架或樂器
    return {
      u: `<g class="seat-u ${cls}" ${attrs}>${title}${standSvg(ang, interactive && sel === i, fp, pj >= 0 || (solo && !hostStand) || !!s.noStand || onT)}${pj > i ? sharedStand(s, seats[pj]) : ''}${instLbl}</g>`,
      o: body ? `<g class="seat ${cls}" data-i="${i}" ${s.spot ? `data-spot="${s.spot}"` : ''} transform="translate(${pp.x} ${Y(pp.y)})" style="--c: var(${SEC_VAR[sec] || '--muted'})">${title}${body}</g>` : '',
    };
  };
  // 共用的譜架：兩人中間、朝兩人平均的方向往前，畫寬一點
  const sharedStand = (a, b) => {
    // 各自原本譜架的位置（有樂器的人譜架在樂器前面），取中間
    const ra = (standAngle(a, c) * Math.PI) / 180, rb = (standAngle(b, c) * Math.PI) / 180;
    const da = standDist(seatFootprint(a, partOf.get(a.part)?.name)), db = standDist(seatFootprint(b, partOf.get(b.part)?.name));
    const ux = Math.cos(ra) + Math.cos(rb), uy = Math.sin(ra) + Math.sin(rb), ang = (Math.atan2(uy, ux) * 180) / Math.PI;
    const mx = (Math.cos(ra) * da + (b.x - a.x) + Math.cos(rb) * db) / 2, my = (Math.sin(ra) * da - (b.y - a.y) + Math.sin(rb) * db) / 2;
    return `<g class="stand shared" transform="translate(${mx.toFixed(2)} ${my.toFixed(2)}) rotate(${ang.toFixed(1)})"><line x1="0" y1="-0.32" x2="0" y2="0.32" /></g>`;
  };
  // 選取打擊的人或樂器：用虛線連起這個人和他這首要打的每樣樂器
  const links = (() => {
    if (sel < 0 || !seats[sel] || !isPercPart(partOf.get(seats[sel].part))) return '';
    const k = seats[sel].k, li = seats.findIndex((q, j) => q.k === k && lead[j] < 0 && isPercPart(partOf.get(q.part)));
    if (li < 0) return '';
    const P = personAt(seats[li]);
    return seats.map((q, j) => {
      if (q.k !== k || !isPercPart(partOf.get(q.part))) return '';
      const f = seatFootprint(q, partOf.get(q.part)?.name), r = (standAngle(q, c) * Math.PI) / 180, ic = f ? instCenter(f) : 0;
      return `<line class="plink" x1="${P.x}" y1="${Y(P.y)}" x2="${(q.x + Math.cos(r) * ic).toFixed(2)}" y2="${(Y(q.y) + Math.sin(r) * ic).toFixed(2)}" />`;
    }).join('');
  })();
  // 跟著別人的樂器先畫，人的圓圈畫在最上面
  const order = seats.map((_, i) => i).sort((a, b) => (lead[b] >= 0) - (lead[a] >= 0));
  // 舞台輪廓：長方形，或弧形前緣＋梯形（藝文中心視聽館）
  const sh = stageShape(stage), cid = 'stc' + Math.random().toString(36).slice(2, 8);
  const outline = sh
    ? `<path class="stage" d="M${-w / 2} ${Y(sh.apron)} Q0 ${Y(-sh.apron)} ${w / 2} ${Y(sh.apron)} L${sh.backW / 2} ${Y(d)} L${-sh.backW / 2} ${Y(d)} Z" />`
    : `<rect class="stage" x="${-w / 2}" y="0" width="${w}" height="${d}" rx="0.25" />`;
  const marks = sh ? `<line class="pros" x1="${-w / 2}" y1="${Y(sh.apron)}" x2="${w / 2}" y2="${Y(sh.apron)}" />
    <text class="lbl" x="${-w / 2 + 0.15}" y="${Y(sh.apron) - 0.12}">台口線</text>
    <text class="lbl" x="0" y="${-0.15}" text-anchor="middle">後幕（${sh.backW} m）</text>` : '';
  return `<svg class="seat-svg ${compact ? 'compact' : ''}" viewBox="${-w / 2 - pad} ${-pad} ${w + pad * 2} ${d + pad * 2 + 0.5}" role="img" aria-label="座位表">
    <defs><clipPath id="${cid}">${outline.replace('class="stage" ', '')}</clipPath></defs>
    ${outline}
    <g class="grid" clip-path="url(#${cid})">${grid.join('')}</g>${marks}
    <text class="aud" x="0" y="${d + 0.62}">觀　眾　席</text>
    <g class="cond" transform="translate(${c.x} ${Y(c.y)})"><rect x="-0.35" y="-0.22" width="0.7" height="0.44" rx="0.08" /><text y="0.065">指揮</text></g>
    ${ghosts.map((g) => { const f = instFootprint(g.name), ang = standAngle(g, conductorAt()), r = (ang * Math.PI) / 180, ic = f ? instCenter(f) : 0.5;
      return `<g class="seat-u ghost ${g.spot && g.spot === selSpot ? 'sel-spot' : ''}" ${g.spot ? `data-spot="${g.spot}"` : ''} transform="translate(${g.x} ${Y(g.y)})" style="--c: var(--s-perc)"><title>${esc(g.name)}（這首沒有，但還擺在台上）</title>${standSvg(ang, false, f)}<text class="it" x="${(Math.cos(r) * ic).toFixed(2)}" y="${(Math.sin(r) * ic + 0.05).toFixed(2)}">${esc(String(g.name).slice(0, 6))}</text><text class="it-p" x="${(Math.cos(r) * ic).toFixed(2)}" y="${(Math.sin(r) * ic + 0.22).toFixed(2)}">這首沒人打</text></g>`; }).join('')}
    ${stands.map((t) => `<g class="stand shared" transform="translate(${t.x.toFixed(2)} ${Y(t.y).toFixed(2)}) rotate(${t.ang.toFixed(1)})"><line x1="0" y1="-0.32" x2="0" y2="0.32" /></g>`).join('')}
    ${empties.map((e) => { const ang = standAngle(e, conductorAt());
      return `<g class="seat-u empty-chair ${e.spot === selSpot ? 'sel-spot' : ''}" data-spot="${e.spot}" transform="translate(${e.x} ${Y(e.y)})" style="--c: var(${SEC_VAR[e.section] || '--muted'})">${standSvg(ang, false, null, !!e.noStand)}<circle r="0.36" /><text class="nm" y="0.06">${esc(e.mark || '空')}</text>${compact ? '' : `<text class="pt" y="-0.46">${esc(String(e.label || '').slice(0, 5))}</text>`}</g>`; }).join('')}
    ${(() => { const g = order.filter((i) => !vis || vis(i) !== 'hide').map((i) => seat(seats[i], i)); return g.map((x) => x.u).join('') + links + g.map((x) => x.o).join(''); })()}
  </svg>`;
}

route('/pieces/:id/seating', async ({ id }) => {
  const p = state.p;
  const [pc, parts, asg, chart, ringers] = await Promise.all([
    sb.from('pieces').select('*').eq('id', id).maybeSingle(),
    sb.from('piece_parts').select('*').eq('piece_id', id).order('sort'),
    sb.from('part_assignments').select('*'),
    sb.from('seating_charts').select('*').eq('piece_id', id).maybeSingle(),
    p.viewAll ? sb.from('ringers').select('id,name') : { data: [] },
  ]);
  if (!pc.data) return empty('找不到這首曲目', '', '<a class="btn" href="#/pieces">回曲目</a>');
  // 同一團（大團／絲竹）本學期的曲目，照曲目頁的順序，可以按上一首／下一首
  const ens = pc.data.ensemble || 'tutti';
  // 從資料夾的「座位表」進來：上一首／下一首照資料夾裡的曲目；否則照同一團（大團／絲竹）
  const { data: allP } = await sb.from('pieces').select('id,title,ensemble,archived');
  const live = (allP || []).filter((x) => !x.archived).sort(byTitle);
  let folder = null, order = live.filter((x) => (x.ensemble || 'tutti') === ens);
  const fid = (() => { try { return sessionStorage.getItem('seatFolder'); } catch { return null; } })();
  if (fid) {
    const [{ data: fd }, { data: fi }] = await Promise.all([sb.from('piece_folders').select('id,name,layouts,archived').eq('id', fid).maybeSingle(), sb.from('piece_folder_items').select('folder_id,piece_id,sort').eq('folder_id', fid)]);
    if (fd && (fi || []).some((x) => x.piece_id === id)) { folder = fd; order = folderPieces(fd, allP || [], fi); }
  }
  // 從已封存的資料夾進來：就算用的是別的資料夾的固定擺設，上一首／下一首仍照這個資料夾
  const from = folder?.archived ? folder : null;
  // 不是從資料夾進來（例：手機直接開連結）：這首如果在有整場固定擺設的資料夾裡，也一樣用固定擺設
  if (!folder || !folder.layouts?.[ens]?.spots?.length) {
    const { data: its } = await sb.from('piece_folder_items').select('folder_id').eq('piece_id', id);
    const fids = (its || []).map((x) => x.folder_id);
    if (fids.length) {
      const { data: fs } = await sb.from('piece_folders').select('id,name,layouts,archived').in('id', fids);
      const pref = chart.data?.stage?.fixed;
      const cand = (fs || []).filter((f) => f.layouts?.[ens]?.spots?.length).sort((a, b) => (b.id === pref) - (a.id === pref) || (a.archived ? 1 : 0) - (b.archived ? 1 : 0))[0];
      if (cand) folder = cand;
      if (cand && !from) {
        const { data: fi2 } = await sb.from('piece_folder_items').select('folder_id,piece_id,sort').eq('folder_id', cand.id);
        order = folderPieces(cand, allP || [], fi2 || []);
        try { sessionStorage.setItem('seatFolder', cand.id); } catch { }
      }
    }
  }
  const at = order.findIndex((x) => x.id === id);
  // 資料夾有「整場固定擺設」：椅子、樂器不動，只排人
  if (folder && folder.layouts?.[ens]?.spots?.length) {
    const pts0 = parts.data || [];
    return fixedSeatingView({ id, pc: pc.data, folder, navName: (from || folder).name, ens, order, pts: pts0, myAsg: (asg.data || []).filter((a) => pts0.some((x) => x.id === a.part_id)), rs: ringers.data || [], saved: chart.data, canEdit: p.seatEdit });
  }
  // 打擊位置一樣：可以勾任何曲目（大團、絲竹都可以）；資料夾／同一團的排前面
  const inOrder = new Set(order.map((x) => x.id));
  const shareList = [...order, ...live.filter((x) => !inOrder.has(x.id))];
  const prev = at > 0 ? order[at - 1] : null, next = at >= 0 && at < order.length - 1 ? order[at + 1] : null;
  const pts = parts.data || [];
  const myAsg = (asg.data || []).filter((a) => pts.some((x) => x.id === a.part_id));
  const rs = ringers.data || [];
  const canEdit = p.seatEdit;
  const saved = chart.data;
  const st = { preset: 'hall', style: 'arc', ...STAGES.hall, ...(saved?.stage || {}) };
  let seats, missing = [];
  if (saved?.seats?.length) ({ seats, missing } = reconcileSeats(carryGuestSeats(saved.seats, myAsg, state.people, rs), pts, myAsg));
  else seats = autoSeat(pts, myAsg, st);
  let dirty = !saved, savedNow = !!saved, sel = -1;
  // 分聲部排：上面點選要排的聲部（可以多選），只顯示這幾個聲部；儲存後這幾個聲部「固定」，之後淡淡地一直顯示在座位表上
  const filt = new Set(), done = new Set((saved?.stage?.done || []).filter((x) => SECTIONS.includes(x)));
  let savingNow = false;
  let zoom = window.innerWidth < 700 ? 2 : 1;  // 手機一打開就放大，人比較好點
  let switchArmed = false, snap = '';  // snap：上次儲存／切換聲部時的座位，用來判斷有沒有排到一半
  const secOfSeat = (q) => { const pt = pts.find((x) => x.id === q.part); return pt?.section || guessSection(pt?.name || q.inst) || ''; };
  const vis = (i) => {
    if (!filt.size) return 'on';
    const sec = secOfSeat(seats[i]);
    if (filt.has(sec) || !SECTIONS.includes(sec)) return 'on';
    return done.has(sec) ? 'dim' : 'hide';
  };
  // 新排進編制的人（包括 Excel 匯入、還沒加入網站的人）：自動放到空位，之後再拖
  const placeMissing = () => {
    if (!missing.length) return;
    const auto = autoSeat(pts, myAsg, st);
    for (const m of missing) {
      const cand = auto.filter((a) => a.part === m.part).concat(auto);
      const free = cand.find((a) => !seats.some((s) => Math.hypot(s.x - a.x, s.y - a.y) < 0.6)) || cand[0] || { x: 0, y: 2 };
      seats.push({ ...m, x: free.x, y: free.y });
    }
    missing = []; dirty = true;
  };
  placeMissing();
  // 打擊位置共用：勾選的幾首（同一團）打擊樂器放在同一個位置（跟著樂器、不跟著人）；勾選記在各首座位表的 stage.percShare
  let percSynced = false, percShare = !!saved?.stage?.percShare, percLock = !!saved?.stage?.percLock;
  // 鎖定時拖不動的東西：打擊樂器本身（人還是可以拖）、手動加的不坐人樂器、打擊桌
  const isLockedObj = (q, role) => percLock && (role === 'inst' || (String(q.k).startsWith('x:') && !!q.noPerson));
  const tuttiIds = shareList.map((x) => x.id);
  // 平常的同步（儲存、打開、重排、淡色樂器）只在同一團裡：拉絲竹的打擊樂器，大團不會跟著動；跨團只在按「套用」時複製一次
  const ensOf = new Map(shareList.map((x) => [x.id, x.ensemble || 'tutti']));
  const sharedCharts = (T) => T.charts.filter((c) => (c.piece_id === id ? percShare : c.stage?.percShare) && ensOf.get(c.piece_id) === ens);
  const loadTutti = async () => {
    if (!tuttiIds.length) return { charts: [], parts: [] };
    const [c, q] = await Promise.all([
      sb.from('seating_charts').select('piece_id,seats,stage,updated_at').in('piece_id', tuttiIds),
      sb.from('piece_parts').select('id,piece_id,name,section').in('piece_id', tuttiIds),
    ]);
    return { charts: c.data || [], parts: q.data || [] };
  };
  let Tcache = { charts: [], parts: [] };
  if (tuttiIds.length > 1) {
    const T = Tcache = await loadTutti();
    if (percShare) {
      const r = applyPercLayout(seats, pts, percLayout(sharedCharts(T), T.parts));
      if (r.changed) { seats = r.seats; dirty = true; percSynced = true; }
      // 打擊桌、不坐人的樂器：照最新儲存的那首搬過來
      const newest = sharedCharts(T).sort((a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || '')))[0];
      if (newest && newest.piece_id !== id) { const e = syncStageExtras(seats, newest.seats); if (e.changed) { seats = e.seats; dirty = true; percSynced = true; } }
    }
  }
  const extras = () => seats.filter(isExtra);
  const reseat = () => {
    const auto = autoSeat(pts, myAsg, st);
    if (filt.size) {
      // 分聲部排時只重排選取的聲部，其他聲部（包括已固定的）不動
      const pos = new Map(auto.map((a) => [a.k + '|' + a.part, a]));
      seats = seats.map((q, i) => { const a = pos.get(q.k + '|' + q.part); return vis(i) === 'on' && a ? { ...q, x: a.x, y: a.y } : q; });
    } else seats = auto.concat(extras());
    // 大團重排時打擊樂器仍放在整場固定的位置（其他大團曲目的打擊位置）
    if (percShare) seats = applyPercLayout(seats, pts, percLayout(sharedCharts(Tcache).filter((c) => c.piece_id !== id), Tcache.parts)).seats;
    missing = []; sel = -1; dirty = true; draw();
  };
  const c0 = conductorAt();
  const rotate = (i, deg) => {
    if (isLockedObj(seats[i], isPercPart(pts.find((p) => p.id === seats[i].part)) ? 'inst' : 'all')) return toast('樂器位置鎖定中，不能轉方向'); const s = seats[i]; const a = deg == null ? null : (((standAngle(s, c0) + deg) % 360) + 360) % 360; if (a == null) delete s.rot; else s.rot = a; dirty = true; draw(); };
  // 手動新增或修改樂器（不在編制裡的人、借來的樂器等）
  const editExtra = async (i = null) => {
    const cur = i == null ? null : seats[i];
    const v = await formDialog({
      title: cur ? '修改樂器' : '新增樂器', submit: cur ? '儲存' : '加進座位表', danger: cur ? '刪除這個位置' : null,
      fields: [
        { name: 'inst', label: '樂器', value: cur?.inst || '', required: true, placeholder: '例：揚琴、定音鼓、鍵盤' },
        { name: 'empty', label: '不坐人', type: 'toggle', text: '只放樂器，不坐人（例：擺在台上的鋼琴、備用的鼓）', value: !!cur?.noPerson },
        { name: 'name', label: '名字（選填，不坐人就不用填）', value: cur?.name || '', placeholder: '例：王小明、外聘老師' },
        { name: 'shape', label: '形狀', type: 'select', value: cur?.shape || '',
          options: [['', '依樂器名稱自動判斷'], ['none', '一般（只有人＋譜架）'], ...Object.entries(INST_SHAPES).map(([k, v]) => [k, v[0]])],
          hint: '樂器名稱打「定音鼓」「古箏」這類，會自動畫出形狀；認不出來的再從這裡選' },
      ],
    });
    if (!v) return;
    if (v.__danger) { seats.splice(i, 1); sel = -1; }
    else if (cur) { seats[i] = { ...cur, inst: v.inst, name: v.empty ? '' : v.name, shape: v.shape || undefined, noPerson: !!v.empty || undefined }; if (!v.shape) delete seats[i].shape; if (!v.empty) delete seats[i].noPerson; }
    else {
      // 放在後排中央附近的空位
      const spots = [];
      for (let y = Math.min(st.d - 0.6, 3); y <= st.d - 0.6; y += 0.6) for (let x = 0; x <= st.w / 2 - 0.5; x += 0.6) spots.push([x, y], [-x, y]);
      const free = spots.find(([x, y]) => !seats.some((q) => Math.hypot(q.x - x, q.y - y) < 1.0)) || [0, st.d / 2];
      seats.push({ k: 'x:' + Math.random().toString(36).slice(2, 10), part: null, inst: v.inst, name: v.empty ? '' : v.name, ...(v.shape ? { shape: v.shape } : {}), ...(v.empty ? { noPerson: true } : {}), x: free[0], y: free[1] });
    }
    dirty = true; draw();
  };

  const draw = () => {
    const zoomed = () => { const svg = $('#seat-box svg'); if (svg) svg.style.minWidth = zoom > 1 ? `${Math.round(520 * zoom)}px` : ''; };
    setTimeout(zoomed);
    const ghosts = percShare && (!filt.size || filt.has('打擊')) ? percGhosts(percLayout(sharedCharts(Tcache).filter((c) => c.piece_id !== id), Tcache.parts), pts) : [];
    $('#seat-box').innerHTML = seatSvg({ stage: st, seats, parts: pts, ringers: rs, interactive: canEdit, sel, vis, ghosts });
    $$('#seat-filt [data-sec]').forEach((b) => {
      const k = b.dataset.sec; b.classList.toggle('on', k ? filt.has(k) : !filt.size); b.classList.toggle('done', !!k && done.has(k));
    });
    $('#seat-done').textContent = done.size ? `已固定：${SECTIONS.filter((x) => done.has(x)).join('、')}` : '';
    const bar = $('#seat-sel');
    if (bar) {
      const s = seats[sel];
      bar.hidden = !s;
      if (s) {
        const ip = pts.find((x) => x.id === s.part)?.name || s.inst || '';
        $('#sel-name').textContent = `${seatLabel(s.k, rs, s) || ''}${isGuest(s) ? '（未加入）' : ''}${ip ? '・' + ip : ''}`;
        $('#sel-edit').hidden = !isExtra(s);
        $('#sel-drop').hidden = !(p.officer && !isExtra(s));
        $('#sel-here').hidden = percLead(seats, pts)[sel] < 0;
        const sp = $('#sel-pair'); sp.hidden = !!s.noPerson || !!s.noStand;
        const st0 = $('#sel-table'), fk = seatFootprint(s, pts.find((x) => x.id === s.part)?.name)?.kind;
        const hosts = seats.some((q, j) => tableOf(seats, j) === sel);
        st0.hidden = !(tableOf(seats, sel) >= 0 || hosts || fk === 'table' || fk === 'cymbal' || fk === 'drum' || fk === 'smallgong' || fk === 'triangle' || fk === 'small');
        st0.textContent = tableOf(seats, sel) >= 0 ? '從打擊桌拿下來' : hosts ? '清空打擊桌' : '放到打擊桌';
        const ns = $('#sel-nostand'); ns.hidden = !!s.noPerson; ns.textContent = s.noStand ? '加回譜架' : '刪除譜架'; sp.textContent = pairOf(seats, sel) >= 0 ? '各自一個譜架' : '和旁邊共用譜架';
      }
    }
    const ld = percLead(seats, pts), outList = seats.map((q, j) => seatIsOut(st, q, seatFootprint(q, pts.find((p) => p.id === q.part)?.name), ld[j] >= 0 || !!q.noPerson) ? j : -1).filter((j) => j >= 0), outN = outList.length;
    const outName = (j) => { const q = seats[j], ip = pts.find((p) => p.id === q.part)?.name || q.inst || ''; return `${seatLabel(q.k, rs, q) || ''}${ip ? '（' + ip + '）' : ''}`; };
    $('#seat-perc').hidden = !percSynced;
    const sn = $('#stand-n'); if (sn) sn.textContent = standCount(seats, pts);
    const pb = $('#perc-share'); if (pb) pb.hidden = !(canEdit && shareList.length > 1 && filt.has('打擊'));
    $('#seat-out').innerHTML = outN ? `⚠ 有 ${outN} 個位置超出舞台（紅色）：${esc(outList.map(outName).join('、'))}，請拖回台上` : '';
    $('#seat-miss').innerHTML = missing.length ? `<b>還沒排進座位：</b>${missing.map((m) => esc(seatLabel(m.k, rs))).join('、')}${canEdit ? ' <button class="btn sm" id="place-miss">放進座位表</button>' : ''}` : '';
    $('#seat-state').textContent = dirty ? (canEdit ? '尚未儲存' : '') : (savedNow ? '已儲存' : '');
    $('#place-miss')?.addEventListener('click', () => { placeMissing(); draw(); });
    if (canEdit) bindDrag();
  };

  let dragging = false;
  const bindDrag = () => {
    const svg = $('#seat-box svg');
    const toSvg = (ev) => { const pt = svg.createSVGPoint(); pt.x = ev.clientX; pt.y = ev.clientY; return pt.matrixTransform(svg.getScreenCTM().inverse()); };
    const mark = () => { if (!dirty) { dirty = true; $('#seat-state').textContent = '尚未儲存'; } };
    // 手指按下去：選「離按的地方最近」的人（不是剛好蓋在最上面的那個），人擠的時候才不會抓到隔壁
    const ldNow = percLead(seats, pts);
    // 回傳 [位置, 抓到的是什麼]：'p'＝打擊的人（只動人）、'inst'＝打擊的樂器（只動樂器和譜架）、'all'＝一般的人（人和譜架一起動）
    const isPercSeat = (q) => isPercPart(pts.find((p) => p.id === q.part));
    const pick = (x, y) => {
      let best = -1, bd = 0.45, role = 'all';  // 只認按在圓圈（或樂器）上的，按旁邊空白不會抓到人
      seats.forEach((q, i) => {
        if (vis(i) !== 'on') return;
        if (tableOf(seats, i) >= 0 && (q.noPerson || ldNow[i] >= 0)) return;  // 放在打擊桌上、沒有人的樂器：看不到，不能抓（拖桌子就好）
        const f = tableOf(seats, i) >= 0 ? null : seatFootprint(q, pts.find((p) => p.id === q.part)?.name);
        const perc = isPercSeat(q) && !q.noPerson;
        const cand = [];
        if (perc) {
          if (ldNow[i] < 0) { const P = personAt(q); cand.push([Math.hypot(P.x - x, P.y - y), 'p']); }
          cand.push([Math.hypot(q.x - x, q.y - y) + 0.1, 'inst']);
        } else cand.push([Math.hypot(q.x - x, q.y - y), 'all']);
        if (f) { const r = (standAngle(q, conductorAt()) * Math.PI) / 180, ic = f.kind === 'timpani' ? 0.9 : f.kind === 'paigu' ? 0.68 : 0.42 + f.d / 2; cand.push([Math.hypot(q.x + Math.cos(r) * ic - x, q.y - Math.sin(r) * ic - y) + 0.15, perc ? 'inst' : 'all']); }
        for (const [dd, rl] of cand) if (dd < bd) { bd = dd; best = i; role = rl; }
      });
      return [best, role];
    };
    svg.addEventListener('pointerdown', (e) => {
      const q0 = toSvg(e), x0 = q0.x, y0 = st.d - q0.y;
      const rotEl = e.target.closest?.('.rot');
      // 選取中的那個人：拖他的譜架（短線）轉方向，每 5 度一格
      if (rotEl && sel >= 0 && isLockedObj(seats[sel], isPercPart(pts.find((p) => p.id === seats[sel].part)) ? 'inst' : 'all')) { e.preventDefault(); return toast('樂器位置鎖定中，不能轉方向'); }
      if (rotEl && sel >= 0) {
        e.preventDefault(); svg.setPointerCapture(e.pointerId);
        const i = sel, h = rotEl.closest('.stand');
        const move = (ev) => {
          const q = toSvg(ev), s = seats[i];
          const a = Math.round(((Math.atan2(q.y - (st.d - s.y), q.x - s.x) * 180) / Math.PI) / 5) * 5;
          s.rot = ((a % 360) + 360) % 360; h.setAttribute('transform', `rotate(${s.rot})`); mark();
        };
        const up = () => { svg.removeEventListener('pointermove', move); svg.removeEventListener('pointerup', up); svg.removeEventListener('pointercancel', up); draw(); };
        svg.addEventListener('pointermove', move); svg.addEventListener('pointerup', up); svg.addEventListener('pointercancel', up);
        return;
      }
      const [i, role] = pick(x0, y0);
      if (i < 0) return;  // 按到空白處：讓手機可以捲動
      const locked = isLockedObj(seats[i], role);
      // 打擊的樂器第一次被單獨移動前，先把人的位置記下來，人才不會跟著樂器跑
      if (role === 'inst' && ldNow[i] < 0 && !seats[i].noPerson && typeof seats[i].px !== 'number') seats[i] = { ...seats[i], px: seats[i].x, py: seats[i].y };
      // 防呆：要「長按」一下才能拖（約 0.35 秒，圓圈變色、手機會震一下）；直接滑過去只會捲動畫面，點一下是選取
      if (e.pointerType === 'mouse') e.preventDefault();
      const mates = $$(`#seat-box ${role === 'p' ? '.seat' : role === 'inst' ? '.seat-u' : ''}[data-i="${i}"]`);
      const P0 = role === 'p' ? personAt(seats[i]) : seats[i];
      const ox = P0.x - x0, oy = P0.y - y0;  // 手指跟圓心的差距，拖的時候保持
      const sx0 = e.clientX, sy0 = e.clientY;
      let armed = false, gone = false;
      mates.forEach((m) => m.classList.add('hold'));
      const timer = setTimeout(() => {
        if (gone) return;
        if (locked) { toast('樂器位置鎖定中，只能拖人（要改請到「打擊」取消鎖定再套用）'); return; }
        armed = true; dragging = true;
        try { svg.setPointerCapture(e.pointerId); } catch { }
        mates.forEach((m) => { m.classList.remove('hold'); m.classList.add('on'); });
        navigator.vibrate?.(15);
      }, 350);
      const move = (ev) => {
        if (!armed) {
          // 還沒長按完就移動：當作捲動或不小心滑到，不拖
          if (Math.hypot(ev.clientX - sx0, ev.clientY - sy0) > 8) { cancel(); }
          return;
        }
        const q = toSvg(ev);
        // 只有樂器、沒有人的位置（打擊同一人的第二樣、不坐人的樂器）：樂器畫在點的前面，點本身可以超出台面一點，樂器才能貼到後幕
        const m = role === 'p' ? 0.3 : (seats[i].noPerson || ldNow[i] >= 0 || role === 'inst') ? -1.6 : 0.3;
        const x = Math.max(-st.w / 2 + m, Math.min(st.w / 2 - m, Math.round((q.x + ox) * 20) / 20));
        const y = Math.max(Math.min(0.3, m), Math.min(st.d - m, Math.round((st.d - q.y + oy) * 20) / 20));
        seats[i] = role === 'p' ? { ...seats[i], px: x, py: y } : { ...seats[i], x, y };
        for (const m of mates) { m.setAttribute('transform', `translate(${x} ${st.d - y})`); m.classList.toggle('out', role === 'p' ? !onStage(st, x, y) : seatIsOut(st, seats[i], seatFootprint(seats[i], pts.find((p) => p.id === seats[i].part)?.name), percLead(seats, pts)[i] >= 0 || !!seats[i].noPerson)); }
        mark();
      };
      const off = () => { gone = true; clearTimeout(timer); dragging = false; svg.removeEventListener('pointermove', move); svg.removeEventListener('pointerup', up); svg.removeEventListener('pointercancel', cancel); mates.forEach((m) => m.classList.remove('hold', 'on')); };
      const cancel = () => { const was = armed; off(); if (was) draw(); };
      const up = (ev) => {
        const tap = !armed && Math.hypot(ev.clientX - sx0, ev.clientY - sy0) <= 8;
        const was = armed; off();
        if (was || tap) { sel = i; draw(); }  // 點一下或拖完：選取這個位置，可以轉方向
      };
      svg.addEventListener('pointermove', move); svg.addEventListener('pointerup', up); svg.addEventListener('pointercancel', cancel);
    });
    // 長按開始拖之後，手指移動不要捲動畫面
    svg.addEventListener('touchmove', (e) => { if (dragging) e.preventDefault(); }, { passive: false });
  };

  setTimeout(() => {
    draw();
    // 即時同步：別人（例如指揮）按儲存後，這邊自動換成新的座位；自己還有沒存的調整時先提醒，不直接蓋掉
    let remote = null, myVer = saved?.updated_at || '';
    const apply = (row) => {
      const g = reconcileSeats(row.seats || [], pts, myAsg);
      seats = g.seats; missing = g.missing; placeMissing(); dirty = false; savedNow = true; sel = -1;
      done.clear(); (row.stage?.done || []).filter((x) => SECTIONS.includes(x)).forEach((x) => done.add(x));
      myVer = row.updated_at || myVer; remote = null; snap = JSON.stringify(seats); draw();
    };
    if (sb.channel) {
      const ch = sb.channel('seat-' + id).on('postgres_changes', { event: '*', schema: 'public', table: 'seating_charts', filter: `piece_id=eq.${id}` }, (pl) => {
        const row = pl.new; if (!row?.seats || (row.updated_at && row.updated_at === myVer)) return;
        if (savingNow) return;  // 自己剛按的儲存
        if (dirty && canEdit) { remote = row; $('#seat-remote').hidden = false; return; }
        apply(row); toast('座位表剛被更新了（別人按了儲存）', 'ok');
      }).subscribe();
      const off = () => { sb.removeChannel(ch); document.removeEventListener('routed', off); };
      document.addEventListener('routed', off);
    }
    $('#remote-load')?.addEventListener('click', () => { if (remote) apply(remote); $('#seat-remote').hidden = true; });
    $('#remote-keep')?.addEventListener('click', () => { $('#seat-remote').hidden = true; });
    const syncCustom = () => { $$('.st-custom').forEach((el) => (el.hidden = $('#st-preset').value !== 'custom')); };
    const restage = () => {
      const pr = $('#st-preset').value;
      Object.assign(st, { preset: pr, style: $('#st-style').value });
      if (pr === 'custom') Object.assign(st, { w: Math.max(4, Math.min(30, +$('#st-w').value || 12)), d: Math.max(3, Math.min(20, +$('#st-d').value || 8)) });
      else Object.assign(st, { w: STAGES[pr].w, d: STAGES[pr].d });
      syncCustom();
    };
    $('#st-preset')?.addEventListener('change', () => { restage(); reseat(); });
    $('#st-style')?.addEventListener('change', () => { restage(); reseat(); });
    $$('.st-custom input').forEach((el) => el.addEventListener('change', () => { restage(); reseat(); }));
    $('#add-extra')?.addEventListener('click', () => editExtra());
    $('#sel-l')?.addEventListener('click', () => sel >= 0 && rotate(sel, -15));
    $('#sel-r')?.addEventListener('click', () => sel >= 0 && rotate(sel, 15));
    $('#sel-reset')?.addEventListener('click', () => sel >= 0 && rotate(sel, null));
    $('#sel-edit')?.addEventListener('click', () => sel >= 0 && editExtra(sel));
    // 小樂器放到打擊桌：找附近（3 公尺內）的打擊桌；沒有就在這樣樂器的位置新增一張「打擊桌」（不坐人）
    $('#sel-table')?.addEventListener('click', () => {
      if (sel < 0) return;
      const s = seats[sel];
      if (tableOf(seats, sel) >= 0) { delete seats[sel].onTable; dirty = true; draw(); return toast('已從打擊桌拿下來'); }
      const on = seats.map((q, j) => (tableOf(seats, j) === sel ? j : -1)).filter((j) => j >= 0);
      if (on.length) { on.forEach((j) => delete seats[j].onTable); dirty = true; draw(); return toast('打擊桌上的樂器都拿下來了'); }
      // 只認「打擊桌」（不坐人的桌子），不會把樂器疊到別的小樂器上
      const isTable = (q, j) => j !== sel && !q.onTable && q.noPerson && (q.shape === 'table' || /桌/.test(q.inst || ''));
      let best = -1, bd = 3;
      seats.forEach((q, j) => { if (!isTable(q, j)) return; const d = Math.hypot(q.x - s.x, q.y - s.y); if (d < bd) { bd = d; best = j; } });
      if (best < 0) {
        const r = (standAngle(s, conductorAt()) * Math.PI) / 180;
        seats.push({ k: 'x:' + Math.random().toString(36).slice(2, 10), part: null, inst: '打擊桌', shape: 'table', noPerson: true, x: Math.round((s.x + Math.cos(r) * 0.3) * 20) / 20, y: Math.round((s.y - Math.sin(r) * 0.3) * 20) / 20, ...(typeof s.rot === 'number' ? { rot: s.rot } : {}) });
        best = seats.length - 1;
      }
      seats[sel] = { ...s, onTable: seatId(seats[best]) };
      dirty = true; draw(); toast(`放到「${seats[best].inst || '打擊桌'}」上了；拖桌子可以整張移動`, 'ok');
    });
    // 不需要譜架的人：刪掉他的譜架（有共用的先拆開）；再按一次加回來
    $('#sel-nostand')?.addEventListener('click', () => {
      if (sel < 0) return;
      const j = pairOf(seats, sel); if (j >= 0) { delete seats[j].pair; delete seats[sel].pair; }
      if (seats[sel].noStand) delete seats[sel].noStand; else seats[sel] = { ...seats[sel], noStand: true };
      dirty = true; draw();
    });
    // 共用譜架：跟最近（同聲部優先、1.6 公尺內）還沒共用的人一組；再按一次拆開
    $('#sel-pair')?.addEventListener('click', () => {
      if (sel < 0) return;
      const s = seats[sel], j0 = pairOf(seats, sel);
      if (j0 >= 0) { delete seats[sel].pair; delete seats[j0].pair; dirty = true; draw(); return toast('改回各自一個譜架'); }
      const fpOf = (q) => seatFootprint(q, pts.find((x) => x.id === q.part)?.name);
      let best = -1, bd = fpOf(s) ? 2.6 : 1.6;  // 有樂器（打擊、古箏）的人隔比較遠，範圍放大
      seats.forEach((q, j) => {
        if (j === sel || q.noPerson || q.noStand || pairOf(seats, j) >= 0 || vis(j) !== 'on') return;
        const d = Math.hypot(q.x - s.x, q.y - s.y) - (q.part === s.part ? 0.3 : 0);
        if (d < bd) { bd = d; best = j; }
      });
      if (best < 0) return toast('旁邊沒有可以一起用的人（要在附近、還沒跟別人共用）', 'bad');
      seats[sel] = { ...s, pair: seatId(seats[best]) }; seats[best] = { ...seats[best], pair: seatId(s) };
      dirty = true; draw();
      toast(`${seatLabel(s.k, rs, s) || ''} 和 ${seatLabel(seats[best].k, rs, seats[best]) || ''} 共用一個譜架`, 'ok');
    });
    // 不需要的人（例：Excel 匯入的「(未填)」）：從這首的編制移除，座位一起拿掉；按兩次確認
    $('#sel-drop')?.addEventListener('click', async (e) => {
      const b = e.currentTarget, s = seats[sel]; if (!s) return;
      if (!b.dataset.armed) { b.dataset.armed = '1'; b.textContent = '確定移除？再按一次'; return; }
      delete b.dataset.armed; b.textContent = '從這首編制移除';
      const k = String(s.k), q = sb.from('part_assignments').delete().eq('part_id', s.part);
      const r = await (k.startsWith('u:') ? q.eq('user_id', k.slice(2)) : k.startsWith('r:') ? q.eq('ringer_id', k.slice(2)) : q.eq('guest_name', k.slice(2))).select('part_id');
      if (r.error) return toast('移除失敗：' + r.error.message, 'bad');
      if (!r.data?.length) return toast('沒有移除到（可能已經被拿掉了）', 'bad');
      const ai = myAsg.findIndex((a) => a.part_id === s.part && asgKey(a) === k); if (ai >= 0) myAsg.splice(ai, 1);
      seats.splice(sel, 1); sel = -1; dirty = true; draw();
      toast('已從這首的編制移除，記得按「儲存」座位表', 'ok');
    });
    // 人改坐到這樣樂器旁邊：把它排到同一個人的其他樂器前面
    $('#sel-here')?.addEventListener('click', () => {
      const L = percLead(seats, pts)[sel]; if (sel < 0 || L < 0) return;
      const [it] = seats.splice(sel, 1); seats.splice(L, 0, it); sel = L; dirty = true; draw();
    });
    $('#sel-x')?.addEventListener('click', () => { sel = -1; draw(); });
    // 換到上一首／下一首：還沒儲存的話先提醒一次
    $$('[data-goto]').forEach((a) => (a.onclick = (e) => {
      if (dirty && canEdit && !a.dataset.armed) { e.preventDefault(); a.dataset.armed = '1'; toast('這首還沒儲存，再按一次就直接換下一首（不儲存）', 'bad'); }
    }));
    syncCustom();
    $('#seat-auto')?.addEventListener('click', (e) => {
      const b = e.currentTarget;
      if (!b.dataset.armed) { b.dataset.armed = 1; b.textContent = '確定重排？手動調整會不見'; return; }
      delete b.dataset.armed; b.textContent = '依編制重新排位';
      reseat();
    });
    $('#seat-save')?.addEventListener('click', async () => {
      const fixed = [...filt].filter((x) => SECTIONS.includes(x));
      const nextDone = new Set([...done, ...fixed]);
      const stage = { preset: st.preset, style: st.style, w: st.w, d: st.d, done: SECTIONS.filter((x) => nextDone.has(x)), percShare, percLock };
      const msg = fixed.length ? `已儲存，${fixed.join('、')}固定在座位表上了` : '座位表已儲存';
      savingNow = true;
      const ok = await run(async () => { const r = await sb.from('seating_charts').upsert({ piece_id: id, stage, seats }).select('updated_at').single(); if (r.data) myVer = r.data.updated_at; return r; }, msg);
      setTimeout(() => { savingNow = false; }, 1500);
      $('#seat-remote').hidden = true;
      if (ok) { fixed.forEach((x) => done.add(x)); dirty = false; savedNow = true; switchArmed = false; snap = JSON.stringify(seats); percSynced = false; draw(); }
      // 打擊位置共用：把這首的打擊樂器位置同步到其他勾選的曲目（同名樂器同一個位置）
      if (ok && percShare && tuttiIds.length > 1) {
        const T = Tcache = await loadTutti(), lay = percLayout([{ seats, updated_at: '9999' }], pts);
        let n = 0;
        for (const c of sharedCharts(T)) {
          if (c.piece_id === id) continue;
          const r = applyPercLayout(c.seats || [], T.parts.filter((x) => x.piece_id === c.piece_id), lay);
          const e = syncStageExtras(r.seats, seats);
          if (!r.changed && !e.changed) continue;
          const u = await sb.from('seating_charts').update({ seats: e.seats }).eq('piece_id', c.piece_id);
          if (u.error) return toast('打擊位置同步失敗：' + u.error.message, 'bad');
          n++;
        }
        if (n) toast(`已儲存；打擊樂器的位置也同步到其他 ${n} 首`, 'ok');
      }
    });
    // 打擊位置共用：勾選的曲目（目前狀態從各首座位表讀）
    const syncChecks = () => $$('#perc-share input[value]').forEach((c) => { c.checked = percShare && !!Tcache.charts.find((x) => x.piece_id === c.value)?.stage?.percShare; });
    syncChecks();
    $('#perc-folder')?.addEventListener('click', () => $$('#perc-share input[value]').forEach((c) => { c.checked = order.some((x) => x.id === c.value); }));
    $('#perc-apply')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget; btn.disabled = true;
      try {
        const want = new Set($$('#perc-share input[value]:checked').map((c) => c.value));
        percShare = want.size > 0;  // 有勾其他首，這首就一定在裡面（用這首的位置）
        percLock = !!$('#perc-lock')?.checked;
        const lay = percLayout([{ seats, updated_at: '9999' }], pts);
        const [{ data: allAsg }, T] = await Promise.all([sb.from('part_assignments').select('*'), loadTutti()]);
        let n = 0;
        for (const x of shareList) {
          if (x.id === id) continue;
          const c = T.charts.find((q) => q.piece_id === x.id), on = want.has(x.id);
          if (!c && !on) continue;
          if (c && !!c.stage?.percShare === on && !on) continue;
          const xp = T.parts.filter((q) => q.piece_id === x.id);
          const st2 = { preset: st.preset, style: st.style, w: st.w, d: st.d, ...(c?.stage || {}), percShare: on, percLock: on ? percLock : !!c?.stage?.percLock };
          let ss = c?.seats || autoSeat(xp, (allAsg || []).filter((a) => xp.some((q) => q.id === a.part_id)), st2);
          if (on) ss = syncStageExtras(applyPercLayout(ss, xp, lay).seats, seats).seats;
          const u = await sb.from('seating_charts').upsert({ piece_id: x.id, stage: st2, seats: ss });
          if (u.error) { toast('套用失敗：' + u.error.message, 'bad'); return; }
          if (on) n++;
        }
        // 這首也存起來（記住有沒有勾）
        const stage = { preset: st.preset, style: st.style, w: st.w, d: st.d, done: SECTIONS.filter((x) => done.has(x)), percShare, percLock };
        savingNow = true;
        const r = await sb.from('seating_charts').upsert({ piece_id: id, stage, seats }).select('updated_at').single();
        setTimeout(() => { savingNow = false; }, 1500);
        if (r.error) { toast('套用失敗：' + r.error.message, 'bad'); return; }
        myVer = r.data.updated_at; dirty = false; savedNow = true; snap = JSON.stringify(seats); percSynced = false;
        Tcache = await loadTutti(); syncChecks(); draw();
        toast(n ? `已套用：${n + (percShare ? 1 : 0)} 首的打擊樂器位置一樣了（這首也已儲存）` : '已儲存打擊位置設定', 'ok');
      } finally { btn.disabled = false; }
    });
    $('#seat-print')?.addEventListener('click', () => {
      // 列印時顯示全部聲部
      const keep = [...filt]; filt.clear(); draw(); window.print(); keep.forEach((x) => filt.add(x)); draw();
    });
    // 點選聲部（多選）；排到一半還沒儲存就換聲部，先提醒一次
    $$('#seat-filt [data-sec]').forEach((b) => b.addEventListener('click', () => {
      if (canEdit && filt.size && !switchArmed && JSON.stringify(seats) !== snap) { switchArmed = true; return toast('這個聲部排好了嗎？還沒儲存喔！先按「儲存」，或再按一次直接切換', 'bad'); }
      switchArmed = false;
      const k = b.dataset.sec;
      if (!k) filt.clear(); else if (filt.has(k)) filt.delete(k); else filt.add(k);
      sel = -1; snap = JSON.stringify(seats); draw();
    }));
    // 放大：手機上人太擠點不準時，放大後左右滑動
    $$('[data-zoom]').forEach((b) => b.addEventListener('click', () => { zoom = Math.max(1, Math.min(3, zoom * (b.dataset.zoom === '+' ? 1.5 : 1 / 1.5))); if (zoom < 1.05) zoom = 1; draw(); }));
    $('#done-reset')?.addEventListener('click', () => { done.clear(); dirty = true; draw(); });
    // 複製這首曲子座位表的網址（傳給指揮或其他幹部）
    // 把這首的座位表複製到其他首：同一個人坐同一個位置，對不到的人打開那首時會自動排進空位
    $('#seat-copy')?.addEventListener('click', async () => {
      const [{ data: all }, { data: charts }, { folders, items }] = await Promise.all([
        sb.from('pieces').select('id,title,ensemble').eq('archived', false),
        sb.from('seating_charts').select('piece_id'),
        loadFolders(),
      ]);
      const names = pieceTitles(all || [], folders.filter((f) => !f.archived), items);
      const has = new Set((charts || []).map((c) => c.piece_id));
      const others = (all || []).filter((x) => x.id !== id).sort((a, b) => ((a.ensemble || 'tutti') === ens ? 0 : 1) - ((b.ensemble || 'tutti') === ens ? 0 : 1) || byTitle(a, b));
      if (!others.length) return toast('沒有其他曲目可以複製');
      const v = await formDialog({ title: '把這個座位表複製到…', submit: '複製',
        fields: [{ name: 'ids', label: '勾選要套用的曲目', type: 'checks', full: true, value: [],
          options: others.map((x) => [x.id, `${names.get(x.id)}（${ENSEMBLE[x.ensemble || 'tutti']}）${has.has(x.id) ? '・已經排過，會被蓋掉' : ''}`]) },
          { type: 'note', text: '同一個人會坐在跟這首一樣的位置（包括轉的方向、舞台大小）；那首才有的人，打開時會自動排進空位，記得去看一下再按儲存。目前畫面上還沒儲存的調整也會一起複製。' }] });
      if (!v || !v.ids.length) return;
      const stage = { preset: st.preset, style: st.style, w: st.w, d: st.d };
      let ok = 0, miss = 0;
      for (const pid of v.ids) {
        const [{ data: dp }, { data: da }] = await Promise.all([sb.from('piece_parts').select('*').eq('piece_id', pid), sb.from('part_assignments').select('*')]);
        const r = copySeats(seats, pts, dp || [], da || []);
        const res = await sb.from('seating_charts').upsert({ piece_id: pid, stage, seats: r.seats });
        if (res.error) { toast('複製失敗：' + res.error.message, 'bad'); return; }
        ok++; miss += r.total - r.placed;
      }
      toast(`已複製到 ${ok} 首${miss ? `；有 ${miss} 個人這首沒有，打開那首會自動排進空位` : ''}`, 'ok');
    });
    $('#seat-link')?.addEventListener('click', async () => {
      const url = location.href.split('#')[0] + `#/pieces/${id}/seating`;
      try { await navigator.clipboard.writeText(url); toast('已複製連結，可以直接貼給指揮', 'ok'); }
      catch { window.prompt('複製這個連結：', url); }
    });
    window.onbeforeunload = null;
  });

  const presetOpts = Object.entries(STAGES).map(([k, v]) => `<option value="${k}" ${st.preset === k ? 'selected' : ''}>${v.label}${k === 'custom' ? '' : `（${v.w}×${v.d} 公尺）`}</option>`).join('');
  const styleOpts = Object.entries(SEAT_STYLES).map(([k, v]) => `<option value="${k}" ${st.style === k ? 'selected' : ''}>${v}</option>`).join('');
  const legend = SECTIONS.map((s) => `<span class="lg" style="--c: var(${SEC_VAR[s]})"><i></i>${s}</span>`).join('');
  const nav = order.length > 1 && at >= 0 ? `<nav class="seat-nav no-print">
      ${prev ? `<a class="btn sm" data-goto href="#/pieces/${prev.id}/seating">← ${esc(prev.title)}</a>` : '<span></span>'}
      <span class="small muted">${folder ? `📁 ${esc(folder.name)}` : ENSEMBLE[ens]}・第 ${at + 1}／${order.length} 首${folder ? `・<a href="#/seating/${ens}" class="muted">改看全部${ENSEMBLE[ens]}</a>` : ''}</span>
      ${next ? `<a class="btn sm" data-goto href="#/pieces/${next.id}/seating">${esc(next.title)} →</a>` : '<span></span>'}</nav>` : '';
  return `<a class="back no-print" href="#/pieces/${id}">← ${esc(pc.data.title)}</a>${nav}
    <div class="page-head"><div><h1>座位表</h1><div class="sub">${ENSEMBLE[ens]}・${esc(pc.data.title)}・${seats.length + missing.length} 個位置・譜架 <span id="stand-n">${standCount(seats, pts)}</span> 個<span id="seat-state" class="chip"></span></div></div>
      <div class="actions no-print">${canEdit ? '<button class="btn ghost" id="add-extra">＋ 新增樂器</button><button class="btn ghost" id="seat-auto">依編制重新排位</button><button class="btn ghost" id="seat-copy">複製到其他首</button>' : ''}${canEdit && folder ? `<a class="btn ghost" href="#/folder/${folder.id}/layout/${ens}" title="椅子、打擊樂器整場演出都不動，每首只排人">整場固定擺設</a>` : ''}<button class="btn ghost" id="seat-link">複製連結</button><button class="btn" id="seat-print">列印</button>${canEdit ? '<button class="btn pri" id="seat-save">儲存</button>' : ''}</div></div>
    ${canEdit ? `<div class="seat-tools no-print">
      <label>舞台<select id="st-preset">${presetOpts}</select></label>
      <label class="st-custom">寬（公尺）<input id="st-w" type="number" min="4" max="30" step="0.5" value="${st.w}"></label>
      <label class="st-custom">深（公尺）<input id="st-d" type="number" min="3" max="20" step="0.5" value="${st.d}"></label>
      <label>排法<select id="st-style">${styleOpts}</select></label>
      <span class="small muted"><b>長按</b>圓點約半秒（圓圈變色）再拖，才會移動；圓點前的短線是譜架（每個位置連譜架約 1.1 × 1.3 公尺）；點一下選取，再按「左轉／右轉」或拖他的譜架那條線轉方向，兩個人共用一個譜架按「和旁邊共用譜架」；打擊的樂器和譜架固定，人可以另外拖，點樂器會連到這首是誰打；虛線圈是還沒加入網站或手動加的人。換舞台或排法會重新排位。</span></div>
    <div id="seat-sel" class="seat-sel no-print" hidden><b id="sel-name"></b>
      <button class="btn sm" id="sel-l" title="逆時針轉 15 度">⟲ 左轉</button><button class="btn sm" id="sel-r" title="順時針轉 15 度">右轉 ⟳</button>
      <button class="btn sm ghost" id="sel-reset">朝指揮</button><button class="btn sm ghost" id="sel-here" title="打擊同一個人負責好幾樣樂器時，人畫在哪一樣旁邊">人坐這裡</button><button class="btn sm ghost" id="sel-table">放到打擊桌</button><button class="btn sm ghost" id="sel-pair">和旁邊共用譜架</button><button class="btn sm ghost" id="sel-nostand" title="不需要譜架的人（例：打擊背譜、看別人的譜）">刪除譜架</button><button class="btn sm ghost" id="sel-edit">修改／刪除</button><button class="btn sm ghost danger-t" id="sel-drop" title="把這個人從這首的編制拿掉（排人也會一起改）">從這首編制移除</button><button class="btn sm ghost" id="sel-x">完成</button></div>` : ''}
    <div class="seat-filt no-print" id="seat-filt"><span class="small muted">分聲部排：</span>
      <button class="chip-btn" data-sec="">全部</button>${SECTIONS.map((x) => `<button class="chip-btn" data-sec="${x}" style="--c: var(${SEC_VAR[x]})"><i></i>${x}</button>`).join('')}
      <span class="small muted" id="seat-done"></span>${canEdit ? '<button class="btn sm ghost" id="done-reset" title="清掉「已固定」的標記（位置不會變）">取消固定</button>' : ''}</div>
    ${canEdit ? '<p class="small muted no-print seat-filt-hint">一次點一個或幾個聲部來排，其他聲部會先藏起來；排好按「儲存」，這些聲部就會固定、淡淡地一直顯示，方便排下一個聲部。</p>' : ''}
    <div id="perc-share" class="perc-share no-print" hidden><b>🥁 打擊位置一樣的曲目</b><span class="small muted">勾選的曲目，打擊樂器會放在同一個位置（跟著樂器、不跟著人，誰打都一樣）。按「套用」會用<b>這首</b>現在的打擊位置。之後同一團的曲目會一直保持一樣；另一團（大團／絲竹）只在按「套用」時複製一次，之後各改各的。</span>
      <div class="perc-list">${shareList.map((x) => x.id === id ? `<label class="self"><input type="checkbox" checked disabled> ${esc(x.title)}（這首，一定包含）</label>` : `<label><input type="checkbox" value="${x.id}"> ${esc(x.title)}${(x.ensemble || 'tutti') !== ens ? `<span class="muted small">（${ENSEMBLE[x.ensemble || 'tutti']}）</span>` : ''}</label>`).join('')}</div>
      ${folder ? `<button class="btn sm ghost" id="perc-folder">勾選「${esc(folder.name)}」的全部曲目</button>` : ''}
      <label class="check"><input type="checkbox" id="perc-lock" ${percLock ? 'checked' : ''}><span>鎖定樂器位置：打擊樂器、譜架、打擊桌、不坐人的樂器拖不動，只能拖人</span></label>
      <button class="btn sm pri" id="perc-apply">套用</button></div>
    <div class="seat-legend">${legend}<span class="seat-zoom no-print"><button class="btn sm ghost" data-zoom="-">－ 縮小</button><button class="btn sm ghost" data-zoom="+">＋ 放大</button></span></div>
    <div id="seat-remote" class="seat-remote no-print" hidden>別人剛儲存了新的座位表，你這邊的調整還沒存。
      <button class="btn sm pri" id="remote-load">看他的版本（放棄我的調整）</button><button class="btn sm ghost" id="remote-keep">保留我的（之後按儲存會蓋掉他的）</button></div>
    <div id="seat-box" class="seat-box"></div>
    <p id="seat-perc" class="small muted no-print" hidden>🥁 打擊樂器的位置已經跟其他「打擊位置一樣」的曲目同步了，確認後按「儲存」。</p>
    <p id="seat-out" class="small seat-out"></p>
    <p id="seat-miss" class="small seat-miss"></p>
    ${pts.length ? '' : '<p class="muted">這首曲子還沒有設定聲部，先到曲目頁設定編制。</p>'}`;
});

// 「最終座位表」入口：跳到這團本學期第一首曲子的座位表，之後按下一首往下排
// 資料夾的座位表：記住是從哪個資料夾來的，打開資料夾裡第一首
route('/seating/folder/:fid', async ({ fid }) => {
  const [{ data: f }, { data: fi }, { data: all }] = await Promise.all([sb.from('piece_folders').select('id,archived').eq('id', fid).maybeSingle(),
    sb.from('piece_folder_items').select('folder_id,piece_id,sort').eq('folder_id', fid), sb.from('pieces').select('id,title,archived')]);
  const first = f && folderPieces(f, all || [], fi || [])[0];
  if (!first) return empty('這個資料夾還沒有曲目', '先在「樂譜與編制」把曲目加進這個資料夾。', '<a class="btn" href="#/pieces">回曲目</a>');
  try { sessionStorage.setItem('seatFolder', fid); } catch { }
  setTimeout(() => location.replace(`#/pieces/${first.id}/seating`));
  return '';
});
route('/seating/:ens', async ({ ens }) => {
  try { sessionStorage.removeItem('seatFolder'); } catch { }
  const { data: all } = await sb.from('pieces').select('id,title').eq('ensemble', ens).eq('archived', false);
  const data = (all || []).sort(byTitle).slice(0, 1);
  if (!data?.length) return empty(`${ENSEMBLE[ens] || ''}還沒有曲目`, '先到「樂譜與編制」新增曲目、設定屬於大團或絲竹。', '<a class="btn" href="#/pieces">回曲目</a>');
  setTimeout(() => location.replace(`#/pieces/${data[0].id}/seating`));
  return '';
});
