// 문장 원본(data/src/*.json)에서 앱이 읽는 데이터(data/*.json)를 만든다.
// 후리가나, 로마자, 채점용 가나를 자동으로 계산해 넣는다.
// 실행: npm run build-data
'use strict';

const fs = require('fs');
const path = require('path');
const kuromoji = require('kuromoji');
const Scoring = require('../js/scoring.js');
const Kana = require('../js/kana.js');

const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'data', 'src');
const OUT = path.join(ROOT, 'data');
const DIC = path.join(ROOT, 'node_modules', 'kuromoji', 'dict');

const hasKanji = (s) => /[\u4e00-\u9fff々]/.test(s);
const isKana = (s) => /^[\u3040-\u30ffー]+$/.test(s);

let tokenizer;

// 따로 읽기를 정해 둔 부분: 숫자+조수사(二人, 一杯), 형태소 분석기가 잘못 읽는 낱말(何名様)
const SPECIAL_RE = new RegExp(
  Object.keys(Kana.WORD_FIX).sort((a, b) => b.length - a.length).join('|') + '|[〇一二三四五六七八九十百千万\\d]+[' + Scoring.COUNTER_CHARS + ']',
  'g'
);

// 비교용·로마자용: 숫자와 고친 낱말을 먼저 가나로 바꾼 뒤 형태소로 나눈다
function tokens(text) {
  // 숫자+조수사, 고친 낱말은 낱말 하나로 다룬다
  const out = [];
  let last = 0;
  for (const m of text.matchAll(SPECIAL_RE)) {
    out.push(...plainTokens(text.slice(last, m.index)));
    const k = Kana.toKana(m[0]);
    out.push({ surface: m[0], reading: k, pos: '名詞', pos1: '一般' });
    last = m.index + m[0].length;
  }
  out.push(...plainTokens(text.slice(last)));
  return out;
}
function plainTokens(text) {
  if (!text) return [];
  return tokenizer.tokenize(text).map((t) => ({
    surface: t.surface_form,
    reading: isKana(t.surface_form) ? Scoring.kataToHira(t.surface_form) : t.reading && t.reading !== '*' ? Scoring.kataToHira(t.reading) : null,
    pos: t.pos,
    pos1: t.pos_detail_1,
    base: t.basic_form,
  }));
}

// 정답 비교용 가나: 앱이 인식 결과를 바꿀 때와 똑같은 방법을 쓴다
const kanaOf = (text) => Kana.toKana(text);

// 후리가나: [[글자, 읽기], [가나만]...]. 한자가 든 부분에만 읽기를 붙이고 앞뒤 가나는 떼어 낸다.
function rubyOf(text) {
  const segs = [];
  const pushPlain = (s) => {
    if (!s) return;
    const last = segs[segs.length - 1];
    if (last && last.length === 1) last[0] += s;
    else segs.push([s]);
  };
  const pushWord = (s, r) => {
    if (!hasKanji(s) || !r) return pushPlain(s);
    let head = '';
    let tail = '';
    let body = s;
    while (body.length > 1 && r.length > 1 && !hasKanji(body[body.length - 1]) && Scoring.kataToHira(body[body.length - 1]) === r[r.length - 1]) {
      tail = body[body.length - 1] + tail;
      body = body.slice(0, -1);
      r = r.slice(0, -1);
    }
    while (body.length > 1 && r.length > 1 && !hasKanji(body[0]) && Scoring.kataToHira(body[0]) === r[0]) {
      head += body[0];
      body = body.slice(1);
      r = r.slice(1);
    }
    pushPlain(head);
    segs.push([body, r]);
    pushPlain(tail);
  };
  const plain = (part) => {
    for (const t of tokenizer.tokenize(part)) {
      const r = t.reading && t.reading !== '*' ? Scoring.kataToHira(t.reading) : null;
      pushWord(t.surface_form, r);
    }
  };
  let last = 0;
  for (const m of text.matchAll(SPECIAL_RE)) {
    plain(text.slice(last, m.index));
    pushWord(m[0], Kana.toKana(m[0]));
    last = m.index + m[0].length;
  }
  plain(text.slice(last));
  return segs;
}

