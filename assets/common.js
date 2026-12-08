/* Shared helpers for the student page and the admin page. */
(function () {
  const $ = (s, root = document) => root.querySelector(s);
  const $$ = (s, root = document) => Array.from(root.querySelectorAll(s));

  let toastTimer = null;
  const toast = (msg) => {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('on'), 2800);
  };

  /** Escape text before inserting into HTML. */
  const esc = (v) =>
    String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  /** Bilingual span pair. */
  const bi = (hi, en) => `<span class="hi">${esc(hi)}</span><span class="en">${esc(en || hi)}</span>`;

  async function api(path, opts = {}) {
    const res = await fetch(path, {
      ...opts,
      headers: { 'content-type': 'application/json', ...(opts.headers || {}) },
    });
    let data = null;
    try { data = await res.json(); } catch { /* empty body */ }
    if (!res.ok) {
      const err = new Error((data && data.error) || `Request failed (${res.status})`);
      err.status = res.status;
      throw err;
    }
    return data;
  }

  // Theme + language, remembered across visits
  const THEME_KEY = 'zenaway_theme', LANG_KEY = 'zenaway_lang';
  const savedTheme = localStorage.getItem(THEME_KEY);
  if (savedTheme) document.documentElement.dataset.theme = savedTheme;
  function setLang(l) {
    document.body.dataset.l = l;
    $$('[data-lang]').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.lang === l)));
    localStorage.setItem(LANG_KEY, l);
  }
  document.addEventListener('DOMContentLoaded', () => {
    const themeBtn = $('#theme');
    if (themeBtn)
      themeBtn.onclick = () => {
        const d = document.documentElement;
        d.dataset.theme = d.dataset.theme === 'dark' ? 'light' : 'dark';
        localStorage.setItem(THEME_KEY, d.dataset.theme);
      };
    $$('[data-lang]').forEach((b) => (b.onclick = () => setLang(b.dataset.lang)));
    setLang(localStorage.getItem(LANG_KEY) || 'both');
  });

  
  // --- Hybrid Storage Engine (Built-in data/topics.json + Local/Admin Overrides + Leaderboard) ---
  const DB_TOPICS_KEY = 'zenaway_live_topics_v1';
  const DB_ATTEMPTS_KEY = 'zenaway_live_attempts_v1';
  const GSHEET_URL = 'https://script.google.com/macros/s/AKfycbxwpEzvJAMdJoaoEGCFLxoxOpMaEp8IpzADtqja45EdEQpG_W_D6IQNC0CSixxCHFmdrw/exec';

  let baseTopicsCache = null;
  async function loadBaseTopics() {
    if (baseTopicsCache) return baseTopicsCache;
    try {
      const res = await fetch('./data/topics.json?v=' + Date.now());
      if (res.ok) {
        const json = await res.json();
        baseTopicsCache = Array.isArray(json.topics) ? json.topics : [];
        return baseTopicsCache;
      }
    } catch (e) { console.warn('Failed to fetch data/topics.json', e); }
    return [];
  }

  async function getAllTopics() {
    const saved = localStorage.getItem(DB_TOPICS_KEY);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      } catch {}
    }
    const base = await loadBaseTopics();
    return base;
  }

  async function saveAllTopics(list) {
    localStorage.setItem(DB_TOPICS_KEY, JSON.stringify(list));
  }

  async function resetToDefaultTopics() {
    localStorage.removeItem(DB_TOPICS_KEY);
    baseTopicsCache = null;
    return await loadBaseTopics();
  }

  function getAttempts() {
    try {
      const arr = JSON.parse(localStorage.getItem(DB_ATTEMPTS_KEY) || '[]');
      return Array.isArray(arr) ? arr : [];
    } catch { return []; }
  }

  const SYNCED_IDS_KEY = 'zenaway_gsheet_synced_ids_v1';
  function getSyncedIds() {
    try { return new Set(JSON.parse(localStorage.getItem(SYNCED_IDS_KEY) || '[]').map(String)); }
    catch { return new Set(); }
  }
  function markSynced(id) {
    const s = getSyncedIds();
    s.add(String(id));
    localStorage.setItem(SYNCED_IDS_KEY, JSON.stringify([...s].slice(-500)));
  }

  function syncAttemptToSheet(attempt) {
    if (!GSHEET_URL || !attempt || !attempt.id) return;
    if (getSyncedIds().has(String(attempt.id))) return;
    markSynced(attempt.id);
    // Send as text/plain to avoid CORS preflight issues with Google Apps Script
    fetch(GSHEET_URL, {
      method: 'POST',
      mode: 'no-cors',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(attempt)
    }).catch(() => {});
  }

  function saveAttempts(arr) {
    const prev = getAttempts();
    const prevIds = new Set(prev.map((x) => String(x.id)));
    localStorage.setItem(DB_ATTEMPTS_KEY, JSON.stringify(arr));
    if (Array.isArray(arr)) {
      for (const item of arr) {
        if (item && item.id && !prevIds.has(String(item.id))) {
          syncAttemptToSheet(item);
        }
      }
    }
  }

  window.ZStore = {
    GSHEET_URL,
    getAllTopics,
    saveAllTopics,
    resetToDefaultTopics,
    getAttempts,
    saveAttempts,
    syncAttemptToSheet
  };

  window.Z = { $, $$, toast, esc, bi, api };
})();
