// 純邏輯（沒有畫面、沒有網路），可以單獨測試
export const TZ = 'Asia/Taipei';
export const SECTIONS = ['吹管', '拉弦', '彈撥', '打擊', '低音'];
export const ROLE_LABEL = {
  admin: '管理員', officer: '幹部', leader: '組長', member: '社員', newbie: '教學班', ringer: '槍手', teacher: '指導老師', alumni: '校友',
};
// 組長併進幹部：身分組不再提供「組長」，改在幹部職位勾「X組長」
export const ROLE_CHOICES = Object.entries(ROLE_LABEL).filter(([k]) => k !== 'leader');  // 組長併進幹部
export const POSITIONS = ['團長', '學生指揮', '譜務', '社長', '副社長', '總務', '活動', '場器', '美宣', '吹管組長', '拉弦組長', '彈撥組長', '打擊組長', '低音組長'];
// 每場出席的事先回覆：出席／請假（事假、病假、公假）／晚到早退／沒回覆
export const replyLine = (r) => [`出席 ${r.said_yes}`, `請假 ${r.said_off}`, `晚到早退 ${r.said_late}`, r.no_reply ? `<b class="warn-t">沒回覆 ${r.no_reply}</b>` : '沒回覆 0'].join('・');
export const splitTitle = (t) => String(t || '').split(/[、,，/／\s]+/).map((x) => x.trim()).filter(Boolean);
export const KIND_LABEL = {
  tutti: '大團', sizhu: '絲竹', extra: '加練', sectional: '分部課', class: '教學班',
  dress: '總彩', concert: '公演', officer: '幹部會議', other: '活動',
};
export const ATT_LABEL = { present: '出席', late: '晚到', early: '早退', absent: '缺席', excused: '事假', sick: '病假', official: '公假', na: '無曲' };
// 請假分事假、病假、公假：病假、公假不列入出席率
export const LEAVE_LABEL = { leave: '事假', sick: '病假', official: '公假', late: '晚到', early: '早退' };
// 請假事由給人看的寫法：「【17:06 到】家教」→「晚到 17:06・家教」；其他假別 →「事假・原因」
export function leaveText(type, reason) {
  const label = LEAVE_LABEL[type] || '';
  const m = String(reason || '').match(/^【(\d{1,2}:\d{2}) (到|走)】\s*/);
  const rest = m ? String(reason).slice(m[0].length).trim() : String(reason || '').trim();
  const head = m ? `${label} ${m[1]}` : label;
  return rest ? `${head}・${rest}` : head;
}
// 已回覆的標籤文字：會出席／已晚到／已早退／已請事假（時間和原因另外顯示在下面）
export function replyTag(type) {
  if (type === 'attend') return '會出席';
  if (type === 'late' || type === 'early') return `已${LEAVE_LABEL[type]}`;
  return `已請${LEAVE_LABEL[type] || '假'}`;
}
// 事先按「出席」確認會到（存在請假表，type = 'attend'）
export const isAttend = (l) => l?.type === 'attend' || l?.leave_type === 'attend';
export const ANN_TYPE = { practice: '練習異動', performance: '演出', admin: '行政', class: '教學班', urgent: '緊急', other: '公告' };
export const ANN_AUDIENCE = { all: '全體（含槍手）', insiders: '全體社員', section: '某一組', officers: '幹部', newbies: '教學班', ringers: '槍手' };

// 依身分組判斷權限（與資料庫規則一致，資料庫才是最終把關）
export function perms(roles, active = true) {
  const r = new Set(active ? roles : []);
  const admin = r.has('admin');
  const officer = admin || r.has('officer');
  const insider = ['admin', 'officer', 'leader', 'member', 'newbie', 'teacher', 'alumni'].some((x) => r.has(x));
  return {
    admin, officer, insider,
    staff: officer || r.has('teacher'),
    viewAll: officer || r.has('teacher'),  // 看得到全團出席、請假、點名、槍手名單（指導老師只能看、不能改）
    leader: r.has('leader'),
    newbie: r.has('newbie'),
    ringerOnly: r.has('ringer') && !insider,
    canTeach: officer || r.has('teacher') || r.has('leader'),
    seatEdit: officer || r.has('leader') || r.has('teacher'),  // 座位表可以拖曳、儲存（與資料庫 seat_write 一致）
  };
}

// 行程類型 → 預設行事曆與對象
export function eventDefaults(kind, section) {
  if (kind === 'sectional') {
    const key = { 吹管: 'sec-wind', 拉弦: 'sec-bow', 彈撥: 'sec-pluck', 打擊: 'sec-perc', 低音: 'sec-bass' }[section] || 'tutti';
    return { calendar_key: key, audience: 'insiders' };
  }
  if (kind === 'class') return { calendar_key: 'class', audience: 'insiders' };
  if (kind === 'officer') return { calendar_key: 'officers', audience: 'officers', counts_attendance: false };
  if (kind === 'dress' || kind === 'concert') return { calendar_key: 'tutti', audience: 'all' };
  return { calendar_key: 'tutti', audience: 'insiders' };
}

// 某人該加哪幾本行事曆
export function calendarsFor(calendars, p, section) {
  return calendars.filter((c) => {
    if (!c.gcal_id) return false;
    if (c.audience === 'officers') return p.officer;
    if (c.audience === 'ringers') return p.ringerOnly;
    if (p.ringerOnly) return false;
    if (c.audience === 'section') return p.officer || (Array.isArray(section) ? section : [section]).includes(c.section);
    if (c.audience === 'class') return p.newbie || p.canTeach;
    return true;
  });
}

// 編制缺額：needed_min 減去已排人數
export function partShortage(part, assignedCount) {
  return Math.max(0, (part.needed_min ?? 1) - assignedCount);
}

