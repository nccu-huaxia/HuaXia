import { test } from 'node:test';
import assert from 'node:assert/strict';
import { perms, eventDefaults, calendarsFor, partShortage, rateLevel, twParts, twToIso, daysFromToday, defaultRollStatus, progressPct, twWeekday, folderArchivePlan, folderPieces, pieceChoices, pieceDiff, folderOrder, pieceTitles, scoreFileName } from '../js/logic.js';

test('槍手只有 ringer 身分時是 ringerOnly，不算社內成員', () => {
  const p = perms(['ringer']);
  assert.equal(p.ringerOnly, true);
  assert.equal(p.insider, false);
  assert.equal(p.officer, false);
});

test('管理員自動擁有幹部權限', () => {
  const p = perms(['admin']);
  assert.equal(p.officer, true);
  assert.equal(p.staff, true);
});

test('帳號未啟用時沒有任何權限', () => {
  const p = perms(['admin'], false);
  assert.equal(p.admin, false);
  assert.equal(p.insider, false);
});

test('分部課依組別放進對應行事曆', () => {
  assert.equal(eventDefaults('sectional', '拉弦').calendar_key, 'sec-bow');
  assert.equal(eventDefaults('officer').audience, 'officers');
  assert.equal(eventDefaults('officer').counts_attendance, false);
  assert.equal(eventDefaults('concert').audience, 'all');
});

test('行事曆清單：社員看不到幹部與其他組的分部課', () => {
  const cals = [
    { key: 'tutti', audience: 'insiders', gcal_id: 'a' },
    { key: 'sec-bow', audience: 'section', section: '拉弦', gcal_id: 'b' },
    { key: 'sec-wind', audience: 'section', section: '吹管', gcal_id: 'c' },
    { key: 'officers', audience: 'officers', gcal_id: 'd' },
    { key: 'ringers', audience: 'ringers', gcal_id: 'e' },
    { key: 'class', audience: 'class', gcal_id: null },
  ];
  const keys = calendarsFor(cals, perms(['member']), '拉弦').map((c) => c.key);
  assert.deepEqual(keys, ['tutti', 'sec-bow']);
  assert.deepEqual(calendarsFor(cals, perms(['ringer']), null).map((c) => c.key), ['ringers']);
});

test('編制缺額不會變成負數', () => {
  assert.equal(partShortage({ needed_min: 2 }, 1), 1);
  assert.equal(partShortage({ needed_min: 1 }, 3), 0);
});

test('分部的缺人看自己的人數；有分部的聲部看所有分部排到幾個不同的人', async () => {
  const { shortageOf } = await import('../js/logic.js');
  // 擊樂2 要 2 人，底下風鈴、鈴鼓、沙球各要 1 人；阿甲一人負責風鈴與鈴鼓
  const parts = [
    { id: 'p', name: '擊樂2', needed_min: 2 },
    { id: 'd1', name: '風鈴', needed_min: 1, parent_id: 'p' },
    { id: 'd2', name: '鈴鼓', needed_min: 1, parent_id: 'p' },
    { id: 'd3', name: '沙球', needed_min: 1, parent_id: 'p' },
    { id: 'q', name: '高胡', needed_min: 2 },
  ];
  const asg = [{ part_id: 'd1', user_id: 'a' }, { part_id: 'd2', user_id: 'a' }, { part_id: 'q', user_id: 'b' }];
  assert.equal(shortageOf(parts[0], parts, asg), 1);   // 只有阿甲一人，不是兩人
  assert.equal(shortageOf(parts[1], parts, asg), 0);
  assert.equal(shortageOf(parts[3], parts, asg), 1);
  assert.equal(shortageOf(parts[4], parts, asg), 1);   // 沒分部的聲部照舊
  // 槍手排在兩個分部也只算一人
  const asg2 = [{ part_id: 'd1', ringer_id: 'r' }, { part_id: 'd3', ringer_id: 'r' }];
  assert.equal(shortageOf(parts[0], parts, asg2), 1);
  assert.equal(shortageOf(parts[0], parts, [...asg2, { part_id: 'd2', user_id: 'b' }]), 0);
});

test('曲目缺人：每個聲部取「聲部缺的人」與「分部缺的位置加總」較多的一邊，不重複算', async () => {
  const { pieceShortage } = await import('../js/logic.js');
  // 二胡要 8 人，I、II 各要 4 人：I 排 4 人、II 排 0 人 → 缺 4（不是聲部 4 加分部 4）
  const erhu = [{ id: 'e', needed_min: 8 }, { id: 'e1', needed_min: 4, parent_id: 'e' }, { id: 'e2', needed_min: 4, parent_id: 'e' }];
  const four = ['a', 'b', 'c', 'd'].map((u) => ({ part_id: 'e1', user_id: u }));
  assert.equal(pieceShortage(erhu, four), 4);
  // 擊樂要 2 人、三件樂器各要 1 人：2 人排滿聲部，但沙球沒人 → 缺 1
  const perc = [{ id: 'p', needed_min: 2 }, { id: 'p1', needed_min: 1, parent_id: 'p' }, { id: 'p2', needed_min: 1, parent_id: 'p' }, { id: 'p3', needed_min: 1, parent_id: 'p' }];
  assert.equal(pieceShortage(perc, [{ part_id: 'p1', user_id: 'a' }, { part_id: 'p2', user_id: 'b' }]), 1);
  // 沒分部的聲部照舊相加（擊樂沒排人時，三件樂器缺 3 多於聲部缺 2）
  assert.equal(pieceShortage([...erhu, ...perc, { id: 'q', needed_min: 2 }], four), 4 + 3 + 2);
});

