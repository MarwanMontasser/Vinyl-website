// Record audio: forward + reversed buffers so the record can be scratched both ways.
import { clamp } from './core.js';
export function makeAudio(src) {
  let idleAt = 0, ac = null, buf = null, rev = null, node = null, dir = 1, pos = 0, gain = null, loading = null;
  const reverse = b => { const r = ac.createBuffer(b.numberOfChannels, b.length, b.sampleRate);
    for (let c = 0; c < b.numberOfChannels; c++) { const s = b.getChannelData(c), d = r.getChannelData(c), n = s.length; for (let i = 0; i < n; i++) d[i] = s[n - 1 - i]; } return r; };
  async function placeholder() {
    const sr = 44100, dur = 24, OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext, oc = new OAC(2, sr * dur, sr);
    const lp = oc.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1900; lp.connect(oc.destination);
    const hz = m => 440 * Math.pow(2, (m - 69) / 12);
    const chords = [[53, 57, 60, 64], [52, 55, 59, 62], [50, 53, 57, 60], [48, 52, 55, 59], [53, 57, 60, 64], [52, 55, 59, 62], [50, 53, 57, 62], [48, 52, 55, 60], [46, 50, 53, 57], [45, 48, 52, 55], [50, 53, 57, 60], [48, 52, 55, 60]];
    chords.forEach((ch, b) => { const t = b * 2;
      ch.forEach((m, i) => { for (const det of [-6, 6]) { const o = oc.createOscillator(), g = oc.createGain(); o.type = i ? 'triangle' : 'sine'; o.frequency.value = hz(m - (i ? 0 : 12)); o.detune.value = det;
        g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.055, t + .06 + i * .04); g.gain.exponentialRampToValueAtTime(.002, t + 2.4); o.connect(g).connect(lp); o.start(t); o.stop(t + 2.5); } });
      [0, .5, 1, 1.5].forEach((d2, j) => { const o = oc.createOscillator(), g = oc.createGain(); o.type = 'sine'; o.frequency.value = hz(ch[(j + b) % 4] + 12);
        g.gain.setValueAtTime(0, t + d2); g.gain.linearRampToValueAtTime(.05, t + d2 + .02); g.gain.exponentialRampToValueAtTime(.001, t + d2 + .45); o.connect(g).connect(lp); o.start(t + d2); o.stop(t + d2 + .5); });
      // soft kick
      for (const kt of [0, 1]) { const o = oc.createOscillator(), g = oc.createGain(); o.frequency.setValueAtTime(110, t + kt); o.frequency.exponentialRampToValueAtTime(42, t + kt + .18);
        g.gain.setValueAtTime(.32, t + kt); g.gain.exponentialRampToValueAtTime(.001, t + kt + .3); o.connect(g).connect(oc.destination); o.start(t + kt); o.stop(t + kt + .32); }
    });
    const nb = oc.createBuffer(1, sr * dur, sr), d = nb.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * .008 + (Math.random() < .0007 ? (Math.random() * 2 - 1) * .4 : 0);
    const ns = oc.createBufferSource(); ns.buffer = nb; const hp = oc.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 900; ns.connect(hp).connect(oc.destination); ns.start();
    const out = await new Promise((res, rej) => { oc.oncomplete = e => res(e.renderedBuffer); const p = oc.startRendering(); if (p && p.then) p.then(res, rej); });
    // normalise so the placeholder is clearly audible on phone speakers
    let pk = 0; for (let c = 0; c < out.numberOfChannels; c++) { const d = out.getChannelData(c); for (let i = 0; i < d.length; i++) { const a = Math.abs(d[i]); if (a > pk) pk = a; } }
    if (pk > 0) { const g = .85 / pk; for (let c = 0; c < out.numberOfChannels; c++) { const d = out.getChannelData(c); for (let i = 0; i < d.length; i++) d[i] *= g; } }
    return out;
  }
  // iOS: Web Audio follows the ring/silent switch unless the page holds the "playback" audio session.
  // Ask for it directly where supported, and play a silent media element as the classic fallback.
  let mediaEl = null;
  function holdPlaybackSession() {
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (_) {}
    try { if (!mediaEl) { mediaEl = document.createElement('audio'); mediaEl.setAttribute('playsinline', ''); mediaEl.setAttribute('x-webkit-airplay', 'deny'); mediaEl.loop = true; mediaEl.preload = 'auto'; mediaEl.src = silentWav(); }
      const pr = mediaEl.play(); if (pr && pr.catch) pr.catch(() => {}); } catch (_) {}
  }
  function silentWav() { const n = 4410, b = new ArrayBuffer(44 + n * 2), v = new DataView(b), w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, 44100, true); v.setUint32(28, 88200, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 2, true);
    let s = ''; const u = new Uint8Array(b); for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i]); return 'data:audio/wav;base64,' + btoa(s); }
  function unlock() { // must run inside a user gesture (iOS)
    holdPlaybackSession();
    if (!ac) { const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return; ac = new AC({ latencyHint: 'interactive' }); gain = ac.createGain(); gain.gain.value = 0; gain.connect(ac.destination); api.ac = ac;
      // a one-sample blip inside the gesture fully wakes the output on older iOS
      try { const b = ac.createBuffer(1, 1, 22050), s = ac.createBufferSource(); s.buffer = b; s.connect(ac.destination); s.start(0); } catch (_) {} }
    if (ac.state !== 'running') { try { ac.resume(); } catch (_) {} }
    if (!loading) loading = (async () => {
      try { const r = await fetch(src); if (!r.ok) throw 0; buf = await ac.decodeAudioData(await r.arrayBuffer()); }
      catch (_) { buf = await placeholder(); api.placeholder = true; }
      rev = reverse(buf); api.duration = buf.duration;
    })();
    return loading;
  }
  function restart(d) { if (node) { try { node.stop(); } catch (_) {} } node = ac.createBufferSource(); node.buffer = d > 0 ? buf : rev; node.loop = true; node.connect(gain);
    const D = buf.duration, off = d > 0 ? pos : D - pos; node.start(0, clamp(off, 0, D - .01)); dir = d; }
  function update(rate, dt) {
    if (!ac || !rev) return;
    if (ac.state === 'interrupted' && Math.abs(rate) > .03) { try { ac.resume(); } catch (_) {} }
    const D = buf.duration; pos = ((pos + rate * dt) % D + D) % D; api.pos = pos;
    const now = ac.currentTime, a = Math.abs(rate);
    if (a < .03) { gain.gain.setTargetAtTime(0, now, .03);
      // once faded, stop the source so playback resumes exactly where the record is
      if (node) { if (!idleAt) idleAt = now; else if (now - idleAt > .2) { try { node.stop(); } catch (_) {} node = null; } } return; }
    idleAt = 0;
    const d = rate >= 0 ? 1 : -1; if (!node || d !== dir) restart(d);
    node.playbackRate.setTargetAtTime(clamp(a, .05, 4), now, .02);
    gain.gain.setTargetAtTime(clamp(a * 1.25, 0, 1) * .9, now, .03);
  }
  function seek(t) { if (!buf) return; const D = buf.duration; pos = clamp(t, 0, D - .05); api.pos = pos; if (node) restart(dir); }
  const api = { unlock, update, seek, placeholder: false, pos: 0, duration: 0, ac: null, get level() { return gain ? gain.gain.value : 0; } };
  return api;
}
