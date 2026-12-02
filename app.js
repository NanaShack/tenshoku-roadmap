/* 転職ロードマップ — 転職情報のまとめ & 転職までのロードマップ PWA
 * データはこの端末（localStorage）に保存し、非公開の GitHub リポジトリと同期します。
 * データリポジトリのファイル構成（詳しくはデータリポジトリの CLAUDE.md）:
 *   data/policy.json        方針・学ぶ順番・目標日
 *   data/roadmap.json       時期ごとのチェックリスト
 *   data/info/<id>.json     転職情報カード（求人・資格・作品・本・面接ネタ・メモ）
 *   data/log/<id>.json      相談ログ（Claude と話した内容の記録）
 */
'use strict';

/* ================= utilities ================= */
const $ = (s, r = document) => r.querySelector(s);
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (['value', 'checked', 'disabled', 'selected', 'placeholder', 'rows', 'title', 'type', 'href'].includes(k)) el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat(Infinity)) {
    if (k == null || k === false) continue;
    el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  }
  return el;
}
const uid = (p = '') => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
const lsGet = (k, d) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { toast('保存できませんでした（容量不足？）'); } };
const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const ym = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
function toast(msg, ms = 2200) {
  const el = $('#toast'); el.textContent = msg; el.classList.add('show');
  clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('show'), ms);
}
// テキスト中の URL をリンクにする（HTML は使わない）
function richText(text) {
  const out = []; const re = /https?:\/\/[^\s)）」]+/g; let i = 0, m;
  const s = String(text || '');
  while ((m = re.exec(s))) { out.push(s.slice(i, m.index), h('a', { href: m[0], target: '_blank', rel: 'noopener' }, m[0])); i = m.index + m[0].length; }
  out.push(s.slice(i));
  return h('div', { class: 'rich' }, out);
}

/* ================= constants ================= */
const LS_FILES = 'tr.files', LS_CFG = 'tr.cfg', LS_PREFS = 'tr.prefs';
const P_POLICY = 'data/policy.json', P_ROADMAP = 'data/roadmap.json';
const CATS = {
  job:       { label: '求人・企業', icon: '🏢', statuses: ['気になる', '応募予定', '応募済み', '面接中', '内定', '見送り'] },
  cert:      { label: '資格',       icon: '📜', statuses: ['検討中', '予定', '勉強中', '合格', '見送り'] },
  work:      { label: '作品',       icon: '🛠️', statuses: ['アイデア', '制作中', '公開済み'] },
  book:      { label: '本・教材',   icon: '📚', statuses: ['候補', '購入予定', '読書中', '読了'] },
  interview: { label: '面接ネタ',   icon: '🎤', statuses: ['メモ', '整理中', '話せる'] },
  memo:      { label: 'メモ',       icon: '📝', statuses: [] },
};
const TABS = [
  { id: 'roadmap', label: 'ロードマップ', icon: '🗺️' },
  { id: 'info', label: '転職情報', icon: '🗂️' },
  { id: 'log', label: '相談ログ', icon: '💬' },
  { id: 'policy', label: '方針', icon: '🧭' },
  { id: 'settings', label: '設定', icon: '⚙️' },
];

/* ================= local store ================= */
// files[path] = { data, sha, dirty, deleted, v }
const Store = {
  files: lsGet(LS_FILES, {}),
  persistNow() { lsSet(LS_FILES, this.files); },
  get(path) { const f = this.files[path]; return f && !f.deleted ? f.data : null; },
  put(path, data) {
    data.updatedAt = Date.now();
    const f = this.files[path] || { sha: null, v: 0 };
    this.files[path] = { ...f, data, dirty: true, deleted: false, v: (f.v || 0) + 1 };
    this.persistNow(); scheduleSync(); paintSyncPill();
  },
  remove(path) {
    const f = this.files[path]; if (!f) return;
    if (!f.sha) delete this.files[path]; else { f.deleted = true; f.dirty = false; f.v = (f.v || 0) + 1; }
    this.persistNow(); scheduleSync(); paintSyncPill();
  },
  list(prefix) {
    return Object.entries(this.files)
      .filter(([p, f]) => p.startsWith(prefix) && p.endsWith('.json') && !f.deleted && f.data && typeof f.data === 'object')
      .map(([p, f]) => ({ path: p, data: f.data }));
  },
  pendingCount() { return Object.values(this.files).filter((f) => f.dirty || f.deleted).length; },
  hasData() { return Object.keys(this.files).some((p) => p.startsWith('data/')); },
};
const prefs = Object.assign({ tab: 'roadmap', theme: 'auto', infoCat: 'all', showDone: true }, lsGet(LS_PREFS, {}));
const savePrefs = () => lsSet(LS_PREFS, prefs);
const applyTheme = () => {
  if (prefs.theme === 'auto') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.setAttribute('data-theme', prefs.theme);
};

/* ================= GitHub sync ================= */
let ghCfg = lsGet(LS_CFG, null); // { owner, repo, branch, token }
const sync = { state: 'local', msg: '', running: false, again: false };

