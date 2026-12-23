// 核心：連線、登入狀態、共用介面元件、路由
import { perms, twParts, twWeekday, ROLE_LABEL, linkErrorFromUrl, authErrorFromUrl } from './logic.js';

const cfg = window.HUAXIA_CONFIG || {};
// 示範模式已從正式網站移除（2026-10-24）；只有另外準備的離線測試版會設定 HUAXIA_DEMO 並附上假資料
export const DEMO = window.HUAXIA_DEMO === true;

export let sb = null;

// 連結 Discord 失敗回來時要顯示的說明；先讀走並清掉網址，Supabase 才會照常讀出原本的登入
export let linkError = null;
export let authError = null;  // Discord 登入失敗的原因，顯示在登入頁

// 示範模式的身分切換
export const DEMO_ROLES = {
  admin: { label: '社長（管理員）', roles: ['admin', 'member'] },
  officer: { label: '幹部', roles: ['officer', 'member'] },
  leader: { label: '組長', roles: ['leader', 'member'] },
  member: { label: '一般社員', roles: ['member'] },
  newbie: { label: '教學班學員', roles: ['newbie', 'member'] },
  ringer: { label: '槍手（外校支援）', roles: ['ringer'] },
};
export function demoAs() { try { return sessionStorage.getItem('demo-as') || 'admin'; } catch { return 'admin'; } }
export async function connect() {
  if (DEMO) { sb = (await import('./mock.js')).createMock(); return true; }
  if (!cfg.url || !cfg.anonKey) return false;
  linkError = linkErrorFromUrl(location.search, location.hash);
  if (linkError) history.replaceState(null, '', location.pathname + '#/me');
  else if ((authError = authErrorFromUrl(location.search, location.hash))) { console.log('auth error', location.search, location.hash); history.replaceState(null, '', location.pathname); }
  const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm');
  sb = createClient(cfg.url, cfg.anonKey);
  return true;
}

// ---------- 狀態 ----------
export const state = {
  session: null, profile: null, roles: [], p: perms([]),
  semester: null, semesters: [], settings: {}, calendars: [], people: new Map(), unread: 0,
};

export async function loadMe() {
  const uid = state.session?.user?.id;
  const [{ data: profile }, { data: roles }] = await Promise.all([
    sb.from('profiles').select('*').eq('id', uid).maybeSingle(),
    sb.from('user_roles').select('role').eq('user_id', uid),
  ]);
  state.profile = profile;
  state.roles = (roles || []).map((r) => r.role);
  // 示範模式可以切換身分，看看不同人看到的畫面
  if (DEMO) { const as = demoAs(); if (as && DEMO_ROLES[as]) { state.roles = DEMO_ROLES[as].roles; if (!['admin', 'officer'].includes(as) && profile) profile.officer_title = ''; } }
  state.p = perms(state.roles, profile?.status === 'active');
  // 用 Email 登入但綁過 Discord、還沒有頭像的人：自動換成 DC 頭像
  if (profile && !profile.avatar_url) {
    const url = await discordAvatar();
    if (url && !(await sb.from('profiles').update({ avatar_url: url }).eq('id', uid)).error) profile.avatar_url = url;
  }
  if (profile?.avatar_url?.startsWith('data:') && !DEMO) moveInlineAvatar(profile);  // 不等它，避免拖慢開網站
}

// ---------- 頭像：存在 Storage「avatars」（公開），資料表只記網址 ----------
const AV_PUBLIC = '/storage/v1/object/public/avatars/';
export async function uploadAvatar(blob) {
  const path = `${me()}/${Date.now()}.jpg`;
  const { error } = await sb.storage.from('avatars').upload(path, blob, { contentType: 'image/jpeg', upsert: true });
  if (error) throw error;
  return sb.storage.from('avatars').getPublicUrl(path).data.publicUrl;
}
// 刪掉自己之前上傳的頭像檔（Discord 頭像、舊的內嵌圖不用刪）
export async function removeOldAvatar(url) {
  const i = String(url || '').indexOf(AV_PUBLIC);
  if (i >= 0) await sb.storage.from('avatars').remove([decodeURIComponent(url.slice(i + AV_PUBLIC.length).split('?')[0])]).catch(() => {});
}
// 以前直接存在資料表裡的頭像（data: 開頭）搬到 Storage；登入時自動做一次，失敗就下次再試
async function moveInlineAvatar(profile) {
  try {
    const blob = await (await fetch(profile.avatar_url)).blob();
    const url = await uploadAvatar(blob);
    if (!(await sb.from('profiles').update({ avatar_url: url }).eq('id', profile.id)).error) profile.avatar_url = url;
  } catch { /* 下次登入再試 */ }
}

