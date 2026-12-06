/* ZENA WAY — admin dashboard (GitHub Pages / Static-ready via ZStore). */
(function () {
  const { $, $$, toast, esc } = window.Z;
  const ZStore = window.ZStore;
  const PIN_KEY = 'zenaway_admin_pin_session';
  const GH_TOKEN = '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';
  const GH_OWNER = 'tachyonzen-5';
  const GH_REPO = 'ZenawayTest-';
  const GH_BRANCH = 'main';
  const GH_PATH = 'data/topics.json';

  let authed = sessionStorage.getItem(PIN_KEY) === '1';

  async function syncTopicsToGitHub(currentTopics) {
    if (!GH_TOKEN) {
      toast('GitHub Token नहीं मिला — केवल लोकल सेव हुआ है।');
      return false;
    }

    const apiUrl = `https://api.github.com/repos/${encodeURIComponent(GH_OWNER)}/${encodeURIComponent(GH_REPO)}/contents/${GH_PATH}`;
    const headers = {
      'Authorization': `Bearer ${GH_TOKEN}`,
      'Accept': 'application/vnd.github+json',
      'Content-Type': 'application/json',
    };

    let sha = undefined;
    const getRes = await fetch(`${apiUrl}?ref=${encodeURIComponent(GH_BRANCH)}`, { headers });
    if (getRes.ok) {
      const meta = await getRes.json();
      sha = meta.sha;
    } else if (getRes.status === 401 || getRes.status === 403) {
      toast('GitHub Token अमान्य है या अनुमति नहीं है।');
      return false;
    }

    const payloadObj = { topics: currentTopics, updatedAt: new Date().toISOString() };
    const jsonStr = JSON.stringify(payloadObj, null, 2);
    const bytes = new TextEncoder().encode(jsonStr);
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    const base64Content = btoa(bin);

    const putBody = {
      message: `Update ${GH_PATH} via admin dashboard`,
      content: base64Content,
      branch: GH_BRANCH,
      ...(sha ? { sha } : {}),
    };

    const putRes = await fetch(apiUrl, {
      method: 'PUT',
      headers,
      body: JSON.stringify(putBody),
    });

    if (!putRes.ok) {
      const errData = await putRes.json().catch(() => ({}));
      throw new Error(errData.message || `GitHub API error (${putRes.status})`);
    }
    return true;
  }

  async function persistTopics(nextTopics, successMsg) {
    await ZStore.saveAllTopics(nextTopics);
    try {
      const synced = await syncTopicsToGitHub(nextTopics);
      toast(synced ? `${successMsg} (GitHub अपडेट हो गया)` : successMsg);
    } catch (err) {
      toast(`${successMsg} (लोकल सेव हुआ, GitHub त्रुटि: ${err.message})`);
    }
  }

  function lock(msg) {
    authed = false;
    sessionStorage.removeItem(PIN_KEY);
    $('#vDash').hidden = true;
    $('#vLogin').hidden = false;
    $('#pinInput').value = '';
    $('#loginErr').hidden = !msg;
    $('#loginErr').textContent = msg || '';
    setTimeout(() => $('#pinInput').focus(), 50);
  }

  $('#loginForm').onsubmit = (e) => {
    e.preventDefault();
    const tryPin = $('#pinInput').value.trim();
    if (!tryPin) return;
    if (tryPin === ZStore.getAdminPin()) {
      authed = true;
      sessionStorage.setItem(PIN_KEY, '1');
      enter();
    } else {
      $('#loginErr').hidden = false;
      $('#loginErr').textContent = 'गलत PIN! पुनः प्रयास करें। (Default PIN: 1234)';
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

  function showTab(name) {
    $$('[data-tab]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === name)));
    ['lb', 'topics', 'editor', 'backup'].forEach((t) => ($(`#tab-${t}`).hidden = t !== name));
  }
  $$('[data-tab]').forEach((b) => (b.onclick = () => {
    if (b.dataset.tab === 'editor' && editingId === null) resetEditor();
    showTab(b.dataset.tab);
  }));

  let topics = [];
  async function loadTopics() {
    topics = await ZStore.getAllTopics();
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
        <div><b>${String(i + 1).padStart(2, '0')} · ${esc(t.hi)}</b><br><small class="muted">${esc(t.en || '')} · ${(t.qs || []).length} MCQs · ${t.mins || 40} min</small></div>
        <div class="tp-actions">
          <button class="icon-btn" data-up="${esc(t.id)}" ${i === 0 ? 'disabled' : ''} title="Move up">↑</button>
          <button class="icon-btn" data-down="${esc(t.id)}" ${i === topics.length - 1 ? 'disabled' : ''} title="Move down">↓</button>
          <button class="btn sm" data-lbt="${esc(t.id)}">🏆</button>
          <button class="btn sm" data-edit="${esc(t.id)}">✏️ <span class="hi">एडिट</span><span class="en">Edit</span></button>
          <button class="del-btn" data-del="${esc(t.id)}">🗑 <span class="hi">हटाएँ</span><span class="en">Delete</span></button>
        </div>
      </div>`).join('');

    const move = async (id, dir) => {
      const idx = topics.findIndex((x) => x.id === id);
      const swap = idx + (dir === 'up' ? -1 : 1);
      if (idx >= 0 && swap >= 0 && swap < topics.length) {
        [topics[idx], topics[swap]] = [topics[swap], topics[idx]];
        await persistTopics(topics, 'क्रम अपडेट हो गया।');
        await loadTopics();
      }
    };
    $$('[data-up]', box).forEach((b) => (b.onclick = () => move(b.dataset.up, 'up')));
    $$('[data-down]', box).forEach((b) => (b.onclick = () => move(b.dataset.down, 'down')));
    $$('[data-lbt]', box).forEach((b) => (b.onclick = () => { $('#lbTopic').value = b.dataset.lbt; showTab('lb'); loadLeaderboard(); }));
    $$('[data-edit]', box).forEach((b) => (b.onclick = () => startEdit(b.dataset.edit)));
    $$('[data-del]', box).forEach((b) => (b.onclick = async () => {
      const t = topics.find((x) => x.id === b.dataset.del);
      if (!confirm(`"${t.hi}" को हटाएँ?\nDelete this topic?`)) return;
      topics = topics.filter((x) => x.id !== t.id);
      await persistTopics(topics, 'टॉपिक हटा दिया गया।');
      await loadTopics();
    }));
  }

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
  function startEdit(id) {
    const t = topics.find((x) => x.id === id);
    if (!t) return;
    editingId = id;
    draftQs = (t.qs || []).map((q) => ({ ...q }));
    $('#ntTitleHi').value = t.hi; $('#ntTitleEn').value = t.en || '';
    $('#ntSubHi').value = t.subHi || ''; $('#ntSubEn').value = t.subEn || '';
    $('#ntMins').value = t.mins || 40;
    $('#edTag').textContent = 'EDITING TOPIC';
    $('#edTitle').innerHTML = '<span class="hi">टॉपिक एडिट करें</span><span class="en">Edit Topic</span>';
    $('#cancelEditBtn').hidden = false;
    renderDraftList();
    showTab('editor');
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
    const obj = {
      id: editingId || ('custom_' + Date.now()),
      hi,
      en: $('#ntTitleEn').value.trim() || hi,
      subHi: $('#ntSubHi').value.trim(),
      subEn: $('#ntSubEn').value.trim() || $('#ntSubHi').value.trim(),
      mins: parseInt($('#ntMins').value, 10) || 40,
      qs: draftQs,
    };
    if (editingId) {
      const idx = topics.findIndex((x) => x.id === editingId);
      if (idx >= 0) topics[idx] = obj;
    } else {
      topics.push(obj);
    }
    await persistTopics(topics, `✅ टॉपिक सेव हो गया! (${obj.qs.length} MCQs)`);
    resetEditor();
    await loadTopics();
    showTab('topics');
  };

  let rows = [], sortKey = null, sortDir = -1;
  function loadLeaderboard() {
    let all = ZStore.getAttempts();
    const tid = $('#lbTopic').value;
    const md = $('#lbMode').value;
    if (tid) all = all.filter((r) => r.topicId === tid);
    if (md) all = all.filter((r) => r.mode === md);
    rows = all;
    renderLeaderboard();
  }
  const rankCmp = (a, b) => b.score - a.score || a.durationSec - b.durationSec || new Date(a.createdAt) - new Date(b.createdAt);
  const fmtTime = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  const fmtDate = (d) => new Date(d).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });

  function visibleRows() {
    const term = $('#lbSearch').value.trim().toLowerCase();
    let list = rows.filter((r) => !term || `${r.name} ${r.district}`.toLowerCase().includes(term));
    if ($('#lbBest').checked) {
      const best = new Map();
      for (const r of list) {
        const k = `${r.topicId}|${r.name.toLowerCase()}|${(r.district || '').toLowerCase()}`;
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
    $('#kStudents').textContent = new Set(rows.map((r) => `${r.name.toLowerCase()}|${(r.district || '').toLowerCase()}`)).size;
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
        <td class="num"><b>${Number(r.score).toFixed(2)}</b><span class="muted">/${r.total}</span></td>
        <td><div class="pctbar"><i><b style="width:${Math.min(100, r.pct)}%"></b></i>${r.pct}%</div></td>
        <td class="num"><span style="color:var(--ok)">${r.correct}</span> / <span style="color:var(--bad)">${r.wrong}</span> / ${r.skipped} / ${r.blank}</td>
        <td class="num">${fmtTime(r.durationSec)}</td>
        <td><span class="tag ${r.mode === 'exam' ? 'ex' : ''}">${r.mode === 'exam' ? 'Exam' : 'Practice'}</span></td>
        <td class="num"><small>${fmtDate(r.createdAt)}</small></td>
        <td><button class="icon-btn" data-adel="${r.id}" title="Delete attempt">🗑</button></td>
      </tr>`).join('');
    $$('[data-adel]', $('#lbBody')).forEach((b) => (b.onclick = () => {
      if (!confirm('यह प्रयास हटाएँ? / Delete this attempt?')) return;
      const updated = ZStore.getAttempts().filter((r) => String(r.id) !== b.dataset.adel);
      ZStore.saveAttempts(updated);
      loadLeaderboard();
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
    download(new Blob(['\ufeff' + lines.join('\n')], { type: 'text/csv;charset=utf-8' }), `ZENA_WAY_Leaderboard_${new Date().toISOString().slice(0, 10)}.csv`);
  };

  function download(blob, name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  if ($('#exportTopicsJsonBtn')) {
    $('#exportTopicsJsonBtn').onclick = () => {
      download(new Blob([JSON.stringify({ topics, updatedAt: new Date().toISOString() }, null, 2)], { type: 'application/json' }), 'topics.json');
      toast('topics.json डाउनलोड हो गया! इसे GitHub के data/topics.json में अपलोड करें।');
    };
  }
  if ($('#resetDefaultBtn')) {
    $('#resetDefaultBtn').onclick = async () => {
      if (!confirm('क्या आप स्थानीय बदलाव हटाकर GitHub डिफ़ॉल्ट डेटा लोड करना चाहते हैं?')) return;
      topics = await ZStore.resetToDefaultTopics();
      renderTopicList();
      toast('डिफ़ॉल्ट डेटा लोड हो गया!');
    };
  }
  if ($('#changePinBtn')) {
    $('#changePinBtn').onclick = () => {
      const np = $('#newPinInput').value.trim();
      if (np.length < 4) { toast('PIN कम से कम 4 अंकों का रखें।'); return; }
      ZStore.setAdminPin(np);
      $('#newPinInput').value = '';
      toast('नया Admin PIN सेव हो गया!');
    };
  }

  $('#exportDataBtn').onclick = () => {
    download(new Blob([JSON.stringify({ customTopics: topics, exportedAt: new Date().toISOString() }, null, 2)], { type: 'application/json' }), `ZENA_WAY_Backup_${new Date().toISOString().slice(0, 10)}.json`);
    toast('बैकअप फ़ाइल डाउनलोड हो गई!');
  };
  $('#importDataBtn').onclick = () => $('#importFile').click();
  $('#importFile').onchange = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (ev) => {
      try {
        const body = JSON.parse(ev.target.result);
        const list = Array.isArray(body) ? body : Array.isArray(body?.customTopics) ? body.customTopics : Array.isArray(body?.topics) ? body.topics : [];
        if (!list.length) { toast('कोई मान्य टॉपिक नहीं मिला।'); return; }
        let added = 0, updated = 0;
        list.forEach((item) => {
          if (!item?.hi || !Array.isArray(item?.qs)) return;
          const tid = item.id || ('custom_' + Date.now() + '_' + added);
          const idx = topics.findIndex((x) => x.id === tid);
          const obj = { id: tid, hi: item.hi, en: item.en || item.hi, subHi: item.subHi || '', subEn: item.subEn || '', mins: item.mins || 40, qs: item.qs };
          if (idx >= 0) { topics[idx] = obj; updated++; }
          else { topics.push(obj); added++; }
        });
        await persistTopics(topics, `✅ ${added} नए टॉपिक जुड़े, ${updated} अपडेट हुए।`);
        await loadTopics();
      } catch { toast('अमान्य बैकअप फ़ाइल!'); }
      finally { $('#importFile').value = ''; }
    };
    reader.readAsText(file);
  };

  if (authed) enter();
  else lock();
})();
