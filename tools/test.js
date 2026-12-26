// 채점 시험: 일부러 틀린 말 20개를 잡아내는지, 맞는 말은 맞다고 하는지 확인한다.
// 실행: npm test  (먼저 npm run build-data)
'use strict';

const path = require('path');
const Scoring = require('../js/scoring.js');
const Kana = require('../js/kana.js');
const data = require('../data/restaurant-order.json');

const DIC = path.join(__dirname, '..', 'node_modules', 'kuromoji', 'dict');
const byJa = new Map(data.sentences.map((s) => [s.ja, s]));

// [정답 문장, 음성 인식이 돌려줄 법한 글자]
const SHOULD_PASS = [
  ['二人です。', '2人です'],
  ['二人です。', 'ふたりです'],
  ['三人です。', '3人です'],
  ['お水をもう一杯ください。', 'お水をもう1杯ください'],
  ['お会計をお願いします。', 'お会計お願いします'],
  ['すみません。', 'すいません'],
  ['コーヒーを二杯ください。', 'コーヒーを2つください'],
  ['コーヒーを二杯ください。', 'コーヒーを2杯ください'],
  ['お茶を三杯ください。', 'お茶を三つください'],
  ['五個でお願いします。', '5個でお願いします'],
  ['一人いくらですか。', '1人いくらですか'],
  ['じゃあ、鶏肉に変えてください。', 'じゃあ鶏肉に変えてください'],
  ['辛くしないでください。', 'からくしないでください'],
  ['持ち帰りできますか。', 'テイクアウトできますか'],
  ['ビールを二杯ください。', 'ビール2つください'],
  ['大丈夫です。日本語のメニューをください。', '大丈夫です日本語のメニューをください'],
];

// 일부러 틀리게 말한 20개 (계획서 1단계 통과 기준: 15개 이상 잡아내기)
const SHOULD_CATCH = [
  ['とてもおいしかったです。', 'とてもおいしいでした'], // 형용사 과거
  ['卵アレルギーがあります。', '卵アレルギーがいます'], // ある/いる
  ['生ビールを一つください。', '生ビル一つください'], // 장음
  ['もう少し待ってください。', 'もう少し待てください'], // 촉음
  ['カードで払えますか。', 'カードを払えますか'], // 조사
  ['カードで払えますか。', 'カードで払いますか'], // 가능형
  ['二人です。', 'ににんです'], // 읽기
  ['一人です。', 'いちにんです'], // 읽기
  ['禁煙席をお願いします。', '記念席をお願いします'], // ん
  ['以上です。', 'いじょです'], // 장음
  ['これは何ですか。', 'これはなにですか'], // 읽기
  ['辛くしないでください。', '辛いしないでください'], // 활용
  ['領収書をください。', 'りょうしゅしょをください'], // 장음
  ['ごちそうさまでした。', 'ごちそさまでした'], // 장음
  ['お水をもう一杯ください。', 'お水をもういぱいください'], // 촉음
  ['禁煙席をお願いします。', '喫煙席をお願いします'], // 다른 문장 → 되묻기
  ['四人です。', '5人です'], // 숫자 틀림
  ['コーヒーを二杯ください。', 'コーヒーを3杯ください'], // 숫자 틀림
  ['水をください。', 'お茶をください'], // 낱말 틀림
  ['トイレはどこですか。', 'トイレがどこですか'], // 조사
];

function check(ja, said) {
  const t = byJa.get(ja);
  if (!t) throw new Error('문장 없음: ' + ja);
  const r = Scoring.judge(Kana.toKana(said), t, data.sentences);
  return { t, r };
}

Kana.init(DIC).then(() => {
  let fails = 0;
  console.log('■ 맞는 말은 정답으로');
  for (const [ja, said] of SHOULD_PASS) {
    const { r } = check(ja, said);
    const ok = r.verdict === 'correct';
    if (!ok) fails++;
    console.log(`${ok ? '  ✓' : '  ✗'} ${said} → ${r.verdict} ${Math.round(r.score * 100)}%`);
  }

  console.log('\n■ 100문장 모두: 원문 그대로 말하면 정답');
  let selfFails = 0;
  for (const t of data.sentences) {
    for (const said of [t.ja].concat(t.altsJa || [])) {
      const r = Scoring.judge(Kana.toKana(said), t, data.sentences);
      if (r.verdict !== 'correct') {
        selfFails++;
        console.log(`  ✗ ${t.id} ${said} → ${r.verdict}`);
      }
    }
  }
  const others = require('../data/index.json').situations.filter((m) => m.id !== data.id).map((m) => require('../' + m.file));
  for (const st of others) for (const t of st.sentences) {
    for (const said of [t.ja].concat(t.altsJa || [])) {
      const r = Scoring.judge(Kana.toKana(said), t, st.sentences);
      if (r.verdict !== 'correct') {
        selfFails++;
        console.log(`  ✗ ${t.id} ${said} → ${r.verdict}`);
      }
    }
  }
  console.log(selfFails ? `  실패 ${selfFails}개` : '  ✓ 모든 상황·단계 통과');
  fails += selfFails;

  console.log('\n■ 일부러 틀린 말 20개');
  let caught = 0;
  for (const [ja, said] of SHOULD_CATCH) {
    const { r } = check(ja, said);
    const ok = r.verdict !== 'correct';
    if (ok) caught++;
    const extra = r.verdict === 'clarify' ? ` (되묻기: ${r.other.ja})` : r.mistake ? ` (${r.mistake.ko})` : '';
    console.log(`${ok ? '  ✓' : '  ✗'} ${said} → ${r.verdict} ${Math.round(r.score * 100)}%${extra}`);
  }
  console.log(`\n잡아낸 수: ${caught}/20 (기준 15 이상) · 맞는 말 실패: ${fails}`);
  if (caught < 15 || fails > 0) process.exit(1);
});
