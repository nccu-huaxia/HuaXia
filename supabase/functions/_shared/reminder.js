// 每日提醒裡不連網的部分（tests/reminder.test.mjs 直接測，所以寫成 .js、不 import 別的檔）

// 公演結束後第幾天提醒收回：一週一次共三次，某一晚沒發成功還有下一次，決定不收回的也不會一直被提醒
const RECALL_DAYS = [7, 14, 21];
// 台北時間的第幾天，兩個相減就是隔了幾天
const twDayNo = (t) => Math.floor((new Date(t).getTime() + 8 * 3600e3) / 864e5);

// 今天要提醒收回的曲目，依最後一場公演分組：[{ title, starts_at, pieces: [{ title, files }] }]
// events 帶 event_pieces(pieces(id, title))；scores 帶 piece_id、file_path
export function recallGroups(events, scores, now) {
  const last = new Map(); // 曲目編號 → 最後一場公演（還沒結束的公演會是最後一場，天數就不會符合）
  for (const concert of events.filter((e) => e.kinds.includes("concert"))) {
    for (const { pieces: piece } of concert.event_pieces) {
      const cur = last.get(piece.id);
      if (!cur || new Date(concert.ends_at) > new Date(cur.concert.ends_at)) last.set(piece.id, { piece, concert });
    }
  }
  const files = new Map(); // 曲目編號 → 樂譜路徑；只有示範錄音的登記沒有路徑，不算
  for (const s of scores) if (s.file_path) files.set(s.piece_id, [...(files.get(s.piece_id) ?? []), s.file_path]);

  const groups = new Map();
  for (const { piece, concert } of last.values()) {
    if (!RECALL_DAYS.includes(twDayNo(now) - twDayNo(concert.ends_at))) continue;
    // lingling/ 開頭是泠靈發的（docs/LINGLING.md）；份數連網頁上傳的一起算，因為收回會一起刪
    const paths = files.get(piece.id) ?? [];
    if (!paths.some((p) => p.startsWith("lingling/"))) continue;
    if (!groups.has(concert.id)) groups.set(concert.id, { title: concert.title, starts_at: concert.starts_at, pieces: [] });
    groups.get(concert.id).pieces.push({ title: piece.title, files: paths.length });
  }
  return [...groups.values()];
}

// 12/11（五）
const WK = "日一二三四五六";
export const md = (iso) => { const t = new Date(new Date(iso).getTime() + 8 * 3600e3); return `${t.getUTCMonth() + 1}/${t.getUTCDate()}（${WK[t.getUTCDay()]}）`; };

const MSG_MAX = 1990; // discord() 超過這個長度會直接截斷
const clip = (s) => (s.length > 100 ? s.slice(0, 99) + "…" : s);

// 收回提醒的訊息：一則放不下就分成好幾則，每一則都有標題、公演與說明，不漏掉任何一首
function recallMessages(groups) {
  const wrap = (lines) => ["**公演結束後還沒收回的譜**", ...lines, "請譜務在泠靈收回；收回會刪掉這幾首在 HuaXia 上的所有樂譜，包括別人放的。決定不收回的可以忽略。"].join("\n");
  const out = [];
  let lines = [], count = 0;
  const flush = () => { if (count) out.push({ text: wrap(lines), recall: count }); lines = []; count = 0; };
  for (const g of groups) {
    const head = `${md(g.starts_at)}${clip(g.title)}`;
    g.pieces.forEach((p, i) => {
      const line = `• ${clip(p.title)}：${p.files} 份`;
      const add = i ? [line] : [head, line];
      if (wrap([...lines, ...add]).length > MSG_MAX) { flush(); lines = [head, line]; } else lines.push(...add);
      count++;
    });
  }
  flush();
  return out;
}

// 發到幹部頻道的訊息：收回提醒接在行程與任務後面，一則放不下就另外發，不擠掉行程與任務
// officers：這則有沒有行程與任務；recall：這則列了幾首要收回的
export function officerMessages(offText, groups) {
  const recall = recallMessages(groups).map((m) => ({ ...m, officers: false }));
  if (!offText) return recall;
  const joined = recall.length === 1 ? `${offText}\n\n${recall[0].text}` : "";
  if (joined && joined.length <= MSG_MAX) return [{ text: joined, officers: true, recall: recall[0].recall }];
  return [{ text: offText, officers: true, recall: 0 }, ...recall];
}

// 讀完所有列：Supabase 一次最多回傳 1000 列。page(from, to) 回傳那一段的 { data, error }，要有固定的排序
export async function allRows(page) {
  const out = [];
  for (;;) {
    const { data, error } = await page(out.length, out.length + 999);
    if (error) throw new Error(error.message);
    if (!data.length) return out;
    out.push(...data);
  }
}