// ---------- 分部：聲部（parent_id 為空）底下可以有分部（parent_id 指向聲部），只分兩層 ----------
// 排人的那個人：社員看 user_id，還沒註冊的槍手看 ringer_id，還沒加入網站的人看名字（g:）
export const asgKey = (a) => a.user_id ? 'u:' + a.user_id : a.ringer_id ? 'r:' + a.ringer_id : 'g:' + (a.guest_name || '');
const personKey = asgKey;
export const divisiOf = (partId, parts) => parts.filter((x) => x.parent_id === partId);
// 排在這個聲部（含它所有分部）的不同人數
function peopleIn(part, parts, asg) {
  const ids = new Set([part.id, ...divisiOf(part.id, parts).map((x) => x.id)]);
  return new Set(asg.filter((a) => ids.has(a.part_id)).map(personKey)).size;
}
// 缺幾人：分部與沒分部的聲部看自己排到的人；有分部的聲部看所有分部排到幾個不同的人（一人排在好幾個分部只算一人）
export function shortageOf(part, parts, asg) {
  return partShortage(part, peopleIn(part, parts, asg));
}
// 刪聲部會一起刪掉的分部數與排人（幾個不同的人）；資料庫刪聲部連分部與排人一起刪
export function deleteCounts(part, parts, asg) {
  return { divisi: divisiOf(part.id, parts).length, people: peopleIn(part, parts, asg) };
}
// 聲部表單的「所屬聲部」：parts 是這首曲目的聲部，part 是正在編輯的（新增時是 null）
// 只列本身不是分部的聲部；自己有分部、或有分譜時不能收成分部（資料庫也會擋），blocked 寫原因
export function parentChoices(part, parts, scores) {
  if (part && divisiOf(part.id, parts).length) return { options: [], blocked: `「${part.name}」有分部，不能再收成別的聲部的分部` };
  if (part && scores.some((s) => s.part_id === part.id)) return { options: [], blocked: `「${part.name}」有分譜，分部不能有樂譜：要先刪掉或移走它的分譜` };
  return { options: parts.filter((x) => !x.parent_id && x.id !== part?.id).map((x) => [x.id, x.name]), blocked: null };
}
// 替排了人的聲部加第一個分部：聲部上的排人要移到分部（有分部的聲部不能排人）。
// childId 是那個分部（新建的還沒有編號時給 null）；分部已經排了同一人的，那筆刪掉不移。
// 寫入順序要照資料庫的觸發器：先刪 drop、再把 move 的 part_id 改成分部，最後才設分部的 parent_id
export function divisiMovePlan(parentId, childId, asg) {
  const onChild = new Set(asg.filter((a) => childId && a.part_id === childId).map(personKey));
  const onParent = asg.filter((a) => a.part_id === parentId);
  return {
    people: onParent.length,
    drop: onParent.filter((a) => onChild.has(personKey(a))).map((a) => a.id),
    move: onParent.filter((a) => !onChild.has(personKey(a))).map((a) => a.id),
  };
}
// 整首曲目缺幾人（曲目卡片用）：每個聲部取聲部缺的人與分部缺的位置加總較多的一邊，兩層不重複算
export function pieceShortage(parts, asg) {
  return parts.filter((x) => !x.parent_id).reduce((n, pt) => {
    const kids = divisiOf(pt.id, parts).reduce((m, d) => m + shortageOf(d, parts, asg), 0);
    return n + Math.max(shortageOf(pt, parts, asg), kids);
  }, 0);
}

// 出席率顯示等級
export function rateLevel(rate) {
  if (rate == null) return 'none';
  if (rate >= 80) return 'ok';
  if (rate >= 50) return 'warn';
  return 'bad';
}

// 把 Date 轉成台北時區的 yyyy-mm-dd 與 HH:MM
export function twParts(d) {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false, weekday: 'short' });
  const o = Object.fromEntries(f.formatToParts(new Date(d)).map((x) => [x.type, x.value]));
  return { date: `${o.year}-${o.month}-${o.day}`, time: `${o.hour === '24' ? '00' : o.hour}:${o.minute}`, month: +o.month, day: +o.day };
}
const WK = '日一二三四五六';
export function twWeekday(d) {
  const { date } = twParts(d);
  return WK[new Date(date + 'T12:00:00Z').getUTCDay()];
}
// 台北時間的日期＋時間 → ISO（UTC）
export function twToIso(date, time) {
  return new Date(`${date}T${time || '00:00'}:00+08:00`).toISOString();
}
// 距今天幾天（台北日期）
export function daysFromToday(d, now = new Date()) {
  const a = new Date(twParts(d).date + 'T00:00:00Z');
  const b = new Date(twParts(now).date + 'T00:00:00Z');
  return Math.round((a - b) / 864e5);
}

// 點名時的預設狀態：有請假就帶入請假類型
export function defaultRollStatus(row) {
  if (row.status) return row.status;
  if (row.leave_type === 'leave') return 'excused';
  if (row.leave_type === 'sick') return 'sick';
  if (row.leave_type === 'official') return 'official';
  if (row.leave_type === 'late') return 'late';
  if (row.leave_type === 'early') return 'early';
  if (row.leave_type === 'attend') return 'present';
  return null;
}

// 教學班進度百分比
export function progressPct(doneCount, total) {
  if (!total) return 0;
  return Math.round((doneCount / total) * 100);
}

// 備份提醒：上次備份超過 60 天；從沒備份過的話，學期開始滿 30 天才提醒
export function backupDue(lastIso, semesterStart, now = new Date()) {
  const days = (d) => (now - new Date(d)) / 864e5;
  if (lastIso) return days(lastIso) > 60;
  if (!semesterStart) return false;
  return days(semesterStart + 'T00:00:00+08:00') >= 30;
}

