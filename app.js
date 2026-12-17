(function () {
  'use strict';

  const DATA = window.QUIZ_DATA;
  const app = document.getElementById('app');
  if (!DATA || !Array.isArray(DATA.chapters)) {
    app.innerHTML = '<div class="empty">题库数据没有加载成功，请确认 quiz_data.js 与 index.html 在同一目录。</div>';
    return;
  }

  const CHAPTERS = DATA.chapters;
  const flat = [];
  CHAPTERS.forEach(function (chapter, ci) {
    chapter.sections.forEach(function (section, si) {
      section.questions.forEach(function (q, qi) {
        flat.push(Object.assign({}, q, {
          chapter: chapter.name,
          chapterIndex: ci,
          section: section.name,
          sectionIndex: si,
          sectionType: section.type,
          index: flat.length
        }));
      });
    });
  });
  const byId = new Map(flat.map(function (q) { return [q.id, q]; }));

  const STORAGE_KEY = 'quiz-app-v1';
  const draftCache = {};

  function clone(obj) { return JSON.parse(JSON.stringify(obj)); }
  function loadStore() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return { records: {}, bookmarks: [], last: null };
      const parsed = JSON.parse(raw);
      return {
        records: parsed && parsed.records ? parsed.records : {},
        bookmarks: parsed && Array.isArray(parsed.bookmarks) ? parsed.bookmarks : [],
        last: parsed && parsed.last ? parsed.last : null
      };
    } catch (e) {
      return { records: {}, bookmarks: [], last: null };
    }
  }
  let store = loadStore();
  function saveStore() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(store)); } catch (e) {}
  }

  let view = 'home';
  let queue = [];
  let current = 0;
  let sessionTitle = '';
  let finished = false;
  let currentSelection = new Set();

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  function isObjective(q) { return q.type === 'single' || q.type === 'multiple'; }
  function isSubjective(q) { return q.type === 'subjective'; }
  function isWrong(q) {
    const r = store.records[q.id];
    if (!r) return false;
    return (isObjective(q) && r.status === 'wrong') || (isSubjective(q) && r.status === 'review');
  }
  function isDone(q) { return !!store.records[q.id]; }
  function formatAnswer(q) {
    if (q.type === 'multiple') return q.answer.join('');
    if (q.type === 'single') return q.answer.join(' / ');
    return '';
  }
  function typeLabel(q) {
    if (q.type === 'single') return '单选题';
    if (q.type === 'multiple') return '多选题';
    return '主观题';
  }
  function typeBadgeClass(q) {
    if (q.type === 'single') return 'badge-blue';
    if (q.type === 'multiple') return 'badge-amber';
    return 'badge-green';
  }

  function totalStats() {
    let objTotal = 0, subTotal = 0, objAnswered = 0, objCorrect = 0;
    let subViewed = 0, subCorrect = 0, subReview = 0, done = 0;
    flat.forEach(function (q) {
      const r = store.records[q.id];
      if (r) done += 1;
      if (isObjective(q)) {
        objTotal += 1;
        if (r) {
          objAnswered += 1;
          if (r.status === 'correct') objCorrect += 1;
        }
      } else {
        subTotal += 1;
        if (r) {
          subViewed += 1;
          if (r.status === 'correct') subCorrect += 1;
          if (r.status === 'review') subReview += 1;
        }
      }
    });
    const wrong = flat.filter(isWrong).length;
    return {
      total: flat.length,
      objTotal: objTotal,
      subTotal: subTotal,
      objAnswered: objAnswered,
      objCorrect: objCorrect,
      subViewed: subViewed,
      subCorrect: subCorrect,
      subReview: subReview,
      done: done,
      wrong: wrong,
      accuracy: objAnswered ? Math.round(objCorrect / objAnswered * 100) : 0
    };
  }
  function chapterStats(chapter) {
    let total = 0, done = 0;
    chapter.sections.forEach(function (sec) {
      sec.questions.forEach(function (q) {
        total += 1;
        if (store.records[q.id]) done += 1;
      });
    });
    return { total: total, done: done, pct: total ? Math.round(done / total * 100) : 0 };
  }
  function sectionStats(section) {
    let total = section.questions.length, done = 0;
    section.questions.forEach(function (q) { if (store.records[q.id]) done += 1; });
    return { total: total, done: done };
  }
  function queueStats() {
    let objTotal = 0, objAnswered = 0, objCorrect = 0, objWrong = 0;
    let subTotal = 0, subSeen = 0, subCorrect = 0, subReview = 0;
    queue.forEach(function (q) {
      const r = store.records[q.id];
      if (isObjective(q)) {
        objTotal += 1;
        if (r) {
          objAnswered += 1;
          if (r.status === 'correct') objCorrect += 1;
          else if (r.status === 'wrong') objWrong += 1;
        }
      } else {
        subTotal += 1;
        if (r) {
          subSeen += 1;
          if (r.status === 'correct') subCorrect += 1;
          else if (r.status === 'review') subReview += 1;
        }
      }
    });
    return {
      objTotal: objTotal, objAnswered: objAnswered, objCorrect: objCorrect, objWrong: objWrong,
      subTotal: subTotal, subSeen: subSeen, subCorrect: subCorrect, subReview: subReview,
      wrongTotal: objWrong + subReview,
      answered: objAnswered + subSeen,
      accuracy: objAnswered ? Math.round(objCorrect / objAnswered * 100) : 0
    };
  }
  function queueHud() {
    let correct = 0, wrong = 0;
    queue.forEach(function (q) {
      const r = store.records[q.id];
      if (!r) return;
      if (isObjective(q)) {
        if (r.status === 'correct') correct += 1;
        else if (r.status === 'wrong') wrong += 1;
      } else {
        if (r.status === 'correct') correct += 1;
        else if (r.status === 'review') wrong += 1;
      }
    });
    return { correct: correct, wrong: wrong };
  }

  /* ---------------- home ---------------- */
  function validLast() {
    if (!store.last || !Array.isArray(store.last.ids)) return null;
    const ids = store.last.ids.filter(function (id) { return byId.has(id); });
    if (!ids.length) return null;
    return { ids: ids, currentId: store.last.currentId, title: store.last.title || '上次练习' };
  }

  function renderHome() {
    view = 'home';
    finished = false;
    const s = totalStats();
    const last = validLast();
    const wrongCount = s.wrong;
    const bookmarkCount = store.bookmarks.filter(function (id) { return byId.has(id); }).length;
    const unansweredCount = s.total - s.done;

    const heroButtons = [];
    if (last) {
      heroButtons.push('<button class="btn btn-primary" data-action="resume">继续上次</button>');
      heroButtons.push('<button class="btn btn-ghost" data-action="start-all">顺序练习</button>');
    } else {
      heroButtons.push('<button class="btn btn-primary" data-action="start-all">开始顺序练习</button>');
    }
    heroButtons.push('<button class="btn btn-ghost" data-action="start-random">随机 20 题</button>');

    const chapterHtml = CHAPTERS.map(function (chapter, ci) {
      const st = chapterStats(chapter);
      const open = ci === 0 ? ' open' : '';
      const sectionsHtml = chapter.sections.map(function (sec, si) {
        const ss = sectionStats(sec);
        const disabled = sec.questions.length ? '' : ' disabled';
        return '<div class="section-row">' +
          '<div class="section-info">' +
            '<div class="section-name">' + esc(sec.name) + '</div>' +
            '<div class="section-meta">' + sec.questions.length + ' 题 · 已练 ' + ss.done + ' · ' + (sec.type === 'objective' ? '自动判分' : '自评') + '</div>' +
          '</div>' +
          '<button class="btn-sm" data-action="start-section" data-chapter="' + ci + '" data-section="' + si + '"' + disabled + '>开始</button>' +
        '</div>';
      }).join('');
      return '<details class="chapter-card"' + open + '>' +
        '<summary>' +
          '<div class="chapter-info">' +
            '<div class="chapter-title">' + esc(chapter.name) + '</div>' +
            '<div class="chapter-meta">' + chapter.sections.length + ' 个题型 · ' + st.total + ' 题 · 已练 ' + st.done + '/' + st.total + '</div>' +
            '<div class="chapter-bar"><i style="width:' + st.pct + '%"></i></div>' +
          '</div>' +
          '<span class="chevron">⌄</span>' +
        '</summary>' +
        '<div class="chapter-body">' +
          '<div class="chapter-body-top">' +
            '<div class="section-info">' +
              '<div class="section-name">整章练习</div>' +
              '<div class="section-meta">从本章第一题开始，按原顺序完成</div>' +
            '</div>' +
            '<button class="btn-sm" data-action="start-chapter" data-chapter="' + ci + '"' + (st.total ? '' : ' disabled') + '>开始本章</button>' +
          '</div>' +
          sectionsHtml +
        '</div>' +
      '</details>';
    }).join('');

    app.innerHTML =
      '<header class="hero">' +
        '<div class="hero-inner">' +
          '<div class="brand">📚 题库 · 刷题</div>' +
          '<h1>把题库做一遍</h1>' +
          '<p>330 道选择题自动判分，66 道主观题对照参考答案自测。题目、选项与答案均来自两份 PDF。</p>' +
          '<div class="stats">' +
            '<div class="stat"><div class="value">' + s.total + '</div><div class="label">总题量</div></div>' +
            '<div class="stat"><div class="value">' + s.done + '</div><div class="label">已练</div></div>' +
            '<div class="stat"><div class="value">' + (s.objAnswered ? s.accuracy + '%' : '—') + '</div><div class="label">选择题正确率</div></div>' +
            '<div class="stat"><div class="value">' + s.wrong + '</div><div class="label">待复习</div></div>' +
          '</div>' +
          '<div class="hero-actions">' + heroButtons.join('') + '</div>' +
        '</div>' +
      '</header>' +
      '<main class="page">' +
        '<section class="panel">' +
          '<h2>章节练习</h2>' +
          '<p class="sub">展开章节，按题型开始。单选题自动判分，多选题需要选出全部正确答案；主观题先自己作答，再查看参考答案自评。</p>' +
          chapterHtml +
        '</section>' +
        '<section class="panel">' +
          '<h2>学习工具</h2>' +
          '<p class="sub">错题和收藏会保存在本机浏览器中，下次打开还能继续。</p>' +
          '<div class="tool-grid">' +
            '<div class="tool-card">' +
              '<h3>错题复习</h3>' +
              '<p>' + wrongCount + ' 道选择题答错或主观题标记“需要复习”。</p>' +
              '<button class="btn-sm" data-action="review-wrong"' + (wrongCount ? '' : ' disabled') + '>开始复习</button>' +
            '</div>' +
            '<div class="tool-card">' +
              '<h3>收藏题目</h3>' +
              '<p>' + bookmarkCount + ' 道题已收藏，可集中回看。</p>' +
              '<button class="btn-sm" data-action="start-bookmarks"' + (bookmarkCount ? '' : ' disabled') + '>开始复习</button>' +
            '</div>' +
            '<div class="tool-card">' +
              '<h3>未做题目</h3>' +
              '<p>' + unansweredCount + ' 道题还没有做过或查看答案。</p>' +
              '<button class="btn-sm" data-action="start-unanswered"' + (unansweredCount ? '' : ' disabled') + '>开始刷题</button>' +
            '</div>' +
            '<div class="tool-card">' +
              '<h3>重置进度</h3>' +
              '<p>清空做题记录、错题和收藏，重新开始。</p>' +
              '<button class="btn-sm btn-danger" data-action="reset">重置</button>' +
            '</div>' +
          '</div>' +
        '</section>' +
        '<section class="panel">' +
          '<h2>PDF 资料</h2>' +
          '<p class="sub">需要对照原文档时，可以直接打开两份 PDF。</p>' +
          '<div class="pdf-links">' +
            '<a class="btn btn-outline" href="assets/题目（去答案版）.pdf" target="_blank" rel="noopener">题目 PDF</a>' +
            '<a class="btn btn-outline" href="assets/答案版.pdf" target="_blank" rel="noopener">答案 PDF</a>' +
          '</div>' +
          '<p class="small muted" style="margin:14px 0 0;line-height:1.7;">' +
            '选择题答案按原题号整理；主观题参考答案保留评分点。题号、答案按原文保留，个别缺号、重号或并列答案未作改动。' +
          '</p>' +
        '</section>' +
      '</main>';
    window.scrollTo(0, 0);
  }

  /* ---------------- quiz ---------------- */
  function startSession(ids, title, startId) {
    const seen = new Set();
    const validIds = [];
    ids.forEach(function (id) {
      if (byId.has(id) && !seen.has(id)) { seen.add(id); validIds.push(id); }
    });
    if (!validIds.length) { window.alert('没有可做的题目。'); return; }
    queue = validIds.map(function (id) { return byId.get(id); });
    current = 0;
    if (startId) {
      const idx = queue.findIndex(function (q) { return q.id === startId; });
      if (idx >= 0) current = idx;
    }
    sessionTitle = title || '练习';
    finished = false;
    view = 'quiz';
    const q = queue[current];
    store.last = { ids: queue.map(function (item) { return item.id; }), currentId: q.id, title: sessionTitle };
    saveStore();
    renderQuiz(true);
  }
  function resumeSession() {
    const last = validLast();
    if (!last) { store.last = null; saveStore(); renderHome(); return; }
    startSession(last.ids, last.title, last.currentId);
  }
  function currentQuestion() { return queue[current]; }
  function currentRecord() {
    const q = currentQuestion();
    return q ? store.records[q.id] : null;
  }

  function renderQuiz(scrollTop) {
    if (finished) { renderSummary(); return; }
    if (!queue.length) { renderHome(); return; }
    const q = currentQuestion();
    const rec = store.records[q.id];
    const subjective = isSubjective(q);
    const submitted = !subjective && !!rec;
    const revealed = subjective && !!rec;
    currentSelection = new Set(rec && rec.selected ? rec.selected : []);

    const hud = queueHud();
    const pct = Math.round((current + 1) / queue.length * 100);
    const isLast = current === queue.length - 1;
    const bookmarked = store.bookmarks.indexOf(q.id) !== -1;

    let body = '';
    if (q.material) {
      body += '<div class="material"><div class="material-label">题目材料</div>' + esc(q.material) + '</div>';
    }
    body += '<div class="q-stem">' + esc(q.stem) + '</div>';

    if (!subjective) {
      const answerSet = new Set(q.answer);
      const optionsHtml = q.options.map(function (o) {
        const selected = currentSelection.has(o.key);
        let cls = 'option';
        if (selected) cls += ' selected';
        if (submitted) {
          if (answerSet.has(o.key)) cls += ' correct';
          if (selected && !answerSet.has(o.key)) cls += ' wrong';
        }
        return '<button class="' + cls + '" data-action="option" data-option="' + esc(o.key) + '"' + (submitted ? ' disabled' : '') + '>' +
          '<span class="key">' + esc(o.key) + '</span>' +
          '<span class="opt-text">' + esc(o.text) + '</span>' +
        '</button>';
      }).join('');
      body += '<div class="options">' + optionsHtml + '</div>';
      if (submitted) {
        const correct = rec.status === 'correct';
        body += '<div class="feedback ' + (correct ? 'good' : 'bad') + '" aria-live="polite">' +
          '<b>' + (correct ? '回答正确' : '回答错误') + '</b><br>' +
          '正确答案：<span class="answer">' + esc(formatAnswer(q)) + '</span>' +
          (q.note ? '<small>' + esc(q.note) + '</small>' : '') +
        '</div>';
      }
    } else {
      const draft = draftCache[q.id] || '';
      body += '<div class="subjective-box">' +
        '<textarea id="subjective-input" placeholder="先自己写一写，再对照参考答案（可选）">' + esc(draft) + '</textarea>';
      if (!revealed) {
        body += '<div class="subjective-actions"><button class="btn btn-main" data-action="reveal">查看参考答案</button></div>';
      } else {
        const paragraphs = q.answer.map(function (p) { return '<p>' + esc(p) + '</p>'; }).join('');
        body += '<div class="answer-box"><div class="label">参考答案</div>' + paragraphs + '</div>';
        body += '<div class="self-check">' +
          '<button class="btn-sm' + (rec.status === 'correct' ? ' chosen' : '') + '" data-action="self-correct">我答对了</button>' +
          '<button class="btn-sm' + (rec.status === 'review' ? ' chosen' : '') + '" data-action="self-review">需要复习</button>' +
        '</div>' +
        '<div class="small muted" style="margin-top:8px">对照参考答案后，给自己一个评价。</div>';
      }
      body += '</div>';
    }

    const meta = '<div class="q-meta">' +
      '<span class="badge ' + typeBadgeClass(q) + '">' + typeLabel(q) + '</span>' +
      '<span class="q-index">第 ' + (current + 1) + ' 题 · ' + (subjective ? '自评' : '原题号 ' + q.num) + '</span>' +
    '</div>';

    let rightActions = '';
    if (!subjective) {
      const submitDisabled = submitted || currentSelection.size === 0;
      rightActions += '<button class="btn btn-main" data-action="submit"' + (submitDisabled ? ' disabled' : '') + '>提交答案</button>';
      rightActions += '<button class="btn ' + (submitted ? 'btn-main' : 'btn-outline') + '" data-action="next">' + (isLast ? (submitted ? '完成' : '跳过') : '下一题') + '</button>';
    } else {
      rightActions += '<button class="btn ' + (revealed ? 'btn-main' : 'btn-outline') + '" data-action="next">' + (isLast ? (revealed ? '完成' : '跳过') : (revealed ? '下一题' : '跳过')) + '</button>';
    }

    app.innerHTML =
      '<header class="quiz-header">' +
        '<div class="quiz-header-inner">' +
          '<button class="icon-btn" data-action="back" aria-label="返回首页">←</button>' +
          '<div class="quiz-title">' +
            '<div class="quiz-crumb">' + esc(q.chapter) + ' · ' + esc(q.section) + '</div>' +
            '<div class="quiz-progress-text">第 ' + (current + 1) + ' / ' + queue.length + ' 题</div>' +
          '</div>' +
          '<div class="quiz-score">正确 ' + hud.correct + '<br>待复习 ' + hud.wrong + '</div>' +
        '</div>' +
        '<div class="progress-line"><i style="width:' + pct + '%"></i></div>' +
      '</header>' +
      '<main class="quiz-main">' +
        '<div class="question-card">' +
          meta +
          body +
          '<div class="actions">' +
            '<div class="actions-left">' +
              '<button class="btn btn-outline" data-action="prev"' + (current === 0 ? ' disabled' : '') + '>上一题</button>' +
              '<button class="bookmark-btn' + (bookmarked ? ' bookmarked' : '') + '" data-action="bookmark">' +
                '<span class="star">' + (bookmarked ? '★' : '☆') + '</span>' + (bookmarked ? '已收藏' : '收藏') +
              '</button>' +
            '</div>' +
            '<div class="actions-right">' + rightActions + '</div>' +
          '</div>' +
        '</div>' +
      '</main>';

    if (scrollTop) window.scrollTo(0, 0);
  }

  function renderSummary() {
    const s = queueStats();
    const acc = s.objTotal === 0 ? (s.subSeen + '/' + s.subTotal) : (s.objAnswered ? s.accuracy + '%' : '—');
    const bigLabel = s.objTotal === 0 ? '主观题已查看' : '选择题正确率';
    const reviewCount = s.wrongTotal;
    app.innerHTML =
      '<header class="quiz-header">' +
        '<div class="quiz-header-inner">' +
          '<button class="icon-btn" data-action="home" aria-label="返回首页">←</button>' +
          '<div class="quiz-title">' +
            '<div class="quiz-crumb">' + esc(sessionTitle || '练习') + '</div>' +
            '<div class="quiz-progress-text">本组完成</div>' +
          '</div>' +
        '</div>' +
      '</header>' +
      '<main class="quiz-main">' +
        '<div class="question-card summary">' +
          '<h2>本组完成</h2>' +
          '<div class="big">' + acc + '</div>' +
          '<div class="big-label">' + bigLabel + '</div>' +
          '<div class="summary-grid">' +
            '<div class="summary-card"><div class="value">' + s.objCorrect + '/' + s.objAnswered + '</div><div class="label">选择题正确 / 已做</div></div>' +
            '<div class="summary-card"><div class="value">' + s.subSeen + '/' + s.subTotal + '</div><div class="label">主观题已查看</div></div>' +
            '<div class="summary-card"><div class="value">' + reviewCount + '</div><div class="label">待复习</div></div>' +
          '</div>' +
          '<p class="small muted" style="line-height:1.7;margin:0;">' +
            (reviewCount ? '还有 ' + reviewCount + ' 道题需要复习，可以再刷一遍错题。' : '这一组没有待复习的题目，继续保持。') +
          '</p>' +
          '<div class="summary-actions">' +
            '<button class="btn btn-outline" data-action="home">返回首页</button>' +
            '<button class="btn btn-outline" data-action="restart">重做本组</button>' +
            (reviewCount ? '<button class="btn btn-main" data-action="review-queue-wrong">复习本组错题</button>' : '') +
          '</div>' +
        '</div>' +
      '</main>';
    window.scrollTo(0, 0);
  }

  function selectOption(key) {
    const q = currentQuestion();
    if (!q || !isObjective(q)) return;
    if (store.records[q.id]) return;
    const exists = (q.options || []).some(function (o) { return o.key === key; });
    if (!exists) return;
    if (q.type === 'single') currentSelection = new Set([key]);
    else {
      currentSelection = new Set(currentSelection);
      if (currentSelection.has(key)) currentSelection.delete(key);
      else currentSelection.add(key);
    }
    document.querySelectorAll('.option').forEach(function (btn) {
      btn.classList.toggle('selected', currentSelection.has(btn.dataset.option));
    });
    const submit = document.querySelector('[data-action="submit"]');
    if (submit) submit.disabled = currentSelection.size === 0;
  }

  function submitAnswer() {
    const q = currentQuestion();
    if (!q || !isObjective(q)) return;
    if (currentSelection.size === 0) return;
    const selected = Array.from(currentSelection).sort();
    let correct;
    if (q.type === 'single') {
      correct = selected.length === 1 && q.answer.indexOf(selected[0]) !== -1;
    } else {
      correct = selected.length === q.answer.length && selected.every(function (x) { return q.answer.indexOf(x) !== -1; });
    }
    store.records[q.id] = { status: correct ? 'correct' : 'wrong', selected: selected, updatedAt: Date.now() };
    saveStore();
    renderQuiz();
  }

  function revealAnswer() {
    const q = currentQuestion();
    if (!q || !isSubjective(q)) return;
    if (!store.records[q.id]) {
      store.records[q.id] = { status: 'seen', updatedAt: Date.now() };
      saveStore();
    }
    renderQuiz();
  }

  function selfCheck(status) {
    const q = currentQuestion();
    if (!q || !isSubjective(q)) return;
    const rec = store.records[q.id] || {};
    rec.status = status;
    rec.updatedAt = Date.now();
    store.records[q.id] = rec;
    saveStore();
    renderQuiz();
  }

  function nextQuestion() {
    if (current < queue.length - 1) {
      current += 1;
      const q = currentQuestion();
      store.last = { ids: queue.map(function (item) { return item.id; }), currentId: q.id, title: sessionTitle };
      saveStore();
      renderQuiz(true);
    } else {
      finished = true;
      store.last = null;
      saveStore();
      renderQuiz(true);
    }
  }
  function prevQuestion() {
    if (current > 0) {
      current -= 1;
      const q = currentQuestion();
      store.last = { ids: queue.map(function (item) { return item.id; }), currentId: q.id, title: sessionTitle };
      saveStore();
      renderQuiz(true);
    }
  }
  function toggleBookmark() {
    const q = currentQuestion();
    if (!q) return;
    const idx = store.bookmarks.indexOf(q.id);
    if (idx === -1) store.bookmarks.push(q.id);
    else store.bookmarks.splice(idx, 1);
    saveStore();
    const btn = document.querySelector('[data-action="bookmark"]');
    if (btn) {
      const on = store.bookmarks.indexOf(q.id) !== -1;
      btn.classList.toggle('bookmarked', on);
      btn.innerHTML = '<span class="star">' + (on ? '★' : '☆') + '</span>' + (on ? '已收藏' : '收藏');
    }
  }
  function restartQueue() {
    queue.forEach(function (q) {
      delete store.records[q.id];
      delete draftCache[q.id];
    });
    current = 0;
    finished = false;
    const q = queue[0];
    store.last = { ids: queue.map(function (item) { return item.id; }), currentId: q.id, title: sessionTitle };
    saveStore();
    renderQuiz(true);
  }
  function reviewQueueWrong() {
    const ids = queue.filter(isWrong).map(function (q) { return q.id; });
    if (!ids.length) { window.alert('本组没有待复习的题目。'); return; }
    startSession(ids, '本组错题复习');
  }

  /* ---------------- events ---------------- */
  app.addEventListener('click', function (e) {
    const el = e.target.closest('[data-action]');
    if (!el) return;
    const action = el.dataset.action;
    if (action === 'start-all') {
      startSession(flat.map(function (q) { return q.id; }), '全部题目');
    } else if (action === 'start-random') {
      startSession(shuffle(flat.map(function (q) { return q.id; })).slice(0, 20), '随机 20 题');
    } else if (action === 'resume') {
      resumeSession();
    } else if (action === 'start-chapter') {
      const ci = Number(el.dataset.chapter);
      const chapter = CHAPTERS[ci];
      const ids = chapter.sections.reduce(function (acc, sec) { return acc.concat(sec.questions.map(function (q) { return q.id; })); }, []);
      startSession(ids, chapter.name);
    } else if (action === 'start-section') {
      const ci = Number(el.dataset.chapter);
      const si = Number(el.dataset.section);
      const chapter = CHAPTERS[ci];
      const sec = chapter.sections[si];
      startSession(sec.questions.map(function (q) { return q.id; }), chapter.name + ' · ' + sec.name);
    } else if (action === 'review-wrong') {
      const ids = flat.filter(isWrong).map(function (q) { return q.id; });
      startSession(ids, '错题复习');
    } else if (action === 'start-bookmarks') {
      const ids = store.bookmarks.filter(function (id) { return byId.has(id); });
      startSession(ids, '收藏题目');
    } else if (action === 'start-unanswered') {
      const ids = flat.filter(function (q) { return !store.records[q.id]; }).map(function (q) { return q.id; });
      startSession(ids, '未做题目');
    } else if (action === 'reset') {
      if (!window.confirm('确定清空所有做题记录、错题和收藏吗？此操作不可撤销。')) return;
      store = { records: {}, bookmarks: [], last: null };
      saveStore();
      renderHome();
    } else if (action === 'back') {
      view = 'home';
      renderHome();
    } else if (action === 'home') {
      view = 'home';
      renderHome();
    } else if (action === 'option') {
      selectOption(el.dataset.option);
    } else if (action === 'submit') {
      submitAnswer();
    } else if (action === 'reveal') {
      revealAnswer();
    } else if (action === 'self-correct') {
      selfCheck('correct');
    } else if (action === 'self-review') {
      selfCheck('review');
    } else if (action === 'bookmark') {
      toggleBookmark();
    } else if (action === 'prev') {
      prevQuestion();
    } else if (action === 'next') {
      nextQuestion();
    } else if (action === 'restart') {
      restartQueue();
    } else if (action === 'review-queue-wrong') {
      reviewQueueWrong();
    }
  });

  app.addEventListener('input', function (e) {
    if (e.target && e.target.id === 'subjective-input') {
      const q = currentQuestion();
      if (q) draftCache[q.id] = e.target.value;
    }
  });

  document.addEventListener('keydown', function (e) {
    if (view !== 'quiz' || finished) return;
    const tag = (e.target && e.target.tagName) ? e.target.tagName.toUpperCase() : '';
    if (tag === 'TEXTAREA' || tag === 'INPUT') return;
    if (e.key === 'ArrowLeft') { e.preventDefault(); prevQuestion(); return; }
    if (e.key === 'ArrowRight') { e.preventDefault(); nextQuestion(); return; }
    const q = currentQuestion();
    if (!q) return;
    if (isObjective(q)) {
      const key = e.key.toUpperCase();
      if (/^[A-E]$/.test(key) && !store.records[q.id]) {
        e.preventDefault();
        selectOption(key);
        return;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        if (!store.records[q.id]) {
          if (currentSelection.size > 0) submitAnswer();
        } else {
          nextQuestion();
        }
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (store.records[q.id]) nextQuestion();
    }
  });

  renderHome();
})();
