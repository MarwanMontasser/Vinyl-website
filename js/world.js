// The room: environment light, the walnut table, dust, the title sticker and the polaroid pile.
import { THREE, S, clamp, rng, polyOverlap, canvasTex, loadImg, DITHER, RM } from './core.js';

/* ---------- environment map (soft studio, warm) ---------- */
export function buildEnv(renderer) {
  const s = new THREE.Scene();
  const sky = new THREE.Mesh(new THREE.SphereGeometry(30, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    vertexShader: `varying vec3 vP; void main(){ vP=normalize(position); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `varying vec3 vP; void main(){ float y=vP.y;
      vec3 top=vec3(1.0,.95,.88), hor=vec3(.42,.32,.24), bot=vec3(.05,.035,.025);
      vec3 c = y>0. ? mix(hor,top,pow(y,.6)) : mix(hor,bot,pow(-y,.5)); gl_FragColor=vec4(c,1.); }`
  }));
  s.add(sky);
  const box = (w, h, x, y, z, k) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(1, .965, .92).multiplyScalar(k), side: THREE.DoubleSide }));
    m.position.set(x, y, z); m.lookAt(0, 0, 0); s.add(m); };
  box(10, 5, -7, 10, 5, 6); box(5, 7, 9, 6, -3, 2.6); box(12, 2.5, 0, 7, -11, 1.6); box(3, 3, 3, 9, 8, 2);
  const pm = new THREE.PMREMGenerator(renderer);
  const tex = pm.fromScene(s, 0.035).texture; pm.dispose();
  return tex;
}

/* ---------- walnut table ---------- */
function woodCanvas(seed = 7) {
  const r = rng(seed), N = 1024, cv = document.createElement('canvas'); cv.width = cv.height = N;
  const g = cv.getContext('2d');
  const planks = 6, ph = N / planks;
  for (let p = 0; p < planks; p++) {
    const y0 = p * ph, base = 30 + r() * 12;
    const hue = 22 + r() * 6, sat = 38 + r() * 10;
    g.fillStyle = `hsl(${hue} ${sat}% ${base * .5}%)`; g.fillRect(0, y0, N, ph);
    // grain: long wavy strokes
    for (let k = 0; k < 90; k++) {
      const yy = y0 + r() * ph, amp = 1 + r() * 4, fr = .004 + r() * .01, ph0 = r() * 7, lw = .6 + r() * 2.4;
      const light = r() < .5; g.strokeStyle = light ? `hsla(${hue + 4} ${sat}% ${base * .62 + 8}% / ${.05 + r() * .12})` : `hsla(${hue - 4} ${sat + 8}% ${base * .3}% / ${.08 + r() * .18})`;
      g.lineWidth = lw; g.beginPath();
      for (let x = -10; x <= N + 10; x += 16) { const y = yy + Math.sin(x * fr + ph0) * amp + Math.sin(x * fr * 3.1 + ph0 * 2) * amp * .3; x < 0 ? g.moveTo(x, y) : g.lineTo(x, y); }
      g.stroke();
    }
    // a knot now and then
    if (r() < .5) { const kx = r() * N, ky = y0 + ph * (.3 + r() * .4);
      for (let i = 8; i > 0; i--) { g.strokeStyle = `hsla(${hue - 6} 50% ${10 + i}% / .25)`; g.lineWidth = 1.5; g.beginPath(); g.ellipse(kx, ky, i * 5, i * 2, 0, 0, 7); g.stroke(); } }
    // seams + butt joints
    g.fillStyle = 'rgba(8,4,2,.75)'; g.fillRect(0, y0, N, 2.5);
    g.fillStyle = 'rgba(255,220,180,.05)'; g.fillRect(0, y0 + 2.5, N, 1.5);
    const j = r() * N; g.fillStyle = 'rgba(8,4,2,.7)'; g.fillRect(j, y0, 2.5, ph);
  }
  // fine noise
  const id = g.getImageData(0, 0, N, N), d = id.data;
  for (let i = 0; i < d.length; i += 4) { const n = (r() - .5) * 10; d[i] += n; d[i + 1] += n * .8; d[i + 2] += n * .6; }
  g.putImageData(id, 0, 0);
  return cv;
}
export function buildTable(scene) {
  const tex = canvasTex(woodCanvas()); tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  const W = 70, D = 90; tex.repeat.set(W / 4.2, D / 4.2);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(W, D), new THREE.MeshStandardMaterial({ map: tex, roughness: .52, metalness: 0, envMapIntensity: .55 }));
  m.rotation.x = -Math.PI / 2; m.position.set(0, 0, -16); m.receiveShadow = true; m.renderOrder = -10;
  scene.add(m); return m;
}

/* ---------- floating dust in the light ---------- */
export function buildDust(scene, z0, z1) {
  const n = 900, pos = new Float32Array(n * 3), seed = new Float32Array(n), r = rng(3);
  for (let i = 0; i < n; i++) { pos[i * 3] = (r() - .5) * 9; pos[i * 3 + 1] = .2 + r() * 3.6; pos[i * 3 + 2] = z1 + r() * (z0 - z1); seed[i] = r() * 100; }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uT: { value: 0 }, uPx: { value: 1 } },
    vertexShader: `attribute float aSeed; uniform float uT, uPx; varying float vA;
      void main(){ vec3 p=position; float t=uT*.08+aSeed;
        p.x+=sin(t*1.3)*.35; p.y+=sin(t*.9+aSeed)*.25; p.z+=cos(t*1.1)*.35;
        vec4 mv=modelViewMatrix*vec4(p,1.); gl_Position=projectionMatrix*mv;
        float tw=.55+.45*sin(uT*1.7+aSeed*3.);
        gl_PointSize=uPx*(1.4+fract(aSeed)*2.2)*(6./-mv.z);
        vA=tw*smoothstep(14.,4.,-mv.z)*smoothstep(.4,1.4,-mv.z); }`,
    fragmentShader: `varying float vA; void main(){ vec2 c=gl_PointCoord-.5; float d=length(c); float a=smoothstep(.5,.0,d);
      gl_FragColor=vec4(1.,.86,.62,a*vA*.55); }`
  });
  const pts = new THREE.Points(g, mat); pts.frustumCulled = false; pts.renderOrder = 50; scene.add(pts);
  return pts;
}

/* ---------- title sticker (canvas → texture) ---------- */
// recolour a torn paper strip: keep its fibre texture and white torn rim, swap the ink colour
function recolor(img, hex) {
  const c = document.createElement('canvas'); c.width = img.naturalWidth || img.width; c.height = img.naturalHeight || img.height;
  const g = c.getContext('2d'); g.drawImage(img, 0, 0); const d = g.getImageData(0, 0, c.width, c.height), a = d.data;
  const tr = parseInt(hex.slice(1, 3), 16), tg = parseInt(hex.slice(3, 5), 16), tb = parseInt(hex.slice(5, 7), 16);
  let sum = 0, n = 0; for (let i = 0; i < a.length; i += 4 * 7) { const l = a[i] * .3 + a[i + 1] * .59 + a[i + 2] * .11; if (a[i + 3] > 200 && l < 150) { sum += l; n++; } }
  const base = n ? sum / n : 60;
  for (let i = 0; i < a.length; i += 4) { if (!a[i + 3]) continue; const l = a[i] * .3 + a[i + 1] * .59 + a[i + 2] * .11;
    const rim = clamp((l - 150) / 60, 0, 1), k = l / base; // bright rim pixels stay paper-white
    a[i] = a[i] * rim + clamp(tr * k, 0, 255) * (1 - rim); a[i + 1] = a[i + 1] * rim + clamp(tg * k, 0, 255) * (1 - rim); a[i + 2] = a[i + 2] * rim + clamp(tb * k, 0, 255) * (1 - rim); }
  g.putImageData(d, 0, 0); return c; }
export async function buildTitle(C) {
  const W = 2000, H = 1380, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  let [sg, sb, sp, tape] = await Promise.all(['assets/ui/strip-green.webp', 'assets/ui/strip-black.webp', 'assets/ui/strip-paper.webp', 'assets/ui/tape.webp'].map(loadImg));
  // each album can recolour the torn strips (Nabih: green + black, Mohab: black + red)
  const T = C.title || {};
  if (T.big) sg = recolor(sg, T.big); if (T.small) sb = recolor(sb, T.small);
  const piece = (img, x, y, w, h, rot, draw) => {
    g.save(); g.translate(x + w / 2, y + h / 2); g.rotate(rot * Math.PI / 180);
    g.shadowColor = 'rgba(0,0,0,.55)'; g.shadowBlur = 38; g.shadowOffsetY = 18; g.shadowOffsetX = 6;
    g.drawImage(img, -w / 2, -h / 2, w, h); g.shadowColor = 'transparent';
    draw && draw(w, h); g.restore();
  };
  // big green strip with the name
  piece(sg, 60, 330, 1880, 470, -2.2, (w, h) => {
    g.fillStyle = T.bigInk || '#EFE9DC'; g.font = `${Math.round(h * .74)}px Anton`; g.textBaseline = 'middle';
    const t = C.name, sp = h * .05; let tw = 0; for (const ch of t) tw += g.measureText(ch).width + sp; tw -= sp;
    // long names shrink and shift left so they stay clear of the small strip
    const max = w * .68, k = Math.min(1, max / tw); if (k < 1) { g.translate(-w * .06, h * .03); g.scale(k, k); }
    let x = -tw / 2; for (const ch of t) { g.fillText(ch, x, h * .03); x += g.measureText(ch).width + sp; }
  });
  // black strip with the Arabic name
  piece(sb, 1360, 110, 560, 300, 5, (w, h) => {
    g.fillStyle = T.smallInk || '#ECC846'; g.font = `700 ${Math.round(h * .62)}px "Aref Ruqaa"`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.direction = 'rtl';
    g.fillText(C.arabic, 0, -h * .06);
  });
  // paper strip with the group name
  piece(sp, 170, 800, 1560, 265, 1.6, (w, h) => {
    const ar = /[\u0600-\u06FF]/.test(C.group);   // Arabic keeps its calligraphic font, anything else is handwritten
    g.fillStyle = '#141614'; g.font = ar ? `700 ${Math.round(h * .5)}px "Aref Ruqaa"` : `700 ${Math.round(h * .64)}px Caveat`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.direction = ar ? 'rtl' : 'ltr';
    g.fillText(C.group, 0, -h * .08);
  });
  // tape
  const tp = (x, y, w, rot) => { g.save(); g.translate(x, y); g.rotate(rot * Math.PI / 180); g.globalAlpha = .92; g.drawImage(tape, -w / 2, -w * 70 / 520, w, w * 70 / 260); g.restore(); };
  tp(150, 360, 300, -32); tp(1830, 770, 280, -28); tp(1640, 120, 220, 18);
  // yellow sticker
  g.save(); g.translate(1770, 1170); g.rotate(-12 * Math.PI / 180);
  g.shadowColor = 'rgba(0,0,0,.5)'; g.shadowBlur = 30; g.shadowOffsetY = 14;
  g.fillStyle = T.sticker || '#ECC846'; g.beginPath(); g.arc(0, 0, 190, 0, 7); g.fill(); g.shadowColor = 'transparent';
  g.strokeStyle = 'rgba(20,22,20,.35)'; g.lineWidth = 4; g.beginPath(); g.arc(0, 0, 172, 0, 7); g.stroke();
  g.fillStyle = T.stickerInk || '#141614'; g.textAlign = 'center'; g.textBaseline = 'middle';
  const ed = (C.edition || 'BIRTHDAY EDITION').split(' ');
  g.font = '96px Anton'; g.fillText(ed[0] || '', 0, -52); g.fillText(ed.slice(1).join(' '), 0, 40);
  g.font = '22px "Rubik Mono One"'; g.fillText(C.edition_sub || '', 0, 118);
  g.restore();

  const tex = canvasTex(cv); tex.generateMipmaps = true;
  const w = 3.1, h = w * H / W;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: tex, transparent: true, depthWrite: false, roughness: .7, envMapIntensity: .05 }));
  mesh.rotation.x = -Math.PI / 2; mesh.position.y = .05; mesh.renderOrder = 20;
  return { mesh, w, h };
}

/* ---------- the polaroid pile ---------- */
// rec: {x,z,th,cw,ch,y} ; card-normalized (a,b) with b from the top of the print → table/world point
export function cardPt(rec, a, b, out = [0, 0, 0]) {
  const u = (a - .5) * rec.cw, v = (.5 - b) * rec.ch, c = Math.cos(rec.th), s = Math.sin(rec.th);
  out[0] = rec.x + u * c - v * s; out[1] = rec.y; out[2] = rec.z - u * s - v * c; return out;
}
const quad = (rec, f, m) => { // face box in card coords → table quad [x,z] with margin m (world units)
  const mx = m / rec.cw, my = m / rec.ch, a0 = f[0] - mx, b0 = f[1] - my, a1 = f[2] + mx, b1 = f[3] + my;
  return [[a0, b0], [a1, b0], [a1, b1], [a0, b1]].map(([a, b]) => { const p = cardPt(rec, a, b); return [p[0], p[2]]; });
};

export function buildPile({ P, zones, covered, bounds, seed = 11, maxN = 460 }) {
  const r = rng(seed);
  // per-photo card geometry (card box in image coords; faces remapped to card coords)
  const photos = P.map((p, gi) => {
    const [x0, y0, x1, y1] = p.card, ar = (x1 - x0) * p.w / ((y1 - y0) * p.h);
    const faces = p.faces.map(f => [(f[0] - x0) / (x1 - x0), (f[1] - y0) / (y1 - y0), (f[2] - x0) / (x1 - x0), (f[3] - y0) / (y1 - y0)]);
    return { gi, src: p.src, ar, faces, card: p.card, p };
  });
  const CELL = 1, hash = new Map(); const key = (i, j) => i * 100003 + j;
  const add = (rec, bb) => { for (let i = Math.floor(bb[0] / CELL); i <= Math.floor(bb[2] / CELL); i++) for (let j = Math.floor(bb[1] / CELL); j <= Math.floor(bb[3] / CELL); j++) { const k = key(i, j); (hash.get(k) || hash.set(k, []).get(k)).push(rec); } };
  const near = bb => { const out = new Set(); for (let i = Math.floor(bb[0] / CELL); i <= Math.floor(bb[2] / CELL); i++) for (let j = Math.floor(bb[1] / CELL); j <= Math.floor(bb[3] / CELL); j++) { const l = hash.get(key(i, j)); if (l) for (const x of l) out.add(x); } return out; };
  const bbox = poly => { let a = [Infinity, Infinity, -Infinity, -Infinity]; for (const [x, z] of poly) { a[0] = Math.min(a[0], x); a[1] = Math.min(a[1], z); a[2] = Math.max(a[2], x); a[3] = Math.max(a[3], z); } return a; };

  // candidates: jittered grid inside the area the camera will ever see
  const cands = [], SP = .4;
  for (let x = bounds[0]; x <= bounds[2]; x += SP) for (let z = bounds[1]; z <= bounds[3]; z += SP) {
    const cx = x + (r() - .5) * SP * .9, cz = z + (r() - .5) * SP * .9; if (covered(cx, cz)) cands.push([cx, cz, r()]);
  }
  cands.sort((a, b) => a[2] - b[2]);
  const recs = [], lastUse = new Map(); let order = shuffle(photos.slice(), r), oi = 0;
  function shuffle(a, rr) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rr() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
  const MARGIN = .055;
  for (const [cx, cz] of cands) {
    if (recs.length >= maxN) break;
    let placed = false;
    for (let tries = 0; tries < 6 && !placed; tries++) {
      // pick a photo not used nearby
      let ph = null;
      for (let k = 0; k < photos.length; k++) { const c = order[(oi + k) % order.length]; const lu = lastUse.get(c.gi);
        if (!lu || lu.every(q => Math.hypot(q[0] - cx, q[1] - cz) > 3.2)) { ph = c; oi = (oi + k + 1) % order.length; break; } }
      if (!ph) { ph = order[oi]; oi = (oi + 1) % order.length; }
      const L = .78 + r() * .26, cw = ph.ar >= 1 ? L : L * ph.ar, ch = ph.ar >= 1 ? L / ph.ar : L;
      const rec = { ph, gi: ph.gi, x: cx + (tries ? (r() - .5) * .35 : 0), z: cz + (tries ? (r() - .5) * .35 : 0), th: (r() - .5) * .56, cw, ch, y: 0 };
      const card = quad(rec, [0, 0, 1, 1], 0), bb = bbox(card);
      const fq = ph.faces.map(f => quad(rec, f, MARGIN));
      if (fq.some(q => zones.some(zz => polyOverlap(q, zz)))) continue;
      let ok = true, layer = 0;
      for (const o of near(bb)) {
        for (const q of o.fq) if (polyOverlap(card, q)) { ok = false; break; }
        if (!ok) break;
        if (polyOverlap(card, o.card)) layer = Math.max(layer, o.layer + 1);
        // margin case: our face's safety box touches a card we don't overlap, which may sit above us
        else if (fq.some(q => polyOverlap(q, o.card))) { ok = false; break; }
      }
      if (!ok || layer > 9) continue;
      rec.card = card; rec.fq = fq; rec.layer = layer; rec.y = .003 + layer * .0045;
      recs.push(rec); add(rec, [bb[0] - .08, bb[1] - .08, bb[2] + .08, bb[3] + .08]); placed = true;
      (lastUse.get(ph.gi) || lastUse.set(ph.gi, []).get(ph.gi)).push([rec.x, rec.z]);
    }
  }
  return { photos, recs };
}

// Instanced meshes, one per photo texture. Each instance has a dither-fade attribute (faces under UI/objects fade out).
export function pileMeshes(scene, photos, recs, texFor) {
  const groups = photos.map(() => []);
  recs.forEach(rc => groups[rc.gi].push(rc));
  const meshes = [];
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sc = new THREE.Vector3();
  groups.forEach((list, gi) => {
    if (!list.length) return;
    const geo = new THREE.PlaneGeometry(1, 1);
    const fade = new THREE.InstancedBufferAttribute(new Float32Array(list.length).fill(1), 1); fade.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aFade', fade);
    const mat = new THREE.MeshLambertMaterial({ map: texFor(gi) });
    mat.onBeforeCompile = sh => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aFade; varying float vFade;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFade=aFade;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vFade;' + DITHER)
        .replace('void main() {', 'void main() {\n if(vFade<.995 && vFade<=bayer4(gl_FragCoord.xy)) discard;');
    };
    const im = new THREE.InstancedMesh(geo, mat, list.length);
    im.receiveShadow = true;
    list.forEach((rc, k) => {
      rc.mesh = im; rc.k = k; rc.fade = 1; rc.fadeT = 1; rc.lift = 0;
      setMatrix(rc);
    });
    im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere();
    im.userData.list = list; scene.add(im); meshes.push(im);
  });
  function setMatrix(rc, extraLift = 0, extraScale = 1) {
    e.set(-Math.PI / 2, 0, 0); q.setFromEuler(e);
    const qy = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rc.th); qy.multiply(q);
    v.set(rc.x, rc.y + extraLift, rc.z); sc.set(rc.cw * extraScale, rc.ch * extraScale, 1);
    if (rc.hidden) sc.set(1e-5, 1e-5, 1e-5);
    m4.compose(v, qy, sc); rc.mesh.setMatrixAt(rc.k, m4); rc.mesh.instanceMatrix.needsUpdate = true;
  }
  return { meshes, setMatrix };
}

// Soft contact shadows under every print (one instanced draw)
export function pileShadows(scene, recs) {
  const cv = document.createElement('canvas'); cv.width = cv.height = 128; const g = cv.getContext('2d');
  const id = g.createImageData(128, 128);
  for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) {
    const dx = Math.max(Math.abs(x - 63.5) - 32, 0), dy = Math.max(Math.abs(y - 63.5) - 32, 0), d = Math.hypot(dx, dy);
    const t = Math.min(1, d / 30), a = (1 - t * t * (3 - 2 * t)) * 255, i = (y * 128 + x) * 4;
    id.data[i] = id.data[i + 1] = id.data[i + 2] = a; id.data[i + 3] = 255;
  }
  g.putImageData(id, 0, 0);
  const tex = new THREE.CanvasTexture(cv);
  const mat = new THREE.MeshBasicMaterial({ alphaMap: tex, transparent: true, depthWrite: false, color: 0x000000, opacity: .5 });
  const im = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), mat, recs.length);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion();
  recs.forEach((rc, i) => {
    const qq = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rc.th).multiply(q.setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0)));
    m4.compose(new THREE.Vector3(rc.x + .018, rc.y - .001, rc.z + .026), qq, new THREE.Vector3(rc.cw * 1.32, rc.ch * 1.32, 1));
    im.setMatrixAt(i, m4); rc.shadowIdx = i;
  });
  im.renderOrder = -5; im.computeBoundingSphere(); scene.add(im);
  return im;
}
