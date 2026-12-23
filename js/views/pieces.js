import { secsOf, mySecs } from '../core.js';
import { sb, state, me, route, go, esc, run, readAll, toast, formDialog, pageHead, empty, chipPerson, activePeople, nameOf, render, $, $$, DEMO, sectionChip, armDelete, loadFolders } from '../core.js';
import { byTitle, parseLineupRows, splitNames, matchPerson, guessPieces, findPartByName, cleanName, shortageOf, pieceShortage, divisiOf, parentChoices, divisiMovePlan, deleteCounts, SECTIONS, guessSection, autoSeat, reconcileSeats, STAGES, parseNeeded, matchPart, partNameFromFile, folderArchivePlan, pieceChoices, pieceDiff, folderOrder, folderNames, pieceTitles, scoreFileName } from '../logic.js';
import { seatSvg } from './seating.js';

async function loadAll(pieceId = null) {
  let pq = sb.from('pieces').select('*').order('title');
  if (pieceId) pq = pq.eq('id', pieceId);
  const [pieces, parts, asg, ringers] = await Promise.all([
    pq, sb.from('piece_parts').select('*').order('sort'), sb.from('part_assignments').select('*'),
    state.p.viewAll ? sb.from('ringers').select('id,name,school,status,user_id') : { data: [] },
  ]);
  return { pieces: (pieces.data || []).sort(byTitle), parts: parts.data || [], asg: asg.data || [], ringers: ringers.data || [] };
}
// 有分部的聲部展開或收起（這次開著網頁時記住；沒動過的照預設）
const openVoices = new Map();
const ringerName = (rs, id) => rs.find((r) => r.id === id)?.name || '槍手';
const who = (a, rs) => a.user_id ? chipPerson(a.user_id)
  : a.ringer_id ? `<span class="person ringer">${esc(ringerName(rs, a.ringer_id))}<small>槍手</small></span>`
  : `<span class="person guest">${esc(a.guest_name || '')}<small>未加入</small></span>`;
// 純文字名字（所有編制、列印用）：社員用本名（沒填就用顯示名稱）
const plainName = (a, rs) => a.user_id ? (state.people.get(a.user_id)?.real_name || nameOf(a.user_id))
  : a.ringer_id ? `${ringerName(rs, a.ringer_id)}（槍手）` : `${a.guest_name}`;

async function editPiece(pc = null, folderId = null) {
  const v = await formDialog({
    title: pc ? '編輯曲目' : '新增曲目', danger: pc ? '刪除' : null,
    fields: [
      { name: 'title', label: '曲名', required: true, value: pc?.title, full: true },
      { name: 'composer', label: '作曲／編曲', value: pc?.composer },
      { name: 'ensemble', label: '屬於', type: 'select', value: pc?.ensemble || 'tutti', options: [['tutti', '大團'], ['sizhu', '絲竹']] },
      { name: 'duration_min', label: '時長（分鐘）', type: 'number', step: '0.5', min: 0, value: pc?.duration_min },
      { name: 'notes', label: '備註', type: 'textarea', value: pc?.notes, full: true },
      { name: 'archived', label: '封存', type: 'toggle', text: '不在本學期曲目中（封存）', value: pc?.archived },
    ],
  });
  if (!v) return;
  if (v.__danger) { await run(() => sb.from('pieces').delete().eq('id', pc.id), '已刪除'); return go('/pieces'); }
  const r = await run(() => pc ? sb.from('pieces').update(v).eq('id', pc.id).select().single() : sb.from('pieces').insert(v).select().single(), '已儲存');
  if (r && !pc && folderId) await run(() => sb.from('piece_folder_items').insert({ folder_id: folderId, piece_id: r.data.id }));  // 在資料夾裡按「新增曲目」：順便放進這個資料夾
  if (r) { go(`/pieces/${r.data.id}`); render(); }
}

// cx：這首曲目的 { pieceId, pts, asg, scores }
async function editPart(cx, part = null, nextSort = 1) {
  const people = activePeople().map((p) => [p.id, nameOf(p.id)]);
  const choices = parentChoices(part, cx.pts, cx.scores);
  const v = await formDialog({
    title: part ? `編輯聲部：${part.name}` : '新增聲部', danger: part ? '刪除' : null, switchBy: 'parent_id',
    fields: [
      { name: 'name', label: '聲部', required: true, value: part?.name, placeholder: '例：二胡I、打擊1、高笙' },
      { name: 'needed', label: '需要人數', value: part?.needed ?? '1', placeholder: '例：2、2-3、1↑', hint: '缺人判斷會自動取最小的數字' },
      { name: 'parent_id', label: '所屬聲部', type: 'select', value: part?.parent_id || '', options: [['', '（無）'], ...choices.options],
        hint: choices.blocked || '選了就是那個聲部的分部，共看它的分譜' },
      // 分部的組別與聲部長跟著所屬聲部，選了所屬聲部就不顯示
      { name: 'section', label: '組別', type: 'select', value: part?.section || '', options: [['', '（依名稱自動判斷）'], ...SECTIONS.map((x) => [x, x])], hint: '座位表依組別排位置', only: [''] },
      { name: 'sort', label: '排序', type: 'number', value: part?.sort ?? nextSort, hint: '數字小的排前面；新增時會自動接在最後' },
      { name: 'tutor_id', label: '聲部長（小老師）', type: 'select', value: part?.tutor_id || '', options: [['', '（無）'], ...people], only: [''] },
      { name: 'note', label: '備註', value: part?.note, full: true, placeholder: '例：前面有 solo、需要八度達人' },
    ],
  });
  if (!v) return;
  if (v.__danger) {
    // 有分部的聲部：資料庫連分部與排人一起刪，先寫出數量再確認一次
    const n = deleteCounts(part, cx.pts, cx.asg);
    if (n.divisi && !(await formDialog({ title: `刪除聲部「${part.name}」`, submit: '刪除', fields: [{ type: 'note', name: '_n',
      text: `會一起刪掉 ${n.divisi} 個分部、${n.people} 人的排人。` }] }))) return;
    await run(() => sb.from('piece_parts').delete().eq('id', part.id), '已刪除聲部'); return render();
  }
  const parentId = v.parent_id || null;
  const row = { ...v, parent_id: parentId, section: v.section || null, tutor_id: parentId ? null : v.tutor_id || null, needed_min: parseNeeded(v.needed), sort: v.sort ?? nextSort };
  // 收進排了人的聲部（加第一個分部）：確認後把聲部上的人移到這個分部
  const moving = parentId && parentId !== part?.parent_id ? divisiMovePlan(parentId, part?.id ?? null, cx.asg) : null;
  if (moving?.people) {
    const par = cx.pts.find((x) => x.id === parentId);
    const ok = await formDialog({ title: '把排人移到分部', submit: '移過去', fields: [{ type: 'note', name: '_n',
      text: `「${par.name}」排了 ${moving.people} 人，有分部的聲部不能排人。確認後這 ${moving.people} 人移到分部「${v.name}」。` }] });
    if (!ok) return;
    await saveFirstDivisi(cx, part, row, parentId);
  } else {
    await run(() => part ? sb.from('piece_parts').update(row).eq('id', part.id) : sb.from('piece_parts').insert({ ...row, piece_id: cx.pieceId }), '已儲存');
  }
  render();
}