// 已綁定的 Discord 帳號頭像網址；沒有綁就回傳 null
export async function discordAvatar() {
  const ids = (await sb.auth.getUserIdentities?.().catch(() => null))?.data?.identities || [];
  const d = ids.find((i) => i.provider === 'discord');
  return d?.identity_data?.avatar_url || null;
}

export async function loadShared() {
  const [sem, set, cal, people, roles] = await Promise.all([
    sb.from('semesters').select('*').order('starts_on', { ascending: false }),
    sb.from('settings').select('*'),
    sb.from('calendars').select('*').order('sort'),
    sb.from('profiles').select('id, display_name, real_name, section, sections, instruments, avatar_url, status, officer_title, school, grade'),
    sb.from('user_roles').select('*'),
  ]);
  state.semesters = sem.data || [];
  state.semester = state.semesters.find((s) => s.is_current) || state.semesters[0] || null;
  state.settings = Object.fromEntries((set.data || []).map((r) => [r.key, r.value]));
  state.calendars = cal.data || [];
  state.people = new Map((people.data || []).map((p) => [p.id, { ...p, roles: [] }]));
  for (const r of roles.data || []) state.people.get(r.user_id)?.roles.push(r.role);
}

export const me = () => state.session?.user?.id;
export const person = (id) => state.people.get(id);
export const nameOf = (id) => { const p = person(id); return p ? (p.display_name || p.real_name || '成員') : '—'; };
export const activePeople = () => [...state.people.values()].filter((p) => p.status === 'active');

// ---------- 小工具 ----------
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const $ = (s, root = document) => root.querySelector(s);
export const $$ = (s, root = document) => [...root.querySelectorAll(s)];
export function fmtDate(iso) { const t = twParts(iso); return `${t.month}/${t.day}（${twWeekday(iso)}）`; }
export function fmtTime(iso) { return twParts(iso).time; }
export function fmtRange(a, b) { return `${fmtDate(a)} ${fmtTime(a)}–${fmtTime(b)}`; }

export function avatar(id, size = 24) {
  const p = person(id); const n = nameOf(id);
  if (p?.avatar_url) return `<img class="av" style="width:${size}px;height:${size}px" src="${esc(p.avatar_url)}" alt="" referrerpolicy="no-referrer">`;
  return `<span class="av av-txt" style="width:${size}px;height:${size}px;font-size:${Math.round(size * 0.45)}px">${esc(n.slice(-2))}</span>`;
}
export const chipPerson = (id, extra = '') => `<span class="person ${extra}">${avatar(id, 20)}${esc(nameOf(id))}</span>`;
// 一個人的組別（可能好幾組）
export const secsOf = (u) => (u?.sections?.length ? u.sections : u?.section ? [u.section] : []);
export const mySecs = () => secsOf(state.profile);
export const sectionChip = (s) => s ? `<span class="sec sec-${esc(s)}">${esc(s)}</span>` : '';
export const roleChips = (roles) => roles.filter((r) => r !== 'member' && r !== 'leader').map((r) => `<span class="chip role-${r}">${ROLE_LABEL[r]}</span>`).join('');

// ---------- 外觀：system（跟隨系統）／light／dark，存在這台裝置 ----------
export function getTheme() { try { return localStorage.getItem('hx-theme') || 'system'; } catch { return 'system'; } }
export function setTheme(t) {
  try { if (t === 'system') localStorage.removeItem('hx-theme'); else localStorage.setItem('hx-theme', t); } catch { }
  if (t === 'system') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t;
  const color = { light: '#f7f5f2', dark: '#313338' }[t];
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => { if (color) { m.content = color; } else m.content = m.media.includes('light') ? '#f7f5f2' : '#313338'; });
}

