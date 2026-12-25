// Physical objects: the letter, the gatefold cover, the record, the turntable.
import { THREE, S, clamp, lerp, damp, sstep, canvasTex, loadImg, loadTex } from './core.js';

const std = (o) => new THREE.MeshStandardMaterial(o);
// printed paper: matte-ish, low specular so blacks stay black (no glossy haze)
const paper = (o) => new THREE.MeshPhysicalMaterial({ specularIntensity: .5, ...o });

/* ================= LETTER ================= */
export async function buildLetter(C) {
  const LW = 2.0, LH = 3.0, PW = 1280, PH = 1920;
  const paperImg = await loadImg('assets/ui/paper.webp');
  const sigImgs = await Promise.all(C.signatures.map(s => loadImg(s.src).catch(() => null)));
  const L = { top: .085, x0: .115, x1: .925, p1Bottom: .94, p2Bottom: .705, sigLabel: [.725, .757], sig: [.085, .76, .93, .955] };
  const ink = '#1a1d1c', accent = C.colors.accent;

  // ---- text layout (same font size on both pages, rows on a fixed ruled grid)
  const mc = document.createElement('canvas').getContext('2d');
  const fontOf = (st, fs) => `${st === 'head' ? 700 : 600} ${fs}px Caveat`;
  const wrap = (paras, fs) => { const rows = []; const maxW = (L.x1 - L.x0) * PW;
    for (const [t, st] of paras) { if (!t) { rows.push({ t: '', st: null }); continue; }
      mc.font = fontOf(st, fs); let line = '';
      for (const w of t.split(' ')) { const tryL = line ? line + ' ' + w : w; if (mc.measureText(tryL).width > maxW && line) { rows.push({ t: line, st }); line = w; } else line = tryL; }
      if (line) rows.push({ t: line, st }); }
    return rows; };
  let fs = 66, lhPx, r1, r2;
  for (; fs > 30; fs -= 1) { lhPx = Math.round(fs * 1.3); r1 = wrap(C.letter.page1, fs); r2 = wrap(C.letter.page2, fs);
    if (L.top * PH + r1.length * lhPx <= L.p1Bottom * PH && L.top * PH + r2.length * lhPx <= L.p2Bottom * PH) break; }
  const lh = lhPx / PH;

  function paperCanvas(num, withSigLabel) {
    const W = 1024, H = 1536, cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d');
    // deckled top edge (torn from a pad)
    g.beginPath(); g.moveTo(0, H); g.lineTo(0, 14); let y = 14;
    for (let x = 0; x <= W; x += 6) { y = clamp(y + (Math.random() - .5) * 4.5, 6, 24); g.lineTo(x, y); }
    g.lineTo(W, H); g.closePath(); g.save(); g.clip();
    g.fillStyle = '#FBF8F1'; g.fillRect(0, 0, W, H);
    g.globalAlpha = .55; g.fillStyle = g.createPattern(paperImg, 'repeat'); g.fillRect(0, 0, W, H); g.globalAlpha = 1;
    const s = W / PW;
    g.strokeStyle = 'rgba(26,84,58,.2)'; g.lineWidth = 1.6;
    for (let r = 1; L.top * PH * s + r * lhPx * s < H * .975; r++) { const yy = (L.top * PH + r * lhPx) * s - 3; g.beginPath(); g.moveTo(0, yy); g.lineTo(W, yy); g.stroke(); }
    g.strokeStyle = 'rgba(214,64,38,.35)'; g.lineWidth = 2; g.beginPath(); g.moveTo(L.x0 * W - 20, 0); g.lineTo(L.x0 * W - 20, H); g.stroke();
    g.fillStyle = 'rgba(20,22,20,.45)'; g.font = '20px "Rubik Mono One"'; g.textAlign = 'right'; g.fillText(num, W - 40, H - 34);
    // soft edge darkening
    const v = g.createRadialGradient(W / 2, H / 2, H * .3, W / 2, H / 2, H * .75); v.addColorStop(0, 'rgba(120,96,60,0)'); v.addColorStop(1, 'rgba(120,96,60,.12)'); g.fillStyle = v; g.fillRect(0, 0, W, H);
    g.restore(); return cv;
  }
  function inkCanvas(rows, sigs) {
    const cv = document.createElement('canvas'); cv.width = PW; cv.height = PH; const g = cv.getContext('2d');
    const meta = [];
    rows.forEach((r, i) => { const y = L.top * PH + i * lhPx; if (!r.t) { meta.push({ x1: L.x0, w: 0 }); return; }
      g.font = fontOf(r.st, fs); g.fillStyle = r.st ? accent : ink; g.textBaseline = 'alphabetic';
      g.fillText(r.t, L.x0 * PW, y + lhPx * .78); g.strokeStyle = g.fillStyle; g.lineWidth = Math.max(.8, fs * .012); g.strokeText(r.t, L.x0 * PW, y + lhPx * .78); const w = g.measureText(r.t).width; meta.push({ x1: (L.x0 * PW + w) / PW, w: r.t.length }); });
    if (sigs) {
      g.font = '26px "Rubik Mono One"'; g.fillStyle = 'rgba(20,22,20,.6)'; g.fillText('SIGNED BY THE BAND', L.sig[0] * PW + 8, L.sigLabel[1] * PH - 10);
      const cw = (L.sig[2] - L.sig[0]) * PW / 4, chh = (L.sig[3] - L.sig[1]) * PH / 3;
      sigImgs.forEach((im, i) => { if (!im) return; const c = i % 4, r = Math.floor(i / 4);
        const sc = Math.min(cw * .86 / im.width, chh * .82 / im.height), w = im.width * sc, h = im.height * sc;
        g.save(); g.translate(L.sig[0] * PW + cw * (c + .5), L.sig[1] * PH + chh * (r + .5)); g.rotate(((i * 37) % 11 - 5) * .012); g.drawImage(im, -w / 2, -h / 2, w, h); g.restore(); });
    }
    return { cv, meta };
  }
  const geo = new THREE.PlaneGeometry(LW, LH, 1, 36);
  { const p = geo.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i) / (LH / 2); p.setZ(i, .055 * Math.pow(Math.abs(y), 2.4) + .02 * Math.pow(Math.max(0, y), 6)); } geo.computeVertexNormals(); }

  function pageMat(paperCv, inkRes, rows, mirror, sigOn) {
    const pt = canvasTex(paperCv), it = canvasTex(inkRes.cv);
    if (mirror) { pt.repeat.set(-1, 1); pt.offset.set(1, 0); }
    const data = new Uint8Array(128 * 4); inkRes.meta.forEach((m, i) => { data[i * 4 + 1] = Math.round(clamp(m.x1, 0, 1) * 255); });
    for (let i = 0; i < 12; i++) { data[(100 + i) * 4 + 1] = 255; } data[112 * 4 + 1] = 255;
    const rev = new THREE.DataTexture(data, 128, 1); rev.needsUpdate = true; rev.magFilter = rev.minFilter = THREE.NearestFilter;
    const uniforms = { uInk: { value: it }, uRev: { value: rev }, uTop: { value: L.top }, uLh: { value: lh }, uRows: { value: rows.length }, uX0: { value: L.x0 },
      uSig: { value: new THREE.Vector4(...L.sig) }, uSigL: { value: new THREE.Vector2(...L.sigLabel) }, uSigOn: { value: sigOn ? 1 : 0 } };
    const m = paper({ map: pt, roughness: .86, metalness: 0, envMapIntensity: .15, alphaTest: .5, side: mirror ? THREE.BackSide : THREE.FrontSide });
    m.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, uniforms);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
        uniform sampler2D uInk, uRev; uniform float uTop, uLh, uRows, uX0, uSigOn; uniform vec4 uSig; uniform vec2 uSigL;
        float revAt(float i){ return texture2D(uRev, vec2((i+.5)/128., .5)).r; }
        float x1At(float i){ return texture2D(uRev, vec2((i+.5)/128., .5)).g; }
        float wipe(float x, float a, float b, float p){ float e=.022; float xr=a+p*(b-a+2.*e)-e; return 1.-smoothstep(xr-e, xr, x); }
        float revealMask(vec2 uv){ float yt=1.-uv.y, m=0.;
          float row=floor((yt-uTop)/uLh);
          if(row>=0. && row<uRows) m=wipe(uv.x, uX0, x1At(row), revAt(row));
          if(uSigOn>.5){
            if(yt>uSigL.x && yt<uSigL.y) m=max(m, wipe(uv.x, uSig.x, uSig.z, revAt(112.)));
            if(yt>uSig.y && yt<uSig.w && uv.x>uSig.x && uv.x<uSig.z){
              float cw=(uSig.z-uSig.x)/4., c=floor((uv.x-uSig.x)/cw), r=floor((yt-uSig.y)/(uSig.w-uSig.y)*3.);
              m=max(m, wipe(uv.x, uSig.x+c*cw, uSig.x+(c+1.)*cw, revAt(100.+r*4.+c))); } }
          return m; }`)
        .replace('#include <map_fragment>', `#include <map_fragment>
          vec4 inkC = texture2D(uInk, vMapUv); float rm = revealMask(vMapUv);
          float ia = clamp(inkC.a * 1.35, 0., 1.); diffuseColor.rgb = mix(diffuseColor.rgb, inkC.rgb, ia * rm);`);
    };
    return { m, data, rev, meta: inkRes.meta };
  }
  const ink1 = inkCanvas(r1, false), ink2 = inkCanvas(r2, true);
  const P1 = pageMat(paperCanvas('01'), ink1, r1, false, false), P2 = pageMat(paperCanvas('02'), ink2, r2, true, true);
  const front = new THREE.Mesh(geo, P1.m), back = new THREE.Mesh(geo, P2.m);
  [front, back].forEach(m => { m.castShadow = true; m.receiveShadow = true; });
  const inner = new THREE.Group(); inner.add(front, back);
  const root = new THREE.Group(); root.add(inner);

  // reveal: rows weighted by length
  const weights = rows => { let acc = 0; return rows.map(r => { const w = Math.max(r.t.length, r.t ? 6 : 0); const o = { a: acc, w }; acc += w; return o; }).map(o => ({ ...o, tot: acc })); };
  const W1 = weights(r1), W2 = weights(r2);
  function fill(P, W, f) { const tot = W.length ? W[0].tot : 1;
    W.forEach((o, i) => { P.data[i * 4] = Math.round(clamp(o.w ? (f * tot - o.a) / o.w : 0, 0, 1) * 255); }); P.rev.needsUpdate = true; }
  let shown = -1;
  const api = {
    root, inner, front, back, LW, LH, size: [LW / 2, LH / 2],
    progress: 0,
    // f: 0..1 — page 1 writes, sheet turns over, page 2 writes, the band signs
    setProgress(f) {
      f = clamp(f, 0, 1); if (Math.abs(f - shown) < 1e-4) return; shown = f; api.progress = f;
      fill(P1, W1, sstep(0, .4, f) ** .9);
      const fl = sstep(.42, .5, f); api.flip = fl;
      fill(P2, W2, clamp((f - .5) / .36, 0, 1));
      const sg = clamp((f - .86) / .14, 0, 1);
      P2.data[112 * 4] = Math.round(clamp(sg * 6, 0, 1) * 255);
      for (let i = 0; i < 12; i++) P2.data[(100 + i) * 4] = Math.round(clamp((sg * 13 - i - .6) / 1.1, 0, 1) * 255);
      P2.rev.needsUpdate = true;
    },
    flip: 0,
  };
  return api;
}

/* ================= RECORD ================= */
function recordCanvas(label, N = 1024) {
  const cv = document.createElement('canvas'); cv.width = cv.height = N; const g = cv.getContext('2d'), c = N / 2;
  g.fillStyle = '#0a0a0a'; g.fillRect(0, 0, N, N);
  for (let r = c * .36; r < c * .985; r += 1.6) { g.strokeStyle = `rgba(255,255,255,${.018 + Math.random() * .03})`; g.lineWidth = .8; g.beginPath(); g.arc(c, c, r, 0, 7); g.stroke(); }
  for (const f of [.5, .62, .73, .84, .93]) { g.strokeStyle = 'rgba(255,255,255,.07)'; g.lineWidth = 3; g.beginPath(); g.arc(c, c, c * f, 0, 7); g.stroke(); }
  g.fillStyle = '#111'; g.beginPath(); g.arc(c, c, c * .36, 0, 7); g.fill();
  g.strokeStyle = 'rgba(255,255,255,.12)'; g.lineWidth = 2; g.beginPath(); g.arc(c, c, c * .985, 0, 7); g.stroke();
  if (label) { g.save(); g.beginPath(); g.arc(c, c, c * .335, 0, 7); g.clip(); g.drawImage(label, c - c * .345, c - c * .345, c * .69, c * .69); g.restore(); }
  g.fillStyle = '#050505'; g.beginPath(); g.arc(c, c, c * .022, 0, 7); g.fill();
  const rc = document.createElement('canvas'); rc.width = rc.height = 256; const h = rc.getContext('2d');
  h.fillStyle = 'rgb(0,60,0)'; h.fillRect(0, 0, 256, 256); h.fillStyle = 'rgb(0,200,0)'; h.beginPath(); h.arc(128, 128, 128 * .34, 0, 7); h.fill();
  return { cv, rc };
}
export async function buildRecord(C) {
  const [la, lb] = await Promise.all([loadImg(C.cover.labelA), loadImg(C.cover.labelB)]);
  const R = .94, TH = .014;
  const A = recordCanvas(la), B = recordCanvas(lb);
  const mk = x => std({ map: canvasTex(x.cv), roughnessMap: canvasTex(x.rc, false), roughness: 1, metalness: 0, envMapIntensity: .3 });
  const side = std({ color: 0x0b0b0b, roughness: .4 });
  const mA = mk(A), mB = mk(B);
  mB.map.repeat.set(-1, 1); mB.map.offset.set(1, 0); mB.roughnessMap.repeat.set(-1, 1); mB.roughnessMap.offset.set(1, 0);
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(R, R, TH, 128, 1), [side, mA, mB]);
  mesh.castShadow = true; mesh.receiveShadow = true; mesh.userData.role = 'record';
  const root = new THREE.Group(); root.add(mesh);
  return { root, mesh, R, TH };
}

/* ================= GATEFOLD COVER ================= */
export async function buildCover(C) {
  const [front, back, inL, inR, flap] = await Promise.all([C.cover.front, C.cover.back, C.cover.insideLeft, C.cover.insideRight, C.cover.flap].map(s => loadTex(s)));
  const SZ = 2.0, T = .034;
  const edge = std({ color: 0xe6dfcd, roughness: .85, envMapIntensity: .2 });
  const print = map => paper({ map, color: 0xdcdcdc, roughness: .5, metalness: 0, envMapIntensity: .07 });
  const root = new THREE.Group(), body = new THREE.Group(); root.add(body);
  const B = new THREE.Mesh(new THREE.BoxGeometry(SZ, SZ, T), [edge, edge, edge, edge, print(inR), print(back)]);
  const hinge = new THREE.Group(); hinge.position.set(-SZ / 2, 0, T);
  const F = new THREE.Mesh(new THREE.BoxGeometry(SZ, SZ, T), [edge, edge, edge, edge, print(front), print(inL)]); F.position.x = SZ / 2; hinge.add(F);
  const fh = SZ * (C.cover.flapAspect || .3664);
  const flapM = new THREE.Mesh(new THREE.PlaneGeometry(SZ, fh), paper({ map: flap, transparent: true, roughness: .7, alphaTest: .02, envMapIntensity: .035 }));
  const flapPivot = new THREE.Group(); flapPivot.position.set(0, -SZ / 2, T / 2 + .002); flapM.position.y = fh / 2; flapPivot.add(flapM); B.add(flapPivot);
  body.add(B, hinge);
  [B, F, flapM].forEach(m => { m.castShadow = true; m.receiveShadow = true; });
  const api = {
    root, body, B, F, hinge, SZ, T, open: 0,
    setOpen(o) { api.open = o; hinge.rotation.y = -o * Math.PI; body.position.x = o * SZ / 2; flapPivot.rotation.x = -Math.sin(o * Math.PI) * .12 - o * .03; },
    size() { return [SZ / 2 * (1 + api.open), SZ / 2]; },
  };
  return api;
}

/* ================= TURNTABLE ================= */
function roundedRect(w, d, r) { const s = new THREE.Shape(), x = -w / 2, y = -d / 2;
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r); s.lineTo(x + w, y + d - r); s.quadraticCurveTo(x + w, y + d, x + w - r, y + d);
  s.lineTo(x + r, y + d); s.quadraticCurveTo(x, y + d, x, y + d - r); s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y); return s; }
function slab(w, d, r, h, bev) { const g = new THREE.ExtrudeGeometry(roundedRect(w - 2 * bev, d - 2 * bev, r), { depth: h - 2 * bev, bevelEnabled: true, bevelThickness: bev, bevelSize: bev, bevelSegments: 4, curveSegments: 10 });
  g.rotateX(-Math.PI / 2); g.translate(0, bev, 0); return g; }
function labelTex(text, w = 512, h = 128, fg = '#d9dbdc', bg = null, font = 'Rubik Mono One', size = .34) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const g = cv.getContext('2d');
  if (bg) { g.fillStyle = bg; g.fillRect(0, 0, w, h); }
  let px = Math.round(h * size); const setF = () => { g.font = `${px}px "${font}"`; }; setF();
  const tw = g.measureText(text).width, max = w * .94; if (tw > max) { px = Math.floor(px * max / tw); setF(); }   // shrink to fit, so long names aren't cut off
  g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, w / 2, h / 2 + 2);
  return canvasTex(cv); }
function brushed(w = 512, h = 512, base = 190) { const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const g = cv.getContext('2d');
  g.fillStyle = `rgb(${base},${base + 2},${base + 4})`; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 1400; i++) { const y = Math.random() * h, a = Math.random() * .06; g.fillStyle = Math.random() < .5 ? `rgba(255,255,255,${a})` : `rgba(0,0,0,${a})`; g.fillRect(0, y, w, .7 + Math.random()); }
  const t = canvasTex(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; }

export function buildDeck(C, record) {
  const DW = 3.4, DD = 2.6, FEET = .07, PH = .27, top = FEET + PH;
  const root = new THREE.Group(), deck = new THREE.Group(); root.add(deck);
  const black = std({ color: 0x151618, roughness: .36, metalness: .2, envMapIntensity: 1 });
  const alu = std({ color: 0xffffff, map: brushed(), roughness: .32, metalness: .92, envMapIntensity: 1.15 });
  const aluDark = std({ color: 0x8e9295, roughness: .35, metalness: .9 });
  const chrome = std({ color: 0xf2f3f4, roughness: .12, metalness: 1, envMapIntensity: 1.3 });
  const brass = std({ color: 0xc9a24f, roughness: .28, metalness: 1, envMapIntensity: 1.2 });
  const rubber = std({ color: 0x0d0d0d, roughness: .95, metalness: 0 });
  const yellow = std({ color: C.colors.accent2 || 0xecc846, roughness: .45, metalness: .1 });
  const add = (m, role = 'deck', parent = deck) => { m.castShadow = true; m.receiveShadow = true; m.userData.role = role; parent.add(m); return m; };

  add(new THREE.Mesh(slab(DW, DD, .14, PH - .012, .03), black)).position.y = FEET;
  const plate = add(new THREE.Mesh(slab(DW - .1, DD - .1, .1, .014, .004), alu)); plate.position.y = top - .012;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) add(new THREE.Mesh(new THREE.CylinderGeometry(.17, .19, FEET, 32), aluDark)).position.set(sx * (DW / 2 - .38), FEET / 2, sz * (DD / 2 - .32));
  const T0 = top + .002;

  // platter + mat + strobe dots
  const PC = new THREE.Vector3(-.36, 0, .06), PR = 1.16, PTH = .11;
  const sc = document.createElement('canvas'); sc.width = 2048; sc.height = 64; { const g = sc.getContext('2d'); g.fillStyle = '#c6c9cb'; g.fillRect(0, 0, 2048, 64);
    for (let row = 0; row < 3; row++) for (let i = 0; i < 180; i++) { g.fillStyle = '#5d6164'; const x = (i + (row % 2) * .5) * 2048 / 180; g.fillRect(x, 10 + row * 16, 5, 7); } }
  const stTex = canvasTex(sc); stTex.wrapS = THREE.RepeatWrapping;
  const platterSpin = new THREE.Group(); platterSpin.position.set(PC.x, T0 + .035, PC.z); deck.add(platterSpin);
  add(new THREE.Mesh(new THREE.CylinderGeometry(.5, .5, .035, 48), black)).position.set(PC.x, T0 + .0175, PC.z);
  const platter = add(new THREE.Mesh(new THREE.CylinderGeometry(PR, PR, PTH, 128), [std({ map: stTex, roughness: .3, metalness: .9 }), alu, alu]), 'platter', platterSpin); platter.position.y = PTH / 2;
  const mat = add(new THREE.Mesh(new THREE.CylinderGeometry(1.12, 1.12, .012, 128), rubber), 'platter', platterSpin); mat.position.y = PTH + .006;
  const recSeatY = T0 + .035 + PTH + .012;
  const recSpin = new THREE.Group(); recSpin.position.set(PC.x, recSeatY, PC.z); deck.add(recSpin);
  const recTop = recSeatY + record.TH;
  add(new THREE.Mesh(new THREE.CylinderGeometry(.024, .024, .13, 20), chrome), 'platter').position.set(PC.x, recSeatY + .05, PC.z);
  // anisotropic-looking sheen that stays put while the record turns
  const shc = document.createElement('canvas'); shc.width = shc.height = 512; { const g = shc.getContext('2d'); const gr = g.createConicGradient(0.4, 256, 256);
    gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(.06, 'rgba(255,255,255,.55)'); gr.addColorStop(.13, 'rgba(255,255,255,0)'); gr.addColorStop(.5, 'rgba(255,255,255,0)'); gr.addColorStop(.56, 'rgba(255,255,255,.4)'); gr.addColorStop(.63, 'rgba(255,255,255,0)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(256, 256, 256, 0, 7); g.arc(256, 256, 256 * .36, 0, 7, true); g.fill(); }
  const sheen = new THREE.Mesh(new THREE.CircleGeometry(record.R, 96), new THREE.MeshBasicMaterial({ map: canvasTex(shc), transparent: true, opacity: .16, blending: THREE.AdditiveBlending, depthWrite: false }));
  sheen.rotation.x = -Math.PI / 2; sheen.position.set(PC.x, recTop + .002, PC.z); sheen.visible = false; sheen.raycast = () => {}; deck.add(sheen);

  // tonearm
  const TA = new THREE.Vector3(1.2, 0, -.8), armY = recTop + .074, LARM = 1.95;
  add(new THREE.Mesh(new THREE.CylinderGeometry(.25, .27, .045, 48), alu)).position.set(TA.x, T0 + .0225, TA.z);
  add(new THREE.Mesh(new THREE.CylinderGeometry(.115, .125, armY - T0 - .02, 32), black)).position.set(TA.x, (armY + T0) / 2 - .01, TA.z);
  const armYaw = new THREE.Group(); armYaw.position.set(TA.x, armY, TA.z); deck.add(armYaw);
  const armLift = new THREE.Group(); armYaw.add(armLift);
  add(new THREE.Mesh(new THREE.SphereGeometry(.07, 24, 16), chrome), 'arm', armLift);
  const tube = add(new THREE.Mesh(new THREE.CylinderGeometry(.021, .021, LARM, 20), chrome), 'arm', armLift); tube.rotation.x = Math.PI / 2; tube.position.z = LARM / 2;
  const stub = add(new THREE.Mesh(new THREE.CylinderGeometry(.03, .03, .34, 16), chrome), 'arm', armLift); stub.rotation.x = Math.PI / 2; stub.position.z = -.17;
  const cw = add(new THREE.Mesh(new THREE.CylinderGeometry(.09, .09, .17, 40), brass), 'arm', armLift); cw.rotation.x = Math.PI / 2; cw.position.z = -.33;
  const head = new THREE.Group(); head.position.z = LARM; head.rotation.y = -.36; armLift.add(head);
  add(new THREE.Mesh(new THREE.BoxGeometry(.13, .018, .25), black), 'arm', head).position.set(0, 0, .08);
  const lift = add(new THREE.Mesh(new THREE.CylinderGeometry(.008, .008, .12, 8), chrome), 'arm', head); lift.rotation.z = Math.PI / 2; lift.position.set(.1, .005, .1);
  add(new THREE.Mesh(new THREE.BoxGeometry(.08, .055, .11), yellow), 'arm', head).position.set(0, -.037, .1);
  const stylus = new THREE.Object3D(); stylus.position.set(0, -.074, .14); head.add(stylus);
  add(new THREE.Mesh(new THREE.ConeGeometry(.012, .012, 8), chrome), 'arm', head).position.set(0, -.068, .14);
  // arm rest
  const restZ = TA.z + 1.3;
  add(new THREE.Mesh(new THREE.CylinderGeometry(.022, .022, armY - T0, 12), aluDark)).position.set(TA.x + .02, (armY + T0) / 2 - .02, restZ);
  add(new THREE.Mesh(new THREE.BoxGeometry(.1, .03, .05), black)).position.set(TA.x + .02, armY - .035, restZ);

  // controls
  const startTex = labelTex('START · STOP', 512, 128, '#d6d8d9');
  const start = add(new THREE.Mesh(new THREE.BoxGeometry(.5, .05, .24), [black, black, std({ map: startTex, color: 0x2a2c2f, roughness: .5 }), black, black, black]), 'start');
  start.position.set(-1.18, T0 + .025, 1.02);
  const sp33 = add(new THREE.Mesh(new THREE.BoxGeometry(.22, .04, .14), [black, black, std({ map: labelTex('33', 256, 160, '#d6d8d9', null, 'Rubik Mono One', .5), color: 0x2a2c2f }), black, black, black]), 's33'); sp33.position.set(-.67, T0 + .02, 1.07);
  const sp45 = add(new THREE.Mesh(new THREE.BoxGeometry(.22, .04, .14), [black, black, std({ map: labelTex('45', 256, 160, '#d6d8d9', null, 'Rubik Mono One', .5), color: 0x2a2c2f }), black, black, black]), 's45'); sp45.position.set(-.39, T0 + .02, 1.07);
  const ledM = new THREE.MeshStandardMaterial({ color: 0x331b05, emissive: 0xffb43c, emissiveIntensity: 0 });
  add(new THREE.Mesh(new THREE.SphereGeometry(.03, 16, 12), ledM)).position.set(-1.53, T0 + .01, 1.07);
  const lampM = new THREE.MeshStandardMaterial({ color: 0x2a1408, emissive: 0xff5a22, emissiveIntensity: 0, roughness: .4 });
  const lamp = add(new THREE.Mesh(new THREE.CylinderGeometry(.075, .09, .12, 24), [aluDark, lampM, aluDark])); lamp.position.set(-1.5, T0 + .06, .68);
  add(new THREE.Mesh(new THREE.BoxGeometry(.09, .012, .74), rubber)).position.set(1.4, T0 + .006, .55);
  const knob = add(new THREE.Mesh(new THREE.BoxGeometry(.17, .05, .1), alu)); knob.position.set(1.4, T0 + .03, .55);
  const plateLbl = new THREE.Mesh(new THREE.PlaneGeometry(.9, .18), new THREE.MeshStandardMaterial({ map: labelTex(`${C.catalog} · ${C.name}`, 512, 100, '#4a4d50'), transparent: true, roughness: .5 }));
  plateLbl.rotation.x = -Math.PI / 2; plateLbl.position.set(.95, T0 + .001, 1.12); deck.add(plateLbl);

  // solve tonearm angles (lead-in / run-out) in deck space
  const tmp = new THREE.Vector3();
  const tipAt = yaw => { armYaw.rotation.y = yaw; armLift.rotation.x = 0; root.updateMatrixWorld(true); stylus.getWorldPosition(tmp); deck.worldToLocal(tmp); return Math.hypot(tmp.x - PC.x, tmp.z - PC.z); };
  const saveM = root.matrixWorld.clone(); root.position.set(0, 0, 0); root.rotation.set(0, 0, 0);
  let cueYaw = -.3, endYaw = -.6;
  for (let a = 0; a > -1.4; a -= .002) { if (tipAt(a) <= record.R * .955) { cueYaw = a; break; } }
  for (let a = cueYaw; a > -1.6; a -= .002) { if (tipAt(a) <= record.R * .37) { endYaw = a; break; } }
  const restYaw = .04; armYaw.rotation.y = restYaw;

  const st = {
    hasRecord: false, motor: false, speed: 33, W: 0, recA: 0, recW: 0, platA: 0, held: false, scrAcc: 0, armHeld: false,
    armYaw: restYaw, armLift: 0, needle: false, cueing: null, press: { start: 0, s33: 0, s45: 0 },
  };
  const W33 = 33.333 / 60 * Math.PI * 2;
  const api = {
    root, deck, recSpin, platterSpin, sheen, PC, recTop, recSeatY, DW, DD, top, st, W33, cueYaw, endYaw, restYaw, armYaw, armLift, stylus,
    radius: Math.hypot(DW, DD) / 2,
    attachRecord(rec) { recSpin.add(rec.root); rec.root.position.set(0, record.TH / 2, 0); rec.root.rotation.set(0, 0, 0); rec.root.quaternion.identity(); rec.root.scale.setScalar(1); st.hasRecord = true; sheen.visible = true; },
    targetW() { return st.motor ? W33 * (st.speed === 45 ? 1.35 : 1) : 0; },
    // the arm: lift, swing, lower (returns a promise)
    cue(to, down) {
      return new Promise(res => { st.cueing = { phase: 0, from: st.armYaw, to, down, t: 0, res }; });
    },
    update(dt, playPos01) {
      // motor + platter
      const tw = api.targetW(); st.W = damp(st.W, tw, st.motor ? 1.6 : .9, dt);
      st.platA += st.W * dt; platterSpin.rotation.y = -st.platA;
      if (st.held) { // record angle driven by the hand; speed follows the finger, and goes to 0 when it rests
        const w = st.scrAcc / Math.max(dt, 1e-3); st.scrAcc = 0; st.recW = lerp(st.recW, w, 1 - Math.exp(-dt * 30)); }
      else if (st.hasRecord) { st.recW = damp(st.recW, st.W, 5, dt); st.recA += st.recW * dt; }
      recSpin.rotation.y = -st.recA;
      ledM.emissiveIntensity = damp(ledM.emissiveIntensity, st.motor ? 2.2 : 0, 6, dt);
      lampM.emissiveIntensity = damp(lampM.emissiveIntensity, st.motor ? 1.6 : 0, 4, dt);
      knob.position.z = damp(knob.position.z, st.speed === 45 ? .32 : .55, 8, dt);
      for (const [k, m] of [['start', start], ['s33', sp33], ['s45', sp45]]) { st.press[k] = damp(st.press[k], 0, 10, dt); m.position.y = (k === 'start' ? T0 + .025 : T0 + .02) - st.press[k] * .018; }
      // arm motion
      const c = st.cueing;
      if (c) { c.t += dt;
        if (c.phase === 0) { st.armLift = damp(st.armLift, 1, 10, dt); if (st.armLift > .96) { c.phase = 1; c.t = 0; c.from = st.armYaw; } }
        else if (c.phase === 1) { const k = clamp(c.t / 1.1, 0, 1), e = k < .5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2; st.armYaw = lerp(c.from, c.to, e); if (k >= 1) { c.phase = 2; c.t = 0; } }
        else { if (c.down) { st.armLift = damp(st.armLift, 0, 4.5, dt); if (st.armLift < .02) { st.armLift = 0; st.cueing = null; c.res(); } } else { st.cueing = null; c.res(); } }
      } else if (st.needle && !st.armHeld && playPos01 != null) {
        st.armYaw = damp(st.armYaw, lerp(cueYaw, endYaw, clamp(playPos01, 0, 1)), 2, dt);
      }
      armYaw.rotation.y = st.armYaw; armLift.rotation.x = -st.armLift * .07;
    },
  };
  return api;
}
