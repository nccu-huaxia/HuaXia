// 每日提醒裡不連網的部分：公演結束後提醒收回泠靈發的譜
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allRows, officerMessages, recallGroups } from '../supabase/functions/_shared/reminder.js';

const SPRING = { id: 'p1', title: '春節序曲' };
const CAO = { id: 'p2', title: '草蜢' };
const concert = (id, title, starts_at, ends_at, pieces, kinds = ['concert']) =>
  ({ id, title, starts_at, ends_at, kinds, event_pieces: pieces.map((p) => ({ pieces: p })) });
const CONCERT = concert('e1', '115-1 華夏公演', '2026-12-11T19:30:00+08:00', '2026-12-11T21:30:00+08:00', [SPRING]);
const lingling = (piece_id, n = 1) => Array.from({ length: n }, (_, i) => ({ piece_id, file_path: `lingling/${piece_id}/${i}-score.pdf` }));
const web = (piece_id) => ({ piece_id, file_path: `${piece_id}/full/1700000000_總譜.pdf` });
const at20 = (date) => new Date(`${date}T20:00:00+08:00`);
// 列出的曲名與份數，例如 ['春節序曲 18']
const listed = (concerts, scores, now) => recallGroups(concerts, scores, now).flatMap((g) => g.pieces.map((p) => `${p.title} ${p.files}`));

test('收回提醒：最後一場公演結束後第 7、14、21 天才列出', () => {
  for (const d of ['2026-12-18', '2026-12-25', '2027-01-01']) assert.deepEqual(listed([CONCERT], lingling('p1', 18), at20(d)), ['春節序曲 18'], d);
  for (const d of ['2026-12-11', '2026-12-17', '2026-12-19', '2026-12-31', '2027-01-02', '2027-01-08']) assert.deepEqual(listed([CONCERT], lingling('p1', 18), at20(d)), [], d);
});

test('收回提醒：天數以台北日期計算，公演在台北凌晨結束、UTC 還是前一天時也一樣', () => {
  // 台北 12/12 00:30 結束，UTC 是 12/11 16:30
  const late = concert('e1', '跨夜公演', '2026-12-11T14:00:00Z', '2026-12-11T16:30:00Z', [SPRING]);
  assert.deepEqual(listed([late], lingling('p1'), at20('2026-12-18')), []);
  assert.deepEqual(listed([late], lingling('p1'), at20('2026-12-19')), ['春節序曲 1']);
  // 執行時間落在台北凌晨、UTC 還是前一天
  assert.deepEqual(listed([late], lingling('p1'), new Date('2026-12-18T17:00:00Z')), ['春節序曲 1']);
});

test('收回提醒：掛兩場公演時以較晚的那場計算，還有未結束的公演就不列', () => {
  const next = concert('e2', '巡演', '2026-12-14T19:30:00+08:00', '2026-12-14T21:30:00+08:00', [SPRING]);
  for (const list of [[CONCERT, next], [next, CONCERT]]) {
    assert.deepEqual(listed(list, lingling('p1'), at20('2026-12-18')), []);
    assert.deepEqual(recallGroups(list, lingling('p1'), at20('2026-12-21')).map((g) => g.title), ['巡演']);
  }
  const future = concert('e3', '期末公演', '2027-01-20T19:30:00+08:00', '2027-01-20T21:30:00+08:00', [SPRING]);
  assert.deepEqual(listed([CONCERT, future], lingling('p1'), at20('2026-12-18')), []);
});

test('收回提醒：只看公演；只掛練習的不列，公演後還掛著練習、總彩也照列', () => {
  const practice = concert('e4', '大團', '2026-12-11T19:30:00+08:00', '2026-12-11T21:30:00+08:00', [SPRING], ['tutti']);
  assert.deepEqual(listed([practice], lingling('p1'), at20('2026-12-18')), []);
  const later = concert('e5', '總彩', '2026-12-30T19:30:00+08:00', '2026-12-30T21:30:00+08:00', [SPRING], ['tutti', 'dress']);
  assert.deepEqual(listed([CONCERT, later], lingling('p1'), at20('2026-12-18')), ['春節序曲 1']);
  const both = concert('e6', '總彩＋公演', '2026-12-11T19:30:00+08:00', '2026-12-11T21:30:00+08:00', [SPRING], ['dress', 'concert']);
  assert.deepEqual(listed([both], lingling('p1'), at20('2026-12-18')), ['春節序曲 1']);
});