// ---------- 配色：在「我的設定 → 外觀」選，存在這台裝置；空白＝原本的天藍 ----------
// a＝深色模式主色（淺），al＝淺色模式主色（深），b＝第二色（印章），t＝底色微調用的色調，k＝底色微調比例
export const PALETTES = [
  ['冷色', [
    ['', '天藍（原本）', { a: '#9ac5e5', al: '#3f7aa3', b: '#c98c9a', t: '#4a6f8a', k: '0%' }],
    ['violet', '紫羅蘭遐想', { a: '#b9a4e8', al: '#6b4fb3', b: '#e0a3c8', t: '#7a5fc9', k: '8%' }],
    ['mist', '霧藍', { a: '#a9bfd6', al: '#4d6a8a', b: '#c9b8a6', t: '#6a87a8', k: '8%' }],
    ['mint', '薄荷海鹽', { a: '#93d8c2', al: '#2a8a70', b: '#9ac5e5', t: '#4fb19d', k: '8%' }],
    ['lake', '湖水綠', { a: '#7fcfd4', al: '#1f7f86', b: '#edce7a', t: '#2f9aa1', k: '8%' }],
    ['lilac', '丁香灰紫', { a: '#c4b2cf', al: '#74608a', b: '#a9bfd6', t: '#8a7a96', k: '8%' }],
  ]],
  ['暖色', [
    ['rose', '玫瑰', { a: '#e3a6b5', al: '#a3566a', b: '#edce7a', t: '#c98c9a', k: '8%' }],
    ['coral', '珊瑚', { a: '#f0a58f', al: '#b0533a', b: '#edce7a', t: '#c0654a', k: '8%' }],
    ['amber', '琥珀金', { a: '#edce7a', al: '#8f6d12', b: '#c98c9a', t: '#b08a3a', k: '8%' }],
  ]],
  ['撞色', [
    ['berry', '莓果檸檬', { a: '#ec9cbc', al: '#b0406e', b: '#f0d65a', t: '#c04a7a', k: '10%' }],
    ['navy', '海軍與橘', { a: '#f2a66a', al: '#2a4677', b: '#e8833a', t: '#2a4677', k: '16%' }],
    ['forest', '森林與莓', { a: '#8fc79a', al: '#2f6e3e', b: '#d9668a', t: '#3b7a4a', k: '12%' }],
    ['grape', '葡萄與奶油', { a: '#c7a3e0', al: '#6a3d8f', b: '#f1e2b8', t: '#6a3d8f', k: '12%' }],
  ]],
  ['中性色', [
    ['mono', '黑白', { a: '#e6e6e6', al: '#1f1f1f', b: '#9a9a9a', t: '#808080', k: '10%' }],
    ['silver', '銀灰', { a: '#c8ced6', al: '#59616b', b: '#9aa3ad', t: '#9aa3ad', k: '8%' }],
    ['inklilac', '黑與丁香紫', { a: '#c9b3d9', al: '#2b2730', b: '#b49ac6', t: '#4a3f55', k: '10%' }],
    ['pearl', '珍珠白', { a: '#ece6dc', al: '#5f5a66', b: '#d9c9b0', t: '#b8b0c4', k: '6%' }],
    ['cocoa', '可可棕', { a: '#d4b08c', al: '#7a5234', b: '#c98c9a', t: '#8a5a3a', k: '10%' }],
    ['oat', '燕麥色', { a: '#ddd0b4', al: '#8a7350', b: '#b8c4a0', t: '#b8a27a', k: '10%' }],
    ['lime', '石灰色', { a: '#cfd2cc', al: '#5a5f58', b: '#a8ad9f', t: '#8a8f86', k: '8%' }],
    ['graphite', '石墨灰', { a: '#aab4be', al: '#3d454e', b: '#7f8a95', t: '#3d454e', k: '12%' }],
    ['taupe', '灰褐色', { a: '#cdb8b0', al: '#6e5a55', b: '#b39a92', t: '#7a6560', k: '10%' }],
    ['porcelain', '瓷白', { a: '#e3e9ec', al: '#4f6670', b: '#9fb7b3', t: '#a9bcc4', k: '6%' }],
  ]],
];
// 色票：由深到淺的細條紋
export const paletteStrip = (c) => [`color-mix(in srgb, ${c.al} 55%, #111)`, c.al, c.t, c.b, c.a, `color-mix(in srgb, ${c.a} 55%, #fff)`, `color-mix(in srgb, ${c.a} 25%, #fff)`, `color-mix(in srgb, ${c.t} 6%, #fbfbfb)`];
export function getPalette() { try { return localStorage.getItem('hx-palette') || ''; } catch { return ''; } }
export function setPalette(key) {
  const c = PALETTES.flatMap(([, list]) => list).find(([k]) => k === key)?.[2];
  const css = key && c ? `--pa:${c.a};--pa-l:${c.al};--pb:${c.b};--pt:${c.t};--pk:${c.k}` : '';
  try { if (css) { localStorage.setItem('hx-palette', key); localStorage.setItem('hx-palette-css', css); } else { localStorage.removeItem('hx-palette'); localStorage.removeItem('hx-palette-css'); } } catch { }
  const root = document.documentElement;
  ['--pa', '--pa-l', '--pb', '--pt', '--pk'].forEach((v) => root.style.removeProperty(v));
  if (css) { root.style.cssText += ';' + css; root.dataset.palette = key; } else delete root.dataset.palette;
}