// 로마자 (헵번식). 낱말 사이는 '|' 로 표시해 두고 마지막에 띄어쓰기로 바꾼다.
const ROMA = {
  あ: 'a', い: 'i', う: 'u', え: 'e', お: 'o', か: 'ka', き: 'ki', く: 'ku', け: 'ke', こ: 'ko', さ: 'sa', し: 'shi', す: 'su', せ: 'se', そ: 'so',
  た: 'ta', ち: 'chi', つ: 'tsu', て: 'te', と: 'to', な: 'na', に: 'ni', ぬ: 'nu', ね: 'ne', の: 'no', は: 'ha', ひ: 'hi', ふ: 'fu', へ: 'he', ほ: 'ho',
  ま: 'ma', み: 'mi', む: 'mu', め: 'me', も: 'mo', や: 'ya', ゆ: 'yu', よ: 'yo', ら: 'ra', り: 'ri', る: 'ru', れ: 're', ろ: 'ro', わ: 'wa', を: 'o', ん: 'n',
  が: 'ga', ぎ: 'gi', ぐ: 'gu', げ: 'ge', ご: 'go', ざ: 'za', じ: 'ji', ず: 'zu', ぜ: 'ze', ぞ: 'zo', だ: 'da', ぢ: 'ji', づ: 'zu', で: 'de', ど: 'do',
  ば: 'ba', び: 'bi', ぶ: 'bu', べ: 'be', ぼ: 'bo', ぱ: 'pa', ぴ: 'pi', ぷ: 'pu', ぺ: 'pe', ぽ: 'po', ぁ: 'a', ぃ: 'i', ぅ: 'u', ぇ: 'e', ぉ: 'o', ゔ: 'vu',
};
const YOON = { ゃ: 'a', ゅ: 'u', ょ: 'o' };
function kanaUnit(h, i) {
  // i 위치의 한 음절을 로마자로. [로마자, 쓴 글자 수]
  const c = h[i];
  const n = h[i + 1];
  if (n && YOON[n] && ROMA[c]) {
    const base = ROMA[c];
    const head = base === 'shi' ? 'sh' : base === 'chi' ? 'ch' : base === 'ji' ? 'j' : base.slice(0, -1) + 'y';
    return [head + YOON[n], 2];
  }
  if (n && 'ぁぃぅぇぉ'.includes(n) && c === 'う') return ['w' + ROMA[n], 2]; // ウォ wo, ウィ wi
  if (n && 'ぁぃぅぇぉ'.includes(n) && ROMA[c]) return [ROMA[c].slice(0, -1) + ROMA[n], 2];
  return [ROMA[c] !== undefined ? ROMA[c] : c, 1];
}
function hiraToRomaji(h, longMark) {
  let out = '';
  for (let i = 0; i < h.length; ) {
    const c = h[i];
    if (c === 'っ') {
      let j = i + 1;
      while (h[j] === '|') j++;
      const nx = j < h.length ? kanaUnit(h, j)[0] : '';
      out += nx.startsWith('ch') ? 't' : nx[0] || '';
      i++;
      continue;
    }
    if (c === 'ー') {
      const v = out.match(/[aiueo](?=[^aiueo]*$)/);
      out += longMark ? '-' : v ? v[0] : '';
      i++;
      continue;
    }
    if (c === 'ん') {
      out += h[i + 1] && /[あいうえおやゆよ]/.test(h[i + 1]) ? "n'" : 'n';
      i++;
      continue;
    }
    if (c === '|') {
      out += ' ';
      i++;
      continue;
    }
    const [r, len] = kanaUnit(h, i);
    out += r;
    i += len;
  }
  return out;
}
const COPULA = new Set(['です', 'だ', 'でしょ', 'でし', 'で']);
function romajiOf(text, longMark) {
  let s = '';
  let prevSokuon = false;
  let prevPrefix = false;
  for (const t of tokens(text)) {
    if (/^[、。？！?!,.]+$/.test(t.surface)) {
      s += t.surface.replace(/、/g, ',').replace(/。/g, '.').replace(/？/g, '?').replace(/！/g, '!');
      prevSokuon = false;
      continue;
    }
    let kana = t.reading || t.surface;
    if (t.pos === '助詞' && t.surface === 'は') kana = 'わ';
    if (t.pos === '助詞' && t.surface === 'へ') kana = 'え';
    const attach =
      s &&
      !/[,.?!]$/.test(s) &&
      (prevSokuon ||
        (t.pos === '助動詞' && !COPULA.has(t.surface)) ||
        t.pos1 === '接尾' ||
        (t.pos === '助詞' && t.pos1 === '接続助詞' && ['て', 'で', 'ば'].includes(t.surface)));
    s += attach || prevPrefix ? kana : (s ? '|' : '') + kana;
    prevSokuon = kana.endsWith('っ');
    prevPrefix = t.pos === '接頭詞';
  }
  const r = hiraToRomaji(s.replace(/([,.?!])(?!\|)(?=.)/g, '$1|'), longMark);
  return r
    .replace(/arigatougozai/gi, (m) => m.slice(0, 8) + " " + m.slice(8))
    .replace(/mousukoshi/gi, (m) => m.slice(0, 3) + ' ' + m.slice(3))
    .replace(/desuga\b/g, 'desu ga')
    .replace(/nandesuka/g, 'nan desu ka')
    .replace(/konnichiha/gi, (m) => m.slice(0, 8) + 'wa')
    .replace(/omedetougozai/gi, (m) => m.slice(0, 8) + ' ' + m.slice(8))
    .replace(/(^|[.?!] )([a-z])/g, (m, p, c) => p + c.toUpperCase());
}