// 依資料庫觸發器接受的順序寫入（見 divisiMovePlan）：分部先以原本的所屬聲部存好，移完人才設成新的所屬聲部。
// 中途失敗時已移的人留在這個分部，再存一次就會接著完成
async function saveFirstDivisi(cx, part, row, parentId) {
  const first = { ...row, parent_id: part?.parent_id ?? null };
  const saved = await run(() => part ? sb.from('piece_parts').update(first).eq('id', part.id).select().single() : sb.from('piece_parts').insert({ ...first, piece_id: cx.pieceId }).select().single());
  if (!saved) return;
  const childId = saved.data.id;
  const plan = divisiMovePlan(parentId, childId, cx.asg);
  if (plan.drop.length && !(await run(() => sb.from('part_assignments').delete().in('id', plan.drop)))) return;
  if (plan.move.length && !(await run(() => sb.from('part_assignments').update({ part_id: childId }).in('id', plan.move)))) return;
  await run(() => sb.from('piece_parts').update({ parent_id: parentId }).eq('id', childId), `已儲存，${plan.people} 人移到「${row.name}」`);
}

async function assign(part, asg, ringers) {
  const cur = asg.filter((a) => a.part_id === part.id);
  // 依組別分區：這個聲部所屬的組放最前面；在兩組的人放在這個聲部的組（不是的話放第一組），括號註明另一組
  const partSec = part.section || guessSection(part.name);
  const order = [partSec, ...SECTIONS.filter((s) => s !== partSec)].filter(Boolean);
  const groups = new Map([...order, '未分組'].map((s) => [s, []]));
  for (const p of activePeople().filter((x) => x.roles.some((r) => r !== 'teacher'))) {
    const secs = secsOf(p); const home = secs.includes(partSec) ? partSec : (secs[0] || '未分組');
    const others = secs.filter((s) => s !== home);
    (groups.get(home) || groups.get('未分組')).push([p.id, `${nameOf(p.id)}${others.length ? `（也在${others.join('、')}）` : ''}`]);
  }
  const people = [...groups].filter(([, l]) => l.length).flatMap(([s, l]) => [[null, s === '未分組' ? s : `${s}組${s === partSec ? '（這個聲部）' : ''}`], ...l]);
  const rsList = ringers.filter((r) => r.status === 'accepted' && !r.user_id).map((r) => ['r:' + r.id, `${r.name}${r.school ? '（' + r.school + '）' : ''}`]);
  const rs = rsList.length ? [[null, '槍手（還沒註冊帳號）'], ...rsList] : [];
  const v = await formDialog({
    title: `排人：${part.name}`, submit: '儲存',
    fields: [{ name: 'who', label: `需要 ${part.needed} 人`, type: 'checks', full: true,
      value: cur.filter((a) => !a.guest_name).map((a) => a.user_id || 'r:' + a.ringer_id), options: [...people, ...rs],
      hint: '依組別分區；槍手註冊帳號後會出現在他的組別裡，還沒註冊的列在最後。' },
      { name: 'guests', label: '還沒註冊網站的人', type: 'textarea', rows: 2, full: true,
        value: cur.filter((a) => a.guest_name).map((a) => a.guest_name).join('、'),
        hint: '直接打名字，多個人用「、」或逗號隔開。名字跟網站上的人一樣時會自動接上他的帳號。' }],
  });
  if (!v) return;
  const all = [...state.people.values()].filter((p) => p.status === 'active');
  const rows = v.who.map((x) => x.startsWith('r:') ? { part_id: part.id, ringer_id: x.slice(2) } : { part_id: part.id, user_id: x });
  for (const n of splitNames(v.guests || '')) {
    const row = { part_id: part.id, ...matchPerson(n, all, ringers) };
    if (!rows.some((r) => (r.user_id && r.user_id === row.user_id) || (r.ringer_id && r.ringer_id === row.ringer_id) || (r.guest_name && r.guest_name === row.guest_name))) rows.push(row);
  }
  await run(async () => {
    const d = await sb.from('part_assignments').delete().eq('part_id', part.id); if (d.error) return d;
    return rows.length ? sb.from('part_assignments').insert(rows) : d;
  }, '已更新編制');
  render();
}

// 點一下就下載：網址帶 download，Storage 會回「附件」和檔名，瀏覽器直接存檔、留在這一頁。
// LINE、IG、FB 的內建瀏覽器不能存檔，照舊把樂譜打開來看
const IN_APP = /\bLine\/|Instagram|FBAN|FBAV/i;
async function getScore(s, pieceTitle) {
  if (!s.file_path) return;
  if (DEMO) return toast('示範模式不提供下載');
  const { data, error } = await sb.storage.from('scores').createSignedUrl(s.file_path, 3600);
  if (error) return toast('無法下載樂譜：你可能沒有這個聲部的權限', 'bad');
  location.href = IN_APP.test(navigator.userAgent) ? data.signedUrl : `${data.signedUrl}&download=${encodeURIComponent(scoreFileName(pieceTitle, s))}`;
}

const MAX = 20 * 1024 * 1024;
// items: [{ file, part_id?, section? }]；part_id 與 section 都沒有 = 總譜
async function uploadFiles(piece, items) {
  const big = items.filter((x) => x.file.size > MAX);
  if (big.length) toast(`${big.map((x) => x.file.name).join('、')} 超過 20MB，已略過`, 'bad');
  const list = items.filter((x) => x.file.size <= MAX);
  let ok = 0;
  for (const [i, it] of list.entries()) {
    if (list.length > 1) toast(`上傳中 ${i + 1}／${list.length}…`);
    const safe = it.file.name.replace(/[^\w.\-]+/g, '_');
    const path = `${piece.id}/${it.part_id || it.section || 'full'}/${Date.now()}_${safe}`.replace(/[^\w./\-]/g, (c) => encodeURIComponent(c).replace(/%/g, ''));
    const up = await run(() => sb.storage.from('scores').upload(path, it.file, { contentType: it.file.type || 'application/pdf' }));
    if (!up) continue;
    if (await run(() => sb.from('scores').insert({ piece_id: piece.id, part_id: it.part_id || null, section: it.section || null, title: it.file.name.replace(/\.[^.]+$/, ''), file_path: path }))) ok++;
  }
  if (ok) toast(`已上傳 ${ok} 個檔案`, 'ok');
  render();
}
function pickFiles(multiple, cb) {
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'application/pdf,image/*'; inp.multiple = multiple; inp.hidden = true;
  inp.addEventListener('change', () => { const fs = [...inp.files]; inp.remove(); if (fs.length) cb(fs); });
  document.body.append(inp); inp.click();
}
const uploadScore = (piece, partId, section = null) => pickFiles(false, ([file]) => uploadFiles(piece, [{ file, part_id: partId, section }]));