// 轉成 Excel 打得開的 CSV（開頭加 BOM，中文才不會亂碼）
export function toCSV(rows) {
  const cell = (v) => {
    const s = v == null ? '' : Array.isArray(v) ? v.join('、') : String(v);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return '﻿' + rows.map((r) => r.map(cell).join(',')).join('\r\n');
}

// 行程類型顯示文字（可複選，例：大團・絲竹）
// 分部課的組別（可能好幾組一起上）
export function sectionsOf(e) { return e?.sections?.length ? e.sections : e?.section ? [e.section] : []; }

export function kindsLabel(e) {
  const ks = e.kinds?.length ? e.kinds : [e.kind];
  return ks.map((k) => KIND_LABEL[k] || k).join('・');
}

// 複選類型 → 主要類型（照 KIND_LABEL 的順序取第一個）、行事曆、可見對象、預設是否計出席
export function kindsDefaults(kinds, section) {
  const order = Object.keys(KIND_LABEL);
  const ks = [...kinds].sort((a, b) => order.indexOf(a) - order.indexOf(b));
  const kind = ks[0];
  const onlyOfficer = ks.every((k) => k === 'officer');
  return {
    kind,
    calendar_key: eventDefaults(kind, section).calendar_key,
    audience: onlyOfficer ? 'officers' : ks.some((k) => k === 'dress' || k === 'concert') ? 'all' : 'insiders',
    counts: !onlyOfficer,
  };
}

// 樂譜上常見的英文（縮寫）樂器名換成中文：Timp.＝定音鼓、B.D.＝大鼓、Cym.＝鈸、Glock.＝鋼片琴…（Bass Drum 要在 Bass 之前判斷）
const EN_INST = [
  [/\btimp(ani|\.)?/gi, '定音鼓'], [/\bbass\s*drum\b|\bb\.\s*d\.?/gi, '大鼓'], [/\bsnare(\s*drum)?\b|\bs\.\s*d\.?/gi, '小軍鼓'],
  [/\bsus(p(ended)?)?\.?\s*cym(bals?|\.)?/gi, '吊鈸'], [/\b(crash\s*)?cym(bals?|\.)?/gi, '鈸'], [/\btam-?tam\b|\bgong\b/gi, '低鑼'],
  [/\btamb(ourine|\.)?/gi, '鈴鼓'], [/\btri(angle|\.)?(?![a-z])/gi, '三角鐵'], [/\bglock(enspiel|\.)?/gi, '鋼片琴'],
  [/\bxylo(phone|\.)?/gi, '木琴'], [/\bbongos?\b/gi, '邦哥鼓'], [/\bcongas?\b/gi, '康加鼓'], [/\bcajon\b/gi, '木箱鼓'], [/\bchimes?\b/gi, '管鐘'], [/\bmark\s*tree\b/gi, '風鈴'], [/\bvib(raphone|\.)?\b/gi, '顫音琴'], [/\bmarimba\b/gi, '馬林巴木琴'], [/\bw(ood)?\.?\s*b(lock|\.)/gi, '木魚'], [/\bperc(ussion|\.)?/gi, '打擊'],
];
export const zhInst = (name) => EN_INST.reduce((t, [re, to]) => t.replace(re, to), String(name || ''));
// 依檔名／聲部名稱猜組別（批次上傳樂譜用）；回傳 '總譜'、組別名稱或 null（猜不到）
const SECTION_KEYS = [
  ['吹管', ['笛', '笙', '嗩', '唢', '管子', '簫', '箫', '巴烏', '葫蘆絲', 'dizi', 'sheng', 'suona', 'flute']],
  ['低音', ['大提', '低音提', '倍大提', '低音大提', '革胡', '貝斯', 'cello', 'bass']],
  ['拉弦', ['胡', 'huqin', 'erhu', 'gaohu', 'zhonghu']],
  ['彈撥', ['琵琶', '阮', '柳琴', '揚琴', '扬琴', '箏', '筝', '三弦', '箜篌', 'pipa', 'ruan', 'liuqin', 'yangqin', 'guzheng']],
  ['打擊', ['打擊', '打击', '鼓', '鑼', '锣', '鈸', '钹', '拔', '鑔', '镲', '鐃', '三角鐵', '木魚', '定音', '鐘琴', '鐵琴', '鋼片', '木琴', '鈴', '梆子', '板', 'perc', 'timp', 'drum']],
];
export function guessSection(name, pieceTitle = '') {
  let s = zhInst(String(name || '').replace(/\.(pdf|png|jpe?g|musicxml|mxl|xml|mscz|sib)$/i, ''));
  if (pieceTitle) s = s.split(pieceTitle).join(' ');
  const low = s.toLowerCase();
  if (/總譜|总谱|full\s*score|\bscore\b|\bfull\b/.test(low)) return '總譜';
  for (const [sec, keys] of SECTION_KEYS) {
    if (keys.some((k) => (/^[a-z]+$/.test(k) ? new RegExp(`(^|[^a-z])${k}`).test(low) : low.includes(k)))) return sec;
  }
  return null;
}

// ---------- 座位表 ----------
// 座標單位：公尺；舞台前緣（靠觀眾）中央為 (0,0)，x 往右、y 往舞台深處
export const STAGES = {
  room: { label: '社課教室', w: 8, d: 6 },
  hall: { label: '演講廳', w: 12, d: 8 },
  concert: { label: '音樂廳', w: 16, d: 10 },
  // 舞台平面圖：台口寬 13 m，前緣弧形往觀眾突出 1.75 m，台口線往後 5.5 m 是後幕（寬 11.4 m）（整個舞台區含側台約 292.5 m²）
  avhall: { label: '藝文中心視聽館', w: 13, d: 7.25, apron: 1.75, backW: 11.4 },
  custom: { label: '自訂大小', w: 12, d: 8 },
};
export const SEAT_STYLES = { arc: '半圓弧形（標準）', rows: '直排（教室）' };
// 每個位置連譜架一起算：左右間距 1.1 m、前後排距 1.3 m（椅子＋人＋前方約 0.5 m 的譜架）
const SEAT_GAP = 1.1, ROW_GAP = 1.3, CONDUCTOR_Y = 1.0;
export const STAND_AHEAD = 0.5;  // 譜架在座位前方多遠（往指揮方向）
const r2 = (n) => Math.round(n * 100) / 100;

// 依編制產生座位：拉弦在左前、彈撥在右前（低音接在彈撥後面，落在右後方）、吹管在後排中央、打擊最後一排
export function autoSeat(parts, asg, stage = {}) {
  const w = stage.w || 12, d = stage.d || 8, style = stage.style || 'arc';
  const L = [], R = [], B = [], P = [];
  const sorted = [...parts].sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0));
  for (const zone of [['拉弦', L], ['彈撥', R], ['低音', R], ['吹管', B], ['打擊', P], [null, B]]) {
    for (const pt of sorted) {
      const sec = pt.section || guessSection(pt.name);
      const known = ['拉弦', '彈撥', '低音', '吹管', '打擊'].includes(sec);
      if (zone[0] ? sec !== zone[0] : known) continue;
      for (const a of asg.filter((x) => x.part_id === pt.id)) zone[1].push({ k: asgKey(a), part: pt.id });
    }
  }
  const seats = [];
  const put = (who, x, y) => seats.push({ k: who.k, part: who.part, x, y });
  // 每個人佔的寬度：一般 1.1 m；古箏、揚琴、打擊樂器依樂器大小（見 instFootprint）
  const partName = new Map(parts.map((p) => [p.id, p.name]));
  const W = (who) => { const f = instFootprint(partName.get(who.part)); return f ? Math.max(SEAT_GAP, f.w + 0.3) : SEAT_GAP; };
  const D = (who) => instFootprint(partName.get(who.part))?.d || 0;
  // 一排放幾個人：第一個到最後一個的中心距離不超過 span
  const take = (q, i, span) => { let n = 1, dist = 0; while (i + n < q.length && dist + (W(q[i + n - 1]) + W(q[i + n])) / 2 <= span + 1e-9) { dist += (W(q[i + n - 1]) + W(q[i + n])) / 2; n++; } return n; };
  // 一排的人置中排開，回傳每個人中心的位置（從 -總長/2 開始）
  const centers = (list) => { const tot = list.reduce((t, x, j) => t + (j ? (W(list[j - 1]) + W(x)) / 2 : 0), 0); let c = -tot / 2; return list.map((x, j) => (j ? (c += (W(list[j - 1]) + W(x)) / 2) : c)); };
  // 打擊排在最後：樂器在人的前方，樂器比譜架深就往後挪
  const extraDepth = (list) => Math.max(0, ...list.map(D)) > STAND_AHEAD ? Math.max(...list.map(D)) - STAND_AHEAD + 0.1 : 0;
  if (style === 'rows') {
    let row = 0;
    const half = Math.max(1, Math.floor((w / 2 - 0.5) / SEAT_GAP));
    const fillHalf = (q, side) => {
      let i = 0, r = 0;
      while (i < q.length) {
        const n = take(q, i, (half - 1) * SEAT_GAP); let x = w / 2 - 0.5 - (W(q[i]) - SEAT_GAP) / 2;
        for (let j = 0; j < n; j++, i++) { if (j) x -= (W(q[i - 1]) + W(q[i])) / 2; put(q[i], side * x, 1.6 + r * ROW_GAP); }
        r++;
      }
      return r;
    };
    row = Math.max(fillHalf(L, -1), fillHalf(R, 1));
    let y = 1.6 + row * ROW_GAP;
    const full = (q, back) => {
      for (let i = 0; i < q.length;) {
        const n = take(q, i, w - 1), list = q.slice(i, i + n);
        if (back) y += extraDepth(list);
        centers(list).forEach((cx, j) => put(list[j], cx, y)); i += n; y += ROW_GAP;
      }
    };
    full(B, false); full(P, true);
  } else {
    const rad = (deg) => (deg * Math.PI) / 180, deg = (r) => (r * 180) / Math.PI;
    const R0 = 1.8, DR = ROW_GAP, A0 = 12, A1 = 168;
    const radius = (i) => R0 + i * DR;
    const at = (r, a) => [Math.cos(rad(a)) * r, CONDUCTOR_Y + Math.sin(rad(a)) * r];
    // 半邊：從外側（A1 或 A0）往中央 90° 排；寬的樂器多佔一點弧長
    const fillHalf = (q, left) => {
      let i = 0, row = 0;
      while (i < q.length) {
        const r = radius(row), lim = 90 + deg(SEAT_GAP / r) / 3;
        let c = 0;  // 從最外側那個位置量過來的弧長（公尺）
        for (let j = 0; i < q.length; j++, i++) {
          const ww = W(q[i]);
          c = j ? c + (W(q[i - 1]) + ww) / 2 : (ww - SEAT_GAP) / 2;
          const off = deg(c / r), reach = deg((c + (ww - SEAT_GAP) / 2) / r);  // 中心角度、靠中央那一側
          if (j && A1 - reach <= lim) break;
          put(q[i], ...at(r, left ? A1 - off : A0 + off));
        }
        row++;
      }
      return row;
    };
    let row = Math.max(fillHalf(L, true), fillHalf(R, false));
    for (let i = 0; i < B.length; row++) {
      const r = radius(row), n = take(B, i, rad(A1 - A0) * r), list = B.slice(i, i + n);
      centers(list).forEach((c, j) => put(list[j], ...at(r, 90 - deg(c / r)))); i += n;
    }
    let backY = CONDUCTOR_Y + radius(row);  // 打擊排在最後一排，跟前排一樣留譜架的空間
    for (let j = 0; j < P.length;) {
      const n = take(P, j, w - 1), list = P.slice(j, j + n);
      backY += extraDepth(list);
      centers(list).forEach((cx, k) => put(list[k], cx, backY)); j += n; backY += ROW_GAP;
    }
  }
  // 超出舞台就以指揮為中心等比縮小
  const maxY = Math.max(CONDUCTOR_Y, ...seats.map((s) => s.y)), maxX = Math.max(0.1, ...seats.map((s) => Math.abs(s.x)));
  const f = Math.min(1, (d - 0.5 - CONDUCTOR_Y) / Math.max(0.1, maxY - CONDUCTOR_Y), (w / 2 - 0.45) / maxX);
  return spreadOut(stage, pullOnStage(stage, seats.map((s) => ({ ...s, x: r2(s.x * f), y: r2(CONDUCTOR_Y + (s.y - CONDUCTOR_Y) * f) }))));
}
// 位置太擠（人疊在一起、點不到）時互相推開，推出台外的那一步不算
export const MIN_GAP = 0.9;
export function spreadOut(stage, seats, iters = 80) {
  const st = { w: stage.w || 12, d: stage.d || 8, preset: stage.preset };
  const p = seats.map((s) => ({ ...s }));
  for (let t = 0; t < iters; t++) {
    let moved = false;
    for (let i = 0; i < p.length; i++) for (let j = i + 1; j < p.length; j++) {
      if (p[i].k === p[j].k) continue;  // 同一個人的打擊樂器可以靠在一起
      let dx = p[j].x - p[i].x, dy = p[j].y - p[i].y, dd = Math.hypot(dx, dy);
      if (dd >= MIN_GAP) continue;
      if (dd < 1e-6) { dx = (j % 2 ? 1 : -1) * 0.01; dy = 0.01; dd = Math.hypot(dx, dy); }
      const push = (MIN_GAP - dd) / 2 + 0.005, ux = dx / dd, uy = dy / dd;
      for (const [q, sg] of [[p[i], -1], [p[j], 1]]) {
        const nx = q.x + sg * ux * push, ny = q.y + sg * uy * push;
        if (onStage(st, nx, ny) && ny >= 0.3) { q.x = nx; q.y = ny; moved = true; }
      }
    }
    if (!moved) break;
  }
  return p.map((q) => ({ ...q, x: r2(q.x), y: r2(q.y) }));
}
// 拖完放下時跟別人疊在一起：找最近的空位
export function nearestFree(stage, seats, i, x, y) {
  const clash = (cx, cy) => seats.some((q, j) => j !== i && q.k !== seats[i].k && Math.hypot(q.x - cx, q.y - cy) < MIN_GAP - 0.08);
  if (!clash(x, y)) return { x, y };
  for (let r = 0.1; r <= 2; r += 0.1) for (let a = 0; a < 360; a += 20) {
    const cx = x + Math.cos((a * Math.PI) / 180) * r, cy = y + Math.sin((a * Math.PI) / 180) * r;
    if (cy >= 0.3 && onStage(stage, cx, cy) && !clash(cx, cy)) return { x: r2(cx), y: r2(cy) };
  }
  return { x, y };
}
// 打擊同一個人負責好幾樣樂器：每樣樂器各有自己的位置，人只畫在第一樣（座位表順序）旁邊
export const isPercPart = (pt) => !!pt && (pt.section || guessSection(pt.name)) === '打擊';
export function percLead(seats, parts) {
  const byId = new Map(parts.map((p) => [p.id, p])), lead = new Map(), out = seats.map(() => -1);
  seats.forEach((s, i) => {
    if (String(s.k).startsWith('x:') || !isPercPart(byId.get(s.part))) return;
    if (lead.has(s.k)) out[i] = lead.get(s.k); else lead.set(s.k, i);
  });
  return out;  // 每個位置：-1＝人坐這裡；其他數字＝只畫樂器（人坐在那個位置）
}
// 樂器佔的地方（公尺；w＝左右寬、d＝人前方的深度），一般樂器回傳 null（只算人＋譜架）
// 手動新增樂器時可以挑的形狀（kind → 名稱、大小）
export const INST_SHAPES = {
  zheng: ['古箏', 1.65, 0.4], yangqin: ['揚琴', 1.2, 0.5], timpani: ['定音鼓（四顆）', 2.4, 1.3], paigu: ['排鼓', 1.2, 0.6],
  drum: ['大鼓', 0.9, 0.9], snare: ['小鼓', 0.6, 0.6], gong: ['低鑼（鑼架）', 1.0, 0.5], smallgong: ['大鑼／小鑼（手拿）', 0.6, 0.45], cymbal: ['鈸', 0.6, 0.45],
  yunluo: ['雲鑼', 0.7, 0.5], glock: ['鋼片琴', 0.9, 0.45], table: ['打擊桌', 1.2, 0.6], triangle: ['三角鐵', 0.5, 0.35], small: ['手拿小樂器（木魚、響板…）', 0.5, 0.35], keys: ['鍵盤', 1.4, 0.45],
};
const shapeOf = (k) => { const v = INST_SHAPES[k]; return v ? { kind: k === 'snare' ? 'drum' : k, w: v[1], d: v[2] } : null; };
// 座位上的樂器形狀：手動選的形狀（shape）優先，'none' 是只畫譜架；沒選就依名稱判斷
// fpName：固定擺設裡「這個位置是什麼樂器」，優先用它（誰站上去都畫同一個大小）
export function seatFootprint(s, partName = '') { if (s?.shape === 'none') return null; return shapeOf(s?.shape) || instFootprint(s?.fpName || partName || s?.inst); }
export function instFootprint(name) {
  const n = zhInst(name);
  if (/鍵盤|鋼琴|keyboard|piano/i.test(n)) return { kind: 'keys', w: 1.4, d: 0.45 };
  if (/箏/.test(n)) return { kind: 'zheng', w: 1.65, d: 0.4 };
  if (/揚琴|洋琴/.test(n)) return { kind: 'yangqin', w: 1.2, d: 0.5 };
  if (/定音鼓/.test(n)) return { kind: 'timpani', w: 2.4, d: 1.3 };
  if (/排鼓/.test(n)) return { kind: 'paigu', w: 1.2, d: 0.6 };
  if (/大軍?鼓|堂鼓|象腳鼓/.test(n)) return { kind: 'drum', w: 0.9, d: 0.9 };
  // 雲鑼（一個架子掛十面小鑼）和鋼片琴（一排金屬片）形狀不同；名稱有鋼片琴（例：「云鑼（鋼片琴）」＝用鋼片琴代打）就畫鋼片琴
  if (/鋼片|鐘琴|鐵琴/.test(n)) return { kind: 'glock', w: 0.9, d: 0.45 };
  if (/[雲云]鑼/.test(n)) return { kind: 'yunluo', w: 0.7, d: 0.5 };
  // 低鑼（大面、掛在鑼架上）是大樂器；大鑼、小鑼、手鑼是手拿的小樂器，可以放打擊桌
  if (/低鑼|鑼架/.test(n)) return { kind: 'gong', w: 1.0, d: 0.5 };
  if (/鑼/.test(n)) return { kind: 'smallgong', w: 0.6, d: 0.45 };
  if (/吊[拔鈸钹]|鈸|鐃|镲|拔/.test(n)) return { kind: 'cymbal', w: 0.6, d: 0.45 };
  // 手拿的小樂器：三角鐵畫成小三角形，其他（木魚、響板、沙鈴、風鈴…）畫成小方塊；都可以放打擊桌
  if (/三角鐵/.test(n)) return { kind: 'triangle', w: 0.5, d: 0.35 };
  if (/木魚|響板|沙鈴|沙錘|風鈴|碰鈴|梆子|手鈴|鈴$/.test(n)) return { kind: 'small', w: 0.5, d: 0.35 };
  if (/鼓/.test(n)) return { kind: 'drum', w: 0.6, d: 0.6 };
  if (guessSection(n) === '打擊' || /木魚|三角鐵|梆子|響板|沙鈴|鈴|鐘琴|木琴|打擊/.test(n)) return { kind: 'table', w: 1.2, d: 0.6 };
  return null;
}
export const conductorAt = () => ({ x: 0, y: r2(CONDUCTOR_Y - 0.55) });
// 不是長方形的舞台（弧形前緣＋梯形）：回傳形狀，長方形的回傳 null
export function stageShape(st) { const b = STAGES[st?.preset]; return b?.apron ? { apron: b.apron, backW: b.backW || b.w } : null; }
// 這個點在不在台面上（y＝離舞台前緣的距離）
export function onStage(st, x, y) {
  const w = st.w, d = st.d, sh = stageShape(st), e = 0.02;
  if (y < -e || y > d + e || Math.abs(x) > w / 2 + e) return false;
  if (!sh) return true;
  if (y < sh.apron) return y >= sh.apron * (x / (w / 2)) ** 2 - e;  // 前緣是拋物線弧：中間突出、兩端沒有
  return Math.abs(x) <= w / 2 - ((y - sh.apron) / (d - sh.apron)) * ((w - sh.backW) / 2) + e;
}
// 自動排出來的位置超出台面時，往中間收進來
export function pullOnStage(st, seats) {
  if (!stageShape(st)) return seats;
  return seats.map((s) => {
    let { x, y } = s;
    for (let k = 0; k < 80 && !onStage(st, x, y); k++) { x *= 0.97; if (y < (stageShape(st).apron)) y += 0.03; }
    return { ...s, x: r2(x), y: r2(y) };
  });
}

