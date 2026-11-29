'use strict';
/* 発声練習 — ピアノで「ドレミファソファミレド」を半音ずつ上げ下げする。録音は端末内 (IndexedDB) に日付つきで保存。 */

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];

// ---------- 音名 ----------
const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const DO = ['ド', 'ド#', 'レ', 'レ#', 'ミ', 'ファ', 'ファ#', 'ソ', 'ソ#', 'ラ', 'ラ#', 'シ'];
const noteName = (m) => NAMES[m % 12] + (Math.floor(m / 12) - 1);
const doName = (m) => DO[m % 12];
const SOLF = { 0: 'ド', 2: 'レ', 4: 'ミ', 5: 'ファ', 7: 'ソ', 9: 'ラ', 11: 'シ' };
const KB_LOW = 36, KB_HIGH = 84; // C2〜C6
const RANGE_MIN = 36, RANGE_MAX = 79;

// ---------- 音の並び ----------
const PATTERNS = [
  { id: 'five', name: 'ドレミファソファミレド', note: '定番の5音。まずはこれ', iv: [0, 2, 4, 5, 7, 5, 4, 2, 0] },
  { id: 'triad', name: 'ドミソミド', note: '和音を跳ぶ。音程の練習に', iv: [0, 4, 7, 4, 0] },
  { id: 'down5', name: 'ソファミレド', note: '上から下りる。高い声を軽く', iv: [7, 5, 4, 2, 0] },
  { id: 'arp8', name: 'ドミソドソミド', note: '1オクターブ跳ぶ。地声と裏声のつなぎ', iv: [0, 4, 7, 12, 7, 4, 0] },
  { id: 'scale8', name: 'ドレミファソラシドシラソファミレド', note: '1オクターブの音階', iv: [0, 2, 4, 5, 7, 9, 11, 12, 11, 9, 7, 5, 4, 2, 0] },
  { id: 'arp15', name: 'ドミソドミソファレシソファレド', note: '1.5オクターブ。慣れてから', iv: [0, 4, 7, 12, 16, 19, 17, 14, 11, 7, 5, 2, 0] },
];
const pat = () => PATTERNS.find((p) => p.id === S.pattern) || PATTERNS[0];

// ---------- 設定 ----------
const DEFAULTS = {
  mode: 'auto', pattern: 'five', low: 48, high: 65, dir: 'updown', step: 1, rep: 1,
  vol: 80, bpm: 140, cue: true, melody: true, mix: false, loop: false, manualKey: 48,
  pos: 0, posSig: '', // 自動モードの「どこまで進んだか」
};
const S = Object.assign({}, DEFAULTS, JSON.parse(localStorage.getItem('hassei-settings') || '{}'));
const save = () => localStorage.setItem('hassei-settings', JSON.stringify(S));

// ---------- 音 ----------
const SAMPLE_FILES = ['A1', 'C2', 'Ds2', 'Fs2', 'A2', 'C3', 'Ds3', 'Fs3', 'A3', 'C4', 'Ds4', 'Fs4', 'A4', 'C5', 'Ds5', 'Fs5', 'A5', 'C6'];
const sampleMidi = (n) => {
  const m = n.match(/^([A-G])(s?)(\d)$/);
  return { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1]] + (m[2] ? 1 : 0) + (Number(m[3]) + 1) * 12;
};
const AC = window.AudioContext || window.webkitAudioContext;
const ctx = new AC();
const master = ctx.createGain();
const comp = ctx.createDynamicsCompressor();
comp.threshold.value = -8; comp.knee.value = 6; comp.ratio.value = 4;
master.connect(comp); comp.connect(ctx.destination);
const samples = []; // {midi, buf}
let samplesReady = false;
const voices = new Set();

async function loadSamples() {
  const el = $('#loading');
  let done = 0;
  await Promise.all(SAMPLE_FILES.map(async (f) => {
    try {
      const res = await fetch('samples/' + f + '.mp3');
      const ab = await res.arrayBuffer();
      const buf = await new Promise((ok, ng) => ctx.decodeAudioData(ab, ok, ng));
      samples.push({ midi: sampleMidi(f), buf });
    } catch (e) { console.warn('sample', f, e); }
    done++;
    el.textContent = `ピアノの音を読み込み中… ${done}/${SAMPLE_FILES.length}`;
  }));
  samples.sort((a, b) => a.midi - b.midi);
  samplesReady = true;
  el.classList.add('hide');
}