// 批次上傳：Ling Ling Suite 拆好的分譜＋總譜整包丟進來，依檔名對到這首曲子的聲部；對不到的可以直接新增成聲部
function batchUpload(piece, parts) {
  pickFiles(true, async (files) => {
    files.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant', { numeric: true }));
    const guess = files.map((f) => matchPart(f.name, parts, piece.title));
    const fields = [{ type: 'note', name: '_n', text: parts.length
      ? '已依檔名對到聲部，請確認一下。對不到的可以選現有聲部，或「新增成聲部」。分譜只有排到該聲部的人看得到。'
      : '這首曲子還沒有編制：檔名會直接變成聲部（之後再排人、改人數）。' }];
    files.forEach((f, i) => {
      const nm = partNameFromFile(f.name, piece.title) || f.name;
      const opts = [['總譜', '總譜'], ...parts.map((pt) => [pt.id, pt.name]), ['new', `新增成聲部「${nm}」`], ['', '（不上傳）']];
      const v = guess[i] || 'new';
      fields.push({ name: 'f' + i, label: f.name, type: 'select', value: v, options: opts, hint: guess[i] || !parts.length ? '' : '對不到現有聲部' });
    });
    const v = await formDialog({ title: `批次上傳 ${files.length} 個檔案`, submit: '上傳', fields });
    if (!v) return;
    let sort = Math.max(0, ...parts.map((x) => x.sort ?? 0));
    const items = [];
    for (const [i, file] of files.entries()) {
      const c = v['f' + i];
      if (!c) continue;
      if (c === '總譜') { items.push({ file }); continue; }
      let pid = c;
      if (c === 'new') {
        const name = partNameFromFile(file.name, piece.title) || file.name;
        const r = await run(() => sb.from('piece_parts').insert({ piece_id: piece.id, name, needed: '1', needed_min: 1, sort: ++sort }).select().single());
        if (!r) continue; pid = r.data.id;
      }
      items.push({ file, part_id: pid });
    }
    if (!items.length) return toast('沒有要上傳的檔案');
    uploadFiles(piece, items);
  });
}

// 匯入編制表：一行一個聲部，「聲部,人數」（可以從 Excel 或 Ling Ling Suite 複製貼上）
async function importParts(piece, parts) {
  const v = await formDialog({ title: '匯入編制表', submit: '匯入', fields: [
    { type: 'note', name: '_n', text: '一行一個聲部，格式「聲部,人數」，例如「二胡I,4」。從 Excel 複製兩欄貼上也可以。已經有的聲部只會更新人數。' },
    { name: 'text', label: '編制表', type: 'textarea', rows: 10, full: true, required: true },
  ] });
  if (!v) return;
  let sort = Math.max(0, ...parts.map((x) => x.sort ?? 0)), add = 0, upd = 0;
  for (const line of v.text.split(/\r?\n/)) {
    const [name, needed = '1'] = line.split(/[,\t，]/).map((x) => x.trim());
    if (!name || /^聲部$|^part$/i.test(name)) continue;
    const ex = parts.find((p) => matchPart(name, [p]) === p.id && p.name.length === name.length) || parts.find((p) => p.name === name);
    const row = { needed: needed || '1', needed_min: parseNeeded(needed) };
    if (ex) { if (await run(() => sb.from('piece_parts').update(row).eq('id', ex.id))) upd++; }
    else if (await run(() => sb.from('piece_parts').insert({ piece_id: piece.id, name, sort: ++sort, ...row }))) add++;
  }
  toast(`新增 ${add} 個、更新 ${upd} 個聲部`, 'ok'); render();
}

async function editScore(s) {
  const v = await formDialog({ title: '樂譜資訊', danger: '刪除', fields: [
    { name: 'title', label: '名稱', value: s.title, full: true },
    { name: 'audio_url', label: '示範錄音連結', type: 'url', value: s.audio_url, full: true, placeholder: 'YouTube、雲端硬碟等連結' },
  ] });
  if (!v) return;
  if (v.__danger) {
    if (s.file_path) await sb.storage.from('scores').remove([s.file_path]);
    await run(() => sb.from('scores').delete().eq('id', s.id), '已刪除'); return render();
  }
  await run(() => sb.from('scores').update(v).eq('id', s.id), '已儲存'); render();
}