// 已存的座位表與目前編制對齊：還在編制的人保留位置；不在的移除；新加入的回傳在 missing
export function reconcileSeats(saved, parts, asg) {
  const partIds = new Set(parts.map((p) => p.id));
  const cur = asg.filter((a) => partIds.has(a.part_id)).map((a) => ({ k: asgKey(a), part: a.part_id }));
  const keyOf = (x) => x.k + '|' + x.part;
  const have = new Map((saved || []).map((s) => [keyOf(s), s]));
  const seats = cur.filter((c) => have.has(keyOf(c))).map((c) => have.get(keyOf(c)));
  const missing = cur.filter((c) => !have.has(keyOf(c)));
  // 手動新增的樂器（k 以 x: 開頭，不在編制裡）照存的保留
  for (const x of saved || []) if (String(x.k).startsWith('x:')) seats.push(x);
  return { seats, missing };
}

// 「需要人數」文字 → 至少幾人：'2' → 2、'2-3' → 2、'1↑' → 1、空白 → 1
export function parseNeeded(s) {
  const m = String(s ?? '').match(/\d+/);
  return m ? Number(m[0]) : 1;
}

// 聲部名稱正規化：去掉符號空白，Ⅰ/I/1/一 視為同一個數字
function normPart(s) {
  let t = String(s || '').toLowerCase().replace(/[\s_\-–—.,，、()（）【】\[\]「」]/g, '');
  const rom = [['iii', '3'], ['ii', '2'], ['iv', '4'], ['i', '1'], ['ⅲ', '3'], ['ⅱ', '2'], ['ⅰ', '1'], ['ⅳ', '4']];
  for (const [a, b] of rom) t = t.replace(new RegExp(`${a}$`), b);
  return t.replace(/[一壹]$/, '1').replace(/[二貳]$/, '2').replace(/[三參]$/, '3').replace(/[四肆]$/, '4');
}
// 檔名去掉副檔名與曲名，剩下的當作聲部名稱
export function partNameFromFile(name, pieceTitle = '') {
  let s = String(name || '').replace(/\.[^.]+$/, '');
  if (pieceTitle) s = s.split(pieceTitle).join(' ');
  return s.replace(/^[\s_\-–—.]+|[\s_\-–—.]+$/g, '').trim();
}
// 依檔名對到這首曲子的聲部：回傳 '總譜'、聲部 id，或 null（對不到）
export function matchPart(fileName, parts, pieceTitle = '') {
  const raw = partNameFromFile(fileName, pieceTitle);
  if (/總譜|总谱|full\s*score|^score$/i.test(raw)) return '總譜';
  const f = normPart(raw);
  if (!f) return null;
  const exact = parts.find((p) => normPart(p.name) === f);
  if (exact) return exact.id;
  const hits = parts.filter((p) => normPart(p.name) && f.includes(normPart(p.name))).sort((a, b) => normPart(b.name).length - normPart(a.name).length);
  return hits[0]?.id || null;
}

