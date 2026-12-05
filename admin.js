/* ZENA WAY — admin dashboard: leaderboard + live topic management. */
(function () {
  const { $, $$, toast, esc, api } = window.Z;
  const PIN_KEY = 'zenaway_admin_pin_session';
  let pin = sessionStorage.getItem(PIN_KEY) || '';

  const adminApi = (path, opts = {}) =>
    api(`/api/admin/${path}`, { ...opts, headers: { 'x-admin-pin': pin, ...(opts.headers || {}) } }).catch((e) => {
      if (e.status === 401) lock('PIN अब मान्य नहीं है — please log in again.');
      throw e;
    });

  /* ------------------------------------------------------------ login */
  function lock(msg) {
    pin = '';
    sessionStorage.removeItem(PIN_KEY);
    $('#vDash').hidden = true;
    $('#vLogin').hidden = false;
    $('#pinInput').value = '';
    $('#loginErr').hidden = !msg;
    $('#loginErr').textContent = msg || '';
    setTimeout(() => $('#pinInput').focus(), 50);
  }
  $('#loginForm').onsubmit = async (e) => {
    e.preventDefault();
    const tryPin = $('#pinInput').value.trim();
    if (!tryPin) return;
    try {
      await api('/api/admin/login', { method: 'POST', headers: { 'x-admin-pin': tryPin } });
      pin = tryPin;
      sessionStorage.setItem(PIN_KEY, pin);
      enter();
    } catch (err) {
      $('#loginErr').hidden = false;
      $('#loginErr').textContent =
        err.status === 401 ? 'गलत PIN! पुनः प्रयास करें। (Wrong PIN)' : err.message;
      $('#pinInput').value = '';
    }
  };
  $('#logoutBtn').onclick = () => lock();

  async function enter() {
    $('#vLogin').hidden = true;
    $('#vDash').hidden = false;
    await loadTopics();
    loadLeaderboard();
  }

  /* ------------------------------------------------------------- tabs */
  function showTab(name) {
    $$('[data-tab]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === name)));
    ['lb', 'topics', 'editor', 'backup'].forEach((t) => ($(`#tab-${t}`).hidden = t !== name));
  }
  $$('[data-tab]').forEach((b) => (b.onclick = () => {
    if (b.dataset.tab === 'editor' && editingId === null) resetEditor();
    showTab(b.dataset.tab);
  }));

  /* ------------------------------------------------------------ topics */
  let topics = [];
  async function loadTopics() {
    const data = await api('/api/topics');
    topics = data.topics || [];
    const sel = $('#lbTopic'), cur = sel.value;
    sel.innerHTML = '<option value="">सभी टॉपिक / All topics</option>' +
      topics.map((t, i) => `<option value="${esc(t.id)}">${String(i + 1).padStart(2, '0')} · ${esc(t.hi)}</option>`).join('');
    sel.value = topics.some((t) => t.id === cur) ? cur : '';
    renderTopicList();
  }

  function renderTopicList() {
    const box = $('#topicList');
    if (!topics.length) { box.innerHTML = '<p class="muted">अभी तक कोई टॉपिक नहीं है।</p>'; return; }
    box.innerHTML = topics.map((t, i) => `
      <div class="q-item">
        <div><b>${String(i + 1).padStart(2, '0')} · ${esc(t.hi)}</b><br><small class="muted">${esc(t.en)} · ${t.count} MCQs · ${t.mins} min</small></div>
        <div class="tp-actions">
          <button class="icon-btn" data-up="${esc(t.id)}" ${i === 0 ? 'disabled' : ''} title="Move up">↑</button>
          <button class="icon-btn" data-down="${esc(t.id)}" ${i === topics.length - 1 ? 'disabled' : ''} title="Move down">↓</button>
          <button class="btn sm" data-lbt="${esc(t.id)}">🏆</button>
          <button class="btn sm" data-edit="${esc(t.id)}">✏️ <span class="hi">एडिट</span><span class="en">Edit</span></button>
          <button class="del-btn" data-del="${esc(t.id)}">🗑 <span class="hi">हटाएँ</span><span class="en">Delete</span></button>
        </div>
      </div>`).join('');
    const move = async (id, dir) => {
      try { await adminApi(`topics/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ dir }) }); await loadTopics(); }
      catch (e) { toast(e.message); }
    };
    $$('[data-up]', box).forEach((b) => (b.onclick = () => move(b.dataset.up, 'up')));
    $$('[data-down]', box).forEach((b) => (b.onclick = () => move(b.dataset.down, 'down')));
    $$('[data-lbt]', box).forEach((b) => (b.onclick = () => { $('#lbTopic').value = b.dataset.lbt; showTab('lb'); loadLeaderboard(); }));
    $$('[data-edit]', box).forEach((b) => (b.onclick = () => startEdit(b.dataset.edit)));
    $$('[data-del]', box).forEach((b) => (b.onclick = async () => {
      const t = topics.find((x) => x.id === b.dataset.del);
      if (!confirm(`"${t.hi}" को हटाएँ? यह सभी छात्रों के लिए वेबसाइट से हट जाएगा।\nDelete this topic for everyone?`)) return;
      try { await adminApi(`topics/${encodeURIComponent(t.id)}`, { method: 'DELETE' }); toast('टॉपिक हटा दिया गया।'); await loadTopics(); }
      catch (e) { toast(e.message); }
    }));
  }

  /* ------------------------------------------------------------ editor */
  let draftQs = [], editingId = null;
  function resetEditor() {
    editingId = null;
    draftQs = [];
    ['#ntTitleHi', '#ntTitleEn', '#ntSubHi', '#ntSubEn', '#bulkJsonInput'].forEach((s) => ($(s).value = ''));
    $('#ntMins').value = '40';
    $('#edTag').textContent = 'NEW TOPIC';
    $('#edTitle').innerHTML = '<span class="hi">नया टॉपिक और क्विज़ जोड़ें</span><span class="en">Add New Topic &amp; Quiz</span>';
    $('#cancelEditBtn').hidden = true;
    renderDraftList();
  }
  async function startEdit(id) {
    try {
      const t = await api(`/api/topics/${encodeURIComponent(id)}`);
      editingId = id;
      draftQs = t.qs.map((q) => ({ ...q }));
      $('#ntTitleHi').value = t.hi; $('#ntTitleEn').value = t.en;
      $('#ntSubHi').value = t.subHi; $('#ntSubEn').value = t.subEn;
      $('#ntMins').value = t.mins;
      $('#edTag').textContent = 'EDITING TOPIC';
      $('#edTitle').innerHTML = '<span class="hi">टॉपिक एडिट करें</span><span class="en">Edit Topic</span>';
      $('#cancelEditBtn').hidden = false;
      renderDraftList();
      showTab('editor');
    } catch (e) { toast(e.message); }
  }
  $('#cancelEditBtn').onclick = () => { resetEditor(); showTab('topics'); };

  $('#tabBulkBtn').onclick = () => {
    $('#bulkBuilder').hidden = false; $('#singleBuilder').hidden = true;
    $('#tabBulkBtn').classList.add('main'); $('#tabSingleBtn').classList.remove('main');
  };
  $('#tabSingleBtn').onclick = () => {
    $('#bulkBuilder').hidden = true; $('#singleBuilder').hidden = false;
    $('#tabSingleBtn').classList.add('main'); $('#tabBulkBtn').classList.remove('main');
  };

  $('#pushQBtn').onclick = () => {
    const qHi = $('#nqHi').value.trim(), qEn = $('#nqEn').value.trim() || qHi;
    const o = [0, 1, 2, 3].map((i) => $(`#no${i}`).value.trim());
    const exp = $('#nqExp').value.trim() || 'सही उत्तर चिह्नित है।';
    if (!qHi || o.some((x) => !x)) { toast('कृपया प्रश्न और चारों विकल्प भरें!'); return; }
    draftQs.push({ t: 'c', q: [qHi, qEn], o: o.map((x) => [x, x]), a: parseInt($('#nqAns').value, 10), x: [exp, exp] });
    ['#nqHi', '#nqEn', '#no0', '#no1', '#no2', '#no3', '#nqExp'].forEach((s) => ($(s).value = ''));
    renderDraftList();
    toast('प्रश्न सूची में जुड़ गया!');
  };

  $('#parseBulkBtn').onclick = () => {
    let raw;
    try { raw = JSON.parse($('#bulkJsonInput').value.trim()); } catch { toast('JSON प्रारूप में त्रुटि है!'); return; }
    if (!Array.isArray(raw)) raw = Array.isArray(raw?.qs) ? raw.qs : [raw];
    let added = 0;
    raw.forEach((item) => {
      if (item && item.q && Array.isArray(item.o) && item.o.length === 4 && Number.isInteger(Number(item.a)) && item.a >= 0 && item.a <= 3) {
        const pair = (v) => (Array.isArray(v) ? [String(v[0] ?? ''), String(v[1] ?? v[0] ?? '')] : [String(v), String(v)]);
        draftQs.push({ t: 'c', q: pair(item.q), o: item.o.map(pair), a: Number(item.a), x: item.x ? pair(item.x) : ['सही उत्तर।', 'Correct answer.'] });
        added++;
      }
    });
    if (added) { $('#bulkJsonInput').value = ''; renderDraftList(); toast(`${added} प्रश्न सफलतापूर्वक जुड़ गए!`); }
    else toast('कोई मान्य प्रश्न नहीं मिला।');
  };

  function renderDraftList() {
    $('#draftCount').textContent = draftQs.length;
    const list = $('#draftQList');
    list.innerHTML = draftQs.map((item, i) => `<div class="q-item"><div><b>Q${i + 1}.</b> ${esc(item.q[0])}<br><small class="muted">Ans: ${'ABCD'[item.a]} (${esc(item.o[item.a][0])})</small></div>
      <button class="del-btn" data-rm="${i}">✕</button></div>`).join('');
    $$('[data-rm]', list).forEach((b) => (b.onclick = () => { draftQs.splice(parseInt(b.dataset.rm, 10), 1); renderDraftList(); }));
  }

  $('#saveTopicBtn').onclick = async () => {
    const hi = $('#ntTitleHi').value.trim();
    if (!hi) { toast('कृपया टॉपिक का नाम लिखें!'); return; }
    if (!draftQs.length) { toast('कम से कम 1 प्रश्न ज़रूर जोड़ें!'); return; }
    const body = {
      hi, en: $('#ntTitleEn').value.trim(), subHi: $('#ntSubHi').value.trim(), subEn: $('#ntSubEn').value.trim(),
      mins: parseInt($('#ntMins').value, 10) || 40, qs: draftQs,
    };
    const btn = $('#saveTopicBtn');
    btn.disabled = true;
    try {
      const res = editingId
        ? await adminApi(`topics/${encodeURIComponent(editingId)}`, { method: 'PUT', body: JSON.stringify(body) })
        : await adminApi('topics', { method: 'POST', body: JSON.stringify(body) });
      toast(`✅ ${editingId ? 'टॉपिक अपडेट हो गया' : 'नया टॉपिक लाइव हो गया'}! (${res.count} MCQs)`);
      resetEditor();
      await loadTopics();
      showTab('topics');
    } catch (e) { toast(e.message); }
    finally { btn.disabled = false; }
  };

  /* ------------------------------------------------------- leaderboard */
  let rows = [], sortKey = null, sortDir = -1;
  async function loadLeaderboard() {
    $('#lbBody').innerHTML = '<tr><td colspan="11" class="empty">Loading…</td></tr>';
    const q = new URLSearchParams();
    if ($('#lbTopic').value) q.set('topic', $('#lbTopic').value);
    if ($('#lbMode').value) q.set('mode', $('#lbMode').value);
    try {
      const data = await adminApi(`leaderboard?${q}`);
      rows = data.attempts || [];
      renderLeaderboard();
    } catch (e) {
      $('#lbBody').innerHTML = `<tr><td colspan="11" class="empty">${esc(e.message)}</td></tr>`;
    }
  }
  const rankCmp = (a, b) => b.score - a.score || a.durationSec - b.durationSec || new Date(a.createdAt) - new Date(b.createdAt);
  const fmtTime = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  const fmtDate = (d) => new Date(d).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });

  function visibleRows() {
    const term = $('#lbSearch').value.trim().toLowerCase();
    let list = rows.filter((r) => !term || `${r.name} ${r.district}`.toLowerCase().includes(term));
    if ($('#lbBest').checked) {
      // keep each student's best attempt per topic
      const best = new Map();
      for (const r of list) {
        const k = `${r.topicId}|${r.name.toLowerCase()}|${r.district.toLowerCase()}`;
        const cur = best.get(k);
        if (!cur || rankCmp(r, cur) < 0) best.set(k, r);
      }
      list = [...best.values()];
    }
    list.sort(rankCmp);
    list.forEach((r, i) => (r._rank = i + 1));
    if (sortKey) {
      list.sort((a, b) => {
        const x = a[sortKey], y = b[sortKey];
        return (typeof x === 'number' ? x - y : String(x).localeCompare(String(y))) * sortDir;
      });
    }
    return list;
  }

  function renderLeaderboard() {
    const list = visibleRows();
    const allTopics = !$('#lbTopic').value;
    $$('.colTopic').forEach((c) => (c.hidden = !allTopics));
    $('#kAttempts').textContent = rows.length;
    $('#kStudents').textContent = new Set(rows.map((r) => `${r.name.toLowerCase()}|${r.district.toLowerCase()}`)).size;
    $('#kAvg').textContent = rows.length ? Math.round(rows.reduce((a, r) => a + r.pct, 0) / rows.length) + '%' : '—';
    $('#kTop').textContent = rows.length ? Math.max(...rows.map((r) => r.pct)) + '%' : '—';
    if (!list.length) {
      $('#lbBody').innerHTML = '<tr><td colspan="11" class="empty">अभी तक कोई प्रयास नहीं — no attempts yet.</td></tr>';
      return;
    }
    $('#lbBody').innerHTML = list.map((r) => `
      <tr class="r${r._rank}">
        <td class="rank">${r._rank}</td>
        <td><b>${esc(r.name)}</b></td>
        <td>${esc(r.district) || '<span class="muted">—</span>'}</td>
        ${allTopics ? `<td><small>${esc(r.topicTitle)}</small></td>` : ''}
        <td class="num"><b>${r.score.toFixed(2)}</b><span class="muted">/${r.total}</span></td>
        <td><div class="pctbar"><i><b style="width:${Math.min(100, r.pct)}%"></b></i>${r.pct}%</div></td>
        <td class="num"><span style="color:var(--ok)">${r.correct}</span> / <span style="color:var(--bad)">${r.wrong}</span> / ${r.skipped} / ${r.blank}</td>
        <td class="num">${fmtTime(r.durationSec)}</td>
        <td><span class="tag ${r.mode === 'exam' ? 'ex' : ''}">${r.mode === 'exam' ? 'Exam' : 'Practice'}</span></td>
        <td class="num"><small>${fmtDate(r.createdAt)}</small></td>
        <td><button class="icon-btn" data-adel="${r.id}" title="Delete attempt">🗑</button></td>
      </tr>`).join('');
    $$('[data-adel]', $('#lbBody')).forEach((b) => (b.onclick = async () => {
      if (!confirm('यह प्रयास लीडरबोर्ड से हटाएँ? / Delete this attempt?')) return;
      try {
        await adminApi(`attempts/${b.dataset.adel}`, { method: 'DELETE' });
        rows = rows.filter((r) => String(r.id) !== b.dataset.adel);
        renderLeaderboard();
      } catch (e) { toast(e.message); }
    }));
  }

  $$('th[data-sort]').forEach((th) => (th.onclick = () => {
    const k = th.dataset.sort;
    if (sortKey === k) sortDir = -sortDir; else { sortKey = k; sortDir = ['name', 'district', 'topicTitle', 'durationSec'].includes(k) ? 1 : -1; }
    renderLeaderboard();
  }));
  $('#lbTopic').onchange = () => { sortKey = null; loadLeaderboard(); };
  $('#lbMode').onchange = loadLeaderboard;
  $('#lbSearch').oninput = renderLeaderboard;
  $('#lbBest').onchange = renderLeaderboard;
  $('#lbRefresh').onclick = loadLeaderboard;

  $('#lbCsv').onclick = () => {
    const list = visibleRows();
    const cell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [['Rank', 'Name', 'District', 'Topic', 'Score', 'Total', 'Percent', 'Correct', 'Wrong', 'Skipped', 'Blank', 'Time (s)', 'Mode', 'Date'].join(',')]
      .concat(list.map((r) => [r._rank, r.name, r.district, r.topicTitle, r.score, r.total, r.pct, r.correct, r.wrong, r.skipped, r.blank, r.durationSec, r.mode, new Date(r.createdAt).toISOString()].map(cell).join(',')));
    download(new Blob(['﻿' + lines.join('\n')], { type: 'text/csv;charset=utf-8' }), `ZENA_WAY_Leaderboard_${new Date().toISOString().slice(0, 10)}.csv`);
  };

  /* ------------------------------------------------------------ backup */
  function download(blob, name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  $('#exportDataBtn').onclick = async () => {
    try {
      const data = await adminApi('export');
      download(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), `ZENA_WAY_Backup_${new Date().toISOString().slice(0, 10)}.json`);
      toast('बैकअप फ़ाइल डाउनलोड हो गई!');
    } catch (e) { toast(e.message); }
  };
  $('#importDataBtn').onclick = () => $('#importFile').click();
  $('#importFile').onchange = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (ev) => {
      try {
        const data = JSON.parse(ev.target.result);
        const res = await adminApi('import', { method: 'POST', body: JSON.stringify(data) });
        toast(`✅ ${res.added} नए टॉपिक जुड़े, ${res.updated} अपडेट हुए।`);
        await loadTopics();
      } catch (err) { toast(err instanceof SyntaxError ? 'अमान्य बैकअप फ़ाइल!' : err.message); }
      finally { $('#importFile').value = ''; }
    };
    reader.readAsText(file);
  };

  /* -------------------------------------------------------------- boot */
  if (pin) {
    adminApi('login', { method: 'POST' }).then(enter).catch((e) => { if (e.status !== 401) lock(e.message); });
  } else lock();
})();