// 資料夾：新增或改名（改名時可以刪除；刪資料夾不會刪曲目）
async function editFolder(f = null) {
  const v = await formDialog({ title: f ? '資料夾' : '新增資料夾', submit: f ? '儲存' : '建立', danger: f ? '刪除資料夾' : null,
    fields: [{ name: 'name', label: '資料夾名稱', required: true, value: f?.name || '', placeholder: '例：1151公演、絲竹比賽', full: true },
      ...(f ? [{ name: 'archived', label: '封存', type: 'toggle', text: '封存這個資料夾（平常不顯示，按「顯示封存」才看得到）', value: f.archived,
        hint: f.archived ? '取消封存時，接著可以選裡面的曲目要不要一起取消封存' : '封存時，接著可以選裡面的曲目要不要一起封存' },
        { type: 'note', text: '刪除資料夾只會刪掉這個分類，裡面的曲目還在「全部曲目」。' }] : [])] });
  if (!v) return;
  if (v.__danger) await run(() => sb.from('piece_folders').delete().eq('id', f.id), '已刪除資料夾');
  else if (f && v.archived !== f.archived) { if (!(await archiveFolder(f, v.name, v.archived))) return; }
  else if (f) await run(() => sb.from('piece_folders').update({ name: v.name }).eq('id', f.id), '已儲存');
  else await run(() => sb.from('piece_folders').insert({ name: v.name, sort: Date.now() % 2147483647 }), '已建立資料夾');
  render();
}
// 封存或取消封存資料夾：先列出裡面的曲目讓幹部勾選，再一起寫入。
// 回傳要不要重畫：按取消或讀不到資料時什麼都沒寫入，回傳 false；寫入過（包括中途失敗）回傳 true
async function archiveFolder(f, name, archived) {
  const word = archived ? '封存' : '取消封存';
  // 重新讀一次：畫面可能開了很久，別人已經改過
  const got = await readAll(sb.from('pieces').select('id,title,archived'), sb.from('piece_folders').select('id,name,archived'), sb.from('piece_folder_items').select('folder_id,piece_id'));
  if (!got) return false;
  const plan = folderArchivePlan(f, archived, ...got);
  let ids = [];
  if (plan.length) {
    const v = await formDialog({ title: `${word}「${name}」`, submit: word, fields: [{ name: 'ids', label: `一起${word}的曲目`, type: 'checks', full: true,
      value: plan.filter((x) => x.checked).map((x) => x.id),
      options: plan.map((x) => [x.id, x.title + (x.others.length ? `（還在${x.others.map((n) => `「${n}」`).join('')}）` : '')]),
      hint: plan.some((x) => x.others.length) ? '還在其他沒封存的資料夾裡的曲目，預設不勾' : '' }] });
    if (!v) return false;
    ids = v.ids;
  }
  // 先寫曲目、再寫資料夾：中途失敗時資料夾的狀態還沒變，重做一次就會接著完成
  if (ids.length && !(await run(() => sb.from('pieces').update({ archived }).in('id', ids)))) return true;
  const ok = await run(() => sb.from('piece_folders').update({ name, archived }).eq('id', f.id).select('id').single(), `已${word}資料夾${ids.length ? `和 ${ids.length} 首曲目` : ''}`);
  if (!ok && ids.length) toast(`曲目已${word}，但資料夾沒有存好，請再${word}一次`, 'bad');
  return true;
}
// 照演出順序排這個資料夾裡的曲目
async function orderFolder(f, pieces, items) {
  const inside = pieces.filter((pc) => items.some((x) => x.folder_id === f.id && x.piece_id === pc.id)).sort(folderOrder(f.id, items));
  const v = await formDialog({ title: `「${f.name}」的順序`, fields: [{ name: 'ids', label: '照演出順序排', type: 'order', full: true, options: inside.map((pc) => [pc.id, pc.title]) }] });
  if (!v) return;
  await run(() => sb.from('piece_folder_items').upsert(v.ids.map((piece_id, i) => ({ folder_id: f.id, piece_id, sort: i + 1 }))), '已排好順序');
  render();
}
// 勾選這個資料夾要放哪些曲目
async function pickFolderPieces(f, pieces, items, names) {
  const cur = items.filter((x) => x.folder_id === f.id).map((x) => x.piece_id);
  const v = await formDialog({ title: `放進「${f.name}」的曲目`, submit: '儲存',
    fields: [{ name: 'ids', label: '勾選曲目（一首可以放在好幾個資料夾）', type: 'checks', full: true, value: cur,
      options: pieceChoices(pieces, cur, names) }] });
  if (!v) return;
  const { add, del } = pieceDiff(cur, v.ids);
  await run(async () => {
    if (del.length) { const d = await sb.from('piece_folder_items').delete().eq('folder_id', f.id).in('piece_id', del); if (d.error) return d; }
    return add.length ? sb.from('piece_folder_items').insert(add.map((piece_id) => ({ folder_id: f.id, piece_id }))) : { data: null };
  }, '已更新資料夾');
  render();
}

