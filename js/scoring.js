// 채점 로직: 내 말(인식 결과)을 가나로 바꾼 뒤 정답과 글자 단위로 비교한다.
// 브라우저에서는 window.Scoring, Node(시험용)에서는 module.exports 로 쓴다.
(function (root) {
  'use strict';

  // 판정 기준 (계획서 "대화 한 턴의 흐름" 표)
  const THRESHOLDS = {
    correct: 0.9, // 90% 이상: 정답
    fix: 0.6, // 60~90%: 교정
    clarifyMin: 0.7, // 다른 문장과 70% 이상 비슷해야 되묻기 후보
    clarifyMargin: 0.1, // 그리고 정답보다 10%p 이상 더 비슷해야 함
    clarifyMarginHigh: 0.03, // 정답과 90% 이상 같아도, 다른 문장과 3%p 이상 더 같으면 되묻는다
    mistake: 0.9, // '자주 틀리는 형태'와 90% 이상 같으면 그 이유를 알려줌
  };

  // 가타카나 → 히라가나
  function kataToHira(s) {
    return s.replace(/[\u30a1-\u30f6]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
  }

  // 전각 숫자/영문 → 반각
  function toHalfWidth(s) {
    return s.replace(/[\uff01-\uff5e]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
  }

  // 숫자 → 가나 읽기 (0 ~ 99,999,999). 조수사 음변화는 COUNTERS 에서 처리한다.
  const DIGITS = ['', 'いち', 'に', 'さん', 'よん', 'ご', 'ろく', 'なな', 'はち', 'きゅう'];
  function under10000(n) {
    let out = '';
    const sen = Math.floor(n / 1000);
    const hyaku = Math.floor((n % 1000) / 100);
    const juu = Math.floor((n % 100) / 10);
    const ichi = n % 10;
    if (sen) out += sen === 1 ? 'せん' : sen === 3 ? 'さんぜん' : sen === 8 ? 'はっせん' : DIGITS[sen] + 'せん';
    if (hyaku)
      out += hyaku === 1 ? 'ひゃく' : hyaku === 3 ? 'さんびゃく' : hyaku === 6 ? 'ろっぴゃく' : hyaku === 8 ? 'はっぴゃく' : DIGITS[hyaku] + 'ひゃく';
    if (juu) out += juu === 1 ? 'じゅう' : DIGITS[juu] + 'じゅう';
    if (ichi) out += DIGITS[ichi];
    return out;
  }
  function numberToKana(n) {
    if (n === 0) return 'ぜろ';
    let out = '';
    const man = Math.floor(n / 10000);
    const rest = n % 10000;
    if (man) out += under10000(man) + 'まん';
    out += under10000(rest);
    return out;
  }

  // 숫자 + 조수사: 특별한 읽기
  const COUNTERS = {
    人: { 1: 'ひとり', 2: 'ふたり', 4: 'よにん', default: (k) => k + 'にん' },
    名: { default: (k) => k + 'めい' },
    つ: { 1: 'ひとつ', 2: 'ふたつ', 3: 'みっつ', 4: 'よっつ', 5: 'いつつ', 6: 'むっつ', 7: 'ななつ', 8: 'やっつ', 9: 'ここのつ', 10: 'とお' },
    個: { 1: 'いっこ', 6: 'ろっこ', 8: 'はっこ', 10: 'じゅっこ', default: (k) => k + 'こ' },
    杯: { 1: 'いっぱい', 3: 'さんばい', 6: 'ろっぱい', 8: 'はっぱい', 10: 'じゅっぱい', default: (k) => k + 'はい' },
    本: { 1: 'いっぽん', 3: 'さんぼん', 6: 'ろっぽん', 8: 'はっぽん', 10: 'じゅっぽん', default: (k) => k + 'ほん' },
    枚: { default: (k) => k + 'まい' },
    円: { 4: 'よえん', default: (k) => k + 'えん' },
    分: { 1: 'いっぷん', 3: 'さんぷん', 4: 'よんぷん', 6: 'ろっぷん', 8: 'はっぷん', 10: 'じゅっぷん', default: (k) => k + 'ふん' },
    時: { 4: 'よじ', 7: 'しちじ', 9: 'くじ', default: (k) => k + 'じ' },
    皿: { 1: 'ひとさら', 2: 'ふたさら', default: (k) => k + 'さら' },
  };
  const COUNTER_CHARS = Object.keys(COUNTERS).join('');

  // 한자 숫자(四千二百)를 아라비아 숫자(4200)로. 조수사가 바로 뒤에 올 때만 바꾼다 (一緒 같은 낱말 보호).
  const KANJI_DIGIT = { 〇: 0, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
  const KANJI_UNIT = { 十: 10, 百: 100, 千: 1000 };
  function kanjiNumberValue(k) {
    let total = 0;
    let section = 0;
    let digit = 0;
    for (const c of k) {
      if (c in KANJI_DIGIT) digit = KANJI_DIGIT[c];
      else if (c in KANJI_UNIT) {
        section += (digit || 1) * KANJI_UNIT[c];
        digit = 0;
      } else if (c === '万') {
        total += (section + digit) * 10000;
        section = 0;
        digit = 0;
      }
    }
    return total + section + digit;
  }
  function kanjiNumeralsToDigits(text) {
    const re = new RegExp('[〇一二三四五六七八九十百千万]+(?=[' + COUNTER_CHARS + '])', 'g');
    return text.replace(re, (k) => String(kanjiNumberValue(k)));
  }

  // 숫자(와 바로 뒤 조수사)를 가나로 바꾼다. 쉼표가 든 숫자(1,000)도 처리.
  function numbersToKana(text) {
    const re = new RegExp('(\\d[\\d,]*)([' + COUNTER_CHARS + '])?', 'g');
    return kanjiNumeralsToDigits(toHalfWidth(text)).replace(re, (_, numStr, counter) => {
      const n = parseInt(numStr.replace(/,/g, ''), 10);
      if (!Number.isFinite(n) || n > 99999999) return numStr + (counter || '');
      const kana = numberToKana(n);
      if (!counter) return kana;
      const rule = COUNTERS[counter];
      if (rule[n]) return rule[n];
      if (rule.default) return rule.default(kana);
      return kana + counter; // 규칙이 없으면 조수사는 형태소 분석에 맡긴다
    });
  }

  // 비교 전에 기호와 공백을 지운다 (장음 ー 는 남긴다)
  function stripPunct(s) {
    return s.replace(/[\s、。，．,.!?！？「」『』（）()・…〜~"'“”]/g, '');
  }

  // 레벤슈타인 거리 (글자 단위)
  function editDistance(a, b) {
    const m = a.length;
    const n = b.length;
    if (!m) return n;
    if (!n) return m;
    let prev = new Array(n + 1);
    let cur = new Array(n + 1);
    for (let j = 0; j <= n; j++) prev[j] = j;
    for (let i = 1; i <= m; i++) {
      cur[0] = i;
      for (let j = 1; j <= n; j++) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      }
      [prev, cur] = [cur, prev];
    }
    return prev[n];
  }

  // 일치율 0~1
  function similarity(a, b) {
    if (!a && !b) return 1;
    const d = editDistance(a, b);
    return Math.max(0, 1 - d / Math.max(a.length, b.length));
  }

  // 정답 가나에서 어느 글자가 틀렸는지 표시 (교정 화면의 빨간 글자용)
  // 결과: [{ch, ok}] — 정답 기준. 빠졌거나 다르게 말한 글자는 ok=false.
  function diffMarks(answer, said) {
    const m = answer.length;
    const n = said.length;
    const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
    for (let i = 0; i <= m; i++) dp[i][0] = i;
    for (let j = 0; j <= n; j++) dp[0][j] = j;
    for (let i = 1; i <= m; i++)
      for (let j = 1; j <= n; j++)
        dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (answer[i - 1] === said[j - 1] ? 0 : 1));
    const marks = new Array(m);
    let i = m;
    let j = n;
    while (i > 0) {
      if (j > 0 && answer[i - 1] === said[j - 1] && dp[i][j] === dp[i - 1][j - 1]) {
        marks[i - 1] = { ch: answer[i - 1], ok: true };
        i--;
        j--;
      } else if (j > 0 && dp[i][j] === dp[i - 1][j - 1] + 1) {
        marks[i - 1] = { ch: answer[i - 1], ok: false };
        i--;
        j--;
      } else if (dp[i][j] === dp[i - 1][j] + 1) {
        marks[i - 1] = { ch: answer[i - 1], ok: false };
        i--;
      } else {
        j--;
      }
    }
    return marks;
  }

  // 판정. saidKana: 인식 결과를 가나로 바꾼 것 (normalizeKana 거친 것)
  // target: { kana, alts?, mistakes? } / others: 같은 상황의 다른 문장들
  function judge(saidKana, target, others) {
    if (!saidKana) return { verdict: 'retry', score: 0 };

    // 정답과 '같은 뜻의 다른 말' 중 가장 가까운 것
    const answers = [target.kana].concat(target.alts || []);
    let score = 0;
    let best = target.kana;
    for (const a of answers) {
      const s = similarity(saidKana, a);
      if (s > score) {
        score = s;
        best = a;
      }
    }

    // 0) 미리 적어 둔 '자주 틀리는 형태'와 정답보다 더 가까우면, 긴 문장이라 점수가 높아도 교정한다.
    //    (예: 긴 문장에서 조사 に→を 하나만 틀리면 일치율이 90%를 넘을 수 있음)
    let mistake = null;
    for (const mk of target.mistakes || []) {
      const ms = similarity(saidKana, mk.kana);
      if (ms >= THRESHOLDS.mistake && ms > score) {
        mistake = mk;
        break;
      }
    }

    if (mistake) return { verdict: 'fix', score, mistake, marks: diffMarks(target.kana, saidKana) };

    // 1) 되묻기를 먼저 본다: 같은 상황의 다른 문장과 더 비슷한가?
    //    (예: 「禁煙席」 대신 「喫煙席」라고 하면 정답과 93% 같지만 뜻이 반대라서 되물어야 함)
    let other = null;
    let otherScore = 0;
    for (const o of others || []) {
      if (o.id === target.id) continue;
      // 다른 문장의 '자주 틀리는 형태'도 본다 (예: 「三人」 차례에 「ににん」→ 「二人」을 말하려던 것)
      for (const a of [o.kana].concat(o.alts || [], (o.mistakes || []).map((m) => m.kana))) {
        const s = similarity(saidKana, a);
        if (s > otherScore) {
          otherScore = s;
          other = o;
        }
      }
    }
    const margin = score >= THRESHOLDS.correct ? THRESHOLDS.clarifyMarginHigh : THRESHOLDS.clarifyMargin;
    if (other && otherScore >= THRESHOLDS.clarifyMin && otherScore - score >= margin) {
      return { verdict: 'clarify', score, other, otherScore };
    }

    // 2) 점수로 판정
    if (score >= THRESHOLDS.correct) return { verdict: 'correct', score, matched: best };
    if (score >= THRESHOLDS.fix) {
      return { verdict: 'fix', score, mistake: null, marks: diffMarks(target.kana, saidKana) };
    }
    return { verdict: 'retry', score };
  }

  const api = { THRESHOLDS, COUNTER_CHARS, kanjiNumeralsToDigits, kataToHira, toHalfWidth, numberToKana, numbersToKana, stripPunct, editDistance, similarity, diffMarks, judge };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Scoring = api;
})(typeof window !== 'undefined' ? window : globalThis);