test('所屬聲部：只列這首曲目本身不是分部的聲部；有分部或有分譜的聲部不能收成分部', async () => {
  const { parentChoices } = await import('../js/logic.js');
  const parts = [
    { id: 'e', name: '二胡' }, { id: 'e1', name: '二胡I', parent_id: 'e' }, { id: 'e2', name: '二胡II', parent_id: 'e' },
    { id: 'z', name: '中胡' }, { id: 'g', name: '高胡' },
  ];
  const scores = [{ part_id: 'g' }, { part_id: null }];
  // 新增聲部：有分部的二胡也能選（加第二個分部）；分部不能選
  assert.deepEqual(parentChoices(null, parts, scores), { options: [['e', '二胡'], ['z', '中胡'], ['g', '高胡']], blocked: null });
  // 分部可以換到別的聲部或移出來，自己不在選項裡
  assert.deepEqual(parentChoices(parts[1], parts, scores).options, [['e', '二胡'], ['z', '中胡'], ['g', '高胡']]);
  assert.deepEqual(parentChoices(parts[3], parts, scores), { options: [['e', '二胡'], ['g', '高胡']], blocked: null });
  // 有分部的聲部、有分譜的聲部：不能選所屬聲部，說明原因
  assert.deepEqual(parentChoices(parts[0], parts, scores).options, []);
  assert.match(parentChoices(parts[0], parts, scores).blocked, /二胡.*有分部/);
  assert.deepEqual(parentChoices(parts[4], parts, scores).options, []);
  assert.match(parentChoices(parts[4], parts, scores).blocked, /高胡.*分譜/);
});