function playNote(m, t, dur, vel) {
  const g = ctx.createGain();
  let src;
  if (samples.length) {
    let s = samples[0];
    for (const x of samples) if (Math.abs(x.midi - m) < Math.abs(s.midi - m)) s = x;
    src = ctx.createBufferSource();
    src.buffer = s.buf;
    src.playbackRate.value = Math.pow(2, (m - s.midi) / 12);
    g.gain.setValueAtTime(vel, t);
  } else { // 読み込めなかったときの代わりの音
    src = ctx.createOscillator();
    src.type = 'triangle';
    src.frequency.value = 440 * Math.pow(2, (m - 69) / 12);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vel * 0.5, t + 0.01);
    g.gain.setTargetAtTime(vel * 0.15, t + 0.01, 0.4);
  }
  g.gain.setTargetAtTime(0, t + dur, 0.1); // 鍵盤を離す
  src.connect(g); g.connect(master);
  src.start(t);
  src.stop(t + dur + 1.0);
  const v = { src, g };
  voices.add(v);
  src.onended = () => { voices.delete(v); try { g.disconnect(); } catch (e) {} };
}

function silenceAll() {
  const now = ctx.currentTime;
  for (const v of voices) {
    try {
      v.g.gain.cancelScheduledValues(now);
      v.g.gain.setValueAtTime(v.g.gain.value, now);
      v.g.gain.setTargetAtTime(0, now, 0.03);
      v.src.stop(now + 0.15);
    } catch (e) {}
  }
}

// iPhone のマナーモードでも鳴るようにする
function setSession(type) {
  try { if (navigator.audioSession) navigator.audioSession.type = type; } catch (e) {}
}
let silentEl = null;
function unlockAudio() {
  if (ctx.state !== 'running') ctx.resume();
  setSession(rec.mr ? 'play-and-record' : 'playback');
  if (!navigator.audioSession && !silentEl) {
    // audioSession が無い古い iOS 用: 無音を流すとマナーモードでも Web Audio が鳴る
    const sr = 8000, n = 800, b = new ArrayBuffer(44 + n * 2), d = new DataView(b);
    const w = (o, s) => [...s].forEach((c, i) => d.setUint8(o + i, c.charCodeAt(0)));
    w(0, 'RIFF'); d.setUint32(4, 36 + n * 2, true); w(8, 'WAVEfmt '); d.setUint32(16, 16, true);
    d.setUint16(20, 1, true); d.setUint16(22, 1, true); d.setUint32(24, sr, true); d.setUint32(28, sr * 2, true);
    d.setUint16(32, 2, true); d.setUint16(34, 16, true); w(36, 'data'); d.setUint32(40, n * 2, true);
    silentEl = new Audio(URL.createObjectURL(new Blob([b], { type: 'audio/wav' })));
    silentEl.loop = true;
    silentEl.setAttribute('playsinline', '');
    silentEl.play().catch(() => {});
  }
}

// ---------- 再生のしくみ ----------
const player = { running: false, kind: null, keys: [], idx: 0, nextTime: 0, timer: null };
const uiEvents = [];

// 1つの高さぶん（合図の和音 → メロディ → 休み）を予約して、終わりの時刻を返す
function scheduleBlock(key, t, label, idx) {
  const b = 60 / S.bpm;
  const p = pat();
  const vol = 0.8;
  uiEvents.push({ t, type: 'key', key, label, iv: p.iv, idx });
  if (S.cue) {
    playNote(key - 12, t, b * 1.7, vol * 0.45);
    [0, 4, 7].forEach((iv) => playNote(key + iv, t, b * 1.7, vol * 0.4));
    uiEvents.push({ t, type: 'cue', key });
    t += b * 2;
  }
  p.iv.forEach((iv, i) => {
    const last = i === p.iv.length - 1;
    const d = last ? b * 2 : b;
    if (S.melody || i === 0) playNote(key + iv, t, d * 0.92, vol);
    uiEvents.push({ t, type: 'note', key, i, m: key + iv });
    t += d;
  });
  uiEvents.push({ t, type: 'rest', key });
  if (rec.mr) { rec.min = Math.min(rec.min ?? key, key); rec.max = Math.max(rec.max ?? key, key); rec.pats.add(p.name); }
  return t + b;
}

