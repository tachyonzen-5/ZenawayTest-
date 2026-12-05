/* ZENA WAY — student-facing quiz app. Topics are loaded live from /api/topics. */
(function () {
  const { $, $$, toast, esc, bi, api } = window.Z;

  // --- Local (per-device) storage: personal stats, saved results, remembered name ---
  const STORE_HIST = 'zenaway_saved_history_v1';
  const STORE_STATS = 'zenaway_stats_v1';
  const STORE_SEEN = 'zenaway_seen_topics_v1';
  const STORE_ME = 'zenaway_me_v1';
  const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
  let savedHistory = load(STORE_HIST, []);
  let stats = load(STORE_STATS, { done: [], best: 0, solved: 0 });
  let seen = load(STORE_SEEN, null); // null = first visit
  const me = load(STORE_ME, { name: '', dist: '' });

  let topicList = [];          // lightweight list from the server
  const topicCache = new Map(); // id -> full topic (with questions)
  let curTopic = null, mode = 'exam', questions = [], answers = [], curIdx = 0, timerInt = null, secLeft = 0, startedAt = 0;
  const L = ['A', 'B', 'C', 'D'];

  function showView(id) {
    ['#vHome', '#vSetup', '#vPlay', '#vResult', '#vHistory'].forEach((v) => ($(v).hidden = v !== id));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  function goHome() {
    clearInterval(timerInt);
    showView('#vHome');
    refreshTopics();
  }
  $$('[data-home]').forEach((b) => (b.onclick = goHome));

  // Brand: tap → home; 5 quick taps → admin panel (same shortcut as the offline file)
  let taps = 0, tapTimer = null;
  $('#home').onclick = () => {
    goHome();
    taps++;
    clearTimeout(tapTimer);
    tapTimer = setTimeout(() => (taps = 0), 1500);
    if (taps >= 5) location.href = '/admin';
  };
  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'a') { e.preventDefault(); location.href = '/admin'; }
  });

  // --- HOME ---
  async function refreshTopics() {
    try {
      const data = await api('/api/topics');
      topicList = data.topics || [];
      if (seen === null) { seen = topicList.map((t) => t.id); localStorage.setItem(STORE_SEEN, JSON.stringify(seen)); }
      renderHome();
    } catch (e) {
      if (!topicList.length)
        $('#days').innerHTML = `<div class="day1"><h3>टॉपिक लोड नहीं हो पाए</h3><p class="muted">Couldn't load topics. Check your internet and try again.</p><button class="btn sm" id="retryTopics">↻ Retry</button></div>`;
      const r = $('#retryTopics');
      if (r) r.onclick = refreshTopics;
    }
  }

  function renderHome() {
    const totalQ = topicList.reduce((a, t) => a + t.count, 0);
    $('#heroCountPill').textContent = `${topicList.length} TOPICS · ${totalQ} MCQs`;
    const ids = new Set(topicList.map((t) => t.id));
    $('#sDone').textContent = `${stats.done.filter((d) => ids.has(d)).length}/${topicList.length}`;
    $('#sBest').textContent = stats.best ? `${stats.best}%` : '—';
    $('#sTot').textContent = stats.solved;

    const term = $('#q').value.trim().toLowerCase();
    const box = $('#days');
    const rows = topicList
      .map((tp, idx) => ({ tp, idx }))
      .filter(({ tp }) => !term || [tp.hi, tp.en, tp.subHi, tp.subEn].join(' ').toLowerCase().includes(term));
    if (!rows.length) {
      box.innerHTML = `<p class="muted">${topicList.length ? 'कोई टॉपिक नहीं मिला — no topics match your search.' : 'अभी कोई टॉपिक उपलब्ध नहीं है — no topics yet.'}</p>`;
      return;
    }
    box.innerHTML = rows
      .map(({ tp, idx }) => {
        const isDone = stats.done.includes(tp.id);
        const isNew = seen && !seen.includes(tp.id);
        const subHi = tp.subHi || `${tp.count} प्रश्न · नेगेटिव मार्किंग (−⅓)`;
        const subEn = tp.subEn || `${tp.count} Questions · Negative Marking (−⅓)`;
        return `<div class="day1">
          <div class="n">${String(idx + 1).padStart(2, '0')}${isNew ? '<span class="newb">NEW</span>' : ''}</div>
          <h3 class="bi">${bi(tp.hi, tp.en)}</h3>
          <p class="muted bi" style="margin:2px 0 0">${bi(subHi, subEn)}</p>
          <div class="foot">
            <span class="muted">${tp.count} MCQs · ${tp.mins} min ${isDone ? '· ✅ Done' : ''}</span>
            <button class="chipp" data-start="${esc(tp.id)}"><span class="hi">शुरू करें →</span><span class="en">Start →</span></button>
          </div></div>`;
      })
      .join('');
    $$('[data-start]', box).forEach((b) => (b.onclick = () => openTopic(b.dataset.start, b)));
  }
  $('#q').oninput = renderHome;

  async function openTopic(id, btn) {
    const meta = topicList.find((t) => t.id === id);
    const cached = topicCache.get(id);
    if (!cached || (meta && cached.updatedAt !== meta.updatedAt)) {
      if (btn) { btn.disabled = true; btn.textContent = '…'; }
      try {
        topicCache.set(id, await api(`/api/topics/${encodeURIComponent(id)}`));
      } catch (e) {
        toast('टॉपिक लोड नहीं हुआ, फिर से कोशिश करें।');
        renderHome();
        return;
      }
    }
    curTopic = topicCache.get(id);
    if (seen && !seen.includes(id)) { seen.push(id); localStorage.setItem(STORE_SEEN, JSON.stringify(seen)); }
    openSetup();
  }

  // --- SETUP ---
  function openSetup() {
    const idx = topicList.findIndex((x) => x.id === curTopic.id);
    $('#suTag').textContent = `TOPIC ${String(idx + 1).padStart(2, '0')} · ${curTopic.qs.length} MCQs`;
    $('#suTitle').innerHTML = bi(curTopic.hi, curTopic.en);
    $('#suMeta').textContent = `${curTopic.qs.length} MCQs · ${curTopic.mins} Minutes`;
    $('#exBtnTitle').innerHTML = `<span class="hi">परीक्षा मोड (${curTopic.mins} मिनट)</span><span class="en">Exam mode (${curTopic.mins} mins)</span>`;
    $('#exDesc').innerHTML = `<span class="hi">टाइमर के साथ परीक्षा; अंत में स्कोर और पूरी व्याख्या।</span><span class="en">Timed test; score &amp; full explanations at the end.</span>`;
    $('#fName').value = me.name || '';
    $('#fDist').value = me.dist || '';
    $('#nameErr').hidden = true;
    showView('#vSetup');
  }
  $$('.mode').forEach((b) => (b.onclick = () => {
    $$('.mode').forEach((x) => x.setAttribute('aria-pressed', 'false'));
    b.setAttribute('aria-pressed', 'true');
    mode = b.dataset.mode;
  }));

  $('#go').onclick = () => {
    const name = $('#fName').value.trim();
    if (!name) { $('#nameErr').hidden = false; $('#fName').focus(); return; }
    me.name = name; me.dist = $('#fDist').value.trim();
    localStorage.setItem(STORE_ME, JSON.stringify(me));

    questions = curTopic.qs.map((q, i) => ({ ...q, origIdx: i }));
    if ($('#shuf').checked) {
      for (let i = questions.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [questions[i], questions[j]] = [questions[j], questions[i]]; }
    }
    answers = new Array(questions.length).fill(null);
    curIdx = 0;
    clearInterval(timerInt);
    startedAt = Date.now();
    if (mode === 'exam') {
      secLeft = curTopic.mins * 60;
      updateTimer();
      timerInt = setInterval(() => { secLeft--; updateTimer(); if (secLeft <= 0) { clearInterval(timerInt); toast('⏰ समय समाप्त! Time up.'); finishQuiz(); } }, 1000);
    } else $('#pTimer').textContent = 'PRACTICE';
    buildPalette();
    renderQuestion();
    showView('#vPlay');
  };

  // --- PLAY ---
  function updateTimer() {
    const m = String(Math.floor(secLeft / 60)).padStart(2, '0'), s = String(secLeft % 60).padStart(2, '0');
    $('#pTimer').textContent = `⏱ ${m}:${s}`;
  }
  function buildPalette() {
    const pal = $('#pPal');
    pal.innerHTML = '';
    questions.forEach((_, i) => {
      const b = document.createElement('button');
      b.textContent = i + 1;
      b.onclick = () => { curIdx = i; renderQuestion(); };
      pal.appendChild(b);
    });
  }
  function updatePalette() {
    const btns = $('#pPal').children;
    for (let i = 0; i < btns.length; i++) {
      btns[i].className = '';
      if (answers[i] === 4) btns[i].classList.add('s');
      else if (answers[i] !== null) {
        if (mode === 'practice') btns[i].classList.add(answers[i] === questions[i].a ? 'ok' : 'bad');
        else btns[i].classList.add('a');
      }
      if (i === curIdx) btns[i].classList.add('cur');
    }
  }
  function renderQuestion() {
    const q = questions[curIdx], ans = answers[curIdx];
    const locked = mode === 'practice' && ans !== null;
    $('#pCount').textContent = `Q ${curIdx + 1} / ${questions.length}`;
    $('#pTrack').style.width = `${((curIdx + 1) / questions.length) * 100}%`;
    let optsHtml = q.o.map((opt, idx) => {
      let cls = 'opt';
      if (ans === idx) cls += ' sel';
      if (locked) { if (idx === q.a) cls += ' ok'; else if (ans === idx) cls += ' bad'; }
      return `<button class="${cls}" data-opt="${idx}" ${locked ? 'disabled' : ''}><span class="b">${L[idx]}</span><span class="bi">${bi(opt[0], opt[1])}</span></button>`;
    }).join('');
    optsHtml += `<button class="opt e ${ans === 4 ? 'sel' : ''}" data-opt="4" ${locked ? 'disabled' : ''}><span class="b">E</span><span><span class="hi">प्रयास नहीं किया गया (0 अंक)</span><span class="en">Not Attempted (0 marks)</span></span></button>`;
    const expHtml = locked ? `<div class="exp"><b>व्याख्या / Explanation:</b> <span class="bi">${bi(q.x[0], q.x[1])}</span></div>` : '';
    $('#pCard').innerHTML = `<div class="qcard"><p class="qt bi">${bi(q.q[0], q.q[1])}</p><div class="opts">${optsHtml}</div>${expHtml}</div>`;
    $$('[data-opt]', $('#pCard')).forEach((b) => (b.onclick = () => { answers[curIdx] = parseInt(b.dataset.opt, 10); renderQuestion(); }));
    $('#pBack').disabled = curIdx === 0;
    $('#pNext').innerHTML = curIdx === questions.length - 1 ? '<span class="hi">सबमिट करें ✓</span><span class="en">Submit ✓</span>' : '<span class="hi">अगला →</span><span class="en">Next →</span>';
    updatePalette();
  }
  $('#pBack').onclick = () => { if (curIdx > 0) { curIdx--; renderQuestion(); } };
  $('#pSkip').onclick = () => { answers[curIdx] = 4; if (curIdx < questions.length - 1) curIdx++; renderQuestion(); };
  $('#pNext').onclick = () => {
    if (curIdx < questions.length - 1) { curIdx++; renderQuestion(); return; }
    const left = answers.filter((a) => a === null).length;
    if (left && !confirm(`${left} प्रश्न खाली हैं (हर खाली पर −⅓)। फिर भी सबमिट करें?\n${left} questions are blank (−⅓ each). Submit anyway?`)) return;
    finishQuiz();
  };

  // --- RESULT ---
  async function sendAttempt(payload) {
    const el = $('#rSync');
    el.textContent = '⏳ लीडरबोर्ड पर स्कोर भेजा जा रहा है… / Submitting score…';
    try {
      await api('/api/attempts', { method: 'POST', body: JSON.stringify(payload) });
      el.innerHTML = '✅ <span class="hi">आपका स्कोर दर्ज हो गया।</span><span class="en">Your score has been recorded.</span>';
    } catch (e) {
      el.innerHTML = '⚠️ स्कोर दर्ज नहीं हो पाया / Could not record score. <button class="btn sm" id="rRetry">↻ Retry</button>';
      $('#rRetry').onclick = () => sendAttempt(payload);
    }
  }

  function finishQuiz() {
    clearInterval(timerInt);
    let correct = 0, wrong = 0, skipped = 0, blank = 0;
    questions.forEach((q, i) => {
      const a = answers[i];
      if (a === null) blank++; else if (a === 4) skipped++; else if (a === q.a) correct++; else wrong++;
    });
    const net = correct - (wrong + blank) / 3;
    const netFixed = Math.max(0, net).toFixed(2);
    const pct = Math.max(0, Math.round((net / questions.length) * 100));
    if (!stats.done.includes(curTopic.id)) stats.done.push(curTopic.id);
    if (pct > stats.best) stats.best = pct;
    stats.solved += correct + wrong;
    localStorage.setItem(STORE_STATS, JSON.stringify(stats));

    // Send answers (in original question order) — the server recalculates the score.
    const byOrig = new Array(curTopic.qs.length).fill(null);
    questions.forEach((q, i) => (byOrig[q.origIdx] = answers[i]));
    sendAttempt({
      topicId: curTopic.id, name: me.name, district: me.dist, mode,
      answers: byOrig, durationSec: Math.round((Date.now() - startedAt) / 1000),
    });

    const name = me.name || 'Candidate', dist = me.dist || 'Bihar';
    $('#rTag').textContent = mode === 'exam' ? 'RESULT SUMMARY · EXAM' : 'RESULT SUMMARY · PRACTICE';
    $('#rWho').textContent = `${name} (${dist}) · ${curTopic.hi}`;
    $('#rScore').innerHTML = `${netFixed} <small>/ ${questions.length} (${pct}%)</small>`;
    $('#rMsg').textContent = pct >= 75 ? 'उत्कृष्ट प्रदर्शन! (Excellent)' : pct >= 50 ? 'अच्छा प्रयास! (Good Job)' : 'और अभ्यास की आवश्यकता है। (Keep Practicing)';
    $('#rGrid').innerHTML = `
      <div><b style="color:var(--ok)">${correct}</b><span>सही (+1)</span></div>
      <div><b style="color:var(--bad)">${wrong}</b><span>गलत (−⅓)</span></div>
      <div><b>${skipped}</b><span>छोड़े E (0)</span></div>
      <div><b style="color:var(--bad)">${blank}</b><span>खाली (−⅓)</span></div>`;

    const renderReview = () => {
      const onlyW = $('#onlyWrong').checked;
      $('#rList').innerHTML = questions.map((q, i) => {
        const a = answers[i], isOk = a === q.a;
        if (onlyW && isOk) return '';
        const yourTxt = a === null ? 'खाली (Blank)' : a === 4 ? 'विकल्प E (Skipped)' : `${L[a]}. ${q.o[a][0]}`;
        const corrTxt = `${L[q.a]}. ${q.o[q.a][0]}`;
        return `<div class="rv"><p class="qt"><b>Q${i + 1}.</b> ${esc(q.q[0])}</p><p class="${isOk ? 'cc' : 'yy'}">आपका उत्तर: ${esc(yourTxt)}</p>${!isOk ? `<p class="cc">सही उत्तर: ${esc(corrTxt)}</p>` : ''}<div class="exp"><b>व्याख्या:</b> ${esc(q.x[0])}</div></div>`;
      }).join('');
    };
    $('#onlyWrong').checked = false;
    $('#onlyWrong').onchange = renderReview;
    renderReview();

    $('#rSave').onclick = () => {
      savedHistory.unshift({ date: new Date().toLocaleString('hi-IN'), topic: curTopic.hi, who: `${name} (${dist})`, score: `${netFixed}/${questions.length} (${pct}%)`, html: $('#rList').innerHTML });
      localStorage.setItem(STORE_HIST, JSON.stringify(savedHistory));
      toast('रिज़ल्ट और व्याख्या इस डिवाइस पर सेव हो गए!');
    };
    $('#rPdf').onclick = () => window.print();
    $('#rCopy').onclick = () => {
      navigator.clipboard.writeText(`ZENA WAY Result\n${name} (${dist})\nTopic: ${curTopic.hi}\nScore: ${netFixed}/${questions.length} (${pct}%)\n${location.origin}`);
      toast('रिज़ल्ट कॉपी हो गया!');
    };
    $('#rAgain').onclick = () => openSetup();
    showView('#vResult');
  }

  // --- HISTORY (this device) ---
  $('#openHistBtn').onclick = () => {
    const box = $('#hList');
    if (!savedHistory.length) box.innerHTML = '<p class="muted">अभी तक कोई रिज़ल्ट सेव नहीं किया गया है।</p>';
    else {
      // h.html was built from escaped text in renderReview, so it is safe to re-insert.
      box.innerHTML = savedHistory.map((h, idx) => `<div class="hcard"><div style="display:flex;justify-content:space-between;align-items:center"><b>${esc(h.topic)}</b><button class="del-btn" data-hdel="${idx}">🗑</button></div>
        <div class="muted">${esc(h.who)} · ${esc(h.date)}</div><div style="font-size:20px;font-weight:800;color:var(--red);margin-top:4px">स्कोर: ${esc(h.score)}</div>
        <details><summary>पूरी व्याख्या देखें / छुपाएँ</summary><div style="margin-top:10px">${h.html}</div></details></div>`).join('');
      $$('[data-hdel]', box).forEach((b) => (b.onclick = () => {
        savedHistory.splice(parseInt(b.dataset.hdel, 10), 1);
        localStorage.setItem(STORE_HIST, JSON.stringify(savedHistory));
        $('#openHistBtn').click();
      }));
    }
    showView('#vHistory');
  };

  // Keep the topic list fresh: reload whenever the visitor comes back to the tab
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && !$('#vHome').hidden) refreshTopics();
  });

  refreshTopics();
  showView('#vHome');
})();