// ---------- 通知 ----------
export function toast(msg, kind = '') {
  const t = $('#toast'); t.textContent = msg; t.className = `toast ${kind}`; t.hidden = false;
  clearTimeout(toast.h); toast.h = setTimeout(() => (t.hidden = true), Math.max(3200, msg.length * 90));
}
export function errText(e) {
  const m = e?.message || String(e || '');
  if (/row-level security|permission|violates/i.test(m)) return '你沒有這個操作的權限。';
  if (/Failed to fetch|NetworkError/i.test(m)) return '連不上伺服器，請檢查網路後再試。';
  if (/duplicate key/i.test(m)) return '這筆資料已經存在。';
  return m || '操作沒有成功，請再試一次。';
}
// 執行一個資料庫動作；失敗就跳出提示並回傳 null
// 曲目資料夾與裡面有哪些曲目（槍手只讀得到有自己曲目的）
export async function loadFolders() {
  const [f, i] = await Promise.all([sb.from('piece_folders').select('*').order('sort').order('created_at'), sb.from('piece_folder_items').select('folder_id,piece_id,sort')]);
  return { folders: f.data || [], items: i.data || [] };
}
export async function run(fn, ok) {
  try {
    const r = await fn();
    if (r?.error) throw r.error;
    if (ok) toast(ok, 'ok');
    return r ?? true;
  } catch (e) { console.warn(e); toast(errText(e), 'bad'); return null; }
}
// 同時讀好幾份資料，照順序回傳；任何一份讀不到就跳出提示並回傳 null（讀不到不能當成沒有資料時用）
export async function readAll(...queries) {
  const r = await run(async () => { const rs = await Promise.all(queries); return rs.find((x) => x.error) || { rows: rs.map((x) => x.data) }; });
  return r && r.rows;
}

