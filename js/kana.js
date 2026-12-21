// 일본어 문장(한자 섞인 글)을 비교용 히라가나로 바꾼다.
// 브라우저: kuromoji.js 를 CDN 에서 불러와 window.Kana 로 쓴다.
// Node(시험·데이터 준비용): require('./kana.js').init(사전경로)
(function (root) {
  'use strict';

  const Scoring = typeof module !== 'undefined' && module.exports ? require('./scoring.js') : root.Scoring;
  let tokenizer = null;

  // 형태소 분석기가 잘못 읽는 낱말: 분석 전에 글자를 읽기로 바꿔 둔다 (글자 → 히라가나 읽기)
  // 숫자+조수사(二人, 一杯, 四千二百円)는 scoring.js 의 numbersToKana 가 처리한다.
  const WORD_FIX = {
    何名様: 'なんめいさま',
    お一人様: 'おひとりさま',
    何名: 'なんめい',
    何ですか: 'なんですか',
    鶏肉: 'とりにく',
    取り皿: 'とりざら',
    唐揚げ: 'からあげ',
    辛さ: 'からさ',
    辛く: 'からく',
    辛い: 'からい',
    入り用: 'いりよう',
  };
  const WORD_FIX_RE = new RegExp(Object.keys(WORD_FIX).sort((a, b) => b.length - a.length).join('|'), 'g');
  function applyWordFix(s) {
    return s.replace(WORD_FIX_RE, (w) => WORD_FIX[w]);
  }

  function init(dicPath) {
    const kuromoji = typeof module !== 'undefined' && module.exports ? require('kuromoji') : root.kuromoji;
    return new Promise((resolve, reject) => {
      kuromoji.builder({ dicPath }).build((err, t) => {
        if (err) return reject(err);
        tokenizer = t;
        resolve();
      });
    });
  }

  function ready() {
    return tokenizer !== null;
  }

  // 한 글자라도 한자가 아닌 순수 가나/기호인지
  function isKanaOnly(s) {
    return /^[\u3040-\u30ffー]+$/.test(s);
  }

  function toKana(text) {
    let s = Scoring.numbersToKana(applyWordFix(String(text || '')));
    s = Scoring.stripPunct(s);
    if (!s) return '';
    if (!tokenizer) {
      // 사전이 아직 없으면 가나 부분만이라도 비교할 수 있게 그대로 돌려준다
      return Scoring.kataToHira(s);
    }
    let out = '';
    for (const tok of tokenizer.tokenize(s)) {
      const surf = tok.surface_form;
      if (isKanaOnly(surf)) out += surf;
      else if (tok.reading && tok.reading !== '*') out += tok.reading;
      else out += surf;
    }
    return Scoring.kataToHira(out);
  }

  const api = { init, ready, toKana, WORD_FIX, WORD_FIX_RE, getTokenizer: () => tokenizer };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Kana = api;
})(typeof window !== 'undefined' ? window : globalThis);