test('加第一個分部：聲部上的排人移到分部，分部已經有的同一人不重複', async () => {
  const { divisiMovePlan } = await import('../js/logic.js');
  const asg = [
    ...['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((u) => ({ id: 'x' + u, part_id: 'e', user_id: u })),
    { id: 'xr', part_id: 'e', ringer_id: 'r' },
    { id: 'ya', part_id: 'e1', user_id: 'a' }, { id: 'yr', part_id: 'e1', user_id: 'r' }, { id: 'z', part_id: 'q', user_id: 'b' },
  ];
  const plan = divisiMovePlan('e', 'e1', asg);
  assert.equal(plan.people, 9);
  assert.deepEqual(plan.drop, ['xa']);                         // 阿 a 已經排在 e1
  assert.deepEqual(plan.move, ['xb', 'xc', 'xd', 'xe', 'xf', 'xg', 'xh', 'xr']);  // 槍手 r 與社員 r 是不同人
  // 新建的分部還沒有人；聲部沒排人時什麼都不用移
  assert.deepEqual(divisiMovePlan('e', null, asg).move.length, 9);
  assert.deepEqual(divisiMovePlan('q2', 'e1', asg), { people: 0, drop: [], move: [] });
});

test('刪有分部的聲部：算出會一起刪掉幾個分部、幾人的排人（一人排在好幾個分部算一人）', async () => {
  const { deleteCounts } = await import('../js/logic.js');
  const parts = [{ id: 'p' }, { id: 'p1', parent_id: 'p' }, { id: 'p2', parent_id: 'p' }, { id: 'p3', parent_id: 'p' }, { id: 'q' }];
  const asg = [{ part_id: 'p1', user_id: 'a' }, { part_id: 'p2', user_id: 'a' }, { part_id: 'p3', ringer_id: 'r' }, { part_id: 'q', user_id: 'b' }];
  assert.deepEqual(deleteCounts(parts[0], parts, asg), { divisi: 3, people: 2 });
  assert.deepEqual(deleteCounts(parts[4], parts, asg), { divisi: 0, people: 1 });
});

test('出席率分級', () => {
  assert.equal(rateLevel(null), 'none');
  assert.equal(rateLevel(80), 'ok');
  assert.equal(rateLevel(50), 'warn');
  assert.equal(rateLevel(49.9), 'bad');
});

test('台北時間轉換：晚上 19:30 不會跑到隔天', () => {
  const iso = twToIso('2026-11-14', '19:30');
  assert.equal(iso, '2026-11-14T11:30:00.000Z');
  assert.deepEqual([twParts(iso).date, twParts(iso).time], ['2026-11-14', '19:30']);
  assert.equal(twWeekday(iso), '六');
});

test('距今天數用台北日期計算', () => {
  const now = new Date('2026-10-07T17:00:00Z'); // 台北 10/8 01:00
  assert.equal(daysFromToday('2026-10-08T11:30:00Z', now), 0);
  assert.equal(daysFromToday('2026-10-09T11:30:00Z', now), 1);
});

test('點名預設狀態帶入請假', () => {
  assert.equal(defaultRollStatus({ status: 'present', leave_type: 'leave' }), 'present');
  assert.equal(defaultRollStatus({ leave_type: 'leave' }), 'excused');
  assert.equal(defaultRollStatus({ leave_type: 'late' }), 'late');
  assert.equal(defaultRollStatus({}), null);
});

test('教學進度百分比', () => {
  assert.equal(progressPct(0, 0), 0);
  assert.equal(progressPct(2, 3), 67);
});

test('備份提醒：超過 60 天沒備份才提醒；從沒備份過時，學期開始 30 天後才提醒', async () => {
  const { backupDue } = await import('../js/logic.js');
  const now = new Date('2026-12-01T00:00:00Z');
  assert.equal(backupDue('2026-11-01T00:00:00Z', '2026-09-01', now), false);
  assert.equal(backupDue('2026-09-15T00:00:00Z', '2026-09-01', now), true);
  assert.equal(backupDue(null, '2026-11-20', now), false);
  assert.equal(backupDue(null, '2026-09-01', now), true);
  assert.equal(backupDue(null, null, now), false);
});

test('CSV：有逗號、引號、換行的欄位會加引號，開頭有 BOM 讓 Excel 正確顯示中文', async () => {
  const { toCSV } = await import('../js/logic.js');
  const csv = toCSV([['姓名', '備註'], ['小華', '晚到, "家教"\n下次早點']]);
  assert.equal(csv, '﻿姓名,備註\r\n小華,"晚到, ""家教""\n下次早點"');
});

test('複選類型的顯示文字', async () => {
  const { kindsLabel } = await import('../js/logic.js');
  assert.equal(kindsLabel({ kinds: ['tutti', 'sizhu'], kind: 'tutti' }), '大團・絲竹');
  assert.equal(kindsLabel({ kind: 'dress' }), '總彩');
});

test('複選類型的預設：只有幹部會議才限幹部看；含總彩或公演時槍手也看得到', async () => {
  const { kindsDefaults } = await import('../js/logic.js');
  assert.deepEqual(kindsDefaults(['officer']), { kind: 'officer', calendar_key: 'officers', audience: 'officers', counts: false });
  assert.deepEqual(kindsDefaults(['sectional', 'officer'], '拉弦'), { kind: 'sectional', calendar_key: 'sec-bow', audience: 'insiders', counts: true });
  assert.deepEqual(kindsDefaults(['tutti', 'concert']), { kind: 'tutti', calendar_key: 'tutti', audience: 'all', counts: true });
});

test('批次上傳：依檔名猜組別', async () => {
  const { guessSection } = await import('../js/logic.js');
  assert.equal(guessSection('春天組曲_梆笛.pdf', '春天組曲'), '吹管');
  assert.equal(guessSection('春天組曲_笛一.pdf'), '吹管');
  assert.equal(guessSection('低音笙.pdf'), '吹管');
  assert.equal(guessSection('泰芙努特_二胡I.pdf', '泰芙努特'), '拉弦');
  assert.equal(guessSection('高胡.pdf'), '拉弦');
  assert.equal(guessSection('大提琴.pdf'), '低音');
  assert.equal(guessSection('低音提琴.pdf'), '低音');
  assert.equal(guessSection('中阮.pdf'), '彈撥');
  assert.equal(guessSection('揚琴.pdf'), '彈撥');
  assert.equal(guessSection('定音鼓.pdf'), '打擊');
  assert.equal(guessSection('Erhu 1.pdf'), '拉弦');
  assert.equal(guessSection('鼓聲_總譜.pdf', '鼓聲'), '總譜');
  assert.equal(guessSection('鼓聲_琵琶.pdf', '鼓聲'), '彈撥');   // 曲名裡的字不算
  assert.equal(guessSection('鍵盤.pdf'), null);
});

test('座位表：依編制自動排位，拉弦在左、彈撥在右、打擊在最後，而且都在舞台內', async () => {
  const { autoSeat, reconcileSeats } = await import('../js/logic.js');
  const parts = [
    { id: 'a', name: '二胡I', sort: 1 }, { id: 'b', name: '琵琶', sort: 2 }, { id: 'c', name: '梆笛', sort: 3 },
    { id: 'd', name: '定音鼓', sort: 4 }, { id: 'e', name: '大提琴', sort: 5 }, { id: 'f', name: '鍵盤', sort: 6 },
  ];
  const asg = [];
  for (const [p, n] of [['a', 6], ['b', 4], ['c', 3], ['d', 2], ['e', 2], ['f', 1]]) for (let i = 0; i < n; i++) asg.push({ part_id: p, user_id: p + i });
  for (const style of ['arc', 'rows']) for (const st of [{ w: 8, d: 6 }, { w: 16, d: 10 }]) {
    const s = autoSeat(parts, asg, { ...st, style });
    assert.equal(s.length, 18);
    const of = (p) => s.filter((x) => x.part === p);
    assert.ok(of('a').every((x) => x.x < 0), `${style} 拉弦在左`);
    assert.ok(of('b').every((x) => x.x > 0), `${style} 彈撥在右`);
    assert.ok(Math.min(...of('d').map((x) => x.y)) >= Math.max(...of('a').map((x) => x.y)), `${style} 打擊在後`);
    assert.ok(s.every((x) => Math.abs(x.x) <= st.w / 2 && x.y > 0 && x.y <= st.d), `${style} 在舞台內`);
    assert.equal(new Set(s.map((x) => x.x + ',' + x.y)).size, 18, `${style} 沒有重疊`);
  }
  const s = autoSeat(parts, asg, { w: 12, d: 8 });
  const r = reconcileSeats(s, parts, [...asg.filter((a) => a.user_id !== 'a0'), { part_id: 'a', user_id: 'new' }]);
  assert.equal(r.seats.length, 17);
  assert.deepEqual(r.missing, [{ k: 'u:new', part: 'a' }]);
});

test('座位表：排在分部的人照分部的組別（等於所屬聲部的）排位置，名稱猜不出組別也一樣', async () => {
  const { autoSeat } = await import('../js/logic.js');
  const parts = [
    { id: 'e', name: '二胡', section: '拉弦', sort: 1 }, { id: 'e1', name: 'I', section: '拉弦', parent_id: 'e', sort: 2 },
    { id: 'p', name: '擊樂2', section: '打擊', sort: 3 }, { id: 'p1', name: '雨柱', section: '打擊', parent_id: 'p', sort: 4 },
    { id: 'y', name: '揚琴', section: '彈撥', sort: 5 },
  ];
  const asg = [{ part_id: 'e1', user_id: 'a' }, { part_id: 'e1', user_id: 'b' }, { part_id: 'p1', user_id: 'c' }, { part_id: 'y', user_id: 'd' }];
  const s = autoSeat(parts, asg, { w: 12, d: 8 });
  const at = (u) => s.find((x) => x.k === 'u:' + u);
  assert.ok(at('a').x < 0 && at('b').x < 0);            // 拉弦在左
  assert.ok(at('c').y > Math.max(at('a').y, at('d').y)); // 打擊在最後
  assert.equal(at('a').part, 'e1');
});

test('需要人數自動換算至少幾人；檔名對到聲部', async () => {
  const { parseNeeded, matchPart, partNameFromFile } = await import('../js/logic.js');
  assert.equal(parseNeeded('2'), 2); assert.equal(parseNeeded('2-3'), 2); assert.equal(parseNeeded('1↑'), 1); assert.equal(parseNeeded(''), 1);
  const parts = [{ id: 'e1', name: '二胡I' }, { id: 'e2', name: '二胡II' }, { id: 'e0', name: '二胡' }, { id: 'd1', name: '笛一' }, { id: 'd2', name: '笛二' }, { id: 'b', name: '梆笛' }, { id: 'q', name: '曲笛' }];
  assert.equal(matchPart('春天組曲_笛一.pdf', parts, '春天組曲'), 'd1');
  assert.equal(matchPart('春天組曲_笛2.pdf', parts, '春天組曲'), 'd2');
  assert.equal(matchPart('春天組曲-梆笛.pdf', parts, '春天組曲'), 'b');
  assert.equal(matchPart('二胡 I.pdf', parts), 'e1');
  assert.equal(matchPart('二胡Ⅱ.pdf', parts), 'e2');
  assert.equal(matchPart('二胡.pdf', parts), 'e0');
  assert.equal(matchPart('春天組曲_總譜.pdf', parts, '春天組曲'), '總譜');
  assert.equal(matchPart('新笛.pdf', parts), null);
  assert.equal(partNameFromFile('春天組曲_新笛.pdf', '春天組曲'), '新笛');
});

test('連結 Discord 回來時讀出「已經綁在另一個帳號」', async () => {
  const { linkErrorFromUrl, LINK_DISCORD_TAKEN } = await import('../js/logic.js');
  const q = 'error=server_error&error_code=identity_already_exists&error_description=Identity+is+already+linked+to+another+user';
  assert.equal(linkErrorFromUrl('?' + q, '#' + q), LINK_DISCORD_TAKEN);
  assert.equal(linkErrorFromUrl('', '#' + q), LINK_DISCORD_TAKEN);
  assert.equal(linkErrorFromUrl('', '#/me'), null);
  assert.equal(linkErrorFromUrl('?error_code=otp_expired', ''), null);
});

test('leaveText／replyTag：晚到早退時間不露出【】', async () => {
  const { leaveText, replyTag } = await import('../js/logic.js');
  assert.equal(leaveText('late', '【17:06 到】家教'), '晚到 17:06・家教');
  assert.equal(leaveText('early', '【21:00 走】'), '早退 21:00');
  assert.equal(leaveText('leave', '期中考'), '事假・期中考');
  assert.equal(leaveText('sick', ''), '病假');
  assert.equal(replyTag('late'), '已晚到');
  assert.equal(replyTag('sick'), '已請病假');
  assert.equal(replyTag('attend'), '會出席');
});

test('匯入 Excel 編制表：讀出樂器和人名，略過人數、標題、沒譜；名字對到社員、槍手，對不到的當作還沒加入；工作表名稱猜曲目', async () => {
  const { parseLineupRows, matchPerson, guessPieces, findPartByName } = await import('../js/logic.js');
  const rows = [['神遊涪洲醉金城'], ['', '數量', '備註', '人類'], ['高笛', 2, '', '王晨軒', '周渝庭'], ['二胡I', '蔡承宏(1)、何柏萱(2)'],
    ['中嗩', 1, '', '林敬樺的學弟(cy000436)'], ['三弦', '沒譜'], ['低笙'], ['bass', '# 王沛宣*']];
  const r = parseLineupRows(rows);
  assert.deepEqual(r.map((x) => x.inst), ['高笛', '二胡I', '中嗩', 'bass']);
  assert.deepEqual(r[1].names.map((n) => n.name), ['蔡承宏', '何柏萱']);
  assert.deepEqual(r[2].names[0], { name: '林敬樺的學弟', alt: 'cy000436' });
  assert.equal(r[3].names[0].name, '王沛宣');
  const people = [{ id: 'u1', real_name: '王晨軒', display_name: '竹筍' }, { id: 'u2', real_name: '', display_name: 'cy000436' }];
  assert.deepEqual(matchPerson({ name: '王晨軒' }, people), { user_id: 'u1' });
  assert.deepEqual(matchPerson({ name: '林敬樺的學弟', alt: 'cy000436' }, people), { user_id: 'u2' });
  assert.deepEqual(matchPerson({ name: '小李' }, people, [{ id: 'r1', name: '小李' }]), { ringer_id: 'r1' });
  assert.deepEqual(matchPerson({ name: '路人' }, people), { guest_name: '路人' });
  const pcs = [{ id: 'a', title: '春天組曲 第一樂章' }, { id: 'b', title: '春天組曲第三樂章' }, { id: 'c', title: '334引' }];
  assert.deepEqual(guessPieces('5.春天組曲', pcs), ['a', 'b']);
  assert.deepEqual(guessPieces('3.334引', pcs), ['c']);
  assert.deepEqual(guessPieces('所有演出人員', pcs), []);
  const parts = [{ id: 'p1', name: '二胡' }, { id: 'p2', name: 'I', parent_id: 'p1' }, { id: 'p3', name: '高笛' }, { id: 'p4', name: '梆笛' }];
  assert.equal(findPartByName('二胡I', parts)?.id, 'p2');   // 有分部的聲部對到分部
  assert.equal(findPartByName('高笛', parts)?.id, 'p3');
  assert.equal(findPartByName('二胡', parts), null);         // 二胡有分部，不能直接排人
  assert.equal(findPartByName('揚琴', parts), null);
  assert.equal(findPartByName('大提琴', [{ id: 'b', name: '低音大提琴' }]), null);  // 不同樂器，不能用包含來對
  const many = [{ id: 'c', name: '革胡' }, { id: 'b', name: '倍革胡' }, { id: 's', name: '高音笙' }, { id: 'm', name: '中音笙' }, { id: 'l', name: '低音笙' }, { id: 'h', name: '高音嗩吶' }, { id: 'd', name: '梆笛I' }, { id: 'z', name: '中胡I' }, { id: 'q', name: '曲笛' }, { id: 'x', name: '新笛II' }];
  for (const [n, id] of [['大提琴', 'c'], ['Cello', 'c'], ['低音大提琴', 'b'], ['bass', 'b'], ['高笙', 's'], ['中笙', 'm'], ['低笙', 'l'], ['高嗩', 'h'], ['梆笛I(第三樂章口笛,第四樂章梆笛)', 'd'], ['中胡一', 'z'], ['中胡1', 'z'], ['高笛I', 'd'], ['高音笛1', 'd'], ['中笛', 'q'], ['低笛二', 'x']])
    assert.equal(findPartByName(n, many)?.id, id, n);
  assert.equal(findPartByName('梆笛II(第三樂章小笛)', many), null);
});

test('藝文中心視聽館的舞台是弧形前緣＋梯形：角落不在台上，自動排位不會排出去', async () => {
  const { onStage, autoSeat, STAGES } = await import('../js/logic.js');
  const st = { preset: 'avhall', ...STAGES.avhall, style: 'arc' };
  assert.ok(onStage(st, 0, 0.1));        // 弧形最前端
  assert.ok(!onStage(st, 6, 0.3));       // 前排靠邊：弧形外
  assert.ok(onStage(st, 6.4, 1.8));      // 台口線兩端
  assert.ok(!onStage(st, 6.2, 7));       // 後幕兩邊比台口窄
  assert.ok(onStage(st, 5.5, 7));
  assert.ok(onStage({ preset: 'hall', ...STAGES.hall }, 5.9, 0.1));  // 長方形舞台照舊
  const parts = ['二胡', '中胡', '大提琴', '柳琴', '琵琶', '中阮', '揚琴', '梆笛', '笙', '嗩吶', '打擊'].map((n, i) => ({ id: 'p' + i, name: n, sort: i }));
  const asg = parts.flatMap((p) => Array.from({ length: 5 }, (_, j) => ({ part_id: p.id, user_id: p.id + 'u' + j })));
  const seats = autoSeat(parts, asg, st);
  assert.equal(seats.length, 55);
  assert.deepEqual(seats.filter((s) => !onStage(st, s.x, s.y)), []);
});

test('古箏、揚琴、打擊樂器佔比較大的位置，自動排位會把旁邊的人隔開', async () => {
  const { instFootprint, autoSeat } = await import('../js/logic.js');
  assert.equal(instFootprint('古箏').kind, 'zheng');
  assert.equal(instFootprint('揚琴I').kind, 'yangqin');
  assert.equal(instFootprint('定音鼓').kind, 'timpani');
  assert.equal(instFootprint('吊拔').kind, 'cymbal');
  assert.equal(instFootprint('二胡'), null);
  const parts = [{ id: 'a', name: '柳琴', sort: 0 }, { id: 'b', name: '古箏', sort: 1 }, { id: 'c', name: '琵琶', sort: 2 }];
  const asg = parts.map((p) => ({ part_id: p.id, user_id: p.id }));
  const s = autoSeat(parts, asg, { w: 16, d: 10, style: 'rows' });
  const [x1, x2, x3] = s.map((q) => q.x);
  assert.ok(Math.abs(x1 - x2) > 1.3 && Math.abs(x2 - x3) > 1.3);  // 古箏兩邊各多留空間
});

test('打擊：同一個人負責好幾樣樂器時，每樣樂器各有位置，人只畫在第一樣', async () => {
  const { autoSeat, percLead } = await import('../js/logic.js');
  const parts = [{ id: 'a', name: '排鼓', sort: 0 }, { id: 'b', name: '西洋拔', sort: 1 }, { id: 'c', name: '吊拔', sort: 2 }, { id: 'd', name: '小拔', sort: 3 }];
  const asg = [{ part_id: 'a', guest_name: '閎庥' }, { part_id: 'b', guest_name: '閎庥' }, { part_id: 'c', guest_name: '閎庥' }, { part_id: 'd', guest_name: '喆裕' }];
  const s = autoSeat(parts, asg, { w: 12, d: 8 });
  assert.equal(s.length, 4);
  assert.equal(new Set(s.map((x) => x.x + ',' + x.y)).size, 4);       // 各自的位置
  const lead = percLead(s, parts), first = s.findIndex((x) => x.k === 'g:閎庥');
  assert.equal(lead[first], -1);
  assert.deepEqual(lead.filter((x) => x >= 0), [first, first]);       // 另外兩樣只畫樂器
});

test('座位表複製到其他首：同一個人坐同一個位置，聲部名稱一樣的優先，對不到的人不放', async () => {
  const { copySeats } = await import('../js/logic.js');
  const src = [{ k: 'u:a', part: 's1', x: 1, y: 2, rot: 30 }, { k: 'g:路人', part: 's2', x: 3, y: 4 }, { k: 'u:c', part: 's1', x: 5, y: 1 }, { k: 'x:1', part: null, inst: '鍵盤', x: 0, y: 5 }];
  const sp = [{ id: 's1', name: '二胡I' }, { id: 's2', name: '中阮' }];
  const dp = [{ id: 'd1', name: '二胡1' }, { id: 'd2', name: '中阮' }];
  const da = [{ part_id: 'd1', user_id: 'a' }, { part_id: 'd2', guest_name: '路人' }, { part_id: 'd1', user_id: 'z' }, { part_id: 'x', user_id: 'c' }];
  const r = copySeats(src, sp, dp, da);
  assert.deepEqual(r.seats.find((s) => s.k === 'u:a'), { k: 'u:a', part: 'd1', x: 1, y: 2, rot: 30 });
  assert.deepEqual(r.seats.find((s) => s.k === 'g:路人'), { k: 'g:路人', part: 'd2', x: 3, y: 4 });
  assert.equal(r.seats.some((s) => s.k === 'u:z' || s.k === 'u:c'), false);   // 新的人、別首的人都不放
  assert.equal(r.seats.filter((s) => String(s.k).startsWith('x:')).length, 1);
  assert.deepEqual([r.placed, r.total], [2, 3]);
});

test('大團打擊樂器整場位置固定：跟著樂器（聲部名稱），不跟著人；新儲存的那首優先', async () => {
  const { percLayout, applyPercLayout } = await import('../js/logic.js');
  const parts = [{ id: 'a1', name: '定音鼓' }, { id: 'a2', name: '小拔' }, { id: 'b1', name: '定音鼓' }, { id: 'b2', name: '二胡' }, { id: 'c1', name: '小拔' }];
  const charts = [
    { piece_id: 'A', updated_at: '2026-11-30T01', seats: [{ k: 'g:甲', part: 'a1', x: -4, y: 6, rot: 10 }, { k: 'g:乙', part: 'a2', x: 3, y: 6 }] },
    { piece_id: 'C', updated_at: '2026-11-30T05', seats: [{ k: 'g:丙', part: 'c1', x: 1, y: 7 }] },
  ];
  const lay = percLayout(charts, parts);
  assert.deepEqual(lay.get('定音鼓'), [{ x: -4, y: 6, rot: 10, name: '定音鼓' }]);
  assert.deepEqual(lay.get('小拔'), [{ x: 1, y: 7, name: '小拔' }]);   // C 比較新
  const r = applyPercLayout([{ k: 'g:丁', part: 'b1', x: 0, y: 3 }, { k: 'u:x', part: 'b2', x: 2, y: 2 }], parts, lay);
  assert.ok(r.changed);
  assert.deepEqual(r.seats[0], { k: 'g:丁', part: 'b1', x: -4, y: 6, rot: 10, px: 0, py: 3 });   // 換人打，定音鼓還在原位；人留在自己的位置
  assert.deepEqual(r.seats[1], { k: 'u:x', part: 'b2', x: 2, y: 2 });               // 不是打擊的不動
  assert.equal(applyPercLayout(r.seats, parts, lay).changed, false);
  const { percGhosts } = await import('../js/logic.js');
  assert.deepEqual(percGhosts(lay, [{ id: 'b1', name: '定音鼓' }]).map((g) => g.name), ['小拔']);   // 這首沒有小拔，但台上還有
});

test('打擊同一樣樂器的不同寫法：吊鈸＝吊拔、云鑼（鋼片琴）＝鋼片琴', async () => {
  const { percKey } = await import('../js/logic.js');
  assert.equal(percKey('吊鈸'), percKey('吊拔'));
  assert.equal(percKey('西洋鈸'), percKey('西洋拔'));
  assert.equal(percKey('云鑼（鋼片琴'), percKey('鋼片琴'));
  assert.equal(percKey('云鑼（鋼片琴）'), percKey('鋼片琴'));
  assert.equal(percKey('雲鑼'), percKey('云鑼'));
  assert.notEqual(percKey('小拔'), percKey('吊拔'));
  assert.notEqual(percKey('大軍鼓'), percKey('小軍鼓'));
});

test('英文縮寫的打擊樂器：Timp.＝定音鼓、B.D.＝大鼓（不是低音）、Cym.＝鈸', async () => {
  const { zhInst, guessSection, instFootprint, percKey } = await import('../js/logic.js');
  assert.equal(zhInst('Timp.'), '定音鼓');
  assert.equal(guessSection('Timp.'), '打擊');
  assert.equal(guessSection('Bass Drum'), '打擊');
  assert.equal(guessSection('Bass'), '低音');
  assert.equal(guessSection('二胡1.pdf'), '拉弦');
  assert.equal(instFootprint('Timp.').kind, 'timpani');
  assert.equal(percKey('Timp.'), percKey('定音鼓'));
  assert.equal(percKey('Sus. Cym.'), percKey('吊鈸'));
  assert.equal(percKey('Glock.'), percKey('鋼片琴'));
});

test('打擊聲部寫了好幾樣（定音鼓、三角鐵）：第一樣當這個位置的樂器，其他樣還擺在台上（淡淡顯示）', async () => {
  const { percKeys, percLayout, applyPercLayout, percGhosts } = await import('../js/logic.js');
  assert.deepEqual(percKeys('定音鼓、三角鐵'), ['定音鼓', '三角鐵']);
  const parts = [{ id: 's1', name: '定音鼓' }, { id: 's2', name: '三角鐵' }, { id: 's3', name: '大軍鼓' }, { id: 't1', name: '定音鼓、三角' }];
  const lay = percLayout([{ seats: [{ k: 'a', part: 's1', x: -4, y: 6 }, { k: 'b', part: 's2', x: -3, y: 5 }, { k: 'c', part: 's3', x: 0, y: 7 }] }], parts);
  const r = applyPercLayout([{ k: 'd', part: 't1', x: 1, y: 1 }], parts, lay);
  assert.deepEqual([r.seats[0].x, r.seats[0].y], [-4, 6]);
  assert.deepEqual(percGhosts(lay, [parts[3]]).map((g) => g.name).sort(), ['三角鐵', '大軍鼓']);
});

test('匯入時略過「(未填)」「待定」這類不是人名的格子', async () => {
  const { splitNames } = await import('../js/logic.js');
  assert.deepEqual(splitNames('(未填)、王小明、待定、（缺）、?').map((x) => x.name), ['王小明']);
});

test('大鑼、小鑼是手拿的小樂器，低鑼才是大樂器', async () => {
  const { instFootprint } = await import('../js/logic.js');
  assert.equal(instFootprint('大鑼').kind, 'smallgong');
  assert.equal(instFootprint('小鑼').kind, 'smallgong');
  assert.equal(instFootprint('低鑼').kind, 'gong');
  assert.equal(instFootprint('Tam-tam').kind, 'gong');
  assert.equal(instFootprint('云鑼（鋼片琴）').kind, 'glock');
});

test('打擊位置一樣：打擊桌、不坐人的樂器整個照搬；放在桌上的樂器在別首也放同一張桌', async () => {
  const { syncStageExtras, percLayout, applyPercLayout, percGhosts } = await import('../js/logic.js');
  const src = [{ k: 'x:T', part: null, inst: '打擊桌', shape: 'table', noPerson: true, x: 1, y: 6 }, { k: 'x:W', part: null, inst: '風鈴', x: 2, y: 6 }, { k: 'x:K', part: null, inst: '鍵盤', name: '外聘', x: 0, y: 2 },
    { k: 'g:甲', part: 's1', x: 3, y: 5, onTable: 'x:T|null' }];
  const r = syncStageExtras([{ k: 'x:OLD', part: null, inst: '大鼓', noPerson: true, x: 0, y: 0 }, { k: 'u:b', part: 'd2', x: 1, y: 1 }], src);
  assert.deepEqual(r.seats.map((q) => q.k), ['u:b', 'x:T', 'x:W', 'x:K']);   // 舊的台上東西換成新的；手動加的鍵盤也搬（這首沒人打）
  assert.equal(r.seats.find((q) => q.k === 'x:K').noPerson, true);
  assert.equal(r.seats.find((q) => q.k === 'x:W').noPerson, true);   // 這首原本沒有的：先當成沒人打
  const r2 = syncStageExtras([{ k: 'x:W', part: null, inst: '風鈴', name: '小明', x: 9, y: 9 }], [{ k: 'x:W', part: null, inst: '風鈴', name: '別人', x: 2, y: 6 }]);
  assert.deepEqual([r2.seats[0].name, r2.seats[0].x], ['小明', 2]);   // 誰打留這首的、位置照來源
  assert.ok(r.changed);
  const parts = [{ id: 's1', name: '三角鐵' }, { id: 'd1', name: '三角鐵' }];
  const lay = percLayout([{ seats: src }], parts);
  const a = applyPercLayout([{ k: 'g:乙', part: 'd1', x: 0, y: 0 }], parts, lay);
  assert.equal(a.seats[0].onTable, 'x:T|null');
  assert.deepEqual(percGhosts(lay, []), []);   // 桌上的不畫淡色
});

test('三角鐵、木魚這些是手拿的小樂器', async () => {
  const { instFootprint } = await import('../js/logic.js');
  assert.equal(instFootprint('三角鐵').kind, 'triangle');
  assert.equal(instFootprint('Tri.').kind, 'triangle');
  assert.equal(instFootprint('木魚').kind, 'small');
  assert.equal(instFootprint('風鈴').kind, 'small');
  assert.equal(instFootprint('鈴鼓').kind, 'drum');
});

test('英文的 bongo、conga 也算打擊', async () => {
  const { guessSection, isStageExtra } = await import('../js/logic.js');
  assert.equal(guessSection('bongo'), '打擊');
  assert.ok(isStageExtra({ k: 'x:1', inst: 'bongo', name: '品臻' }));
});

test('「空位」只是這首的標記，打擊位置一樣時不搬；之前搬過去的也拿掉', async () => {
  const { syncStageExtras } = await import('../js/logic.js');
  const src = [{ k: 'x:S', part: null, inst: '空位', noPerson: true, x: 1, y: 1 }, { k: 'x:B', part: null, inst: 'bongo', x: 2, y: 2 }];
  const r = syncStageExtras([{ k: 'x:S', part: null, inst: '空位', x: 1, y: 1 }, { k: 'x:MINE', part: null, inst: '空位', noPerson: true, x: 5, y: 5 }], src);
  assert.deepEqual(r.seats.map((q) => q.k).sort(), ['x:B', 'x:MINE']);
  assert.ok(r.changed);
});

test('還沒加入網站的人加入後：座位表接到帳號，位置不變', async () => {
  const { carryGuestSeats } = await import('../js/logic.js');
  const saved = [{ k: 'g:王小明', part: 'p1', x: 3, y: 4, rot: 20 }, { k: 'g:李大華', part: 'p1', x: 1, y: 1, pair: 'g:王小明|p1' }];
  const asg = [{ part_id: 'p1', user_id: 'u9' }, { part_id: 'p1', guest_name: '李大華' }];
  const people = new Map([['u9', { real_name: '王 小明', display_name: '小明' }]]);
  const r = carryGuestSeats(saved, asg, people);
  assert.deepEqual(r[0], { k: 'u:u9', part: 'p1', x: 3, y: 4, rot: 20 });
  assert.equal(r[1].pair, 'u:u9|p1');
  assert.deepEqual(carryGuestSeats(saved, [{ part_id: 'p1', user_id: 'u8' }], people), saved);   // 名字對不上就不動
});

// ---------- 封存資料夾與行程曲目 ----------
const P = (id, title, archived = false, ensemble = 'tutti') => ({ id, title, archived, ensemble });
const inFolder = (folder_id, ...ids) => ids.map((piece_id) => ({ folder_id, piece_id }));
const NOW = { id: 'f1', name: '1151公演', archived: false };
const NEXT = { id: 'f2', name: '絲竹比賽', archived: false };
const OLD = { id: 'f3', name: '1142公演', archived: true };

test('封存資料夾：只列出裡面還沒封存的曲目，照曲名排，預設全勾', () => {
  const pieces = [P('b', '2. 草蜢'), P('a', '1. 春節序曲'), P('c', '3. 早就封存', true), P('d', '不在這個資料夾')];
  const plan = folderArchivePlan(NOW, true, pieces, [NOW], inFolder('f1', 'a', 'b', 'c'));
  assert.deepEqual(plan, [
    { id: 'a', title: '1. 春節序曲', others: [], checked: true },
    { id: 'b', title: '2. 草蜢', others: [], checked: true },
  ]);
});

test('封存資料夾：還在其他沒封存的資料夾裡的預設不勾，並帶出資料夾名稱；只在已封存的資料夾裡的照勾', () => {
  const items = [...inFolder('f1', 'a', 'b'), ...inFolder('f2', 'a'), ...inFolder('f3', 'a', 'b')];
  const plan = folderArchivePlan(NOW, true, [P('a', '甲'), P('b', '乙')], [NOW, NEXT, OLD], items);
  assert.deepEqual(plan.find((x) => x.id === 'a'), { id: 'a', title: '甲', others: ['絲竹比賽'], checked: false });
  assert.deepEqual(plan.find((x) => x.id === 'b'), { id: 'b', title: '乙', others: [], checked: true });
});

test('封存資料夾：裡面沒有曲目、或都已經封存時，沒有要列的', () => {
  assert.deepEqual(folderArchivePlan(NOW, true, [P('a', '甲')], [NOW], []), []);
  assert.deepEqual(folderArchivePlan(NOW, true, [P('a', '甲', true)], [NOW], inFolder('f1', 'a')), []);
});

test('取消封存資料夾：列出裡面已封存的曲目，預設全勾，也在別的資料夾裡的一樣勾', () => {
  const items = [...inFolder('f3', 'a', 'b', 'c'), ...inFolder('f2', 'a')];
  const plan = folderArchivePlan(OLD, false, [P('a', '1', true), P('b', '2', true), P('c', '3')], [NEXT, OLD], items);
  assert.deepEqual(plan.map((x) => [x.id, x.checked, x.others]), [['a', true, []], ['b', true, []]]);
});

test('資料夾的座位表：沒封存的資料夾只算沒封存的曲目，已封存的資料夾連已封存的曲目一起算', () => {
  const pieces = [P('b', '10. 乙', true), P('a', '2. 甲'), P('d', '別的資料夾')];
  assert.deepEqual(folderPieces(NOW, pieces, inFolder('f1', 'a', 'b')).map((x) => x.id), ['a']);
  assert.deepEqual(folderPieces(OLD, pieces, [...inFolder('f3', 'a', 'b'), ...inFolder('f2', 'd')]).map((x) => x.id), ['a', 'b']);
});

test('資料夾裡的順序：排過的照排的順序，沒排過的接在後面照曲名', () => {
  const pieces = [P('a', '1. 甲'), P('b', '2. 乙'), P('c', '3. 丙'), P('d', '4. 丁')];
  const items = [{ folder_id: 'f1', piece_id: 'c', sort: 1 }, { folder_id: 'f1', piece_id: 'a', sort: 2 }, { folder_id: 'f1', piece_id: 'd', sort: 0 }, { folder_id: 'f1', piece_id: 'b', sort: 0 },
    { folder_id: 'f2', piece_id: 'b', sort: 1 }];
  assert.deepEqual([...pieces].sort(folderOrder('f1', items)).map((x) => x.id), ['c', 'a', 'b', 'd']);
  assert.deepEqual(folderPieces(NOW, pieces, items).map((x) => x.id), ['c', 'a', 'b', 'd']);   // 座位表的上一首、下一首也照這個順序
});

test('同名的曲目：寫上所在的資料夾才分得出是哪一場；沒有同名的照原本的曲名', () => {
  const pieces = [P('a', '望春風'), P('b', '望春風'), P('c', '泰芙努特'), P('d', '望春風')];
  const folders = [{ id: 'f1', name: '夏季公演 臺北場' }, { id: 'f2', name: '夏季公演 高雄場' }];
  const names = pieceTitles(pieces, folders, [...inFolder('f1', 'a', 'c'), ...inFolder('f2', 'b')]);
  assert.deepEqual([...names.values()], ['望春風（夏季公演 臺北場）', '望春風（夏季公演 高雄場）', '泰芙努特', '望春風']);
  assert.deepEqual(pieceChoices(pieces.slice(0, 2), [], names), [['a', '望春風（夏季公演 臺北場）'], ['b', '望春風（夏季公演 高雄場）']]);
});

test('下載的樂譜檔名：曲名-聲部，副檔名照原檔；名稱裡已經有曲名就不重複；不能當檔名的字換掉', () => {
  assert.equal(scoreFileName('春天 Ⅳ 水鄉綠野', { title: '梆笛', file_path: 'lingling/x/abc-1.pdf' }), '春天 Ⅳ 水鄉綠野-梆笛.pdf');
  assert.equal(scoreFileName('望春風', { title: '01-望春風-梆笛', file_path: 'x/full/1_a.PDF' }), '01-望春風-梆笛.pdf');
  assert.equal(scoreFileName('望春風', { title: '定音鼓/吊鈸', file_path: 'x/y/1_a.jpg' }), '望春風-定音鼓_吊鈸.jpg');
  assert.equal(scoreFileName('望春風', { title: '', file_path: 'x/y' }), '望春風-樂譜.pdf');
});

test('行程的曲目選項：沒封存的，加上這場已經掛著的已封存曲目；新增行程只有沒封存的', () => {
  const pieces = [P('c', '丙', true), P('b', '2. 乙', true), P('a', '1. 甲')];
  assert.deepEqual(pieceChoices(pieces, ['b']), [['a', '1. 甲'], ['b', '2. 乙（已封存）']]);
  assert.deepEqual(pieceChoices(pieces), [['a', '1. 甲']]);
});

test('儲存行程的曲目：只改備註時沒有增減（含已封存的）；取消勾選的才移除', () => {
  const cur = ['a', 'b'], pieces = [P('a', '甲', true), P('b', '乙', true), P('c', '丙')];
  const ticked = pieceChoices(pieces, cur).map(([id]) => id).filter((id) => cur.includes(id));  // 表單沒動過時送出的勾選
  assert.deepEqual(pieceDiff(cur, ticked), { add: [], del: [] });
  assert.deepEqual(pieceDiff(cur, ['b', 'c']), { add: ['c'], del: ['a'] });
});