route('/pieces', async () => {
  const p = state.p;
  const { pieces, parts, asg } = await loadAll();
  const showArch = sessionStorage.getItem('arch') === '1';
  const mineParts = new Set(asg.filter((a) => a.user_id === me()).map((a) => a.part_id));
  const list = pieces.filter((pc) => showArch || !pc.archived);
  // 資料夾：槍手只看到有自己曲目的，裡面也只有自己參與的曲目（資料庫擋）
  const { folders, items: it } = await loadFolders();
  const fl = folders.filter((f) => showArch || !f.archived), names = pieceTitles(list, fl, it);
  const card = (pc, folder = null) => {
    const pts = parts.filter((x) => x.piece_id === pc.id);
    const short = pieceShortage(pts, asg);
    const my = pts.filter((pt) => mineParts.has(pt.id)).map((pt) => pt.name);
    return `<a class="piece-card ${pc.archived ? 'arch' : ''}" href="#/pieces/${pc.id}" ${p.officer ? `draggable="true" data-piece="${pc.id}"` : ''}>
      ${folder && p.officer ? `<button class="pc-out" data-out="${folder.id}" data-piece="${pc.id}" title="移出「${esc(folder.name)}」（曲目不會刪掉）">×</button>` : ''}
      <h3>${esc(folder ? pc.title : names.get(pc.id))}</h3><p class="muted small">${esc(pc.composer || '')}${pc.duration_min ? ` · <span class="mono">${pc.duration_min}′</span>` : ''}</p>
      <div class="meta">${my.length ? `<span class="chip acc">我：${esc(my.join('、'))}</span>` : ''}${p.insider ? (short ? `<span class="chip bad">缺 ${short} 人</span>` : pts.length ? '<span class="chip ok">編制齊全</span>' : '<span class="chip">尚未設定編制</span>') : ''}</div></a>`;
  };
  const isOpen = (k) => { try { return localStorage.getItem('pf-' + k) !== '0'; } catch { return true; } };
  const folderBox = (f) => {
    const ids = new Set(it.filter((x) => x.folder_id === f.id).map((x) => x.piece_id));
    const fp = list.filter((pc) => ids.has(pc.id)).sort(folderOrder(f.id, it)), mins = fp.filter((x) => !x.archived).reduce((n, x) => n + (Number(x.duration_min) || 0), 0);
    return `<details class="pfolder ${f.archived ? 'arch' : ''}" data-folder="${f.id}" ${isOpen(f.id) ? 'open' : ''}>
      <summary><span class="pf-name">📁 ${esc(f.name)}</span>${f.archived ? '<span class="chip">已封存</span>' : ''}<span class="muted small">${fp.length} 首${mins ? `・約 <span class="mono">${Math.round(mins)}</span> 分鐘` : ''}</span>
        <span class="pf-act"><a class="btn sm" href="#/seating/folder/${f.id}" data-seatf>座位表</a>${p.seatEdit ? ['tutti', 'sizhu'].filter((e) => fp.some((x) => (x.ensemble || 'tutti') === e)).map((e) => `<a class="btn sm ghost" href="#/folder/${f.id}/layout/${e}" data-seatf title="椅子、打擊樂器整場演出都不動">舞台擺設${fp.some((x) => (x.ensemble || 'tutti') !== e) ? `：${e === 'tutti' ? '大團' : '絲竹'}` : ''}</a>`).join('') : ''}</span>
        ${p.officer ? `<span class="pf-act"><button class="btn sm ghost" data-pick="${f.id}">＋ 加曲目</button><button class="btn sm ghost" data-newin="${f.id}">＋ 新增曲目</button>${fp.length > 1 ? `<button class="btn sm ghost" data-forder="${f.id}">排順序</button>` : ''}<button class="btn sm ghost" data-fedit="${f.id}">改名／刪除</button></span>` : ''}</summary>
      ${fp.length ? `<div class="piece-grid">${fp.map((pc) => card(pc, f)).join('')}</div>` : `<p class="muted small pf-empty">${p.officer ? '還沒有曲目：按「＋ 加曲目」勾選，或把下面的曲目拖進來。' : '還沒有曲目。'}</p>`}
    </details>`;
  };
  setTimeout(() => {
    $('#add-piece')?.addEventListener('click', () => editPiece());
    $('#add-folder')?.addEventListener('click', () => editFolder());
    $('#arch')?.addEventListener('click', () => { sessionStorage.setItem('arch', showArch ? '0' : '1'); render(); });
    $$('details.pfolder').forEach((d) => d.addEventListener('toggle', () => { try { localStorage.setItem('pf-' + d.dataset.folder, d.open ? '1' : '0'); } catch { } }));
    const stop = (e) => { e.preventDefault(); e.stopPropagation(); };
    $$('[data-seatf]').forEach((b) => b.addEventListener('click', (e) => e.stopPropagation()));
    $$('[data-pick]').forEach((b) => b.addEventListener('click', (e) => { stop(e); pickFolderPieces(fl.find((f) => f.id === b.dataset.pick), pieces, it, pieceTitles(pieces, folders, it)); }));
    $$('[data-forder]').forEach((b) => b.addEventListener('click', (e) => { stop(e); orderFolder(fl.find((f) => f.id === b.dataset.forder), pieces, it); }));
    $$('[data-newin]').forEach((b) => b.addEventListener('click', (e) => { stop(e); editPiece(null, b.dataset.newin); }));
    $$('[data-fedit]').forEach((b) => b.addEventListener('click', (e) => { stop(e); editFolder(fl.find((f) => f.id === b.dataset.fedit)); }));
    $$('[data-out]').forEach((b) => b.addEventListener('click', async (e) => {
      stop(e); await run(() => sb.from('piece_folder_items').delete().eq('folder_id', b.dataset.out).eq('piece_id', b.dataset.piece), '已移出資料夾'); render();
    }));
    // 電腦：把曲目卡片拖到資料夾上就放進去（手機用「＋ 加曲目」）
    $$('[draggable="true"][data-piece]').forEach((c) => c.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/x-piece', c.dataset.piece); e.dataTransfer.effectAllowed = 'copy'; }));
    $$('details.pfolder').forEach((d) => {
      d.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('text/x-piece')) { e.preventDefault(); d.classList.add('drop'); } });
      d.addEventListener('dragleave', () => d.classList.remove('drop'));
      d.addEventListener('drop', async (e) => {
        e.preventDefault(); d.classList.remove('drop');
        const pid = e.dataTransfer.getData('text/x-piece'); if (!pid) return;
        const f = fl.find((x) => x.id === d.dataset.folder);
        if (it.some((x) => x.folder_id === f.id && x.piece_id === pid)) return toast(`已經在「${f.name}」裡了`);
        await run(() => sb.from('piece_folder_items').insert({ folder_id: f.id, piece_id: pid }), `已放進「${f.name}」`); render();
      });
    });
  });
  const total = list.filter((x) => !x.archived).reduce((n, x) => n + (Number(x.duration_min) || 0), 0);
  const head = pageHead('樂譜與編制', `${p.insider ? `本學期 ${list.filter((x) => !x.archived).length} 首・總長約 <span class="mono">${Math.round(total)}</span> 分鐘` : '你參與演出的曲目'}`,
    `${p.insider ? '<a class="btn sm" href="#/lineup">所有編制</a><a class="btn sm" href="#/seating/tutti">座位表：大團</a><a class="btn sm" href="#/seating/sizhu">座位表：絲竹</a>' : ''}${p.officer ? `<button class="btn ghost sm" id="arch">${showArch ? '隱藏封存' : '顯示封存'}</button><button class="btn sm" id="add-folder">＋ 新增資料夾</button><button class="btn pri" id="add-piece">＋ 新增曲目</button>` : ''}`);
  if (!list.length && !fl.length) return head + empty('還沒有曲目', p.officer ? '按「新增曲目」，再為每首曲子設定聲部和排人。' : '幹部建立曲目與編制後會出現在這裡。');
  // 最下面固定一個「全部曲目」
  return head + fl.map(folderBox).join('') + `<details class="pfolder all" data-folder="all" ${isOpen('all') ? 'open' : ''}>
      <summary><span class="pf-name">📁 全部曲目</span><span class="muted small">${list.length} 首</span></summary>
      ${list.length ? `<div class="piece-grid">${list.map((pc) => card(pc)).join('')}</div>` : '<p class="muted small pf-empty">沒有未封存的曲目。</p>'}</details>`;
});