function autoKeys() {
  const lo = Math.min(S.low, S.high), hi = Math.max(S.low, S.high), st = S.step;
  const up = []; for (let k = lo; k <= hi; k += st) up.push(k);
  let seq;
  if (S.dir === 'up') seq = up;
  else if (S.dir === 'down') seq = up.slice().reverse();
  else seq = up.concat(up.slice(0, -1).reverse());
  const out = [];
  seq.forEach((k) => { for (let r = 0; r < S.rep; r++) out.push(k); });
  return out;
}

function tick() {
  if (!player.running) return;
  while (player.nextTime < ctx.currentTime + 0.4) {
    if (player.kind === 'manual' && S.loop) {
      player.nextTime = scheduleBlock(S.manualKey, player.nextTime, 'くり返し中');
    } else if (player.idx < player.keys.length) {
      const k = player.keys[player.idx];
      const label = player.kind === 'auto' ? `${player.idx + 1} / ${player.keys.length}` : '';
      const idx = player.kind === 'auto' ? player.idx : undefined;
      player.idx++;
      player.nextTime = scheduleBlock(k, player.nextTime, label, idx);
    } else {
      uiEvents.push({ t: player.nextTime - 60 / S.bpm, type: 'end' });
      player.running = false;
      break;
    }
  }
}

function start(kind, keys, from = 0) {
  stop(true);
  unlockAudio();
  player.running = true;
  player.kind = kind;
  player.keys = keys;
  player.idx = from;
  player.nextTime = ctx.currentTime + 0.12;
  tick();
  player.timer = setInterval(tick, 100);
  wake(true);
  refreshButtons();
}

function stop(quiet) {
  player.running = false;
  clearInterval(player.timer);
  uiEvents.length = 0;
  silenceAll();
  clearHighlight();
  if (!quiet) {
    $('#status').textContent = player.kind === 'auto' && S.pos > 0 ? `止めました・${S.pos + 1}番目から続けられます` : '止めました';
    wake(false);
  }
  player.kind = quiet ? player.kind : null;
  refreshButtons();
}

function finished() {
  const wasAuto = player.kind === 'auto';
  player.kind = null;
  clearInterval(player.timer);
  if (wasAuto) { S.pos = 0; save(); }
  clearHighlight();
  $('#status').textContent = wasAuto ? 'おつかれさま！' : '';
  refreshButtons();
  wake(false);
  // 自動の練習が最後まで終わったら、録音もいっしょに止めて保存する
  if (wasAuto && rec.mr) setTimeout(() => { if (rec.mr && !player.running) stopRec(); }, 1500);
}

// 画面の動き（予約した時刻になったら光らせる）
function frame() {
  const now = ctx.currentTime;
  while (uiEvents.length && uiEvents[0].t <= now) {
    const e = uiEvents.shift();
    if (e.type === 'key') {
      showKey(e.key, e.iv);
      $('#status').textContent = e.label || '';
      if (e.idx != null) { S.pos = e.idx; S.posSig = player.keys.join(','); save(); refreshButtons(); }
    }
    else if (e.type === 'cue') { highlight(-1); }
    else if (e.type === 'note') highlight(e.i, e.m);
    else if (e.type === 'rest') highlight(-1);
    else if (e.type === 'end') finished();
  }
  requestAnimationFrame(frame);
}

