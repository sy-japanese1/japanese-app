// 채점 사전(kuromoji)은 무거워서 화면이 멈추지 않게 따로(Web Worker) 돌린다.
/* global importScripts, Kana */
importScripts('../vendor/kuromoji/kuromoji.js', 'scoring.js', 'kana.js');

const ready = Kana.init('../vendor/kuromoji/dict/').then(
  () => {
    self.postMessage({ type: 'ready' });
    return true;
  },
  (err) => {
    self.postMessage({ type: 'failed', error: String(err) });
    return false;
  }
);

self.onmessage = async (e) => {
  const { id, texts } = e.data;
  await ready;
  self.postMessage({ type: 'kana', id, kanas: texts.map((t) => Kana.toKana(t)) });
};