// 한글 발음 (로마자에서 만든다). 예: Mizu o kudasai. → 미즈 오 쿠다사이.
// 긴소리는 '-'로, 작은 っ 은 ㅅ 받침, ん 은 ㄴ 받침으로 적는다.
const H_INIT = { '': 11, k: 15, g: 0, s: 9, sh: 9, z: 12, j: 12, t: 16, ch: 14, ts: 14, d: 3, n: 2, h: 18, f: 18, b: 7, p: 17, m: 6, y: 11, r: 5, w: 11, v: 7 };
const H_V = { a: 0, i: 20, u: 13, e: 5, o: 8, ya: 2, yu: 17, yo: 12, wa: 9, wo: 14, wi: 16, we: 15 };
function hSyl(init, vow) {
  return String.fromCharCode(0xac00 + (H_INIT[init] * 21 + H_V[vow]) * 28);
}
function addBatchim(str, jong) {
  // 'ン' 이 띄어쓰기나 긴소리 뒤에 오면 앞 글자에 붙인다 (시타인 데스, 스푼)
  str = str.replace(/[\s-]+$/, '');
  const c = str.charCodeAt(str.length - 1);
  if (c < 0xac00 || c > 0xd7a3 || (c - 0xac00) % 28) return str + (jong === 4 ? 'ㄴ' : 'ㅅ');
  return str.slice(0, -1) + String.fromCharCode(c + jong);
}
function hangulOf(romaji) {
  const r = romaji.toLowerCase().replace(/n'/g, 'N');
  let out = '';
  let i = 0;
  let prevVowel = '';
  while (i < r.length) {
    const rest = r.slice(i);
    // 작은 っ: 같은 자음 두 번 (kk, tt, pp, ss, tch)
    if (/^(kk|gg|ss|tt|pp|cc|tc|ff|jj|zz|dd|bb|hh|rr)/.test(rest) || /^t(?=ch)/.test(rest)) {
      out = addBatchim(out, 19);
      i += 1;
      continue;
    }
    // ん
    if (rest[0] === 'N' || (rest[0] === 'n' && !/^n[aiueoy]/.test(rest))) {
      out = addBatchim(out, 4);
      i += 1;
      prevVowel = '';
      continue;
    }
    const m = rest.match(/^(sh|ch|ts|ky|gy|ny|hy|by|py|my|ry|k|g|s|z|j|t|d|n|h|f|b|p|m|y|r|w|v)?(a|i|u|e|o)/);
    if (m) {
      let init = m[1] || '';
      let vow = m[2];
      if (init.length === 2 && init[1] === 'y') {
        vow = { a: 'ya', u: 'yu', o: 'yo', e: 'e', i: 'i' }[vow];
        init = init[0];
      } else if (init === 'y') {
        init = '';
        vow = { a: 'ya', u: 'yu', o: 'yo', e: 'e', i: 'i' }[m[2]];
      } else if (init === 'w') {
        // ワ 와, ウォ 워 (ウォン 원)
        init = '';
        vow = m[2] === 'a' ? 'wa' : m[2] === 'o' ? 'wo' : m[2];
      } else if (init === 'f' && m[2] !== 'u') {
        // ファ 화, フィ 휘, フェ 훼, フォ 포
        if (m[2] === 'o') init = 'p';
        else vow = { a: 'wa', i: 'wi', e: 'we' }[m[2]];
      } else if (init === 'sh' && m[2] !== 'i') {
        // しゃ 샤, しゅ 슈, しょ 쇼 (ちゃ 차, じゃ 자 처럼 ㅊ·ㅈ 은 그대로)
        vow = { a: 'ya', u: 'yu', o: 'yo', e: 'e' }[m[2]];
      }
      // 긴소리: aa, uu, ee, oo, ou → '-' (ii 는 읽기 쉽게 '이이'로 둔다)
      if (!m[1] && prevVowel && m[2] !== 'i' && (m[2] === prevVowel || (prevVowel === 'o' && m[2] === 'u'))) {
        out += '-';
        prevVowel = '';
        i += 1;
        continue;
      }
      let syl = hSyl(init, vow);
      if (m[1] === 's' && m[2] === 'u') syl = '스';
      if (m[1] === 'ts' && m[2] === 'u') syl = '츠';
      if (m[1] === 'z' && m[2] === 'u') syl = '즈';
      out += syl;
      prevVowel = m[2];
      i += m[0].length;
      continue;
    }
    out += rest[0];
    prevVowel = '';
    i += 1;
  }
  return out.replace(/-+/g, '-');
}

function sentence(src, id, kind, extra) {
  return Object.assign(
    {
      id,
      kind,
      ja: src.ja,
      ruby: rubyOf(src.ja),
      romaji: romajiOf(src.ja),
      ko: src.ko,
      kana: src.kana || kanaOf(src.ja),
      alts: (src.alts || []).map(kanaOf),
      altsJa: src.alts || [],
      mistakes: (src.mistakes || []).map((m) => ({ ja: m.ja, kana: kanaOf(m.ja), ko: m.ko })),
      note: src.note || '',
      hangul: hangulOf(romajiOf(src.ja, true)),
    },
    extra || {}
  );
}

function build(file) {
  const src = JSON.parse(fs.readFileSync(path.join(SRC, file), 'utf8'));
  const sentences = [];
  src.core.forEach((s, i) => sentences.push(sentence(s, `${src.id}-c${String(i + 1).padStart(2, '0')}`, 'core')));
  const dialogs = src.dialogs.map((d, di) => {
    const turns = d.turns.map((t, ti) => {
      const app = { ja: t.app.ja, ko: t.app.ko, ruby: rubyOf(t.app.ja), romaji: romajiOf(t.app.ja) };
      app.hangul = hangulOf(romajiOf(t.app.ja, true));
      // 앞에 나온 문장과 같으면 그 문장을 다시 쓴다 (쉬운 단계에서는 같은 말을 여러 번 연습)
      const same = sentences.find((x) => x.ja === t.me.ja);
      if (same) return { app, me: same.id };
      if (!t.me.ko) throw new Error('앞에 없는 문장인데 뜻이 없음: ' + t.me.ja);
      const id = `${src.id}-d${di + 1}-${String(ti + 1).padStart(2, '0')}`;
      sentences.push(sentence(t.me, id, 'dialog'));
      return { app, me: id };
    });
    return { title: d.title, turns };
  });
  src.variations.forEach((s, i) => sentences.push(sentence(s, `${src.id}-v${String(i + 1).padStart(2, '0')}`, 'variation')));

  // 「〜をください」와 「〜をお願いします」는 주문할 때 똑같이 자연스러워서 서로 정답으로 인정한다.
  // (다른 문장과 겹치면 넣지 않는다)
  const mains = new Set(sentences.map((s) => s.kana));
  for (const s of sentences) {
    const extra = [];
    for (const ja of [s.ja].concat(s.altsJa)) {
      if (/をください。$/.test(ja)) extra.push(ja.replace(/をください。$/, 'をお願いします。'));
      if (/をお願いします。$/.test(ja)) extra.push(ja.replace(/をお願いします。$/, 'をください。'));
    }
    for (const ja of extra) {
      const k = kanaOf(ja);
      if (!mains.has(k) && !s.alts.includes(k)) s.alts.push(k);
    }
  }

  // 같은 문장이 두 번 들어가지 않았는지 확인
  const seen = new Map();
  for (const s of sentences) {
    if (seen.has(s.kana)) throw new Error(`중복 문장: ${s.ja} (${seen.get(s.kana)} 와 ${s.id})`);
    seen.set(s.kana, s.id);
  }

  const lines = dialogs.reduce((n, d) => n + d.turns.length, 0) + sentences.filter((x) => x.kind !== 'dialog').length;
  const meta = { id: src.id, situation: src.situation || src.id, num: src.num || 99, icon: src.icon || '', level: src.level || '', order: src.order || 99, topic: src.topic, title: src.title, titleJa: src.titleJa, count: sentences.length, lines };
  const out = Object.assign({}, meta, { sentences, dialogs });
  fs.writeFileSync(path.join(OUT, `${src.id}.json`), JSON.stringify(out, null, 1) + '\n');
  return Object.assign(meta, { file: `data/${src.id}.json` });
}

kuromoji.builder({ dicPath: DIC }).build(async (err, t) => {
  if (err) throw err;
  tokenizer = t;
  await Kana.init(DIC);
  const index = fs
    .readdirSync(SRC)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map(build)
    .sort((a, b) => a.num - b.num || a.order - b.order);
  fs.writeFileSync(path.join(OUT, 'index.json'), JSON.stringify({ situations: index }, null, 1) + '\n');
  for (const s of index) console.log(`${s.title}: ${s.count}문장`);
});
