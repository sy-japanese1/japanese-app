// 화면과 연습 흐름
(function () {
  'use strict';

  const $ = (sel) => document.querySelector(sel);
  const app = $('#app');

  // ---------- 저장 (휴대폰 브라우저 안에만 저장, 로그인 없음) ----------
  const store = {
    get(key, def) {
      try {
        const v = localStorage.getItem('jp-app:' + key);
        return v === null ? def : JSON.parse(v);
      } catch (e) {
        return def;
      }
    },
    set(key, v) {
      try {
        localStorage.setItem('jp-app:' + key, JSON.stringify(v));
      } catch (e) {
        /* 저장 공간이 없으면 무시 */
      }
    },
  };

  const settings = Object.assign(
    { rate: 0.9, pitch: 1.1, showFurigana: true, showRomaji: false, showHangul: true, hideJapanese: false },
    store.get('settings', {})
  );

  // ---------- 작은 도우미 ----------
  function el(tag, attrs, ...children) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (k === 'class') e.className = v;
      else if (k === 'text') e.textContent = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (v !== false && v !== null && v !== undefined) e.setAttribute(k, v === true ? '' : v);
    }
    for (const c of children.flat()) if (c !== null && c !== undefined && c !== false) e.append(c.nodeType ? c : document.createTextNode(c));
    return e;
  }

  function rubyNode(segs) {
    const span = el('span', { class: 'ja', lang: 'ja' });
    for (const s of segs) {
      if (s[1]) span.append(el('ruby', {}, s[0], el('rt', { text: s[1] })));
      else span.append(s[0]);
    }
    return span;
  }

  const say = (text, slow) => Speech.speak(text, { rate: slow ? Math.max(0.6, settings.rate - 0.3) : settings.rate, pitch: settings.pitch });
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  // ---------- 데이터 ----------
  // 상황마다 쉬움(하)·어려움(상) 단계가 있다. 처음에는 쉬움부터.
  let situations = [];
  let situation = null;
  let byId = new Map();

  let course = [];
  async function loadData() {
    const [index, c] = await Promise.all([
      fetch('data/index.json?v=12').then((r) => r.json()),
      fetch('data/course.json?v=12').then((r) => r.json()),
    ]);
    course = c.course;
    situations = await Promise.all(index.situations.map(async (m) => (await fetch(m.file + '?v=12')).json()));
    for (const st of situations) for (const x of st.sentences) byId.set(x.id, x);
    const saved = store.get('situation', null);
    situation = situations.find((x) => x.id === saved) || situations[0];
  }

  // 같은 상황(예: 식당)의 단계들 (쉬움 먼저)
  const levelsOf = (key) => situations.filter((st) => st.situation === key).sort((a, b) => a.order - b.order);
  const levelName = (st) => (st.level === '하' ? '쉬움 (하)' : st.level === '상' ? '어려움 (상)' : st.level || st.title);

  // ---------- 채점 사전 (kuromoji) ----------
  // 사전을 풀고 준비하는 일이 무거워서, 화면이 멈추지 않게 Web Worker 에서 돌린다.
  let dictState = 'loading';
  let worker = null;
  let reqId = 0;
  const pending = new Map();
  function loadDictionary() {
    try {
      worker = new Worker('js/kana-worker.js');
    } catch (e) {
      dictState = 'failed';
      return;
    }
    worker.onmessage = (e) => {
      const m = e.data;
      if (m.type === 'ready') dictState = 'ready';
      else if (m.type === 'failed') dictState = 'failed';
      else if (m.type === 'kana') {
        const resolve = pending.get(m.id);
        pending.delete(m.id);
        if (resolve) resolve(m.kanas);
        return;
      }
      refreshStatus();
    };
    worker.onerror = () => {
      dictState = 'failed';
      refreshStatus();
    };
  }
  // 인식된 글자들을 비교용 가나로 (사전이 준비될 때까지 기다림)
  function toKanaAll(texts) {
    if (!worker || dictState === 'failed') return Promise.resolve(texts.map((t) => Kana.toKana(t)));
    return new Promise((resolve) => {
      const id = ++reqId;
      pending.set(id, resolve);
      worker.postMessage({ id, texts });
    });
  }

  // ---------- 상태 표시 ----------
  let statusBox = null;
  function refreshStatus() {
    if (!statusBox) return;
    const problems = [];
    const notes = [];
    if (!Speech.canSpeak) problems.push('이 브라우저는 소리 내어 읽기를 지원하지 않아요.');
    else if (!Speech.voiceName()) notes.push('일본어 목소리 확인 중 (설정 ⚙ → 목소리 들어 보기로 확인할 수 있어요)');
    else notes.push('목소리: ' + Speech.voiceName());
    if (!Speech.canListen) problems.push('이 브라우저는 음성 인식을 지원하지 않아요. 크롬으로 열어 주세요.');
    if (dictState === 'loading') notes.push('채점 사전 내려받는 중 (처음 한 번만, 약 17MB)…');
    if (dictState === 'failed') problems.push('채점 사전을 못 받았어요. 인터넷 연결을 확인하고 새로고침해 주세요.');
    statusBox.className = 'status ' + (problems.length ? 'bad' : dictState === 'ready' && Speech.voiceName() ? 'ok' : '');
    statusBox.textContent = problems.concat(notes).join(' · ') || '준비 완료';
  }

  // ---------- 화면: 처음 ----------
  function setHeader(title, showBack) {
    $('#title').textContent = title;
    $('#back').hidden = !showBack;
  }

  function showHome() {
    Speech.stopSpeaking();
    setHeader('나만의 일본어 회화', false);
    app.replaceChildren();
    // 카카오톡 등 앱 안의 브라우저는 목소리·마이크가 안 되므로 크롬으로 열도록 안내
    const ua = navigator.userAgent;
    if (/KAKAOTALK|NAVER\(inapp|Instagram|FBAN|FBAV|Line\//i.test(ua)) {
      const here = location.href;
      const chromeUrl = /android/i.test(ua)
        ? 'intent://' + here.replace(/^https?:\/\//, '') + '#Intent;scheme=https;package=com.android.chrome;end'
        : 'kakaotalk://web/openExternal?url=' + encodeURIComponent(here);
      app.append(
        el(
          'div',
          { class: 'status bad' },
          '지금은 카카오톡 같은 앱 안에서 열려 있어서 목소리와 마이크가 안 돼요. 아래 버튼으로 크롬에서 열어 주세요.',
          el('a', { class: 'btn primary', href: chromeUrl, text: '크롬으로 열기' })
        )
      );
    }
    statusBox = el('div', { class: 'status' });
    app.append(statusBox);
    refreshStatus();

    // 여행 코스: 1 공항 → 2 식당 → 3 관광지 …
    const done = store.get('done', {});
    const list = el('div', { class: 'menu course' });
    for (const c of course) {
      const levels = c.situation ? levelsOf(c.situation) : [];
      if (c.soon || !levels.length) {
        list.append(el('div', { class: 'btn course-item soon' }, el('span', { class: 'course-icon', text: c.icon }), el('span', { class: 'course-title', text: `${c.num}. ${c.title}` }), el('span', { class: 'count', text: '준비 중' })));
        continue;
      }
      const ids = levels.flatMap((st) => st.sentences.map((x) => x.id));
      const pct = Math.round((ids.filter((id) => done[id]).length / ids.length) * 100);
      list.append(
        el(
          'button',
          { class: 'btn course-item', onclick: () => showSituation(c.situation) },
          el('span', { class: 'course-icon', text: c.icon }),
          el('span', { class: 'course-title', text: `${c.num}. ${c.title}` }),
          el('span', { class: 'count', text: `${pct}%` }),
          c.desc ? el('div', { class: 'course-desc', text: c.desc }) : null
        )
      );
    }
    app.append(el('div', { class: 'card' }, el('h2', { text: '✈️ 일본 여행 코스' }), el('p', { class: 'muted', text: '여행 순서대로 연습해요. 어느 것부터 해도 괜찮아요.' }), list));

    // 이상해요 목록
    const flags = store.get('flags', []);
    const review = store.get('review', []);
    const extra = el('div', { class: 'card' }, el('h2', { text: '내가 표시한 것' }));
    extra.append(el('p', { class: 'muted', text: `이상해요: ${flags.length}개 · 복습 목록: ${review.length}개` }));
    if (flags.length) {
      const text = flags.map((f) => `[${f.id}] ${f.ja}\n  들린 말: ${f.heard || '-'} / 판정: ${f.verdict || '-'}`).join('\n');
      extra.append(
        el('pre', { class: 'flags', text }),
        el('button', {
          class: 'btn small',
          text: '복사하기 (Claude에게 보내기용)',
          onclick: async (e) => {
            try {
              await navigator.clipboard.writeText(text);
              e.target.textContent = '복사했어요';
            } catch (err) {
              e.target.textContent = '복사 실패: 위 글을 길게 눌러 복사해 주세요';
            }
          },
        }),
        el('button', {
          class: 'btn small',
          text: '목록 비우기',
          onclick: () => {
            if (confirm('이상해요 목록을 비울까요?')) {
              store.set('flags', []);
              showHome();
            }
          },
        })
      );
    }
    app.append(extra);
  }

  function showSituation(key) {
    Speech.stopSpeaking();
    currentKey = key;
    practice = null;
    const c = course.find((x) => x.situation === key) || {};
    setHeader(`${c.num ? c.num + '. ' : ''}${c.title || ''}`, true);
    app.replaceChildren();
    // 단계 고르기
    const levels = levelsOf(key);
    if (!levels.includes(situation)) situation = levels[0];
    if (levels.length > 1) {
      const tabs = el('div', { class: 'row levels' });
      for (const st of levels) {
        tabs.append(
          el('button', {
            class: 'btn' + (st === situation ? ' primary' : ''),
            text: levelName(st),
            onclick: () => {
              situation = st;
              store.set('situation', st.id);
              showSituation(key);
            },
          })
        );
      }
      app.append(tabs);
    }

    const s = situation;
    const core = s.sentences.filter((x) => x.kind === 'core');
    const vars = s.sentences.filter((x) => x.kind === 'variation');
    const done = store.get('done', {});
    const doneCount = (ids) => ids.filter((id) => done[id]).length;

    const menu = el('div', { class: 'menu' });
    s.dialogs.forEach((d, i) => {
      const ids = d.turns.map((t) => t.me);
      menu.append(
        el('button', { class: 'btn', onclick: () => startDialog(i) }, `대화 ${i + 1}. ${d.title}`, el('span', { class: 'count', text: `${doneCount(ids)}/${ids.length}` }))
      );
    });
    menu.append(
      el('button', { class: 'btn', onclick: () => startList('core') }, '핵심 문장', el('span', { class: 'count', text: `${doneCount(core.map((x) => x.id))}/${core.length}` })),
      el('button', { class: 'btn', onclick: () => startList('variation') }, '바꿔 말하기', el('span', { class: 'count', text: `${doneCount(vars.map((x) => x.id))}/${vars.length}` }))
    );

    app.append(el('div', { class: 'card' }, el('h2', { text: `${s.title} · ${s.titleJa}` }), el('p', { class: 'muted', text: `대화 ${s.dialogs.length}개, 핵심 문장 ${core.length}개, 바꿔 말하기 ${vars.length}개` }), menu));

  }

  // ---------- 연습 ----------
  // practice = { title, items: [{ app?, id }], index, failCount, retryCount, detour? }
  let practice = null;
  let currentKey = null; // 지금 보고 있는 상황 (뒤로 가기용)

  function startDialog(i) {
    const d = situation.dialogs[i];
    practice = { title: `대화 ${i + 1}. ${d.title}`, items: d.turns.map((t) => ({ app: t.app, id: t.me })), index: 0 };
    showItem(true);
  }

  function startList(kind) {
    const items = situation.sentences.filter((s) => s.kind === kind).map((s) => ({ id: s.id }));
    practice = { title: kind === 'core' ? '핵심 문장' : '바꿔 말하기', items, index: 0 };
    showItem(true);
  }

  function currentTarget() {
    return practice.detour ? byId.get(practice.detour) : byId.get(practice.items[practice.index].id);
  }

  let resultBox = null;
  let revealBox = null;
  let hintBtn = null;
  const SCENES = { airport: 'img/airport.svg', restaurant: 'img/restaurant.svg', sightseeing: 'img/sightseeing.svg' };
  function reveal() {
    practice.revealedIndex = practice.index;
    if (revealBox) revealBox.classList.remove('covered');
    if (hintBtn) hintBtn.remove();
  }
  let micBtn = null;
  let lastHeard = '';
  let lastVerdict = '';

  async function showItem(autoplay) {
    Speech.stopSpeaking();
    const item = practice.items[practice.index];
    const target = currentTarget();
    practice.failCount = 0;
    practice.retryCount = 0;
    lastHeard = '';
    lastVerdict = '';
    setHeader(practice.title, true);
    app.replaceChildren();

    // 위쪽: 진행 정도와 그 상황의 그림
    const pic = SCENES[(situations.find((st) => st.sentences.includes(target)) || situation).situation];
    app.append(
      el(
        'div',
        { class: 'top-row' },
        el('div', { class: 'progress', text: `${practice.index + 1} / ${practice.items.length}` }),
        pic ? el('img', { class: 'scene', src: pic, alt: '' }) : null
      )
    );

    if (item.app && !practice.detour) {
      app.append(
        el(
          'div',
          { class: 'bubble' },
          el('div', { class: 'who', text: '店員 (점원)' }),
          settings.showFurigana ? rubyNode(item.app.ruby) : el('span', { class: 'ja', lang: 'ja', text: item.app.ja }),
          settings.showHangul && item.app.hangul ? el('div', { class: 'hangul', text: item.app.hangul }) : null,
          el('div', { class: 'ko muted', text: item.app.ko }),
          el('button', { class: 'btn small', text: '🔊 다시 듣기', onclick: () => say(item.app.ja) })
        )
      );
    }

    const cls = ['card', 'mine'];
    if (!settings.showFurigana) cls.push('no-furigana');
    if (settings.hideJapanese) cls.push('hidden-ja');
    const card = el(
      'div',
      { class: cls.join(' ') },
      el('div', { class: 'label', text: practice.detour ? '말하려던 문장으로 연습' : '내가 말할 문장' }),
      rubyNode(target.ruby),
      // 처음에는 일본어만 보여 주고, 마이크를 한 번 누르면 한글 발음과 뜻이 나타난다 (먼저 떠올려 보기)
      (revealBox = el(
        'div',
        { class: 'reveal' + (practice.revealedIndex === practice.index ? '' : ' covered') },
        settings.showHangul && target.hangul ? el('div', { class: 'hangul', text: target.hangul }) : null,
        settings.showRomaji ? el('div', { class: 'romaji', text: target.romaji }) : null,
        el('div', { class: 'ko', text: target.ko }),
        target.note ? el('div', { class: 'note', text: '💡 ' + target.note }) : null
      )),
      (hintBtn = practice.revealedIndex === practice.index
        ? null
        : el('button', { class: 'btn small hint', text: '🤔 먼저 떠올려 보세요 · 힌트 보기', onclick: reveal })),
      el(
        'div',
        { class: 'row' },
        el('button', { class: 'btn', text: '🔊 듣기', onclick: () => say(target.ja) }),
        el('button', { class: 'btn', text: '🐢 느리게', onclick: () => say(target.ja, true) })
      )
    );
    app.append(card);

    micBtn = el('button', { class: 'mic', 'aria-label': '말하기', text: '🎤', onclick: onMic });
    app.append(micBtn, el('div', { class: 'mic-hint', text: '버튼을 누르고 일본어로 말하세요' }));

    resultBox = el('div');
    app.append(resultBox);

    // 마이크가 안 될 때·시험할 때: 글자로 입력해서 채점
    const input = el('input', { type: 'text', lang: 'ja', placeholder: '일본어로 입력하고 엔터' });
    const typed = el(
      'details',
      { class: 'typed' },
      el('summary', { class: 'muted', text: '글자로 입력해서 채점하기' }),
      el(
        'form',
        {
          onsubmit: (e) => {
            e.preventDefault();
            if (input.value.trim()) handleHeard([input.value.trim()]);
          },
        },
        input
      )
    );
    app.append(typed);

    app.append(
      el(
        'div',
        { class: 'row' },
        el('button', { class: 'btn', text: '‹ 이전', disabled: practice.index === 0 && !practice.detour, onclick: () => move(-1) }),
        el('button', { class: 'btn', text: '이상해요', onclick: flagCurrent }),
        el('button', { class: 'btn', text: '다음 ›', onclick: () => move(1) })
      )
    );

    if (autoplay) {
      // 계획서 흐름: 점원 대사 → 내가 말할 문장을 먼저 들려준다
      if (item.app && practice && !practice.detour) {
        await say(item.app.ja);
        await wait(400);
      }
      // 듣는 사이에 다른 화면으로 나갔으면 더 읽지 않는다
      if (practice && currentTarget() === target) await say(target.ja);
    }
  }

  function move(step) {
    if (practice.detour) {
      practice.detour = null;
      return showItem(false);
    }
    const next = practice.index + step;
    if (next < 0) return;
    if (next >= practice.items.length) return showFinished();
    practice.index = next;
    showItem(true);
  }

  function showFinished() {
    Speech.stopSpeaking();
    app.replaceChildren(
      el(
        'div',
        { class: 'card' },
        el('h2', { text: '끝까지 했어요! お疲れさまでした。' }),
        el('p', { class: 'muted', text: practice.title }),
        el('button', { class: 'btn primary', text: '목록으로', onclick: () => showSituation(currentKey) })
      )
    );
    say('お疲れさまでした。');
  }

  function flagCurrent(e) {
    const t = currentTarget();
    const flags = store.get('flags', []);
    flags.push({ id: t.id, ja: t.ja, heard: lastHeard, verdict: lastVerdict, at: new Date().toISOString() });
    store.set('flags', flags);
    e.target.textContent = '표시했어요 ✓';
  }

  async function onMic() {
    reveal();
    if (micBtn.classList.contains('listening')) {
      Speech.stopListening();
      return;
    }
    micBtn.classList.add('listening');
    resultBox.replaceChildren(el('p', { class: 'mic-hint', text: '듣고 있어요… 말이 끝나면 잠시 기다리세요' }));
    const res = await Speech.listen();
    micBtn.classList.remove('listening');
    if (res.ok) return handleHeard(res.texts);
    if (res.error === 'not-allowed' || res.error === 'service-not-allowed') {
      return showMessage('retry', '마이크를 쓸 수 없어요', '브라우저가 마이크 사용을 막았어요. 주소창 왼쪽 자물쇠 아이콘 → 권한 → 마이크 허용을 눌러 주세요.');
    }
    if (res.error === 'unsupported') return showMessage('retry', '음성 인식이 안 돼요', '크롬 브라우저로 열어 주세요. 아래 "글자로 입력"으로도 채점할 수 있어요.');
    if (res.error === 'network') return showMessage('retry', '인터넷 연결이 필요해요', '음성 인식은 인터넷이 있어야 해요.');
    // 아무 말도 못 알아들음 → 다시 듣기 판정
    handleJudged({ verdict: 'retry', score: 0 }, '');
  }

  function showMessage(kind, head, body) {
    resultBox.replaceChildren(el('div', { class: 'result ' + kind }, el('div', { class: 'head', text: head }), el('div', { text: body })));
  }

  // 인식 후보 여러 개 중: 첫 후보로 판정하되, 첫 후보가 '다시'나 '되묻기'이고 다른 후보가 맞으면 그것을 쓴다
  async function handleHeard(texts) {
    const target = currentTarget();
    const others = (situations.find((st) => st.sentences.includes(target)) || situation).sentences;
    if (dictState === 'loading') resultBox.replaceChildren(el('p', { class: 'mic-hint', text: '채점 사전을 준비하는 중이에요. 잠시만요…' }));
    const kanas = await toKanaAll(texts);
    if (currentTarget() !== target) return;
    const judged = texts.map((t, i) => ({ text: t, r: Scoring.judge(kanas[i], target, others) }));
    let pick = judged[0];
    if (pick.r.verdict === 'retry' || pick.r.verdict === 'clarify') {
      const better = judged.find((j) => j.r.verdict === 'correct' || j.r.verdict === 'fix');
      if (better) pick = better;
    }
    handleJudged(pick.r, pick.text);
  }

  function markDone(id) {
    const done = store.get('done', {});
    done[id] = (done[id] || 0) + 1;
    store.set('done', done);
  }

  function addReview(id) {
    const review = store.get('review', []);
    if (!review.some((r) => r.id === id)) review.push({ id, at: new Date().toISOString() });
    store.set('review', review);
  }

  // ---------- 칭찬 말풍선 ----------
  const PRAISES = [
    { ja: 'すごい！', ko: '와~우, 대단해요!' },
    { ja: '上手ですね！', ko: '정말 잘하시는데요!' },
    { ja: '完璧です！', ko: '완벽해요!' },
    { ja: 'いいですね！', ko: '아주 좋아요!' },
    { ja: 'その調子！', ko: '바로 그거예요!' },
    { ja: 'ばっちりです！', ko: '딱 맞았어요!' },
    { ja: '素晴らしい！', ko: '훌륭해요!' },
    { ja: '発音がきれいですね！', ko: '발음이 정말 좋아요!' },
    { ja: 'お見事！', ko: '멋져요, 최고예요!' },
    { ja: '天才ですね！', ko: '혹시 천재세요?' },
  ];
  let lastPraise = -1;
  function pickPraise() {
    let i;
    do i = Math.floor(Math.random() * PRAISES.length);
    while (i === lastPraise && PRAISES.length > 1);
    lastPraise = i;
    return PRAISES[i];
  }

  function showPraiseBubble(praise, streak) {
    document.querySelectorAll('.praise-pop').forEach((n) => n.remove());
    const pop = el('div', { class: 'praise-pop', 'aria-live': 'polite' });
    const bubble = el(
      'div',
      { class: 'praise-bubble' },
      el('div', { class: 'praise-ja', lang: 'ja', text: praise.ja }),
      el('div', { class: 'praise-ko', text: praise.ko }),
      streak >= 3 ? el('div', { class: 'praise-streak', text: `🔥 ${streak}연속 정답!` }) : null
    );
    pop.append(bubble);
    // 반짝이 조각들이 사방으로 튀어나간다
    const bits = ['⭐', '✨', '🎉', '💮', '🌸', '👏'];
    for (let k = 0; k < 16; k++) {
      const a = (Math.PI * 2 * k) / 16 + Math.random() * 0.3;
      const dist = 110 + Math.random() * 90;
      const b = el('span', { class: 'praise-bit', text: bits[k % bits.length] });
      b.style.setProperty('--dx', Math.cos(a) * dist + 'px');
      b.style.setProperty('--dy', Math.sin(a) * dist + 'px');
      b.style.setProperty('--rot', Math.round(Math.random() * 720 - 360) + 'deg');
      pop.append(b);
    }
    document.body.append(pop);
    setTimeout(() => pop.remove(), 2300);
  }

  async function handleJudged(r, heardText) {
    const target = currentTarget();
    lastHeard = heardText;
    lastVerdict = r.verdict;
    const pct = Math.round((r.score || 0) * 100);
    const heard = heardText ? el('div', { class: 'heard', text: `들린 말: ${heardText} (일치율 ${pct}%)` }) : null;

    if (r.verdict === 'correct') {
      practice.retryCount = 0;
      practice.streak = (practice.streak || 0) + 1;
      markDone(target.id);
      const praise = pickPraise();
      resultBox.replaceChildren(
        el('div', { class: 'result correct' }, el('div', { class: 'head', text: `${praise.ja} ${praise.ko}` }), heard, el('button', { class: 'btn primary', text: '다음 ›', onclick: () => move(1) }))
      );
      showPraiseBubble(praise, practice.streak);
      await say(praise.ja);
      if (practice.detour) {
        // 되묻기로 들어간 문장을 맞히면 원래 문장으로 돌아간다
        await wait(500);
        practice.detour = null;
        showItem(true);
      }
      return;
    }

    if (r.verdict !== 'correct') practice.streak = 0;

    if (r.verdict === 'fix') {
      practice.retryCount = 0;
      practice.failCount = (practice.failCount || 0) + 1;
      const marks = el('div', { class: 'marks', lang: 'ja' });
      for (const m of r.marks || []) marks.append(m.ok ? m.ch : el('span', { class: 'bad', text: m.ch }));
      const reason = r.mistake ? r.mistake.ko : '빨간 글자 부분을 다시 들어 보세요.';
      const box = el(
        'div',
        { class: 'result fix' },
        el('div', { class: 'head', text: '조금 달라요. 정답을 들려줄게요.' }),
        marks,
        el('div', { text: reason }),
        heard
      );
      if (practice.failCount >= 3) {
        addReview(target.id);
        box.append(el('div', { class: 'muted', text: '3번 틀려서 복습 목록에 넣었어요. 다음으로 넘어가도 돼요.' }), el('button', { class: 'btn', text: '다음 ›', onclick: () => move(1) }));
      } else {
        box.append(el('div', { class: 'muted', text: '따라 말해 보세요. (마이크 버튼)' }));
      }
      resultBox.replaceChildren(box);
      await say(target.ja);
      await wait(300);
      await say(target.ja, true);
      return;
    }

    if (r.verdict === 'clarify') {
      const o = r.other;
      const q = `もしかして『${o.ja.replace(/[。]$/, '')}』と言いたかったんですか？`;
      resultBox.replaceChildren(
        el(
          'div',
          { class: 'result clarify' },
          el('div', { class: 'head', text: '혹시 이 말을 하려던 거예요?' }),
          rubyNode(o.ruby),
          el('div', { class: 'ko', text: o.ko }),
          heard,
          el(
            'div',
            { class: 'row' },
            el('button', {
              class: 'btn primary',
              text: 'はい (네)',
              onclick: () => {
                practice.detour = o.id;
                showItem(true);
              },
            }),
            el('button', {
              class: 'btn',
              text: 'いいえ (아니요)',
              onclick: () => {
                resultBox.replaceChildren();
                say(target.ja);
              },
            })
          )
        )
      );
      await say(q);
      return;
    }

    // retry
    practice.retryCount = (practice.retryCount || 0) + 1;
    const twice = practice.retryCount >= 2;
    resultBox.replaceChildren(
      el(
        'div',
        { class: 'result retry' },
        el('div', { class: 'head', text: 'すみません、もう一度お願いします。' }),
        el('div', { text: twice ? '천천히 들려줄게요. 따라 말해 보세요.' : '잘 못 알아들었어요. 다시 말해 주세요.' }),
        heard
      )
    );
    await say('すみません、もう一度お願いします。');
    if (twice) {
      await wait(300);
      await say(target.ja, true);
      practice.retryCount = 0;
    }
  }

  // ---------- 설정 ----------
  function initSettings() {
    const dlg = $('#settings');
    const bind = (id, key, isCheck) => {
      const input = $('#' + id);
      const out = $('#' + id + '-out');
      if (isCheck) input.checked = settings[key];
      else input.value = settings[key];
      const update = () => {
        settings[key] = isCheck ? input.checked : parseFloat(input.value);
        if (out) out.textContent = settings[key].toFixed(1) + (key === 'rate' ? '배' : '');
        store.set('settings', settings);
      };
      if (out) out.textContent = settings[key].toFixed(1) + (key === 'rate' ? '배' : '');
      input.addEventListener('input', update);
    };
    bind('rate', 'rate');
    bind('pitch', 'pitch');
    bind('show-furigana', 'showFurigana', true);
    bind('show-romaji', 'showRomaji', true);
    bind('show-hangul', 'showHangul', true);
    bind('hide-japanese', 'hideJapanese', true);
    $('#test-voice').addEventListener('click', () => say('いらっしゃいませ。何名様ですか。'));
    $('#open-settings').addEventListener('click', () => dlg.showModal());
    dlg.addEventListener('close', () => {
      if (practice && $('#back').hidden === false) {
        showItem(false);
      }
    });
    // 뒤로: 연습 중이면 그 상황 화면으로, 상황 화면이면 여행 코스로
    $('#back').addEventListener('click', () => {
      if (practice && currentKey) showSituation(currentKey);
      else showHome();
    });
  }

  // ---------- 화면 크기 ----------
  // 크롬의 '데스크톱 사이트' 모드로 열리면 휴대폰에서도 화면을 약 980px 너비로 그려서 글자가 아주 작아진다.
  // 터치 화면인데 그려지는 너비가 실제 화면보다 훨씬 넓으면, 그 비율만큼 키워서 화면을 꽉 채운다.
  function fitPhoneScreen() {
    const root = document.documentElement;
    root.style.zoom = '';
    const ua = navigator.userAgent;
    const touch = navigator.maxTouchPoints > 0;
    const w = window.innerWidth;
    if (!touch || w < 700) return;
    const screenW = Math.min(screen.width, screen.height);
    let target = 0;
    if (screenW && screenW < 700 && w > screenW * 1.4) {
      // 화면 크기를 제대로 알려주는 경우
      target = screenW;
    } else if (/Linux/.test(ua) && !/Android/.test(ua)) {
      // 데스크톱 사이트 모드: 안드로이드 크롬이 'Linux 컴퓨터'인 척하는데 터치 화면이 있음.
      // 화면 크기도 컴퓨터처럼 알려주므로, 보통 휴대폰 너비(약 400px)로 맞춘다.
      target = 400;
    }
    if (target) root.style.zoom = String(w / target);
  }

  // ---------- 시작 ----------
  async function start() {
    fitPhoneScreen();
    window.addEventListener('resize', fitPhoneScreen);
    window.addEventListener('orientationchange', fitPhoneScreen);
    initSettings();
    loadDictionary();
    try {
      await loadData();
    } catch (e) {
      app.replaceChildren(el('div', { class: 'status bad', text: '문장 데이터를 불러오지 못했어요. 새로고침해 주세요.' }));
      return;
    }
    showHome();
    await Speech.voicesReady();
    refreshStatus();
    // 안드로이드 크롬은 목소리 목록을 늦게 알려주는 경우가 있어, 바뀔 때마다 다시 확인한다
    if (window.speechSynthesis) window.speechSynthesis.addEventListener('voiceschanged', () => Speech.voicesReady().then(refreshStatus));
  }

  start();
})();