// ---------- 画面 ----------
let shownKey = null;
function showKey(key, iv) {
  shownKey = key;
  $('#keyName').textContent = noteName(key);
  $('#keyDo').textContent = doName(key) + ' から';
  const p = iv ? { iv } : pat();
  const cols = p.iv.length <= 9 ? p.iv.length : Math.ceil(p.iv.length / 2);
  $('#syll').style.gridTemplateColumns = `repeat(${cols}, 1fr)`;
  $('#syll').innerHTML = p.iv.map((iv, i) =>
    `<div class="s${iv >= 12 ? ' hi' : ''}" data-i="${i}"><b>${SOLF[iv % 12]}</b><i>${noteName(key + iv)}</i></div>`).join('');
  $$('#kbd .in').forEach((el) => el.classList.remove('in'));
  new Set(p.iv).forEach((iv) => { const el = keyEl(key + iv); if (el) el.classList.add('in'); });
  scrollKbd(key, key + Math.max(...p.iv));
}
function highlight(i, m) {
  $$('#syll .act, #kbd .act').forEach((el) => el.classList.remove('act'));
  if (i < 0) return;
  const s = $(`#syll .s[data-i="${i}"]`); if (s) s.classList.add('act');
  const k = keyEl(m); if (k) k.classList.add('act');
}
function clearHighlight() { highlight(-1); }

const keyEl = (m) => document.getElementById('k' + m);
function buildKbd() {
  const kb = $('#kbd');
  let w = 0, html = '';
  for (let m = KB_LOW; m <= KB_HIGH; m++) {
    const pc = m % 12;
    if ([1, 3, 6, 8, 10].includes(pc)) {
      html += `<div class="b" id="k${m}" style="left:${w * 26 - 8.5}px"></div>`;
    } else {
      html += `<div class="w" id="k${m}">${pc === 0 ? noteName(m) : ''}</div>`;
      w++;
    }
  }
  kb.innerHTML = html;
  kb.style.width = w * 26 + 'px';
}
function scrollKbd(lo, hi) {
  const wrap = $('#kbdWrap'), a = keyEl(lo), b = keyEl(Math.min(hi, KB_HIGH));
  if (!a || !b) return;
  const center = (a.offsetLeft + b.offsetLeft + b.offsetWidth) / 2;
  wrap.scrollTo({ left: center - wrap.clientWidth / 2, behavior: 'smooth' });
}

function refreshButtons() {
  const autoRun = player.running && player.kind === 'auto';
  const bs = $('#btnStart');
  const keys = autoRun ? player.keys : autoKeys();
  const pos = Math.min(S.pos, keys.length - 1);
  bs.textContent = autoRun ? '■ ストップ' : pos > 0 ? '▶ 続きから' : '▶ スタート';
  bs.classList.toggle('stop', autoRun);
  $('#posLabel').textContent = `${pos + 1} / ${keys.length}・${noteName(keys[pos])}`;
  $('#btnPrev').disabled = pos <= 0;
  $('#btnNext').disabled = pos >= keys.length - 1;
  $('#btnReset').disabled = pos <= 0 && !autoRun;
  const loopRun = player.running && player.kind === 'manual' && S.loop;
  $('#btnPlay').innerHTML = loopRun ? '■<small>止める</small>' : '▶<small>鳴らす</small>';
  $('#btnPlay').classList.toggle('stop', loopRun);
}

function refreshAutoInfo() {
  const keys = autoKeys();
  const per = (S.cue ? 2 : 0) + pat().iv.length + 1 + 1;
  const sec = Math.round(keys.length * per * 60 / S.bpm);
  const top = Math.max(S.low, S.high) + Math.max(...pat().iv);
  $('#autoInfo').textContent = `${keys.length}回・約${Math.floor(sec / 60)}分${sec % 60}秒。いちばん高い音は ${noteName(top)}（${doName(top)}）`;
}

function fillSelects() {
  const opts = [];
  for (let m = RANGE_MIN; m <= RANGE_MAX; m++) opts.push(`<option value="${m}">${noteName(m)}（${doName(m)}）</option>`);
  $('#selLow').innerHTML = opts.join('');
  $('#selHigh').innerHTML = opts.join('');
}