// 按「連結 Discord」回來時，Supabase 把失敗原因放在網址（?error_code=… 與 #error_code=…）；認得的回傳要顯示的說明
export const LINK_DISCORD_TAKEN = '這個 Discord 已經綁在另一個帳號上，請管理員先刪掉那個帳號。';
// 從 Discord 登入回來時網址帶的錯誤（例如 ?error=...&error_description=...），翻成看得懂的話
export function authErrorFromUrl(search, hash) {
  const q = new URLSearchParams(search), h = new URLSearchParams(hash.replace(/^#/, ''));
  const desc = q.get('error_description') || h.get('error_description') || '';
  const err = q.get('error') || h.get('error') || q.get('error_code') || h.get('error_code') || '';
  if (!err && !desc) return null;
  if (/identity_already_exists/.test(err)) return null;  // 連結 Discord 的錯誤另外處理
  const d = desc.replace(/\+/g, ' ');
  if (/signups? not allowed|signup.*disabled/i.test(d)) return '目前網站關閉了新帳號註冊，請聯絡管理員（Supabase 的 Allow new users to sign up 要打開）。';
  if (/email.*external provider|unverified|email.*not.*verified/i.test(d)) return '你的 Discord 帳號還沒有驗證 Email。請到 Discord「使用者設定 → 我的帳號」驗證 Email 後再登入。';
  if (/access_denied/i.test(err) && !d) return '你在 Discord 按了取消，沒有完成授權。';
  if (/flow state|code verifier|expired/i.test(d)) return '登入過程中斷了。請用 Safari 或 Chrome 打開網站（不要從 Discord 或 LINE 點連結），再按一次「使用 Discord 登入」。';
  return `登入失敗：${d || err}`;
}
export function linkErrorFromUrl(search, hash) {
  const code = new URLSearchParams(search).get('error_code') || new URLSearchParams(hash.replace(/^#/, '')).get('error_code');
  return code === 'identity_already_exists' ? LINK_DISCORD_TAKEN : null;
}

// ---- 匯入 Excel 編制表 ----
// 一列：A 欄樂器，其他欄是人名（可以一格一個，或一格用「、」隔開）；數字（人數）、「沒譜」、標題列略過
// 不是人名的格子（標題、空白標記）：匯入時略過
const SKIP_CELL = /^[（(]?(數量|備注|備註|人類|人名|人員|樂器|沒譜|無|未填|待填|待定|未定|從缺|缺|空|空位|找人中|tbd|\?+|？+|-+)[)）]?$/i;
export function cleanName(t) {
  return String(t ?? '').replace(/[*＊#＃]/g, '').replace(/\s+/g, '').trim();
}
// 「蔡承宏(1)」→ 蔡承宏；「林敬樺的學弟(cy000436)」→ 名字 林敬樺的學弟、另一個可比對的名字 cy000436
export function splitNames(cell) {
  const out = [];
  for (const raw of String(cell ?? '').split(/[、,，\/／;；\n]+/)) {
    const m = raw.match(/^(.*?)[（(]([^）)]*)[）)]\s*$/);
    let name = cleanName(m ? m[1] : raw), alt = m ? cleanName(m[2]) : '';
    if (/^\d+$/.test(alt)) alt = '';
    if (!name && alt) { name = alt; alt = ''; }
    if (!name || /^\d+(\.\d+)?$/.test(name) || SKIP_CELL.test(name)) continue;
    out.push({ name, alt });
  }
  return out;
}
export function parseLineupRows(rows) {
  const out = [];
  for (const r of rows || []) {
    const inst = cleanName(r?.[0]).replace(/[、,，.。…]+$/, '');
    if (!inst || SKIP_CELL.test(inst)) continue;
    const names = (r || []).slice(1).flatMap(splitNames);
    if (!names.length) continue;  // 只有樂器沒有人（或是標題列）就略過
    out.push({ inst, names });
  }
  return out;
}
// 名字對到網站上的人：本名或顯示名稱一樣的社員、名字一樣的槍手；對不到就當作還沒加入網站的人
export function matchPerson(n, people, ringers = []) {
  for (const t of [n.name, n.alt].filter(Boolean)) {
    const u = people.find((p) => cleanName(p.real_name) === t) || people.find((p) => cleanName(p.display_name) === t);
    if (u) return { user_id: u.id };
    const r = ringers.find((x) => cleanName(x.name) === t);
    if (r) return r.user_id ? { user_id: r.user_id } : { ringer_id: r.id };
  }
  return { guest_name: n.name };
}
// 工作表名稱猜曲目：去掉前面的「1.」，曲名互相包含就算
export function guessPieces(sheetName, pieces) {
  const k = cleanName(String(sheetName).replace(/^\s*\d+\s*[.、．]?/, ''));
  if (!k || /所有|演出人員|名單/.test(k)) return [];
  return pieces.filter((p) => { const t = cleanName(p.title); return t && (t.includes(k) || k.includes(t)); }).map((p) => p.id);
}

// 匯入時樂器對到聲部：只對可以排人的（沒有分部的）聲部；名稱一樣優先，再來是互相包含（取最像的）
// 樂器的不同叫法當成同一個：革胡＝大提琴＝cello、倍革胡＝低音大提琴＝bass、高音笙＝高笙、高嗩＝高音嗩吶…
const INST_ALIAS = [
  [/^(倍革胡|低大提琴|倍大提琴|低提琴|contrabass|doublebass|bass)/, 'bass'],
  [/^(革胡|大提琴|cello)/, 'cello'],
  [/^高笛/, '梆笛'], [/^中笛/, '曲笛'], [/^低笛/, '新笛'],
  [/^洋琴/, '揚琴'], [/^箏/, '古箏'],
];
export function canonInst(s, dropNote = false) {
  let t = zhInst(s);
  if (dropNote) t = t.replace(/[（(][^）)]*[）)]/g, '');
  t = normPart(t).replace(/嗩吶/g, '嗩').replace(/(次中|高|中|低)音/g, '$1');
  for (const [re, to] of INST_ALIAS) t = t.replace(re, to);
  return t;
}
export function findPartByName(inst, parts) {
  const leaf = parts.filter((p) => !parts.some((x) => x.parent_id === p.id));
  const f = normPart(inst);
  if (!f) return null;
  const full = (p) => p.parent_id ? (parts.find((x) => x.id === p.parent_id)?.name || '') + p.name : p.name;
  const by = (fn) => { const k = fn(inst); return k ? leaf.find((p) => fn(p.name) === k || fn(full(p)) === k) : null; };
  // 先找名稱完全一樣的，再找別名一樣的，最後忽略括號裡的備註（「梆笛I(第三樂章口笛)」＝「梆笛I」）
  return by(normPart) || by((x) => canonInst(x)) || by((x) => canonInst(x, true)) || null;
}

// 曲目照名稱排，數字照大小（「2.」排在「10.」前面）：曲名開頭打 1、2、3 就能決定曲序
export const byTitle = (a, b) => String(a.title || '').localeCompare(String(b.title || ''), 'zh-Hant', { numeric: true });

// ---------- 曲目資料夾與封存 ----------
// items：piece_folder_items 的列（{ folder_id, piece_id }）
const idsIn = (folderId, items) => new Set(items.filter((x) => x.folder_id === folderId).map((x) => x.piece_id));
// 資料夾的座位表、舞台擺設要算哪些曲目：沒封存的資料夾只算沒封存的，已封存的資料夾全部都算
export function folderPieces(folder, pieces, items) {
  const ids = idsIn(folder.id, items);
  return pieces.filter((x) => ids.has(x.id) && (folder.archived || !x.archived)).sort(folderOrder(folder.id, items));
}
// 資料夾裡的順序：排過的照排的順序（piece_folder_items.sort 是 1、2、3…），沒排過的（0）接在後面照曲名
export function folderOrder(folderId, items) {
  const at = new Map(items.filter((x) => x.folder_id === folderId).map((x) => [x.piece_id, x.sort || Infinity]));
  return (a, b) => (at.get(a.id) - at.get(b.id)) || byTitle(a, b);
}
export const folderNames = (pieceId, folders, items) => folders.filter((f) => items.some((x) => x.folder_id === f.id && x.piece_id === pieceId)).map((f) => f.name);
// 同一首在兩場各放一份時曲名一樣：後面寫上資料夾才分得出是哪一場。沒有同名的照原本的曲名。回傳 Map（曲目 id → 要顯示的字）
export function pieceTitles(pieces, folders, items) {
  const same = new Map();
  for (const x of pieces) same.set(x.title, (same.get(x.title) || 0) + 1);
  return new Map(pieces.map((x) => {
    const names = same.get(x.title) > 1 ? folderNames(x.id, folders, items) : [];
    return [x.id, names.length ? `${x.title}（${names.join('、')}）` : x.title];
  }));
}
// 下載時的檔名：曲名-聲部；網頁上傳的樂譜名稱常常已經有曲名，就不重複
export function scoreFileName(pieceTitle, score) {
  const name = score.title || '樂譜', type = /\.[a-z0-9]{2,5}$/i.exec(score.file_path || '')?.[0].toLowerCase() || '.pdf';
  return (name.includes(pieceTitle) ? name : `${pieceTitle}-${name}`).replace(/[\\/:*?"<>|]/g, '_') + type;
}
// 封存（archived = true）或取消封存資料夾時，要列給幹部勾選的曲目。
// 封存時，還在其他沒封存的資料夾（others）裡的預設不勾；取消封存時全勾
export function folderArchivePlan(folder, archived, pieces, folders, items) {
  const ids = idsIn(folder.id, items);
  const active = archived ? folders.filter((f) => f.id !== folder.id && !f.archived) : [];
  return pieces.filter((x) => ids.has(x.id) && !!x.archived !== archived).sort(byTitle).map(({ id, title }) => {
    const others = active.filter((f) => items.some((x) => x.folder_id === f.id && x.piece_id === id)).map((f) => f.name);
    return { id, title, others, checked: !others.length };
  });
}
// 勾選曲目的選項：沒封存的，加上已經選著的（cur）；不然封存的曲目會在儲存時不見
// names：pieceTitles 的結果，同名的曲目才分得出來
export const pieceChoices = (pieces, cur = [], names = new Map()) => pieces.filter((x) => !x.archived || cur.includes(x.id)).sort(byTitle)
  .map((x) => [x.id, (names.get(x.id) || x.title) + (x.archived ? '（已封存）' : '')]);
// 勾選前後差在哪些曲目：只寫入增減的部分
export const pieceDiff = (cur, ids) => ({ add: ids.filter((x) => !cur.includes(x)), del: cur.filter((x) => !ids.includes(x)) });

// 把一首的座位表套到另一首：同一個人坐同一個位置。先找「同一個人＋同名聲部」，再找同一個人的其他位置；
// 對不到的人不放（打開那首時會自動排進空位）。手動加的樂器照搬。
export function copySeats(srcSeats, srcParts, dstParts, dstAsg) {
  const nameOf = new Map(srcParts.map((p) => [p.id, normPart(p.name)]));
  const dstIds = new Set(dstParts.map((p) => p.id)), dstName = new Map(dstParts.map((p) => [p.id, normPart(p.name)]));
  const used = new Set(), out = [];
  const want = dstAsg.filter((a) => dstIds.has(a.part_id)).map((a) => ({ k: asgKey(a), part: a.part_id }));
  const pickFrom = (w, sameName) => srcSeats.findIndex((s, i) => !used.has(i) && s.k === w.k && (!sameName || nameOf.get(s.part) === dstName.get(w.part)));
  for (const pass of [true, false]) for (const w of want) {
    if (out.some((o) => o.k === w.k && o.part === w.part)) continue;
    const i = pickFrom(w, pass); if (i < 0) continue;
    used.add(i); const s = srcSeats[i];
    out.push({ k: w.k, part: w.part, x: s.x, y: s.y, ...(typeof s.rot === 'number' ? { rot: s.rot } : {}), ...(typeof s.px === 'number' ? { px: s.px, py: s.py } : {}) });
  }
  for (const s of srcSeats) if (String(s.k).startsWith('x:')) out.push({ ...s, k: 'x:' + Math.random().toString(36).slice(2, 10) });
  return { seats: out, placed: out.filter((s) => !String(s.k).startsWith('x:')).length, total: want.length };
}

// 打擊樂器「是不是同一樣」：鈸＝拔、雲鑼＝云鑼，括號裡的備註不算，有鋼片琴就算鋼片琴（例：「云鑼（鋼片琴）」＝鋼片琴）
export function percKey(name) {
  const raw = zhInst(name);
  if (/鋼片|鐘琴|鐵琴|glock/i.test(raw)) return '鋼片琴';
  return canonInst(raw, true).replace(/[鈸钹]/g, '拔').replace(/雲/g, '云').replace(/[（(].*$/, '');
}
// 一個聲部寫了好幾樣（例：「定音鼓、三角鐵」）：拆開，第一樣當作這個位置的樂器
export const percKeys = (name) => zhInst(name).split(/[、,，/／+＋&]/).map(percKey).filter(Boolean);
// 大團打擊樂器的位置整場固定：位置跟著「樂器」（聲部名稱），不跟著人。
// percLayout：從各首的座位表整理出每樣打擊樂器的位置（越新儲存的那首優先）
export function percLayout(charts, parts) {
  const byId = new Map(parts.map((p) => [p.id, p])), out = new Map();
  for (const c of [...charts].sort((a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || '')))) {
    const mine = new Map();
    for (const s of c.seats || []) {
      const pt = byId.get(s.part); if (!isPercPart(pt)) continue;
      const k = percKeys(pt.name)[0]; if (!k) continue; if (!mine.has(k)) mine.set(k, []);
      mine.get(k).push({ x: s.x, y: s.y, ...(typeof s.rot === 'number' ? { rot: s.rot } : {}), ...(s.onTable ? { onTable: s.onTable } : {}), name: pt.name });
    }
    for (const [k, v] of mine) if (!out.has(k)) out.set(k, v);
  }
  return out;
}
// 把整場的打擊位置套到這首：同名樂器放同一個位置（誰打都一樣）
export function applyPercLayout(seats, parts, layout) {
  const byId = new Map(parts.map((p) => [p.id, p])), used = new Map();
  let changed = false;
  const next = seats.map((s) => {
    const pt = byId.get(s.part); if (!isPercPart(pt)) return s;
    const k = percKeys(pt.name).find((x) => layout.has(x)) || percKeys(pt.name)[0], list = layout.get(k), n = used.get(k) || 0;
    if (!list || n >= list.length) return s;
    used.set(k, n + 1);
    const L = list[n], t = { ...s, x: L.x, y: L.y };
    if (typeof s.px !== 'number' && (s.x !== L.x || s.y !== L.y)) { t.px = s.x; t.py = s.y; }  // 樂器搬過去，人留在原本的位置
    if (typeof L.rot === 'number') t.rot = L.rot; else delete t.rot;
    if (L.onTable) t.onTable = L.onTable; else delete t.onTable;  // 放在打擊桌上的，在別首也放在同一張桌上
    if (t.x !== s.x || t.y !== s.y || t.rot !== s.rot || t.onTable !== s.onTable) changed = true;
    return t;
  });
  return { seats: next, changed };
}

// 這首沒有、但其他「打擊位置一樣」的曲目有的打擊樂器：還是擺在台上，座位表淡淡地畫出來
export function percGhosts(layout, parts) {
  const have = new Set(parts.filter(isPercPart).map((p) => percKeys(p.name).find((x) => layout.has(x)) || percKeys(p.name)[0]));
  return [...layout].filter(([k]) => !have.has(k)).flatMap(([, list]) => list).filter((g) => !g.onTable);
}

// 座位表上手動加的樂器（打擊桌、鍵盤、外聘的樂器…，有沒有人都算）：「打擊位置一樣」的曲目整個照搬；
// 「空位」「保留」這種只是這首的標記，不搬
export const isPlaceholder = (q) => /^(空位?|保留位?|預留位?|走道|留空)\d*$/.test(String(q?.inst || '').trim());
export const isStageExtra = (q) => String(q?.k || '').startsWith('x:') && !isPlaceholder(q);
// 位置、形狀、方向照來源；誰在打（名字、有沒有人、人的位置）每首自己的；這首原本沒有的樂器先當成「不坐人」
export function syncStageExtras(dst, src) {
  // 之前從別首搬過來、現在不該搬的（例：空位）也拿掉；這首自己加的空位留著
  const srcKeys = new Set((src || []).map((q) => q.k));
  const keep = (dst || []).filter((q) => !isStageExtra(q) && !(isPlaceholder(q) && srcKeys.has(q.k)));
  const mine = new Map((dst || []).filter(isStageExtra).map((q) => [q.k, q]));
  const add = (src || []).filter(isStageExtra).map((q) => {
    const m = mine.get(q.k), t = { ...q };
    delete t.name; delete t.noPerson; delete t.px; delete t.py; delete t.pair; delete t.noStand;
    if (m) { for (const f of ['name', 'noPerson', 'px', 'py', 'pair', 'noStand']) if (m[f] !== undefined) t[f] = m[f]; }
    else t.noPerson = true;
    return t;
  });
  const next = [...keep, ...add];
  const changed = JSON.stringify((dst || []).filter(isStageExtra)) !== JSON.stringify(add) || keep.length + add.length !== (dst || []).length;
  return { seats: next, changed };
}

// 本來用名字排進來（還沒加入網站）的人，加入網站後變成帳號：座位表裡把他原本的位置接到帳號上，不用重拉
// people：Map(使用者 id → { real_name, display_name })；ringers：[{ id, name }]
export function carryGuestSeats(saved, asg, people, ringers = []) {
  const norm = (s) => String(s || '').replace(/\s+/g, '').toLowerCase();
  const have = new Set(asg.map((a) => `${asgKey(a)}|${a.part_id}`));
  const savedIds = new Set(saved.map((s) => `${s.k}|${s.part}`));
  const rename = new Map();
  const out = saved.map((s) => {
    if (!String(s.k).startsWith('g:') || have.has(`${s.k}|${s.part}`)) return s;
    const nm = norm(String(s.k).slice(2));
    const hit = asg.find((a) => a.part_id === s.part && !savedIds.has(`${asgKey(a)}|${a.part_id}`) && (
      (a.user_id && [people.get(a.user_id)?.real_name, people.get(a.user_id)?.display_name].some((x) => x && norm(x) === nm)) ||
      (a.ringer_id && norm(ringers.find((r) => r.id === a.ringer_id)?.name) === nm)));
    if (!hit) return s;
    const k = asgKey(hit);
    savedIds.add(`${k}|${s.part}`);
    rename.set(`${s.k}|${s.part}`, `${k}|${s.part}`);
    return { ...s, k };
  });
  if (!rename.size) return out;
  return out.map((s) => ({ ...s, ...(s.pair && rename.has(s.pair) ? { pair: rename.get(s.pair) } : {}), ...(s.onTable && rename.has(s.onTable) ? { onTable: rename.get(s.onTable) } : {}) }));
}