async function gh(path, opts = {}) {
  const res = await fetch(`https://api.github.com/repos/${ghCfg.owner}/${ghCfg.repo}/${path}`, {
    method: opts.method || 'GET', cache: 'no-store',
    headers: {
      Authorization: `Bearer ${ghCfg.token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28',
      ...(opts.body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  if (!res.ok) {
    let m = ''; try { m = (await res.json()).message; } catch {}
    const e = new Error(`GitHub ${res.status}: ${m}`); e.status = res.status; throw e;
  }
  return res.status === 204 ? null : res.json();
}
const b64ToUtf8 = (b64) => new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\s/g, '')), (c) => c.charCodeAt(0)));

function setSync(state, msg = '') { sync.state = state; sync.msg = msg; paintSyncPill(); }
function paintSyncPill() {
  const el = $('#syncpill'); if (!el) return;
  const labels = { local: '未設定', synced: '同期済み', pending: '未同期', syncing: '同期中…', error: '同期エラー' };
  let st = sync.state;
  if (st === 'synced' && Store.pendingCount()) st = 'pending';
  el.className = 'sync-pill ' + st; el.title = sync.msg || labels[st];
  el.replaceChildren(h('span', { class: 'dot' }), labels[st]);
}
const scheduleSync = debounce(() => runSync(), 5000);

// 同じ id を持つものを updatedAt の新しい方で合わせる（deleted も含めて比較）
function mergeById(a = [], b = [], mergeChild) {
  const map = new Map(); const order = [];
  for (const x of [...a, ...b]) {
    if (!x || !x.id) continue;
    if (!map.has(x.id)) { map.set(x.id, x); order.push(x.id); continue; }
    const cur = map.get(x.id);
    const newer = (x.updatedAt || 0) > (cur.updatedAt || 0) ? x : cur;
    const older = newer === x ? cur : x;
    map.set(x.id, mergeChild ? { ...newer, items: mergeById(older.items, newer.items) } : newer);
  }
  return order.map((id) => map.get(id));
}
function mergeRoadmap(remote, local) {
  return { ...remote, phases: mergeById(remote?.phases, local?.phases, true), updatedAt: Math.max(remote?.updatedAt || 0, local?.updatedAt || 0) };
}

async function runSync({ manual = false } = {}) {
  if (!ghCfg?.token) { setSync('local'); return; }
  if (sync.running) { sync.again = true; return; }
  if (!navigator.onLine) { setSync('error', 'オフラインです'); return; }
  sync.running = true; setSync('syncing');
  let changed = false;
  try {
    const ref = await gh(`git/ref/heads/${encodeURIComponent(ghCfg.branch)}`);
    const headSha = ref.object.sha;
    const commit = await gh(`git/commits/${headSha}`);
    const tree = await gh(`git/trees/${commit.tree.sha}?recursive=1`);
    const remote = {};
    for (const t of tree.tree) if (t.type === 'blob' && t.path.startsWith('data/') && t.path.endsWith('.json')) remote[t.path] = t.sha;
    const fetchJson = async (sha) => JSON.parse(b64ToUtf8((await gh(`git/blobs/${sha}`)).content));
    const F = Store.files;

    // ---- pull ----
    for (const [path, sha] of Object.entries(remote)) {
      const local = F[path];
      if (local && local.sha === sha) continue;
      let data;
      try { data = await fetchJson(sha); } catch (e) { console.warn('JSON を読めませんでした', path, e); continue; }
      changed = true;
      if (!local || (!local.dirty && !local.deleted) || local.deleted) {
        F[path] = { data, sha, dirty: false, deleted: false, v: (local?.v || 0) + 1 };
      } else if (path === P_ROADMAP) {
        F[path] = { data: mergeRoadmap(data, local.data), sha, dirty: true, deleted: false, v: (local.v || 0) + 1 };
      } else if ((data.updatedAt || 0) > (local.data.updatedAt || 0)) {
        F[path] = { data, sha, dirty: false, deleted: false, v: (local.v || 0) + 1 }; // 新しい方（リモート）を採用
      } else {
        local.sha = sha; // 手元の方が新しい → 手元を push
      }
    }
    for (const [path, f] of Object.entries(F)) {
      if (!path.startsWith('data/') || remote[path]) continue;
      if (f.sha) { // 以前は同期済み → 他で削除された
        if (f.dirty && !f.deleted) f.sha = null; else { delete F[path]; changed = true; }
      } else if (f.deleted) delete F[path];
    }

    // ---- push ----
    const changes = Object.entries(F).filter(([p, f]) => p.startsWith('data/') && (f.dirty || (f.deleted && remote[p])));
    if (changes.length) {
      const snap = Object.fromEntries(changes.map(([p, f]) => [p, f.v]));
      const entries = changes.map(([p, f]) => f.deleted
        ? { path: p, mode: '100644', type: 'blob', sha: null }
        : { path: p, mode: '100644', type: 'blob', content: JSON.stringify(f.data, null, 2) + '\n' });
      const newTree = await gh('git/trees', { method: 'POST', body: { base_tree: commit.tree.sha, tree: entries } });
      const host = /iPhone|iPad|Android/.test(navigator.userAgent) ? 'スマホ' : 'PC';
      const newCommit = await gh('git/commits', { method: 'POST', body: { message: `アプリ: ${changes.length}件を更新（${host}）`, tree: newTree.sha, parents: [headSha] } });
      try {
        await gh(`git/refs/heads/${encodeURIComponent(ghCfg.branch)}`, { method: 'PATCH', body: { sha: newCommit.sha } });
      } catch (e) {
        if (e.status === 422 || e.status === 409) { sync.again = true; throw Object.assign(new Error('retry'), { retry: true }); }
        throw e;
      }
      const after = await gh(`git/trees/${newTree.sha}?recursive=1`);
      const shaMap = Object.fromEntries(after.tree.filter((t) => t.type === 'blob').map((t) => [t.path, t.sha]));
      for (const [p] of changes) {
        const f = F[p]; if (!f) continue;
        if (f.deleted) { if (f.v === snap[p]) delete F[p]; else f.sha = null; continue; }
        f.sha = shaMap[p] || f.sha;
        if (f.v === snap[p]) f.dirty = false;
      }
    }
    Store.persistNow();
    setSync('synced', '最終同期 ' + new Date().toLocaleTimeString('ja-JP'));
    if (manual) toast('同期しました');
  } catch (e) {
    Store.persistNow();
    if (!e.retry) {
      console.error(e);
      const msg = e.status === 401 ? 'トークンが無効です' : e.status === 404 ? 'リポジトリが見つかりません（名前・権限を確認）'
        : e.status === 403 ? '権限が足りません（Contents の読み書き権限が必要）' : e.status === 409 ? 'リポジトリが空です' : e.message;
      setSync('error', msg);
      if (manual) toast('同期エラー: ' + msg, 4000);
    }
  } finally {
    sync.running = false;
    if (changed) render();
    if (sync.again) { sync.again = false; setTimeout(() => runSync(), 500); }
  }
}

/* ================= modal form ================= */
// fields: [{ key, label, type: 'text'|'textarea'|'select'|'date'|'month'|'url'|'lines', options, placeholder, rows }]
function openForm({ title, fields, value = {}, onSave, onDelete, saveLabel = '保存' }) {
  const m = $('#modal');
  const inputs = {};
  const body = fields.map((f) => {
    let input;
    const v = f.type === 'lines' ? (value[f.key] || []).join('\n') : (value[f.key] ?? '');
    if (f.type === 'textarea' || f.type === 'lines') input = h('textarea', { rows: f.rows || 4, value: v, placeholder: f.placeholder || (f.type === 'lines' ? '1行に1つ' : '') });
    else if (f.type === 'select') input = h('select', {}, f.options.map(([val, lab]) => h('option', { value: val, selected: val === v }, lab)));
    else input = h('input', { type: f.type || 'text', value: v, placeholder: f.placeholder || '' });
    inputs[f.key] = input;
    return h('label', { class: 'field' }, h('span', {}, f.label), input, f.hint ? h('small', {}, f.hint) : null);
  });
  const close = () => { m.hidden = true; m.replaceChildren(); document.body.classList.remove('modal-open'); };
  const save = () => {
    const out = { ...value };
    for (const f of fields) {
      const raw = inputs[f.key].value;
      out[f.key] = f.type === 'lines' ? raw.split('\n').map((s) => s.trim()).filter(Boolean) : raw.trim();
    }
    if (onSave(out) !== false) close();
  };
  m.replaceChildren(h('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true' },
    h('div', { class: 'sheet-head' }, h('h2', {}, title), h('button', { class: 'icon-btn', onclick: close, title: '閉じる' }, '✕')),
    h('div', { class: 'sheet-body' }, body),
    h('div', { class: 'sheet-foot' },
      onDelete ? h('button', { class: 'btn danger', onclick: () => { if (confirm('削除しますか？')) { onDelete(); close(); } } }, '削除') : h('span'),
      h('div', { class: 'row' }, h('button', { class: 'btn', onclick: close }, 'キャンセル'), h('button', { class: 'btn primary', onclick: save }, saveLabel)))));
  m.onclick = (e) => { if (e.target === m) close(); };
  m.hidden = false; document.body.classList.add('modal-open');
  const first = m.querySelector('input, textarea'); if (first && !/iPhone|Android/.test(navigator.userAgent)) first.focus();
}
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#modal').hidden) { $('#modal').hidden = true; document.body.classList.remove('modal-open'); } });

/* ================= model helpers ================= */
const policy = () => Store.get(P_POLICY) || {};
const roadmap = () => { const r = Store.get(P_ROADMAP) || {}; r.phases = Array.isArray(r.phases) ? r.phases : []; return r; };
const livePhases = () => roadmap().phases.filter((p) => !p.deleted);
const liveItems = (p) => (p.items || []).filter((i) => !i.deleted);
function saveRoadmap(mutator) {
  const r = structuredClone(roadmap());
  mutator(r);
  Store.put(P_ROADMAP, r); render();
}
function phaseStatus(p, now = ym()) {
  if (p.start && now < p.start) return 'future';
  if (p.end && now > p.end) return 'past';
  if (!p.start && !p.end) return 'future';
  return 'current';
}
function progressOf(items) { const done = items.filter((i) => i.done).length; return { done, total: items.length, pct: items.length ? Math.round(done / items.length * 100) : 0 }; }
function daysUntil(dateStr) {
  if (!dateStr) return null;
  const t = new Date(dateStr + 'T00:00:00'); const n = new Date(todayStr() + 'T00:00:00');
  return Math.round((t - n) / 86400000);
}
// 「名前 | URL」の行 ⇔ [{title, url}]
const shortUrl = (u) => u.replace(/^https?:\/\//, '').replace(/\/$/, '');
const linksToText = (links) => (links || []).map((l) => l.title && l.title !== l.url && l.title !== shortUrl(l.url) ? `${l.title} | ${l.url}` : l.url).join('\n');
function textToLinks(text) {
  return String(text || '').split('\n').map((s) => s.trim()).filter(Boolean).map((line) => {
    const m = line.match(/https?:\/\/\S+/); if (!m) return null;
    const title = line.replace(m[0], '').replace(/[|｜]/g, '').trim();
    return { title: title || shortUrl(m[0]), url: m[0] };
  }).filter(Boolean);
}
function linkChips(links) {
  if (!links?.length) return null;
  return h('div', { class: 'links' }, links.map((l) => h('a', { href: l.url, target: '_blank', rel: 'noopener', class: 'link-chip', onclick: (e) => e.stopPropagation() }, '📱 ', l.title || l.url)));
}
const LINKS_FIELD = { key: 'linksText', label: '使うアプリ・教材のURL', type: 'textarea', rows: 3, placeholder: '1行に1つ「名前 | URL」\n例：簿記3級 30日 | https://nanashack.github.io/boki3/', hint: 'URLだけでもOK。押すと別タブで開きます。' };
const fmtDate = (s) => { if (!s) return ''; const [y, m, d] = s.split('-'); return d ? `${y}年${+m}月${+d}日` : m ? `${y}年${+m}月` : `${y}年`; };

/* ================= views ================= */
function bar(pct) { return h('div', { class: 'bar' }, h('div', { style: `width:${pct}%` })); }
function emptyState() {
  return h('div', { class: 'empty' },
    h('p', { class: 'big' }, '🗺️'),
    h('p', {}, 'まだデータがありません。'),
    ghCfg?.token ? h('p', {}, '同期中か、データリポジトリが空です。右上の表示をタップすると同期します。')
      : h('p', {}, '⚙️ 設定 で、データ用リポジトリと同期してください。'),
    !ghCfg?.token ? h('button', { class: 'btn primary', onclick: () => go('settings') }, '設定を開く') : null);
}

function viewRoadmap() {
  const pol = policy(); const phases = livePhases();
  if (!phases.length && !pol.goal) return emptyState();
  const all = phases.flatMap(liveItems); const pr = progressOf(all);
  const left = daysUntil(pol.targetDate);
  const cur = phases.find((p) => phaseStatus(p) === 'current') || phases.find((p) => progressOf(liveItems(p)).pct < 100);
  const next = cur ? liveItems(cur).filter((i) => !i.done).slice(0, 3) : [];

  const hero = h('section', { class: 'hero' },
    h('div', { class: 'hero-row' },
      h('div', {}, h('div', { class: 'muted small' }, pol.targetLabel || '転職まで'),
        left != null ? h('div', { class: 'count' }, left >= 0 ? [h('b', {}, left.toLocaleString()), ' 日'] : '目標日を過ぎました') : h('div', { class: 'count' }, '—')),
      h('div', { class: 'ring', style: `--p:${pr.pct}` }, h('span', {}, pr.pct + '%'))),
    bar(pr.pct),
    h('div', { class: 'muted small' }, `全体 ${pr.done} / ${pr.total} 項目完了`),
    cur ? h('div', { class: 'next' },
      h('div', { class: 'small' }, '今の時期：', h('b', {}, cur.title)),
      next.length ? h('ul', {}, next.map((i) => h('li', {}, '▢ ', i.text, linkChips(i.links)))) : h('div', { class: 'small' }, 'この時期の項目はすべて完了 🎉')) : null);

  const list = phases.map((p) => {
    const items = liveItems(p); const st = phaseStatus(p); const ppr = progressOf(items);
    const shown = prefs.showDone ? items : items.filter((i) => !i.done);
    return h('section', { class: `phase ${st}` + (ppr.total && ppr.pct === 100 ? ' complete' : ''), id: 'ph-' + p.id },
      h('div', { class: 'phase-head', onclick: () => editPhase(p) },
        h('div', {}, h('div', { class: 'period' }, p.period || [fmtDate(p.start), fmtDate(p.end)].filter(Boolean).join('〜'),
          st === 'current' ? h('span', { class: 'badge' }, 'いまここ') : null),
          h('h3', {}, p.title)),
        h('div', { class: 'phase-pct' }, ppr.total ? `${ppr.done}/${ppr.total}` : '')),
      ppr.total ? bar(ppr.pct) : null,
      p.note ? h('p', { class: 'muted small' }, p.note) : null,
      linkChips(p.links),
      h('ul', { class: 'items' }, shown.map((i) => h('li', { class: i.done ? 'done' : '' },
        h('input', { type: 'checkbox', checked: !!i.done, 'aria-label': i.text, onchange: (e) => toggleItem(p.id, i.id, e.target.checked) }),
        h('div', { class: 'item-body', onclick: () => editItem(p, i) },
          h('div', {}, i.text),
          i.note ? h('div', { class: 'muted small' }, i.note) : null,
          linkChips(i.links),
          i.done && i.doneAt ? h('div', { class: 'muted tiny' }, '✓ ' + fmtDate(i.doneAt)) : null)))),
      h('button', { class: 'link-btn', onclick: () => editItem(p, null) }, '＋ 項目を追加'));
  });

  return h('div', { class: 'view' }, hero,
    h('div', { class: 'toolbar' },
      h('h2', {}, '時期ごとのロードマップ'),
      h('label', { class: 'switch small' }, h('input', { type: 'checkbox', checked: prefs.showDone, onchange: (e) => { prefs.showDone = e.target.checked; savePrefs(); render(); } }), '完了も表示')),
    list,
    h('button', { class: 'btn wide', onclick: () => editPhase(null) }, '＋ 時期を追加'));
}
function toggleItem(pid, iid, done) {
  saveRoadmap((r) => {
    const it = r.phases.find((p) => p.id === pid)?.items.find((i) => i.id === iid); if (!it) return;
    it.done = done; it.doneAt = done ? todayStr() : null; it.updatedAt = Date.now();
  });
  if (done) toast('おつかれさま！ ✓');
}
function editItem(p, i) {
  openForm({
    title: i ? '項目を編集' : `「${p.title}」に項目を追加`,
    value: { ...(i || {}), linksText: linksToText(i?.links) },
    fields: [
      { key: 'text', label: 'やること' },
      { key: 'note', label: 'メモ', type: 'textarea', rows: 3 },
      LINKS_FIELD,
      ...(i?.done ? [{ key: 'doneAt', label: '完了日', type: 'date' }] : []),
    ],
    onSave: (v) => {
      if (!v.text) { toast('やることを入力してください'); return false; }
      v.links = textToLinks(v.linksText); delete v.linksText;
      saveRoadmap((r) => {
        const ph = r.phases.find((x) => x.id === p.id); if (!ph) return;
        ph.items ||= [];
        if (i) Object.assign(ph.items.find((x) => x.id === i.id), v, { updatedAt: Date.now() });
        else ph.items.push({ id: uid('i'), text: v.text, note: v.note, links: v.links, done: false, doneAt: null, updatedAt: Date.now() });
      });
    },
    onDelete: i ? () => saveRoadmap((r) => {
      const it = r.phases.find((x) => x.id === p.id)?.items.find((x) => x.id === i.id);
      if (it) { it.deleted = true; it.updatedAt = Date.now(); }
    }) : null,
  });
}
function editPhase(p) {
  openForm({
    title: p ? '時期を編集' : '時期を追加',
    value: { ...(p || {}), linksText: linksToText(p?.links) },
    fields: [
      { key: 'title', label: 'タイトル', placeholder: '例：JavaScriptの土台' },
      { key: 'start', label: '開始（年月）', type: 'month' },
      { key: 'end', label: '終了（年月）', type: 'month' },
      { key: 'period', label: '期間の表示', placeholder: '例：2027年3月〜6月（空欄なら開始〜終了）' },
      { key: 'note', label: 'メモ', type: 'textarea', rows: 3 },
      { ...LINKS_FIELD, label: 'この時期に使うアプリ・教材のURL' },
    ],
    onSave: (v) => {
      if (!v.title) { toast('タイトルを入力してください'); return false; }
      v.links = textToLinks(v.linksText); delete v.linksText;
      saveRoadmap((r) => {
        if (p) Object.assign(r.phases.find((x) => x.id === p.id), v, { updatedAt: Date.now() });
        else r.phases.push({ id: uid('p'), ...v, items: [], updatedAt: Date.now() });
        r.phases.sort((a, b) => (a.start || '9999').localeCompare(b.start || '9999'));
      });
    },
    onDelete: p ? () => saveRoadmap((r) => { const x = r.phases.find((y) => y.id === p.id); x.deleted = true; x.updatedAt = Date.now(); }) : null,
  });
}

function viewInfo() {
  const cards = Store.list('data/info/').map((x) => x.data);
  const q = (viewInfo.q || '').toLowerCase();
  const cat = prefs.infoCat;
  const filtered = cards
    .filter((c) => cat === 'all' || c.category === cat)
    .filter((c) => !q || [c.title, c.body, c.status, ...(c.tags || [])].join(' ').toLowerCase().includes(q))
    .sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || (b.updatedAt || 0) - (a.updatedAt || 0));
  const count = (k) => cards.filter((c) => k === 'all' || c.category === k).length;
  const chips = h('div', { class: 'chips' },
    [['all', 'すべて', '']].concat(Object.entries(CATS).map(([k, v]) => [k, v.label, v.icon]))
      .map(([k, lab, ic]) => h('button', { class: 'chip' + (cat === k ? ' on' : ''), onclick: () => { prefs.infoCat = k; savePrefs(); render(); } }, ic ? ic + ' ' : '', lab, h('span', { class: 'n' }, count(k)))));
  const search = h('input', { type: 'search', class: 'search', placeholder: '検索', value: viewInfo.q || '' });
  search.addEventListener('input', debounce(() => { viewInfo.q = search.value; render(); setTimeout(() => { const s = $('.search'); s?.focus(); s?.setSelectionRange(s.value.length, s.value.length); }); }, 250));
  return h('div', { class: 'view' },
    h('div', { class: 'toolbar' }, h('h2', {}, '転職情報'), h('button', { class: 'btn primary', onclick: () => editInfo(null) }, '＋ 追加')),
    chips, search,
    filtered.length ? h('div', { class: 'cards' }, filtered.map((c) => {
      const C = CATS[c.category] || CATS.memo;
      return h('article', { class: 'card', onclick: () => editInfo(c) },
        h('div', { class: 'card-top' }, h('span', { class: 'cat' }, C.icon + ' ' + C.label),
          c.status ? h('span', { class: 'status s-' + C.statuses.indexOf(c.status) }, c.status) : null,
          c.pinned ? h('span', { title: 'ピン留め' }, '📌') : null),
        h('h3', {}, c.title),
        c.date ? h('div', { class: 'muted small' }, '📅 ' + fmtDate(c.date)) : null,
        c.body ? richText(c.body) : null,
        c.url ? h('a', { href: c.url, target: '_blank', rel: 'noopener', class: 'small', onclick: (e) => e.stopPropagation() }, '🔗 リンク') : null,
        c.tags?.length ? h('div', { class: 'tags' }, c.tags.map((t) => h('span', {}, '#' + t))) : null);
    })) : h('p', { class: 'muted center' }, cards.length ? '該当するものがありません' : 'まだありません。「＋ 追加」から登録できます'));
}
function editInfo(c) {
  const fields = (category) => [
    { key: 'category', label: '種類', type: 'select', options: Object.entries(CATS).map(([k, v]) => [k, v.icon + ' ' + v.label]) },
    { key: 'title', label: 'タイトル' },
    ...(CATS[category]?.statuses.length ? [{ key: 'status', label: '状況', type: 'select', options: [['', '—'], ...CATS[category].statuses.map((s) => [s, s])] }] : []),
    { key: 'date', label: '日付（締切・試験日・面接日など）', type: 'date' },
    { key: 'url', label: 'URL', type: 'url' },
    { key: 'body', label: '内容', type: 'textarea', rows: 7 },
    { key: 'tagsText', label: 'タグ（スペース区切り）' },
    { key: 'pinned', label: 'ピン留め', type: 'select', options: [['', 'しない'], ['1', '上に固定する']] },
  ];
  const open = (value) => {
    const fs = fields(value.category);
    openForm({
      title: c ? '転職情報を編集' : '転職情報を追加',
      value, fields: fs,
      onSave: (v) => {
        if (!v.title) { toast('タイトルを入力してください'); return false; }
        const data = { id: c?.id || uid('info-'), category: v.category, title: v.title, status: v.status || '', date: v.date || '', url: v.url || '', body: v.body || '',
          tags: (v.tagsText || '').split(/[\s　]+/).filter(Boolean), pinned: v.pinned === '1', createdAt: c?.createdAt || Date.now() };
        Store.put(`data/info/${data.id}.json`, data); render();
      },
      onDelete: c ? () => { Store.remove(`data/info/${c.id}.json`); render(); } : null,
    });
    // 種類を変えたら「状況」の選択肢を入れ替える（入力中の内容は残す）
    const els = [...$('#modal').querySelectorAll('.field')].map((f) => f.querySelector('input,textarea,select'));
    els[0].addEventListener('change', () => {
      const cur = Object.fromEntries(fs.map((f, i) => [f.key, els[i].value]));
      open({ ...value, ...cur, status: '' });
    });
  };
  const base = c || { category: prefs.infoCat !== 'all' ? prefs.infoCat : 'job' };
  open({ ...base, tagsText: (base.tags || []).join(' '), pinned: base.pinned ? '1' : '' });
}

function viewLog() {
  const logs = Store.list('data/log/').map((x) => x.data).sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || 0) - (a.createdAt || 0));
  return h('div', { class: 'view' },
    h('div', { class: 'toolbar' }, h('h2', {}, '相談ログ'), h('button', { class: 'btn primary', onclick: () => editLog(null) }, '＋ 追加')),
    h('p', { class: 'muted small' }, 'Claude と話した内容は、Claude がここに自動で記録します（データリポジトリの CLAUDE.md のルール）。自分で書き足すこともできます。'),
    logs.length ? h('div', { class: 'timeline' }, logs.map((l) => h('article', { class: 'log', onclick: () => editLog(l) },
      h('div', { class: 'log-date' }, fmtDate(l.date), l.source === 'claude' ? h('span', { class: 'badge soft' }, '🤖 Claude') : null),
      h('h3', {}, l.title),
      l.summary ? richText(l.summary) : null,
      l.decisions?.length ? h('div', { class: 'log-sec' }, h('b', {}, '決まったこと'), h('ul', {}, l.decisions.map((d) => h('li', {}, d)))) : null,
      l.todos?.length ? h('div', { class: 'log-sec' }, h('b', {}, '次にやること'), h('ul', {}, l.todos.map((d) => h('li', {}, d)))) : null,
      l.changes?.length ? h('div', { class: 'log-sec muted small' }, h('b', {}, 'アプリに反映したこと'), h('ul', {}, l.changes.map((d) => h('li', {}, d)))) : null)))
      : h('p', { class: 'muted center' }, 'まだ記録がありません'));
}
function editLog(l) {
  openForm({
    title: l ? '相談ログを編集' : '相談ログを追加',
    value: l || { date: todayStr() },
    fields: [
      { key: 'date', label: '日付', type: 'date' },
      { key: 'title', label: 'タイトル' },
      { key: 'summary', label: '内容・要約', type: 'textarea', rows: 6 },
      { key: 'decisions', label: '決まったこと', type: 'lines', rows: 3 },
      { key: 'todos', label: '次にやること', type: 'lines', rows: 3 },
    ],
    onSave: (v) => {
      if (!v.title) { toast('タイトルを入力してください'); return false; }
      const id = l?.id || `${v.date || todayStr()}-${uid().slice(-6)}`;
      Store.put(`data/log/${id}.json`, { ...v, id, source: l?.source || 'app', createdAt: l?.createdAt || Date.now() }); render();
    },
    onDelete: l ? () => { Store.remove(`data/log/${l.id}.json`); render(); } : null,
  });
}

function viewPolicy() {
  const p = policy();
  if (!p.goal && !livePhases().length) return emptyState();
  return h('div', { class: 'view' },
    h('div', { class: 'toolbar' }, h('h2', {}, '方針'), h('button', { class: 'btn', onclick: editPolicy }, '編集')),
    h('section', { class: 'panel' },
      h('div', { class: 'muted small' }, '目標'), h('p', { class: 'goal' }, p.goal || '—'),
      p.targetDate ? h('p', { class: 'small' }, '目標日：', fmtDate(p.targetDate), p.targetLabel ? `（${p.targetLabel}）` : '') : null,
      p.principles?.length ? h('ul', { class: 'checks' }, p.principles.map((x) => h('li', {}, x))) : null),
    p.order?.length ? h('section', { class: 'panel' },
      h('h3', {}, '学ぶ順番'),
      h('ol', { class: 'order' }, p.order.map((o) => h('li', {}, h('b', {}, o.name), o.reason ? h('div', { class: 'muted small' }, o.reason) : null)))) : null,
    p.notes ? h('section', { class: 'panel' }, h('h3', {}, 'メモ'), richText(p.notes)) : null);
}
function editPolicy() {
  const p = policy();
  openForm({
    title: '方針を編集',
    value: { ...p, orderText: (p.order || []).map((o) => o.reason ? `${o.name}｜${o.reason}` : o.name).join('\n') },
    fields: [
      { key: 'goal', label: '目標', type: 'textarea', rows: 3 },
      { key: 'targetDate', label: '目標日（カウントダウンに使う）', type: 'date' },
      { key: 'targetLabel', label: '目標日の呼び方', placeholder: '例：2029年春の転職まで' },
      { key: 'principles', label: '大事にすること', type: 'lines', rows: 4 },
      { key: 'orderText', label: '学ぶ順番（1行に「名前｜理由」）', type: 'textarea', rows: 6 },
      { key: 'notes', label: 'メモ', type: 'textarea', rows: 4 },
    ],
    onSave: (v) => {
      const order = (v.orderText || '').split('\n').map((s) => s.trim()).filter(Boolean).map((s) => { const [name, ...r] = s.split(/[｜|]/); return { name: name.trim(), reason: r.join('｜').trim() }; });
      delete v.orderText;
      Store.put(P_POLICY, { ...v, order }); render();
    },
  });
}

function viewSettings() {
  const c = ghCfg || { owner: '', repo: 'tenshoku-roadmap-data', branch: 'main', token: '' };
  const f = { owner: h('input', { value: c.owner, placeholder: 'GitHub ユーザー名' }), repo: h('input', { value: c.repo }), branch: h('input', { value: c.branch || 'main' }), token: h('input', { type: 'password', value: c.token, placeholder: 'github_pat_…', autocomplete: 'off' }) };
  const theme = h('select', { onchange: (e) => { prefs.theme = e.target.value; savePrefs(); applyTheme(); } },
    [['auto', '端末に合わせる'], ['light', 'ライト'], ['dark', 'ダーク']].map(([v, l]) => h('option', { value: v, selected: prefs.theme === v }, l)));
  return h('div', { class: 'view' },
    h('h2', {}, '設定'),
    h('section', { class: 'panel' },
      h('h3', {}, 'GitHub 同期'),
      h('p', { class: 'muted small' }, 'データは非公開のデータ用リポジトリに保存されます。PC・スマホで同じ設定を入れると同じ内容になります。'),
      h('label', { class: 'field' }, h('span', {}, 'ユーザー名'), f.owner),
      h('label', { class: 'field' }, h('span', {}, 'データ用リポジトリ'), f.repo),
      h('label', { class: 'field' }, h('span', {}, 'ブランチ'), f.branch),
      h('label', { class: 'field' }, h('span', {}, 'トークン（Fine-grained, Contents: Read and write）'), f.token),
      h('div', { class: 'row' },
        h('button', { class: 'btn primary', onclick: async () => {
          const v = Object.fromEntries(Object.entries(f).map(([k, el]) => [k, el.value.trim()]));
          if (!v.owner || !v.repo || !v.token) { toast('ユーザー名・リポジトリ・トークンを入力してください'); return; }
          ghCfg = v; lsSet(LS_CFG, v); toast('保存しました。同期します…'); await runSync({ manual: true });
          if (sync.state === 'synced') go('roadmap');
        } }, '保存して同期'),
        ghCfg ? h('button', { class: 'btn', onclick: () => { if (confirm('この端末の同期設定を消しますか？（データリポジトリは消えません）')) { ghCfg = null; localStorage.removeItem(LS_CFG); setSync('local'); render(); } } }, '同期をやめる') : null),
      sync.msg ? h('p', { class: 'muted small' }, sync.msg) : null),
    h('section', { class: 'panel' },
      h('h3', {}, 'Claude に書き込んでもらう'),
      h('p', { class: 'small' }, 'Claude Code でデータ用リポジトリ（', h('code', {}, c.repo || 'tenshoku-roadmap-data'), '）を開いて転職の相談をすると、話した内容を Claude が相談ログ・転職情報・ロードマップに書き込み、main に push します。アプリは開いたとき・数秒ごとの編集時に同期して反映します。'),
      h('p', { class: 'muted small' }, 'ルールはデータリポジトリの CLAUDE.md に書いてあります。Claude がなくても、このアプリと GitHub 上のデータはそのまま使えます。')),
    h('section', { class: 'panel' },
      h('h3', {}, '表示'),
      h('label', { class: 'field' }, h('span', {}, 'テーマ'), theme)),
    h('section', { class: 'panel' },
      h('h3', {}, 'バックアップ'),
      h('div', { class: 'row' },
        h('button', { class: 'btn', onclick: () => {
          const data = Object.fromEntries(Object.entries(Store.files).filter(([, f]) => !f.deleted).map(([p, f]) => [p, f.data]));
          const a = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })), download: `tenshoku-backup-${todayStr()}.json` });
          a.click();
        } }, 'JSON で書き出す'),
        h('button', { class: 'btn danger', onclick: () => { if (confirm('この端末のデータを消して、GitHub から読み込み直しますか？')) { Store.files = {}; Store.persistNow(); render(); runSync({ manual: true }); } } }, 'この端末のデータを読み込み直す'))));
}

/* ================= shell ================= */
function go(tab) { prefs.tab = tab; savePrefs(); render(); window.scrollTo(0, 0); }
function render() {
  const views = { roadmap: viewRoadmap, info: viewInfo, log: viewLog, policy: viewPolicy, settings: viewSettings };
  const tab = views[prefs.tab] ? prefs.tab : 'roadmap';
  const y = window.scrollY;
  $('#top').replaceChildren(h('div', { class: 'top-inner' },
    h('div', { class: 'brand' }, h('img', { src: 'icons/icon-192.png', alt: '' }), '転職ロードマップ'),
    h('button', { id: 'syncpill', class: 'sync-pill', onclick: () => ghCfg ? runSync({ manual: true }) : go('settings') })));
  $('#tabs').replaceChildren(h('div', { class: 'tabs-inner' }, TABS.map((t) =>
    h('button', { class: 'tab' + (t.id === tab ? ' on' : ''), onclick: () => go(t.id), 'aria-current': t.id === tab ? 'page' : null }, h('span', { class: 'ti' }, t.icon), h('span', { class: 'tl' }, t.label)))));
  $('#main').replaceChildren(views[tab]());
  paintSyncPill();
  window.scrollTo(0, y);
}

applyTheme();
render();
runSync();
window.addEventListener('online', () => runSync());
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') runSync(); });
setInterval(() => { if (document.visibilityState === 'visible') runSync(); }, 60000);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