function applyUI() {
  $$('#modeSeg button').forEach((b) => b.classList.toggle('on', b.dataset.mode === S.mode));
  $('#autoCtl').hidden = S.mode !== 'auto';
  $('#manualCtl').hidden = S.mode !== 'manual';
  $$('#dirSeg button').forEach((b) => b.classList.toggle('on', b.dataset.dir === S.dir));
  $$('#stepSeg button').forEach((b) => b.classList.toggle('on', Number(b.dataset.step) === S.step));
  $$('#repSeg button').forEach((b) => b.classList.toggle('on', Number(b.dataset.rep) === S.rep));
  $$('#presets button').forEach((b) => b.classList.toggle('on', Number(b.dataset.low) === S.low && Number(b.dataset.high) === S.high));
  $$('#patterns button').forEach((b) => b.classList.toggle('on', b.dataset.id === S.pattern));
  $('#selLow').value = S.low; $('#selHigh').value = S.high;
  $('#rngVol').value = S.vol; $('#outVol').textContent = S.vol + '%';
  $('#rngBpm').value = S.bpm; $('#outBpm').textContent = S.bpm;
  $('#chkCue').checked = S.cue; $('#chkMelody').checked = S.melody; $('#chkMix').checked = S.mix; $('#chkLoop').checked = S.loop;
  master.gain.value = Math.pow(S.vol / 100, 1.6) * 1.2;
  refreshAutoInfo();
  // 範囲や上げ方が変わったら、進み具合は最初に戻す
  const keys = autoKeys(), sig = keys.join(',');
  if (S.posSig !== sig && !(player.running && player.kind === 'auto')) {
    if (S.pos > 0) $('#status').textContent = '設定を変えたので最初からにしました';
    S.pos = 0; S.posSig = sig; save();
  }
  if (S.pos >= keys.length) S.pos = 0;
  if (!player.running) showKey(S.mode === 'manual' ? S.manualKey : keys[S.pos]);
  refreshButtons();
}

function bindUI() {
  $('#patterns').innerHTML = PATTERNS.map((p) => `<button data-id="${p.id}"><b>${p.name}</b><span>${p.note}</span></button>`).join('');
  const on = (sel, ev, fn) => $$(sel).forEach((el) => el.addEventListener(ev, fn));

  on('#modeSeg button', 'click', (e) => { stop(); S.mode = e.currentTarget.dataset.mode; save(); applyUI(); $('#status').textContent = '準備OK'; });
  on('#dirSeg button', 'click', (e) => { S.dir = e.currentTarget.dataset.dir; save(); applyUI(); });
  on('#stepSeg button', 'click', (e) => { S.step = Number(e.currentTarget.dataset.step); save(); applyUI(); });
  on('#repSeg button', 'click', (e) => { S.rep = Number(e.currentTarget.dataset.rep); save(); applyUI(); });
  on('#presets button', 'click', (e) => { S.low = Number(e.currentTarget.dataset.low); S.high = Number(e.currentTarget.dataset.high); S.manualKey = S.low; save(); applyUI(); });
  on('#patterns button', 'click', (e) => { S.pattern = e.currentTarget.dataset.id; save(); applyUI(); });
  $('#selLow').addEventListener('change', (e) => { S.low = Number(e.target.value); S.manualKey = S.low; save(); applyUI(); });
  $('#selHigh').addEventListener('change', (e) => { S.high = Number(e.target.value); save(); applyUI(); });
  $('#rngVol').addEventListener('input', (e) => { S.vol = Number(e.target.value); save(); applyUI(); });
  $('#rngBpm').addEventListener('input', (e) => { S.bpm = Number(e.target.value); save(); applyUI(); });
  $('#chkCue').addEventListener('change', (e) => { S.cue = e.target.checked; save(); applyUI(); });
  $('#chkMelody').addEventListener('change', (e) => { S.melody = e.target.checked; save(); });
  $('#chkMix').addEventListener('change', (e) => { S.mix = e.target.checked; save(); });
  $('#chkLoop').addEventListener('change', (e) => { S.loop = e.target.checked; save(); if (!S.loop && player.kind === 'manual') stop(); refreshButtons(); });

  $('#btnStart').addEventListener('click', () => {
    if (player.running && player.kind === 'auto') return stop();
    const keys = autoKeys();
    whenReady(() => start('auto', keys, S.pos < keys.length ? S.pos : 0));
  });
  // 自動: 最初から／1つ戻る／1つ進む（鳴らしている途中なら、そこから鳴らし直す）
  const jump = (to) => {
    const keys = autoKeys();
    S.pos = Math.max(0, Math.min(keys.length - 1, to));
    S.posSig = keys.join(','); save();
    if (player.running && player.kind === 'auto') return whenReady(() => start('auto', keys, S.pos));
    showKey(keys[S.pos]);
    $('#status').textContent = S.pos > 0 ? `${S.pos + 1}番目から始めます` : '準備OK';
    refreshButtons();
  };
  $('#btnReset').addEventListener('click', () => jump(0));
  $('#btnPrev').addEventListener('click', () => jump(S.pos - 1));
  $('#btnNext').addEventListener('click', () => jump(S.pos + 1));
  $('#btnManualReset').addEventListener('click', () => {
    if (player.running) stop();
    S.manualKey = Math.min(S.low, S.high); save();
    showKey(S.manualKey);
    $('#status').textContent = `${noteName(S.manualKey)} に戻しました`;
  });
  const manualPlay = () => whenReady(() => start('manual', [S.manualKey]));
  $('#btnPlay').addEventListener('click', () => {
    if (player.running && player.kind === 'manual' && S.loop) return stop();
    manualPlay();
  });
  const shift = (d) => {
    S.manualKey = Math.max(RANGE_MIN, Math.min(RANGE_MAX, S.manualKey + d)); save();
    showKey(S.manualKey);
    if (player.running && player.kind === 'manual' && S.loop) return; // 次の回から新しい高さ
    manualPlay();
  };
  $('#btnUp').addEventListener('click', () => shift(S.step));
  $('#btnDown').addEventListener('click', () => shift(-S.step));

  on('.tabbar button', 'click', (e) => {
    const t = e.currentTarget.dataset.tab;
    $$('.tabbar button').forEach((b) => b.classList.toggle('on', b === e.currentTarget));
    $('#tab-practice').hidden = t !== 'practice';
    $('#tab-recs').hidden = t !== 'recs';
    if (t === 'recs') renderRecs();
    window.scrollTo(0, 0);
  });

  $('#btnRec').addEventListener('click', () => (rec.mr ? stopRec() : startRec()));
  document.addEventListener('visibilitychange', () => { if (!document.hidden && player.running) unlockAudio(); });
}