test('收回提醒：有泠靈發的譜才列；份數連網頁上傳的一起算，只有示範錄音的不算', () => {
  const e = concert('e1', '115-1 華夏公演', CONCERT.starts_at, CONCERT.ends_at, [SPRING, CAO]);
  const audio = { piece_id: 'p1', file_path: null };
  assert.deepEqual(listed([e], [web('p1'), audio], at20('2026-12-18')), []);
  assert.deepEqual(listed([e], [audio], at20('2026-12-18')), []);
  assert.deepEqual(listed([e], [], at20('2026-12-18')), []);
  assert.deepEqual(listed([e], [...lingling('p1', 2), web('p1'), audio, web('p2')], at20('2026-12-18')), ['春節序曲 3']);
});

test('收回提醒：封存的曲目照樣列出', () => {
  const e = concert('e1', '115-1 華夏公演', CONCERT.starts_at, CONCERT.ends_at, [{ ...SPRING, archived: true }]);
  assert.deepEqual(listed([e], lingling('p1'), at20('2026-12-18')), ['春節序曲 1']);
});

const GROUP = { title: '115-1 華夏公演', starts_at: '2026-12-11T11:30:00+00:00', pieces: [{ title: '春節序曲', files: 18 }, { title: '草蜢', files: 15 }] };
const RECALL_TEXT = `**公演結束後還沒收回的譜**
12/11（五）115-1 華夏公演
• 春節序曲：18 份
• 草蜢：15 份
請譜務在泠靈收回；收回會刪掉這幾首在 HuaXia 上的所有樂譜，包括別人放的。決定不收回的可以忽略。`;
const TASKS = '**明天到期的任務**\n• 印節目單';

test('幹部訊息：沒有要收回的曲目時跟原本一樣，什麼都沒有就不發', () => {
  assert.deepEqual(officerMessages(TASKS, []), [{ text: TASKS, officers: true, recall: 0 }]);
  assert.deepEqual(officerMessages('', []), []);
});

test('幹部訊息：有要收回的曲目時接在行程與任務後面；沒有行程與任務也照發', () => {
  assert.deepEqual(officerMessages(TASKS, [GROUP]), [{ text: `${TASKS}\n\n${RECALL_TEXT}`, officers: true, recall: 2 }]);
  assert.deepEqual(officerMessages('', [GROUP]), [{ text: RECALL_TEXT, officers: false, recall: 2 }]);
});

test('幹部訊息：太長時收回另外發，行程與任務原封不動，每一首都列得到', () => {
  const long = `**明天的幹部行程**\n${'備'.repeat(1900)}`;
  assert.deepEqual(officerMessages(long, [GROUP]).map((m) => m.text), [long, RECALL_TEXT]);

  const many = (title, n) => ({ ...GROUP, title, pieces: Array.from({ length: n }, (_, i) => ({ title: `${title}第${i}首`, files: 20 })) });
  const [first, ...rest] = officerMessages(TASKS, [many('甲', 150), many('乙', 150)]);
  assert.equal(first.text, TASKS);
  assert.equal(rest.reduce((n, m) => n + m.recall, 0), 300);
  for (const m of rest) {
    assert.ok(m.text.length <= 1990, `${m.text.length} 字`);
    assert.match(m.text, /^\*\*公演結束後還沒收回的譜\*\*\n12\/11（五）[甲乙]\n• /); // 每一則都看得出是哪場公演
    assert.match(m.text, /請譜務在泠靈收回/);
  }
  const all = rest.map((m) => m.text).join('\n');
  for (const t of ['甲', '乙']) for (let i = 0; i < 150; i++) assert.ok(all.includes(`• ${t}第${i}首：20 份`), `${t}${i}`);
});

test('幹部訊息：曲名或公演名稱特別長時縮短，份數與說明不會被截掉', () => {
  const [m] = officerMessages('', [{ ...GROUP, title: '演'.repeat(3000), pieces: [{ title: '曲'.repeat(3000), files: 7 }] }]);
  assert.ok(m.text.length <= 1990);
  assert.match(m.text, /曲…：7 份\n請譜務在泠靈收回/);
});

test('分頁讀取：一次最多回傳 1000 列時也讀得完，出錯時丟出來', async () => {
  const table = Array.from({ length: 2500 }, (_, i) => i);
  for (const cap of [1000, 300]) assert.deepEqual(await allRows(async (from, to) => ({ data: table.slice(from, Math.min(to + 1, from + cap)), error: null })), table);
  await assert.rejects(allRows(async () => ({ data: null, error: { message: '連不上' } })), /連不上/);
});