route('/pieces/:id', async ({ id }) => {
  const p = state.p;
  const { pieces, parts, asg, ringers } = await loadAll(id);
  const pc = pieces[0];
  if (!pc) return empty('找不到這首曲目', '可能已刪除，或你沒有參與這首曲目。', '<a class="btn" href="#/pieces">回曲目</a>');
  const pts = parts.filter((x) => x.piece_id === id);
  const nAsg = asg.filter((a) => pts.some((x) => x.id === a.part_id)).length;  // 這首目前排了幾筆人
  const [{ data: scores }, { data: chart }, { folders, items }] = await Promise.all([
    sb.from('scores').select('*').eq('piece_id', id).order('created_at'),
    sb.from('seating_charts').select('*').eq('piece_id', id).maybeSingle(),
    loadFolders(),
  ]);
  const places = folderNames(id, folders.filter((f) => pc.archived || !f.archived), items);  // 在哪個資料夾，就是哪一場的
  // 排人：幹部全部；組長排自己組；小老師排自己帶的聲部與它的分部（與資料庫 can_staff_part 一致）
  const canStaff = (pt) => p.officer || pt.tutor_id === me() || (pt.parent_id && pts.find((x) => x.id === pt.parent_id)?.tutor_id === me())
    || (p.leader && mySecs().includes(pt.section || guessSection(pt.name)));
  const pieceAsg = asg.filter((a) => pts.some((x) => x.id === a.part_id));
  const seatStage = { ...STAGES.hall, style: 'arc', ...(chart?.stage || {}) };
  const seatList = chart?.seats?.length ? reconcileSeats(chart.seats, pts, pieceAsg).seats : autoSeat(pts, pieceAsg, seatStage);
  const mine = new Set(asg.filter((a) => a.user_id === me()).map((a) => a.part_id));
  setTimeout(() => {
    $('#edit-piece')?.addEventListener('click', () => editPiece(pc));
    // 清空這首曲子的編制（只刪排人，聲部、樂譜、座位表留著）：按兩下才執行
    $('#clear-asg')?.addEventListener('click', async (e) => {
      const b = e.currentTarget;
      if (!armDelete(b, `確定清空 ${nAsg} 人？`)) return;
      if (await run(() => sb.from('part_assignments').delete().in('part_id', pts.map((x) => x.id)), '已清空編制')) render();
    });
    const cx = { pieceId: id, pts, asg, scores: scores || [] };
    $('#add-part')?.addEventListener('click', () => editPart(cx, null, Math.max(0, ...pts.map((x) => x.sort ?? 0)) + 1));
    $('#import-parts')?.addEventListener('click', () => importParts(pc, pts));
    $('#up-full')?.addEventListener('click', () => uploadScore(pc, null));
    $('#batch-up')?.addEventListener('click', () => batchUpload(pc, pts.filter((x) => !x.parent_id)));  // 分部不能有樂譜
    $$('[data-up-sec]').forEach((b) => (b.onclick = () => uploadScore(pc, null, b.dataset.upSec)));
    $$('[data-part-edit]').forEach((b) => (b.onclick = () => editPart(cx, pts.find((x) => x.id === b.dataset.partEdit))));
    $$('[data-assign]').forEach((b) => (b.onclick = () => assign(pts.find((x) => x.id === b.dataset.assign), asg, ringers)));
    $$('[data-up]').forEach((b) => (b.onclick = () => uploadScore(pc, b.dataset.up)));
    $$('[data-score]').forEach((b) => (b.onclick = () => getScore((scores || []).find((s) => s.id === b.dataset.score), pc.title)));
    $$('[data-score-edit]').forEach((b) => (b.onclick = () => editScore((scores || []).find((s) => s.id === b.dataset.scoreEdit))));
    $$('[data-divisi-toggle]').forEach((b) => (b.onclick = () => {
      const open = b.getAttribute('aria-expanded') !== 'true';
      openVoices.set(b.dataset.divisiToggle, open);
      b.setAttribute('aria-expanded', String(open)); b.firstChild.textContent = open ? '▾' : '▸';
      $(`[data-divisi-of="${b.dataset.divisiToggle}"]`).hidden = !open;
    }));
  });
  const scoreLinks = (partId, sec = null) => (scores || []).filter((s) => (s.part_id || null) === partId && (s.section || null) === sec).map((s) =>
    `<span class="score"><button class="link" data-score="${s.id}" title="下載">📄 ${esc(s.title || '樂譜')}</button>${s.audio_url ? `<a class="link" href="${esc(s.audio_url)}" target="_blank" rel="noopener">▶ 示範</a>` : ''}${p.officer ? `<button class="icon-btn" data-score-edit="${s.id}" aria-label="編輯樂譜">⋯</button>` : ''}</span>`).join('');
  // 一列聲部或分部；o.scores 是要顯示哪個聲部的分譜（分部沒有自己的譜，排在裡面的人看所屬聲部的）
  const partRow = (pt, o) => {
    const a = asg.filter((x) => x.part_id === pt.id); const short = shortageOf(pt, pts, asg);
    const acts = (o.assign && canStaff(pt) ? `<button class="btn sm" data-assign="${pt.id}">排人</button>` : '') +
      (p.officer && o.upload ? `<button class="btn sm ghost" data-up="${pt.id}">上傳分譜</button>` : '') +
      (p.officer ? `<button class="btn sm ghost" data-part-edit="${pt.id}">編輯</button>` : '');
    return `<div class="part ${(o.mine ?? mine.has(pt.id)) ? 'mine' : ''} ${short ? 'short' : ''}">
        <div class="part-name"><b>${esc(pt.name)}</b><span class="mono muted small">${esc(pt.needed)}</span>${short ? `<span class="chip bad">缺 ${short}</span>` : ''}</div>
        <div class="part-who">${o.who ?? (a.map((x) => who(x, ringers)).join('') || '<span class="muted small">尚未排人</span>')}</div>
        <div class="part-meta">${pt.tutor_id ? `<span class="small muted">聲部長</span> ${chipPerson(pt.tutor_id)}` : ''}${pt.note ? `<span class="small muted">${esc(pt.note)}</span>` : ''}</div>
        <div class="part-scores">${o.scores ? scoreLinks(o.scores) : ''}</div>
        ${acts ? `<div class="part-act">${acts}</div>` : ''}
      </div>`;
  };
  const full = (scores || []).filter((s) => !s.part_id && !s.section);
  const secs = SECTIONS.filter((x) => (scores || []).some((s) => s.section === x)); // 舊的分組樂譜，有才顯示
  return `<a class="back" href="#/pieces">← 曲目</a>` +
    pageHead(pc.title, [esc(pc.composer || ''), pc.duration_min ? `<span class="mono">${pc.duration_min} 分鐘</span>` : '', esc(places.join('、'))].filter(Boolean).join(' · '), p.officer ? `${nAsg ? `<button class="btn ghost" id="clear-asg" title="把這首曲子所有聲部的排人清掉，聲部和樂譜會留著">清空編制</button>` : ''}<button class="btn" id="edit-piece">編輯曲目</button>` : '') +
    (pc.notes ? `<p class="note">${esc(pc.notes)}</p>` : '') +
    ((p.officer || full.length || secs.length) ? `<section class="card"><div class="card-head"><h2>樂譜</h2>${p.officer ? '<span class="actions"><button class="btn sm" id="up-full">上傳總譜</button><button class="btn sm pri" id="batch-up">批次上傳</button></span>' : ''}</div>
      ${p.officer ? `<p class="small muted">用 Ling Ling Suite 拆好的分譜和總譜可以整包丟進「批次上傳」，網站會依檔名對到下面的聲部。總譜大家都看得到，分譜只有排到那個聲部的人看得到。</p>` : ''}
      <div class="sec-row"><div class="sec-name"><b class="small">總譜</b></div><div class="scores">${full.length ? scoreLinks(null) : '<span class="muted small">尚未上傳</span>'}</div></div>
      ${secs.map((x) => `<div class="sec-row"><div class="sec-name">${sectionChip(x)}</div><div class="scores">${scoreLinks(null, x)}</div></div>`).join('')}
    </section>` : '') +
    `<section class="card"><div class="card-head"><h2>編制</h2>${p.officer ? '<span class="actions"><button class="btn sm ghost" id="import-parts">匯入編制表</button><button class="btn sm pri" id="add-part">＋ 聲部</button></span>' : ''}</div>
     ${pts.length ? `<div class="parts">${pts.filter((pt) => !pt.parent_id).map((pt) => {
      const kids = divisiOf(pt.id, pts);
      if (!kids.length) return partRow(pt, { assign: true, upload: true, scores: pt.id });
      // 有分部的聲部：人數與缺額看所有分部排到的不同人，排人在分部；分部預設收起，自己排在裡面的那個聲部預設展開
      const open = openVoices.get(pt.id) ?? kids.some((d) => mine.has(d.id));
      const kidShort = kids.reduce((n, d) => n + shortageOf(d, pts, asg), 0);
      const toggle = `<button type="button" class="link divisi-toggle" data-divisi-toggle="${pt.id}" aria-expanded="${open}"><span>${open ? '▾' : '▸'}</span> ${kids.length} 個分部${kidShort ? `・分部缺 ${kidShort}` : ''}</button>`;
      return partRow(pt, { upload: true, scores: pt.id, who: toggle, mine: kids.some((d) => mine.has(d.id)) }) +
        `<div class="divisi" data-divisi-of="${pt.id}" ${open ? '' : 'hidden'}>${kids.map((d) => partRow(d, { assign: true, scores: mine.has(d.id) ? pt.id : null })).join('')}</div>`;
    }).join('')}</div>` : '<p class="muted">還沒有設定聲部。</p>'}
     ${!p.staff ? '<p class="small muted">分譜只顯示你負責的聲部。</p>' : ''}</section>` +
    (pieceAsg.length ? `<section class="card"><div class="card-head"><h2>座位表</h2><a class="btn sm ${p.officer || p.leader ? 'pri' : ''}" href="#/pieces/${id}/seating">${p.officer || p.leader ? '調整座位表' : '查看'}</a></div>
      <p class="small muted">${chart ? '已排好座位，' : '還沒儲存過，下面是依編制自動排的版本，'}${p.officer || p.leader ? '點「調整座位表」可以拖曳微調、換舞台大小。' : '幹部或組長會再微調。'}</p>
      <a class="seat-preview" href="#/pieces/${id}/seating">${seatSvg({ stage: seatStage, seats: seatList, parts: pts, ringers, compact: true })}</a></section>` : '');
});