// ---------- 表單對話框 ----------
// fields: [{ name, label, type: text|textarea|date|time|number|select|checks|url|email|toggle, options, value, required, hint, full }]
// only：['concerts',...] → 這個欄位只在 switchBy 欄位選到這些值時顯示；onChange(name, value, dialog) 讓頁面依選擇調整其他欄位
// validate(out)：送出前檢查，回傳錯誤訊息就跳提示並保留視窗（不會清掉已經填的內容）
export function formDialog({ title, fields, submit = '儲存', danger = null, switchBy = null, onChange = null, validate = null }) {
  return new Promise((resolve) => {
    const d = document.createElement('dialog');
    d.className = 'dlg';
    const field = (f) => {
      if (f.type === 'note') return `<p class="field full small muted" ${f.only ? `data-only="${f.only.join(' ')}"` : ''}>${esc(f.text)}</p>`;
      if (f.type === 'info') { const rows = f.rows.filter(([, val]) => val); return `<dl class="field full info-list">${rows.map(([k, val]) => `<dt>${esc(k)}</dt><dd>${esc(val)}</dd>`).join('') || `<dd class="muted">${esc(f.empty || '沒有資料')}</dd>`}</dl>`; }
      const id = `f-${f.name}`; const v = f.value ?? '';
      const req = f.required ? 'required' : '';
      let ctl;
      if (f.type === 'textarea') ctl = `<textarea id="${id}" name="${f.name}" ${req} rows="${f.rows || 4}">${esc(v)}</textarea>`;
      else if (f.type === 'select') ctl = `<select id="${id}" name="${f.name}" ${req}>${f.options.map(([k, l]) => `<option value="${esc(k)}" ${String(k) === String(v) ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
      else if (f.type === 'checks') ctl = `<div class="checks">${f.options.map(([k, l]) => k === null ? `<span class="checks-h">${esc(l)}</span>` : `<label class="check"><input type="checkbox" name="${f.name}" value="${esc(k)}" ${(v || []).includes(k) ? 'checked' : ''}><span>${esc(l)}</span></label>`).join('') || '<span class="muted">沒有可選的項目</span>'}</div>`;
      else if (f.type === 'order') ctl = `<ol class="order" data-order="${f.name}">${f.options.map(([k, l]) => `<li data-v="${esc(k)}"><span>${esc(l)}</span><button type="button" class="icon-btn" data-move="-1" aria-label="${esc(l)}往前">↑</button><button type="button" class="icon-btn" data-move="1" aria-label="${esc(l)}往後">↓</button></li>`).join('')}</ol>`;
      else if (f.type === 'photos') ctl = `<div class="photo-field" data-photos="${f.name}">
        <div class="photo-grid">${(v || []).map((u, i) => `<div class="ph-item" data-keep="${i}"><img src="${esc(u.url || '')}" alt=""><button type="button" class="ph-x" aria-label="移除這張">✕</button></div>`).join('')}</div>
        <label class="btn sm ph-add"><input type="file" accept="image/*" multiple hidden>＋ 加照片</label></div>`;
      else if (f.type === 'toggle') ctl = `<label class="check"><input type="checkbox" id="${id}" name="${f.name}" ${v ? 'checked' : ''}><span>${esc(f.text || '')}</span></label>`;
      else ctl = `<input id="${id}" name="${f.name}" type="${f.type || 'text'}" value="${esc(v)}" ${req} ${f.min != null ? `min="${f.min}"` : ''} ${f.step ? `step="${f.step}"` : ''} placeholder="${esc(f.placeholder || '')}">`;
      return `<div class="field ${f.full ? 'full' : ''}" ${f.only ? `data-only="${f.only.join(' ')}"` : ''}><label for="${id}">${esc(f.label)}</label>${ctl}${f.hint ? `<small>${esc(f.hint)}</small>` : ''}</div>`;
    };
    d.innerHTML = `<form method="dialog" class="dlg-body">
      <header><h2>${esc(title)}</h2><button type="button" class="icon-btn" data-x aria-label="關閉">✕</button></header>
      <div class="fields">${fields.map(field).join('')}</div>
      <footer>${danger ? `<button type="button" class="btn danger-ghost" data-danger>${esc(danger)}</button>` : ''}<span class="sp"></span>
        <button type="button" class="btn ghost" data-x>取消</button><button class="btn pri" type="submit">${esc(submit)}</button></footer></form>`;
    document.body.append(d);
    const close = (val) => { d.close(); d.remove(); resolve(val); };
    d.querySelectorAll('[data-x]').forEach((b) => (b.onclick = () => close(null)));
    d.addEventListener('cancel', (e) => { e.preventDefault(); close(null); });
    let armed = false;
    d.querySelector('[data-danger]')?.addEventListener('click', (e) => {
      if (!armed) { armed = true; e.target.textContent = `確定${danger}？`; return; }
      close({ __danger: true });
    });
    d.querySelector('form').addEventListener('submit', (e) => {
      e.preventDefault();
      const out = {};
      for (const f of fields) {
        if (f.type === 'note' || f.type === 'info') continue;
        if (f.type === 'photos') { const box = d.querySelector(`[data-photos="${f.name}"]`); out[f.name] = { keep: [...box.querySelectorAll('[data-keep]:not(.del)')].map((x) => (f.value || [])[+x.dataset.keep].path), files: (box._files || []).filter(Boolean) }; continue; }
        if (f.type === 'order') { out[f.name] = [...d.querySelectorAll(`[data-order="${f.name}"] > li`)].map((x) => x.dataset.v); continue; }
        if (f.type === 'checks') out[f.name] = [...d.querySelectorAll(`input[name="${f.name}"]:checked`)].map((x) => x.value);
        else if (f.type === 'toggle') out[f.name] = d.querySelector(`[name="${f.name}"]`).checked;
        else { const val = d.querySelector(`[name="${f.name}"]`).value.trim(); out[f.name] = f.type === 'number' ? (val === '' ? null : Number(val)) : val; }
      }
      const bad = validate?.(out);
      if (bad) { toast(bad, 'bad'); return; }
      close(out);
    });
    const sync = () => {
      if (!switchBy) return;
      const cur = d.querySelector(`[name="${switchBy}"]`)?.value;
      d.querySelectorAll('[data-only]').forEach((el) => { el.hidden = !el.dataset.only.split(' ').includes(cur); });
    };
    d.addEventListener('change', (e) => { if (e.target.name) onChange?.(e.target.name, e.target.value, d); sync(); });
    sync();
    // 排順序：↑↓ 跟隔壁對調，焦點留在按的那顆，可以連著按
    d.querySelectorAll('[data-order]').forEach((list) => list.addEventListener('click', (e) => {
      const b = e.target.closest('[data-move]'); if (!b) return;
      const li = b.closest('li'), up = b.dataset.move === '-1', to = up ? li.previousElementSibling : li.nextElementSibling;
      if (!to) return;
      if (up) to.before(li); else to.after(li);
      b.focus();
    }));
    d.querySelectorAll('[data-photos]').forEach((box) => {
      box._files = [];
      const max = 9, count = () => box.querySelectorAll('.ph-item:not(.del)').length;
      box.addEventListener('click', (e) => {
        const x = e.target.closest('.ph-x'); if (!x) return;
        const it = x.closest('.ph-item');
        if (it.dataset.new != null) { box._files[+it.dataset.new] = null; it.remove(); } else it.classList.toggle('del');
      });
      box.querySelector('input[type=file]').addEventListener('change', (e) => {
        for (const file of e.target.files) {
          if (!file.type.startsWith('image/')) continue;
          if (count() >= max) { toast(`一則最多 ${max} 張照片`, 'bad'); break; }
          const i = box._files.push(file) - 1;
          box.querySelector('.photo-grid').insertAdjacentHTML('beforeend', `<div class="ph-item" data-new="${i}"><img src="${URL.createObjectURL(file)}" alt=""><button type="button" class="ph-x" aria-label="移除這張">✕</button></div>`);
        }
        e.target.value = '';
      });
    });
    d.showModal();
    d.querySelector('input,textarea,select')?.focus();
  });
}

// 兩段式刪除按鈕：第一次按變成「確定？」
export function armDelete(btn, label = '確定刪除？') {
  if (btn.dataset.armed) return true;
  btn.dataset.armed = '1'; const old = btn.textContent; btn.textContent = label;
  setTimeout(() => { if (btn.isConnected) { delete btn.dataset.armed; btn.textContent = old; } }, 3000);
  return false;
}

// ---------- 路由 ----------
const routes = [];
export function route(pattern, view) { routes.push({ re: new RegExp('^' + pattern.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$'), view }); }
export function go(path) { location.hash = '#' + path; }
export async function render() {
  const path = location.hash.replace(/^#/, '') || '/';
  const main = $('#main');
  for (const r of routes) {
    const m = path.match(r.re);
    if (!m) continue;
    main.setAttribute('aria-busy', 'true');
    try {
      const html = await r.view(m.groups || {}, main);
      if (typeof html === 'string') main.innerHTML = html;
    } catch (e) {
      console.error(e);
      main.innerHTML = `<div class="empty"><b>這頁載入失敗</b><p>${esc(errText(e))}</p><button class="btn" onclick="location.reload()">重新整理</button></div>`;
    }
    main.removeAttribute('aria-busy');
    document.dispatchEvent(new CustomEvent('routed', { detail: path }));
    return;
  }
  main.innerHTML = `<div class="empty"><b>找不到這一頁</b><p><a href="#/">回首頁</a></p></div>`;
}
export const rerender = () => render();

// 頁面標頭
export function pageHead(title, sub = '', actions = '') {
  return `<header class="page-head"><div><h1>${esc(title)}</h1>${sub ? `<p class="sub">${sub}</p>` : ''}</div>${actions ? `<div class="actions">${actions}</div>` : ''}</header>`;
}
export const empty = (title, body = '', action = '') => `<div class="empty"><b>${esc(title)}</b>${body ? `<p>${body}</p>` : ''}${action}</div>`;
