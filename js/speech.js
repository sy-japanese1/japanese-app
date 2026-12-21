// 휴대폰 브라우저의 무료 음성 기능 (Web Speech API)
// - 말하기(TTS): speechSynthesis
// - 듣기(인식): SpeechRecognition (크롬은 webkitSpeechRecognition)
(function (root) {
  'use strict';

  const synth = root.speechSynthesis;
  const Recognition = root.SpeechRecognition || root.webkitSpeechRecognition;
  let voice = null;

  // 여성 목소리를 먼저 고른다. 이름으로 알 수 있는 남성 목소리는 뒤로 미룬다.
  const FEMALE_HINTS = ['kyoko', 'o-ren', 'oren', 'nanami', 'haruka', 'ayumi', 'mizuki', 'female', '女性', 'google 日本語', 'google japanese'];
  const MALE_HINTS = ['otoya', 'hattori', 'ichiro', 'keita', 'male', '男性'];

  function pickVoice() {
    if (!synth) return null;
    const ja = synth.getVoices().filter((v) => /^ja(-|_|$)/i.test(v.lang));
    if (!ja.length) return null;
    const score = (v) => {
      const n = v.name.toLowerCase();
      let s = 0;
      if (FEMALE_HINTS.some((h) => n.includes(h))) s += 10;
      if (MALE_HINTS.some((h) => n.includes(h) && !n.includes('female'))) s -= 10;
      if (/premium|enhanced|高品質|natural/.test(n)) s += 3;
      if (v.localService) s += 1;
      return s;
    };
    ja.sort((a, b) => score(b) - score(a));
    return ja[0];
  }

  function voicesReady() {
    return new Promise((resolve) => {
      if (!synth) return resolve(null);
      voice = pickVoice();
      if (voice) return resolve(voice);
      const done = () => {
        voice = pickVoice();
        resolve(voice);
      };
      synth.addEventListener('voiceschanged', done, { once: true });
      setTimeout(done, 2000); // 어떤 브라우저는 이벤트를 안 보낸다
    });
  }

  // 일본어 문장을 읽는다. rate: 속도 배수, pitch: 높이
  function speak(text, opts) {
    opts = opts || {};
    return new Promise((resolve) => {
      if (!synth) return resolve(false);
      synth.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'ja-JP';
      if (voice) u.voice = voice;
      u.rate = opts.rate || 0.9;
      u.pitch = opts.pitch || 1.1;
      u.onend = () => resolve(true);
      u.onerror = () => resolve(false);
      synth.speak(u);
    });
  }

  function stopSpeaking() {
    if (synth) synth.cancel();
  }

  // 한 번 듣고 인식 결과 후보들을 돌려준다.
  // 결과: { ok: true, texts: ['...', ...] } 또는 { ok: false, error: 'no-speech' | 'not-allowed' | ... }
  let current = null;
  function listen() {
    return new Promise((resolve) => {
      if (!Recognition) return resolve({ ok: false, error: 'unsupported' });
      stopSpeaking();
      const r = new Recognition();
      current = r;
      r.lang = 'ja-JP';
      r.interimResults = false;
      r.continuous = false;
      r.maxAlternatives = 5;
      let settled = false;
      const finish = (v) => {
        if (settled) return;
        settled = true;
        current = null;
        resolve(v);
      };
      r.onresult = (e) => {
        const res = e.results[0];
        const texts = [];
        for (let i = 0; i < res.length; i++) if (res[i].transcript) texts.push(res[i].transcript);
        finish(texts.length ? { ok: true, texts } : { ok: false, error: 'no-match' });
      };
      r.onerror = (e) => finish({ ok: false, error: e.error || 'error' });
      r.onnomatch = () => finish({ ok: false, error: 'no-match' });
      r.onend = () => finish({ ok: false, error: 'no-speech' });
      try {
        r.start();
      } catch (err) {
        finish({ ok: false, error: 'start-failed' });
      }
    });
  }

  function stopListening() {
    if (current) current.stop();
  }

  root.Speech = {
    canSpeak: !!synth,
    canListen: !!Recognition,
    voicesReady,
    voiceName: () => (voice ? voice.name : null),
    speak,
    stopSpeaking,
    listen,
    stopListening,
  };
})(window);