function whenReady(fn) {
  unlockAudio();
  if (samplesReady) return fn();
  $('#status').textContent = '読み込み中…';
  const iv = setInterval(() => { if (samplesReady) { clearInterval(iv); fn(); } }, 100);
}

// 画面を消さない
let wakeLock = null;
async function wake(onoff) {
  try {
    if (onoff && !wakeLock && navigator.wakeLock) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    } else if (!onoff && wakeLock && !rec.mr) { await wakeLock.release(); wakeLock = null; }
  } catch (e) {}
}

// ---------- 録音 ----------
const rec = { mr: null, stream: null, chunks: [], t0: 0, timer: null, min: null, max: null, pats: new Set(), nodes: [] };

function pickMime() {
  if (!window.MediaRecorder || !MediaRecorder.isTypeSupported) return '';
  for (const m of ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus']) {
    if (MediaRecorder.isTypeSupported(m)) return m;
  }
  return '';
}

async function startRec() {
  if (!navigator.mediaDevices || !window.MediaRecorder) { alert('このブラウザは録音に対応していません。Safari か Chrome の最新版で開いてください。'); return; }
  unlockAudio();
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
  } catch (e) {
    alert('マイクが使えませんでした。設定でマイクを許可してください。');
    return;
  }
  setSession('play-and-record');
  if (ctx.state !== 'running') ctx.resume();
  let recStream = stream;
  rec.nodes = [];
  if (S.mix) {
    const dest = ctx.createMediaStreamDestination();
    const mic = ctx.createMediaStreamSource(stream);
    mic.connect(dest); comp.connect(dest);
    rec.nodes = [mic, dest];
    recStream = dest.stream;
  }
  const mime = pickMime();
  const mr = new MediaRecorder(recStream, mime ? { mimeType: mime } : undefined);
  rec.chunks = [];
  rec.min = null; rec.max = null; rec.pats = new Set();
  // 練習中に録音を始めたら、いま鳴っている高さも記録
  if (player.running && shownKey != null) { rec.min = rec.max = shownKey; rec.pats.add(pat().name); }
  mr.ondataavailable = (e) => { if (e.data && e.data.size) rec.chunks.push(e.data); };
  mr.onstop = () => saveRec(mr.mimeType || mime);
  mr.start(1000);
  rec.mr = mr; rec.stream = stream; rec.t0 = Date.now();
  $('#btnRec').classList.add('on');
  $('#btnRec').setAttribute('aria-pressed', 'true');
  rec.timer = setInterval(updateRecLabel, 250);
  updateRecLabel();
  wake(true);
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
}