// 所有編制：本學期每首曲子（分大團、絲竹）誰排在哪個聲部，一頁看完、可以列印；幹部可以匯入 Excel 編制表
let importDraft = null;  // 讀進來還沒匯入的編制表 [{ sheet, rows, pieceIds }]
async function loadXlsx() {
  if (window.XLSX) return window.XLSX;
  await new Promise((ok, bad) => { const s = document.createElement('script'); s.src = 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js'; s.onload = ok; s.onerror = bad; document.head.append(s); });
  return window.XLSX;
}
async function readWorkbook(file, pieces) {
  const XLSX = await loadXlsx();
  const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
  return wb.SheetNames.map((sheet) => {
    const rows = parseLineupRows(XLSX.utils.sheet_to_json(wb.Sheets[sheet], { header: 1, defval: '', raw: false }));
    return { sheet, rows, pieceIds: guessPieces(sheet, pieces) };
  }).filter((x) => x.rows.length);
}
// 匯入一張表到一首曲子：對不到的樂器新增聲部，這首原本的排人整個換成表上的
async function importToPiece(sheet, piece, parts, ringers) {
  const people = [...state.people.values()].filter((p) => p.status === 'active');
  let pts = parts.filter((x) => x.piece_id === piece.id);
  const rows = [], made = [], used = new Set();
  let sort = 0;
  for (const r of sheet.rows) {
    sort++;
    let pt = findPartByName(r.inst, pts);
    const n = r.names.length;
    if (pt) {
      // 樂器以 Excel 為準：順序、人數跟著表走
      const up = pt.parent_id ? { needed: String(n), needed_min: n } : { needed: String(n), needed_min: n, sort };
      const u = await sb.from('piece_parts').update(up).eq('id', pt.id);
      if (u.error) throw u.error;
    } else {
      const ins = await sb.from('piece_parts').insert({ piece_id: piece.id, name: r.inst, needed: String(n), needed_min: n, sort }).select().single();
      if (ins.error) throw ins.error;
      pt = ins.data; pts = [...pts, pt]; made.push(r.inst);
    }
    used.add(pt.id); if (pt.parent_id) used.add(pt.parent_id);
    for (const nm of r.names) {
      const row = { part_id: pt.id, ...matchPerson(nm, people, ringers) };
      const key = JSON.stringify(row);
      if (!rows.some((x) => JSON.stringify(x) === key)) rows.push(row);
    }
  }
  const del = await sb.from('part_assignments').delete().in('part_id', pts.map((x) => x.id));
  if (del.error) throw del.error;
  if (rows.length) { const ins = await sb.from('part_assignments').insert(rows); if (ins.error) throw ins.error; }
  // 表上沒有的樂器刪掉；但有上傳樂譜的聲部留著（刪聲部會連樂譜一起刪）
  const extra = pts.filter((x) => !used.has(x.id) && !(x.parent_id && !used.has(x.parent_id) && pts.some((y) => y.id === x.parent_id)));
  const kept = [], removed = [];
  if (extra.length) {
    const ids = pts.map((x) => x.id);
    const sc = await sb.from('scores').select('part_id').in('part_id', ids);
    if (sc.error) throw sc.error;
    const hasScore = new Set((sc.data || []).map((x) => x.part_id));
    const withKids = (x) => [x.id, ...pts.filter((y) => y.parent_id === x.id).map((y) => y.id)];
    for (const x of extra) {
      if (withKids(x).some((id) => hasScore.has(id))) { kept.push(x.name); continue; }
      const d = await sb.from('piece_parts').delete().eq('id', x.id);
      if (d.error) throw d.error;
      removed.push(x.name);
    }
  }
  return { people: rows.length, guests: rows.filter((x) => x.guest_name).length, made, removed, kept };
}
function importPanel(pieces, ringers, names) {
  const live = pieces.filter((pc) => !pc.archived);
  const people = [...state.people.values()].filter((p) => p.status === 'active');
  const tag = (n) => { const m = matchPerson(n, people, ringers); return m.guest_name ? `<span class="imp-n guest" title="網站上找不到這個人，會先記名字">${esc(n.name)}</span>` : `<span class="imp-n ok">${esc(n.name)}</span>`; };
  return `<section class="card imp-panel no-print"><div class="card-head"><h2>匯入編制表</h2><button class="btn sm ghost" id="imp-cancel">取消</button></div>
    <p class="small muted">每個工作表勾要匯入到哪幾首曲子（已經依名稱猜好）。匯入後，那首曲子的<b>樂器和排人都會換成表上的</b>（名稱要完全一樣才算同一個樂器）：表上沒有的樂器會刪掉，表上新的會新增，順序照表。
      <span class="imp-n ok">藍字</span>是對到網站帳號的人，<span class="imp-n guest">虛線</span>是還沒加入網站、先記名字的人。</p>
    ${importDraft.map((sh, i) => `<div class="imp-sheet">
      <h3>${esc(sh.sheet)}<small class="muted">　${sh.rows.length} 個樂器</small></h3>
      <div class="imp-pick">${live.map((pc) => `<label class="check"><input type="checkbox" data-imp="${i}" value="${pc.id}" ${sh.pieceIds.includes(pc.id) ? 'checked' : ''}><span>${esc(names.get(pc.id))}</span></label>`).join('')}</div>
      <table class="lineup-t"><tbody>${sh.rows.map((r) => `<tr><th>${esc(r.inst)}</th><td>${r.names.map(tag).join('')}</td></tr>`).join('')}</tbody></table></div>`).join('')}
    <div class="imp-go"><button class="btn pri" id="imp-go">匯入勾選的曲目</button></div></section>`;
}

route('/lineup', async () => {
  const p = state.p;
  const [{ pieces, parts, asg, ringers }, { folders, items }] = await Promise.all([loadAll(), loadFolders()]);
  const live = pieces.filter((pc) => !pc.archived), titles = pieceTitles(live, folders.filter((f) => !f.archived), items);
  setTimeout(() => {
    $('#lineup-print')?.addEventListener('click', () => window.print());
    $('#imp-file')?.addEventListener('change', async (e) => {
      const f = e.target.files?.[0]; if (!f) return;
      try { importDraft = await readWorkbook(f, live); }
      catch (err) { console.log(err); return toast('讀不到這個檔案，請用 Excel（.xlsx）或 Google 試算表「下載 → Microsoft Excel」', 'bad'); }
      if (!importDraft.length) { importDraft = null; return toast('檔案裡找不到「樂器＋人名」的表格', 'bad'); }
      render();
    });
    $$('[data-imp]').forEach((c) => (c.onchange = () => {
      const sh = importDraft[+c.dataset.imp];
      sh.pieceIds = c.checked ? [...new Set([...sh.pieceIds, c.value])] : sh.pieceIds.filter((x) => x !== c.value);
    }));
    $('#imp-cancel')?.addEventListener('click', () => { importDraft = null; render(); });
    $('#imp-go')?.addEventListener('click', async (e) => {
      const b = e.currentTarget;
      const jobs = importDraft.flatMap((sh) => sh.pieceIds.map((id) => [sh, live.find((pc) => pc.id === id)])).filter(([, pc]) => pc);
      if (!jobs.length) return toast('還沒有勾任何曲目', 'bad');
      if (!b.dataset.armed) { b.dataset.armed = '1'; b.textContent = `確定匯入 ${jobs.length} 首？原本的排人會被換掉`; return; }
      b.disabled = true; b.textContent = '匯入中…';
      let n = 0, g = 0, made = 0;
      try {
        let removed = 0; const kept = [];
        for (const [sh, pc] of jobs) { const r = await importToPiece(sh, pc, parts, ringers); n += r.people; g += r.guests; made += r.made.length; removed += r.removed.length; kept.push(...r.kept.map((k) => `${pc.title}「${k}」`)); }
        toast(`已匯入 ${jobs.length} 首：${n} 個位置（其中 ${g} 位還沒加入網站）${made ? `，新增 ${made} 個樂器` : ''}${removed ? `，刪掉表上沒有的 ${removed} 個樂器` : ''}${kept.length ? `。${kept.join('、')}表上沒有，但有上傳樂譜所以留著，要刪請到曲目頁` : ''}`, kept.length ? 'warn' : 'ok');
        importDraft = null;
      } catch (err) { console.log(err); toast('匯入到一半失敗：' + (err.message || err), 'bad'); }
      render();
    });
  });
  // 總覽只列有排人的樂器（＝匯入的編制表）；完全沒排人的曲目收在最後一行
  const filled = (pt) => asg.some((a) => a.part_id === pt.id) || parts.some((k) => k.parent_id === pt.id && asg.some((a) => a.part_id === k.id));
  const hasAny = (pc) => parts.some((x) => x.piece_id === pc.id && asg.some((a) => a.part_id === x.id));
  const block = (pc) => {
    const pts = parts.filter((x) => x.piece_id === pc.id && !x.parent_id && filled(x));
    const kids = (pt) => parts.filter((x) => x.parent_id === pt.id && asg.some((a) => a.part_id === x.id));
    const names = (pt) => asg.filter((a) => a.part_id === pt.id).map((a) => a.guest_name ? `<span class="guest-n" title="還沒加入網站">${esc(plainName(a, ringers))}</span>` : esc(plainName(a, ringers))).join('、');
    const row = (pt) => `<tr><th>${esc(pt.name)}</th><td>${names(pt)}</td></tr>`;
    return `<section class="card lineup-piece"><div class="card-head"><h2><a href="#/pieces/${pc.id}">${esc(titles.get(pc.id))}</a></h2>
        <a class="btn sm no-print" href="#/pieces/${pc.id}/seating">座位表</a></div>
      <table class="lineup-t"><tbody>${pts.map((pt) => (kids(pt).length ? kids(pt).map((k) => row({ ...k, name: pt.name + ' ' + k.name })).join('') : row(pt))).join('')}</tbody></table></section>`;
  };
  const group = (ens, label) => {
    const list = live.filter((pc) => (pc.ensemble || 'tutti') === ens), done = list.filter(hasAny), rest = list.filter((pc) => !hasAny(pc));
    if (!list.length) return '';
    return `<h2 class="section-h">${label}（${done.length} 首）</h2>${done.length ? `<div class="lineup-grid">${done.map(block).join('')}</div>` : ''}` +
      (rest.length ? `<p class="small muted no-print">還沒排編制：${rest.map((pc) => `<a href="#/pieces/${pc.id}">${esc(titles.get(pc.id))}</a>`).join('、')}</p>` : '');
  };
  const actions = `${p.officer ? '<label class="btn no-print">匯入 Excel<input type="file" id="imp-file" accept=".xlsx,.xls,.csv" hidden></label>' : ''}<button class="btn no-print" id="lineup-print">列印</button>`;
  return `<a class="back no-print" href="#/pieces">← 樂譜與編制</a>` +
    pageHead('所有編制', '本學期每首曲子的聲部與排人；<span class="guest-n">虛線底</span>的是還沒加入網站的人', actions) +
    (importDraft && p.officer ? importPanel(pieces, ringers, titles) : '') +
    (live.length ? group('tutti', '大團') + group('sizhu', '絲竹') : empty('還沒有曲目'));
});
