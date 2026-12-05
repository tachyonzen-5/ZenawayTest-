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

  window.Z = { $, $$, toast, esc, bi, api };
})();