function updateRecLabel() {
  const s = Math.floor((Date.now() - rec.t0) / 1000);
  $('#recLabel').textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} 停止`;
}

function stopRec() {
  if (!rec.mr) return;
  rec.dur = (Date.now() - rec.t0) / 1000;
  try { rec.mr.stop(); } catch (e) {}
  rec.stream.getTracks().forEach((t) => t.stop());
  if (rec.nodes.length) {
    rec.nodes.forEach((n) => { try { n.disconnect(); } catch (e) {} });
    try { comp.disconnect(); comp.connect(ctx.destination); } catch (e) {}
  }
  rec.mr = null;
  clearInterval(rec.timer);
  $('#btnRec').classList.remove('on');
  $('#btnRec').setAttribute('aria-pressed', 'false');
  $('#recLabel').textContent = '録音';
  setSession('playback');
  if (!player.running) wake(false);
}

async function saveRec(mime) {
  const blob = new Blob(rec.chunks, { type: mime || 'audio/mp4' });
  if (!blob.size) { alert('録音できませんでした（音のデータが空でした）。'); return; }
  const buf = await blob.arrayBuffer();
  const meta = {
    createdAt: rec.t0, duration: rec.dur, mime: blob.type, size: blob.size,
    low: rec.min, high: rec.max, pats: [...rec.pats], memo: '',
  };
  const id = await db.add(meta, buf);
  toast(`保存しました（${fmtDur(meta.duration)}）`);
  if (!$('#tab-recs').hidden) renderRecs();
  return id;
}

// ---------- 保存（IndexedDB） ----------
const db = (() => {
  let p = null;
  const open = () => p || (p = new Promise((ok, ng) => {
    const r = indexedDB.open('hassei', 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore('meta', { keyPath: 'id', autoIncrement: true });
      r.result.createObjectStore('audio');
    };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => ng(r.error);
  }));
  const tx = async (stores, mode, fn) => {
    const d = await open();
    return new Promise((ok, ng) => {
      const t = d.transaction(stores, mode);
      let out;
      t.oncomplete = () => ok(out);
      t.onerror = () => ng(t.error);
      t.onabort = () => ng(t.error);
      out = fn(t);
      if (out && typeof out.then === 'function') out.then((v) => { out = v; });
    });
  };
  const req = (r) => new Promise((ok, ng) => { r.onsuccess = () => ok(r.result); r.onerror = () => ng(r.error); });
  return {
    async add(meta, buf) {
      let id;
      await tx(['meta', 'audio'], 'readwrite', (t) => {
        const r = t.objectStore('meta').add(meta);
        r.onsuccess = () => { id = r.result; t.objectStore('audio').put(buf, id); };
      });
      return id;
    },
    async list() {
      const d = await open();
      return req(d.transaction('meta').objectStore('meta').getAll());
    },
    async audio(id) {
      const d = await open();
      return req(d.transaction('audio').objectStore('audio').get(id));
    },
    async update(meta) { await tx(['meta'], 'readwrite', (t) => { t.objectStore('meta').put(meta); }); },
    async remove(id) { await tx(['meta', 'audio'], 'readwrite', (t) => { t.objectStore('meta').delete(id); t.objectStore('audio').delete(id); }); },
  };
})();

// ---------- 録音一覧 ----------
const WD = ['日', '月', '火', '水', '木', '金', '土'];
const pad = (n) => String(n).padStart(2, '0');
const dayKey = (t) => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const dayLabel = (t) => { const d = new Date(t); return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日（${WD[d.getDay()]}）`; };
const timeLabel = (t) => { const d = new Date(t); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const fmtDur = (s) => `${Math.floor(s / 60)}分${pad(Math.round(s % 60))}秒`;
const extOf = (mime) => (mime.includes('mp4') ? 'm4a' : mime.includes('ogg') ? 'ogg' : mime.includes('webm') ? 'webm' : 'audio');
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let currentUrl = null;

async function renderRecs() {
  const list = (await db.list()).sort((a, b) => b.createdAt - a.createdAt);
  const days = new Map();
  list.forEach((r) => { const k = dayKey(r.createdAt); if (!days.has(k)) days.set(k, []); days.get(k).push(r); });
  const total = list.reduce((a, r) => a + (r.duration || 0), 0);
  $('#stats').innerHTML = `<div><b>${days.size}</b><span>練習した日</span></div><div><b>${list.length}</b><span>録音</span></div><div><b>${Math.round(total / 60)}</b><span>合計（分）</span></div>`;
  if (!list.length) {
    $('#recList').innerHTML = '<p class="empty">まだ録音がありません。<br>練習画面の右上「録音」を押すと、日付つきで保存されます。</p>';
    return;
  }
  let html = '';
  for (const [, items] of days) {
    html += `<div class="day"><h3>${dayLabel(items[0].createdAt)}・${items.length}件</h3>`;
    for (const r of items) {
      const range = r.low != null ? `${noteName(r.low)}〜${noteName(r.high)}` : '';
      html += `<div class="item" data-id="${r.id}">
        <div class="meta"><b>${timeLabel(r.createdAt)}　${fmtDur(r.duration || 0)}</b><span>${esc(range)}${r.pats && r.pats.length ? '<br>' + esc(r.pats.join('・')) : ''}</span></div>
        ${r.memo ? `<div class="memo">📝 ${esc(r.memo)}</div>` : ''}
        <div class="acts"><button data-act="play">▶ 聴く</button><button data-act="memo">メモ</button><button data-act="share">保存/共有</button><button data-act="del" class="del">削除</button></div>
      </div>`;
    }
    html += '</div>';
  }
  $('#recList').innerHTML = html;
  $$('#recList .acts button').forEach((b) => b.addEventListener('click', onRecAct));
}

async function onRecAct(e) {
  const btn = e.currentTarget;
  const item = btn.closest('.item');
  const id = Number(item.dataset.id);
  const meta = (await db.list()).find((r) => r.id === id);
  if (!meta) return;
  const act = btn.dataset.act;
  const getBlob = async () => new Blob([await db.audio(id)], { type: meta.mime });
  if (act === 'play') {
    $$('#recList audio').forEach((a) => { a.pause(); a.remove(); });
    if (currentUrl) URL.revokeObjectURL(currentUrl);
    currentUrl = URL.createObjectURL(await getBlob());
    const a = document.createElement('audio');
    a.controls = true; a.src = currentUrl; a.setAttribute('playsinline', '');
    item.appendChild(a);
    a.play().catch(() => {});
  } else if (act === 'memo') {
    const m = prompt('メモ（例：高いところが楽に出た）', meta.memo || '');
    if (m === null) return;
    meta.memo = m.trim();
    await db.update(meta);
    renderRecs();
  } else if (act === 'share') {
    const d = new Date(meta.createdAt);
    const name = `発声練習_${dayKey(meta.createdAt)}_${pad(d.getHours())}${pad(d.getMinutes())}.${extOf(meta.mime)}`;
    const file = new File([await getBlob()], name, { type: meta.mime });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: name }); } catch (err) {}
    } else {
      const url = URL.createObjectURL(file);
      const a = document.createElement('a');
      a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    }
  } else if (act === 'del') {
    if (!confirm(`${dayLabel(meta.createdAt)} ${timeLabel(meta.createdAt)} の録音を削除しますか？`)) return;
    await db.remove(id);
    renderRecs();
  }
}

function toast(msg) {
  const el = $('#loading');
  el.textContent = msg;
  el.classList.remove('hide');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => el.classList.add('hide'), 2200);
}

// ---------- はじめる ----------
fillSelects();
buildKbd();
bindUI();
applyUI();
requestAnimationFrame(frame);
loadSamples();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
