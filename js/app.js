// v5: one continuous 3D world — a walnut table covered in polaroids. Swipe to glide the camera over it,
// read the letter, pick up the sleeve, and play the record on the turntable.
import { THREE, $, S, clamp, lerp, sstep, damp, easeOutCubic, easeInOutCubic, RM, TOUCH, polyOverlap, hull, inPoly, rectPoly, loadTex, canvasTex } from './core.js';
import { buildEnv, buildTable, buildDust, buildTitle, buildPile, pileMeshes, pileShadows, cardPt } from './world.js';
import { buildLetter, buildRecord, buildCover, buildDeck } from './objects.js';
import { makeAudio } from './audio.js';

const qs = new URLSearchParams(location.search);
// /nabih, /mohab or /demo picks the album; ?who= works too (and the default is nabih)
const pathSlug = (location.pathname.match(/\/(nabih|mohab|demo)(?:\/|$)/i) || [])[1];
const slug = (qs.get('who') || pathSlug || 'nabih').toLowerCase().replace(/[^a-z0-9-]/g, '');
const C = S.C = await (await fetch(`config/${slug}.json`)).json();
for (const [k, v] of Object.entries(C.colors)) document.documentElement.style.setProperty('--' + k, v);
$('#capName').textContent = C.name; $('#capCat').textContent = C.catalog;
if (C.credits_url) { $('#credits').href = C.credits_url; $('#credits').hidden = false; }
{ const nm = document.querySelector('#loader .nm'); if (nm) nm.textContent = C.name; document.title = C.page_title || `${C.name.charAt(0)}${C.name.slice(1).toLowerCase()} · Birthday Edition`; }
// the title and the letter are drawn to canvas, so their fonts must be ready first (or give up after a few seconds)
await Promise.race([
  Promise.all([['400 40px Anton', C.name], ['700 40px "Aref Ruqaa"', C.arabic + C.group], ['600 40px Caveat', 'a'], ['700 40px Caveat', 'a'], ['400 40px "Rubik Mono One"', 'A']]
    .map(([f, t]) => document.fonts.load(f, t))).catch(() => {}),
  new Promise(r => setTimeout(r, 4000)),
]);
const setLoad = f => { const b = $('#ldBar'); if (b) b.style.transform = `scaleX(${f})`; };

/* ---------------- renderer / scene ---------------- */
const canvas = $('#gl');
let renderer;
try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }); }
catch (e) { $('#nogl').hidden = false; throw e; }
S.renderer = renderer; S.maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NeutralToneMapping; renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.shadowMap.autoUpdate = false; renderer.shadowMap.needsUpdate = true;
renderer.autoClear = false;
const DEV = devicePixelRatio || 1; let baseDPR = Math.min(DEV, 2), DPR = baseDPR; renderer.setPixelRatio(DPR);
// while an object is held up close only it is drawn, so it can afford the screen's full sharpness
function wantDPR() { return insp.obj && insp.veil > .985 ? Math.min(DEV, 3) : baseDPR; }
const scene = S.scene = new THREE.Scene();
const BG = new THREE.Color(0x0d0805); scene.background = BG; scene.fog = new THREE.Fog(BG, 8, 22);
const camera = S.camera = new THREE.PerspectiveCamera(50, 1, .05, 60);
camera.layers.enable(0);
scene.environment = buildEnv(renderer);
setLoad(.1);

// lights
const hemi = new THREE.HemisphereLight(0xfff3e2, 0x2b1a10, .8); scene.add(hemi);
const key = new THREE.DirectionalLight(0xfff3e4, 1.55); key.castShadow = true;
key.shadow.mapSize.set(TOUCH ? 1024 : 2048, TOUCH ? 1024 : 2048);
Object.assign(key.shadow.camera, { left: -4.6, right: 4.6, top: 4.6, bottom: -4.6, near: .5, far: 20 });
key.shadow.bias = -.0004; key.shadow.normalBias = .02; key.shadow.radius = 4;
scene.add(key, key.target);
const pool = new THREE.SpotLight(0xffe2bd, 16, 0, .85, .9, 1.4); scene.add(pool, pool.target);
[hemi, key, pool].forEach(l => l.layers.enableAll());

/* ---------------- world objects ---------------- */
const table = buildTable(scene);
const dust = RM ? null : buildDust(scene, 4, -30);
const title = await buildTitle(C); scene.add(title.mesh); setLoad(.2);
const letter = await buildLetter(C); scene.add(letter.root); setLoad(.3);
const record = await buildRecord(C);
const cover = await buildCover(C); scene.add(cover.root); setLoad(.45);
const deck = buildDeck(C, record); scene.add(deck.root);
cover.B.add(record.root); record.root.rotation.x = Math.PI / 2;
const audio = makeAudio(C.song.src);

// placements on the table
const POS = { title: new THREE.Vector3(0, .05, 0), letter: new THREE.Vector3(.04, .06, -15.4), cover: new THREE.Vector3(-.08, cover.T / 2 + .055, -20.4), deck: new THREE.Vector3(.12, .045, -25.6) };
const YAW = { letter: .06, cover: -.09, deck: 0 };
const flatQ = yaw => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2));
title.mesh.position.copy(POS.title);
letter.root.position.copy(POS.letter); letter.root.quaternion.copy(flatQ(YAW.letter));
cover.root.position.copy(POS.cover); cover.root.quaternion.copy(flatQ(YAW.cover));
deck.root.position.copy(POS.deck); deck.root.rotation.y = YAW.deck;
cover.root.traverse(o => o.isMesh && (o.castShadow = true));

/* ---------------- camera path ---------------- */
let keys = [];
const V = (x, y, z) => new THREE.Vector3(x, y, z);
function fov() { return S.W / S.H < 1 ? 54 : 42; }
function fitD(hx, hz, pitchDeg, hgt = 0) { // distance to frame a flat footprint half-extents hx,hz seen at a pitch
  const vf = THREE.MathUtils.degToRad(fov()) / 2, hf = Math.atan(Math.tan(vf) * S.W / S.H), pr = THREE.MathUtils.degToRad(pitchDeg);
  const vy = hz * Math.sin(pr) + hgt * Math.cos(pr);
  return Math.max(hx / Math.tan(hf), vy / Math.tan(vf)) + hz * Math.cos(pr) * .5;
}
function buildKeys() {
  const port = S.W / S.H < 1;
  const L = POS.letter, Cv = POS.cover, D = POS.deck;
  const k = (p, t, d, pitch, yaw, stop = false) => ({ p, v: [t.x, t.y, t.z, d, pitch, yaw], stop });
  keys = [
    k(0, V(0, 0, .12), fitD(1.78, 1.16, 80) * 1.08, 80, 0, true),
    k(.08, V(0, 0, -2.4), port ? 5.6 : 4.6, 60, 4),
    k(.19, V(.45, 0, -6.2), port ? 4.6 : 3.9, 41, 10),
    k(.3, V(-.45, 0, -10.1), port ? 4.5 : 3.8, 37, -9),
    k(.37, V(0, 0, -12.9), port ? 5.2 : 4.4, 55, -3),
    k(.43, V(L.x, 0, L.z), fitD(1.08, 1.56, 82) * 1.04, 82, 0, true),
    k(.6, V(L.x, 0, L.z), fitD(1.08, 1.56, 82) * 1.04, 82, 0, true),
    k(.69, V(Cv.x, 0, (L.z + Cv.z) / 2 - .5), port ? 6 : 5, 58, -6),
    k(.77, V(Cv.x, 0, Cv.z), fitD(1.05, 1.05, 72) * 1.45, 72, 0, true),
    k(.82, V(Cv.x, 0, Cv.z), fitD(1.05, 1.05, 72) * 1.45, 72, 0, true),
    k(.9, V(D.x - .2, .1, (Cv.z + D.z) / 2 - .6), port ? 6.4 : 5.2, 50, 14),
    k(1, V(D.x - .12, .32, D.z + .1), fitD(1.85, 1.4, 38, .45) * (port ? .98 : 1.18), 38, 27, true),
  ];
}
const STOPS = [0, .43, .6, .77, 1];
const tan = (i, j) => { const K = keys; if (K[i].stop || i === 0 || i === K.length - 1) return 0; return (K[i + 1].v[j] - K[i - 1].v[j]) / (K[i + 1].p - K[i - 1].p); };
function pathAt(p) {
  const K = keys; if (p <= 0) return K[0].v.slice(); if (p >= 1) return K[K.length - 1].v.slice();
  let i = 0; while (i < K.length - 2 && p >= K[i + 1].p) i++;
  const dt = K[i + 1].p - K[i].p, t = (p - K[i].p) / dt, t2 = t * t, t3 = t2 * t;
  const h00 = 2 * t3 - 3 * t2 + 1, h10 = t3 - 2 * t2 + t, h01 = -2 * t3 + 3 * t2, h11 = t3 - t2;
  return K[i].v.map((a, j) => h00 * a + h10 * tan(i, j) * dt + h01 * K[i + 1].v[j] + h11 * tan(i + 1, j) * dt);
}
const camT = new THREE.Vector3();
function poseCamera(cam, v, extra = {}) {
  const [x, y, z, d0, pitch, yaw] = v; const d = d0 * (extra.dmul || 1);
  const pr = THREE.MathUtils.degToRad(pitch + (extra.dp || 0)), yr = THREE.MathUtils.degToRad(yaw + (extra.dy || 0));
  const tx = x + (extra.tx || 0), ty = y + (extra.ty || 0), tz = z + (extra.tz || 0);
  cam.position.set(tx + d * Math.sin(yr) * Math.cos(pr), ty + d * Math.sin(pr), tz + d * Math.cos(yr) * Math.cos(pr));
  cam.up.set(0, 1, 0); cam.lookAt(tx, ty, tz); camT.set(tx, ty, tz);
}

/* ---------------- the pile (built for the current screen shape) ---------------- */
const P = C.polaroids;
const sTex = await Promise.all(P.map(p => loadTex(p.s).catch(() => null)));
sTex.forEach((t, i) => { if (!t) return; const [x0, y0, x1, y1] = P[i].card; t.repeat.set(x1 - x0, y1 - y0); t.offset.set(x0, 1 - y1); });
setLoad(.8);
let pile = null, pileMesh = null, pileShadow = null, recs = [];
function zones() { // face-free areas: under/around the objects (incl. what tall things hide from the camera)
  const rot = (cx, cz, hw, hd, yaw, m) => [[-hw - m, -hd - m], [hw + m, -hd - m], [hw + m, hd + m], [-hw - m, hd + m]].map(([x, z]) => [cx + x * Math.cos(yaw) + z * Math.sin(yaw), cz - x * Math.sin(yaw) + z * Math.cos(yaw)]);
  const circ = (cx, cz, r, n = 28) => Array.from({ length: n }, (_, i) => [cx + Math.cos(i / n * 6.283) * r, cz + Math.sin(i / n * 6.283) * r]);
  const D = POS.deck, rr = deck.radius + .3, yaw = THREE.MathUtils.degToRad(27);
  const back = [D.x - Math.sin(yaw) * .9, D.z - Math.cos(yaw) * .9];
  return [
    rot(POS.title.x, POS.title.z, title.w / 2, title.h / 2, 0, .14),
    rot(POS.letter.x, POS.letter.z, letter.LW / 2, letter.LH / 2, YAW.letter, .34),
    rot(POS.cover.x, POS.cover.z + .5, cover.SZ / 2, cover.SZ, YAW.cover, .24),
    hull([...circ(D.x, D.z, rr), ...circ(back[0], back[1], rr)]),
  ];
}
function corridor() { // every bit of table the camera can see along the path
  const cam = new THREE.PerspectiveCamera(fov(), S.W / S.H, .05, 60), rc = new THREE.Raycaster(), pts = [], hulls = [];
  const ndc = []; for (let i = 0; i <= 4; i++) for (const e of [-1, 1]) { ndc.push([i / 2 - 1, e * 1.12], [e * 1.12, i / 2 - 1]); }
  const add = (v, ex) => { poseCamera(cam, v, ex); cam.updateMatrixWorld(); const h = [];
    for (const [x, y] of ndc) { rc.setFromCamera(new THREE.Vector2(x, y), cam); const o = rc.ray.origin, d = rc.ray.direction;
      let t = d.y < -.02 ? -o.y / d.y : 30; t = Math.min(t, 15); h.push([o.x + d.x * t, o.z + d.z * t]); }
    const hh = hull(h); hulls.push(hh); pts.push(...hh); };
  for (let p = 0; p <= 1.0001; p += .004) { const v = pathAt(p); add(v, {}); add(v, { dy: 5, dp: 3 }); add(v, { dy: -5, dp: -3 }); }
  for (const z of [1.6, 2.2]) add(keys[keys.length - 1].v, { dmul: 1 / z, tx: .05 * z, tz: -.1 });
  add(keys[0].v, { dmul: 1.7 });
  let b = [Infinity, Infinity, -Infinity, -Infinity]; for (const [x, z] of pts) { b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], z); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], z); }
  const G = .3, nx = Math.ceil((b[2] - b[0]) / G) + 1, nz = Math.ceil((b[3] - b[1]) / G) + 1, grid = new Uint8Array(nx * nz);
  for (const h of hulls) { let hb = [Infinity, Infinity, -Infinity, -Infinity]; for (const [x, z] of h) { hb[0] = Math.min(hb[0], x); hb[1] = Math.min(hb[1], z); hb[2] = Math.max(hb[2], x); hb[3] = Math.max(hb[3], z); }
    for (let i = Math.floor((hb[0] - b[0]) / G); i <= Math.ceil((hb[2] - b[0]) / G); i++) for (let j = Math.floor((hb[1] - b[1]) / G); j <= Math.ceil((hb[3] - b[1]) / G); j++) {
      if (i < 0 || j < 0 || i >= nx || j >= nz || grid[i * nz + j]) continue; if (inPoly([b[0] + i * G, b[1] + j * G], h)) grid[i * nz + j] = 1; } }
  // grow by one cell so the pile runs past the edge of the frame
  const g2 = grid.slice(); for (let i = 1; i < nx - 1; i++) for (let j = 1; j < nz - 1; j++) if (grid[i * nz + j]) for (const [a, c] of [[1, 0], [-1, 0], [0, 1], [0, -1], [2, 0], [-2, 0], [0, 2], [0, -2]]) { const ii = i + a, jj = j + c; if (ii >= 0 && jj >= 0 && ii < nx && jj < nz) g2[ii * nz + jj] = 1; }
  const covered = (x, z) => { const i = Math.round((x - b[0]) / G), j = Math.round((z - b[1]) / G); return i >= 0 && j >= 0 && i < nx && j < nz && !!g2[i * nz + j]; };
  return { covered, bounds: [b[0] - .6, b[1] - .6, b[2] + .6, b[3] + .6] };
}
function buildThePile() {
  if (pileMesh) { pileMesh.meshes.forEach(m => { scene.remove(m); m.geometry.dispose(); m.material.dispose(); }); scene.remove(pileShadow); pileShadow.geometry.dispose(); }
  const cor = corridor();
  pile = buildPile({ P, zones: zones(), covered: cor.covered, bounds: cor.bounds, maxN: TOUCH ? 760 : 900 });
  recs = pile.recs;
  pileMesh = pileMeshes(scene, pile.photos, recs, gi => sTex[gi]);
  pileShadow = pileShadows(scene, recs);
  recs.forEach(rc => { rc.d0 = Math.hypot(rc.x, rc.z); });
}

/* ---------------- sizing ---------------- */
let aspectClass = null;
function resize() {
  S.W = innerWidth; S.H = innerHeight;
  renderer.setSize(S.W, S.H, false); canvas.style.width = S.W + 'px'; canvas.style.height = S.H + 'px';
  camera.aspect = S.W / S.H; camera.fov = fov(); camera.updateProjectionMatrix();
  vcam.left = -1; vcam.right = 1; vcam.top = 1; vcam.bottom = -1;
  buildKeys();
  const ac = S.W / S.H < 1 ? 'p' : 'l';
  if (ac !== aspectClass) { aspectClass = ac; buildThePile(); }
  uiRectsDirty = true;
}
// veil pass (backdrop behind picked-up objects)
const vcam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), vscene = new THREE.Scene();
const veilMat = new THREE.ShaderMaterial({ transparent: true, depthTest: false, depthWrite: false, uniforms: { uA: { value: 0 } },
  vertexShader: 'varying vec2 vU; void main(){ vU=uv; gl_Position=vec4(position.xy,0.,1.); }',
  fragmentShader: `uniform float uA; varying vec2 vU; void main(){ float d=length((vU-.5)*vec2(1.,1.25));
    vec3 c=mix(vec3(.2,.15,.11), vec3(.035,.025,.02), smoothstep(.05,.75,d)); gl_FragColor=vec4(c,uA); }` });
vscene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), veilMat));

/* ---------------- story (virtual scroll) ---------------- */
const SCREENS = 14;
const story = { P: 0, p: 0, v: 0, drag: false, travel: false, lastWheel: 0, locked: false };
function storyUpdate(dt) {
  if (!story.drag) {
    story.P += story.v * dt; story.v *= Math.exp(-dt * 2.8);
    if (story.P < 0) { story.P = damp(story.P, 0, 9, dt); story.v = 0; } if (story.P > 1) { story.P = damp(story.P, 1, 9, dt); story.v = 0; }
    if (Math.abs(story.v) < .012 && performance.now() - story.lastWheel > 260) {
      let best = null; for (const s of STOPS) if (Math.abs(s - story.P) < .035 && (best === null || Math.abs(s - story.P) < Math.abs(best - story.P))) best = s;
      if (best !== null) story.P = damp(story.P, best, 4.5, dt);
    }
  }
  const k = story.travel ? 2.2 : (RM ? 18 : 6.5);
  story.p = damp(story.p, clamp(story.P, -.02, 1.02), k, dt);
  if (story.travel && Math.abs(story.p - story.P) < .004) story.travel = false;
}
function goTo(p) { story.P = p; story.v = 0; story.travel = true; }

/* ---------------- picking ---------------- */
const ray = new THREE.Raycaster();
const ndcOf = (x, y) => new THREE.Vector2(x / S.W * 2 - 1, -(y / S.H) * 2 + 1);
function hitAt(x, y, objs, layer = 0) { ray.layers.set(layer); ray.setFromCamera(ndcOf(x, y), camera); return ray.intersectObjects(objs, true)[0] || null; }
const letterMeshes = [letter.front, letter.back], coverMeshes = [cover.B, cover.F];
function pickableAt(x, y) {
  const h = hitAt(x, y, [...letterMeshes, ...coverMeshes, title.mesh, ...(pileMesh ? pileMesh.meshes : [])]);
  if (!h) return null;
  if (letterMeshes.includes(h.object)) return { kind: 'letter' };
  if (coverMeshes.includes(h.object) || h.object.parent === cover.B) return { kind: 'cover' };
  if (h.object === title.mesh) return null;
  if (h.object.isInstancedMesh) { const rc = h.object.userData.list[h.instanceId]; return rc && !rc.hidden ? { kind: 'photo', rc } : null; }
  return null;
}
const atDeck = () => story.p > .955 && !insp.obj && !flight;

/* ---------------- inspect (pick an object up like in a game) ---------------- */
const insp = { obj: null, kind: '', state: '', t: 0, q: new THREE.Quaternion(), w: new THREE.Vector3(), face: 0, zoom: 1, zoomT: 1, pan: new THREE.Vector2(), panT: new THREE.Vector2(),
  rest: null, held: false, flipA: null, fit: 1, scale: 1, sx: 1, sy: 1, onDone: null, veil: 0 };
const qFace = f => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), f ? Math.PI : 0);
const camQ = new THREE.Quaternion(), tmpV = new THREE.Vector3(), tmpQ = new THREE.Quaternion();
function photoObject(rc) {
  const ph = pile.photos[rc.gi], tex = sTex[rc.gi].clone(); tex.needsUpdate = true;
  const back = document.createElement('canvas'); back.width = 512; back.height = Math.round(512 * rc.ch / rc.cw);
  { const g = back.getContext('2d'); g.fillStyle = '#efeae0'; g.fillRect(0, 0, back.width, back.height);
    for (let i = 0; i < 2500; i++) { g.fillStyle = `rgba(90,70,40,${Math.random() * .05})`; g.fillRect(Math.random() * 512, Math.random() * back.height, 2, 2); }
    g.fillStyle = '#2b2f2b'; g.textAlign = 'center'; const ar = /[\u0600-\u06FF]/.test(C.group); g.direction = ar ? 'rtl' : 'ltr'; g.font = ar ? `700 ${Math.round(back.width * .085)}px "Aref Ruqaa"` : `700 ${Math.round(back.width * .1)}px Caveat`; g.fillText(C.group, back.width / 2, back.height * .45);
    g.direction = 'ltr'; g.font = `500 ${Math.round(back.width * .07)}px Caveat`; g.fillStyle = C.colors.accent; g.fillText(`${C.name.toLowerCase()} · no. ${String(rc.gi + 1).padStart(2, '0')}`, back.width / 2, back.height * .62);
    g.font = `${Math.round(back.width * .026)}px "Rubik Mono One"`; g.fillStyle = 'rgba(20,22,20,.45)'; g.fillText(C.catalog, back.width / 2, back.height * .9); }
  const edge = new THREE.MeshStandardMaterial({ color: 0xf1eee6, roughness: .8 });
  const front = new THREE.MeshPhysicalMaterial({ map: tex, color: 0xffffff, roughness: .55, envMapIntensity: .07, specularIntensity: .5 });
  const m = new THREE.Mesh(new THREE.BoxGeometry(rc.cw, rc.ch, .008), [edge, edge, edge, edge, front, new THREE.MeshStandardMaterial({ map: canvasTex(back), roughness: .85 })]);
  m.castShadow = true;
  const root = new THREE.Group(); root.add(m);
  root.position.set(rc.x, rc.y + .004, rc.z); root.quaternion.copy(flatQ(rc.th));
  scene.add(root);
  loadTex(ph.p.l).then(t => { const [x0, y0, x1, y1] = ph.card; t.repeat.set(x1 - x0, y1 - y0); t.offset.set(x0, 1 - y1); front.map = t; front.needsUpdate = true; }).catch(() => {});
  return { root, meshes: [m], size: () => [rc.cw / 2, rc.ch / 2] };
}
function setLayer(o, l) { o.traverse(c => c.layers.set(l)); }
function pickUp(kind, data) {
  if (insp.obj || flight) return;
  let obj;
  if (kind === 'photo') { const rc = data.rc; obj = photoObject(rc); rc.hidden = true; pileMesh.setMatrix(rc); hideShadow(rc, true); obj.rc = rc; }
  else if (kind === 'letter') { obj = { root: letter.root, meshes: letterMeshes, size: () => letter.size }; letter.setProgress(1); letterMax = 1; }
  else if (kind === 'cover') { obj = { root: cover.root, meshes: coverMeshes, size: () => cover.size() }; }
  const parent = obj.root.parent;
  insp.rest = { pos: obj.root.position.clone(), quat: obj.root.quaternion.clone(), parent };
  insp.obj = obj; insp.kind = kind; insp.state = 'in'; insp.t = 0; insp.q.identity(); insp.w.set(0, 0, 0); insp.face = 0; insp.zoom = insp.zoomT = 1; insp.pan.set(0, 0); insp.panT.set(0, 0);
  insp.from = { pos: obj.root.position.clone(), quat: obj.root.quaternion.clone() };
  setLayer(obj.root, 1);
  story.v = 0; buzz(8); setUI();
}
function putBack(after) {
  if (!insp.obj || insp.state === 'out') return;
  if (insp.kind === 'cover' && cover.open > .01) { coverOpenT = 0; }
  insp.state = 'out'; insp.t = 0; insp.from = { pos: insp.obj.root.position.clone(), quat: insp.obj.root.quaternion.clone(), s: insp.obj.root.scale.x }; insp.onDone = after || null; setUI();
}
function inspectPose(outPos, outQuat, dt = 1 / 60) {
  const [sx, sy] = insp.obj.size();
  const vf = THREE.MathUtils.degToRad(camera.fov) / 2, hf = Math.atan(Math.tan(vf) * camera.aspect);
  const padY = (S.H - 150) / S.H, padX = .9;
  const d = Math.max(sx / (Math.tan(hf) * padX), sy / (Math.tan(vf) * padY));
  insp.fit = insp.state === 'in' && insp.t < .05 ? d : damp(insp.fit, d, 7, dt);
  let dist = insp.fit / insp.zoom;
  camera.getWorldQuaternion(camQ);
  const fwd = tmpV.set(0, 0, -1).applyQuaternion(camQ);
  // keep the held object above the table: bring it closer and scale it down instead
  const dcap = fwd.y < -.05 ? Math.max(.6, (camera.position.y - .9) / -fwd.y) : 99;
  insp.scale = dist > dcap ? dcap / dist : 1; dist = Math.min(dist, dcap);
  outPos.copy(camera.position).addScaledVector(fwd, dist);
  outPos.add(new THREE.Vector3(insp.pan.x, insp.pan.y + d * .06, 0).multiplyScalar(insp.scale).applyQuaternion(camQ));
  outQuat.copy(camQ).multiply(insp.q);
}
let coverOpenT = 0;
function inspectUpdate(dt) {
  const o = insp.obj; if (!o) { insp.veil = damp(insp.veil, 0, 6, dt); return; }
  // rotation dynamics
  if (!insp.held && !insp.flipA) {
    if (insp.zoomT > 1.05) insp.w.multiplyScalar(Math.exp(-dt * 12));
    const sp = insp.w.length();
    if (sp > 1e-4) { tmpQ.setFromAxisAngle(tmpV.copy(insp.w).normalize(), sp * dt); insp.q.premultiply(tmpQ); }
    insp.w.multiplyScalar(Math.exp(-dt * 2.2));
    if (sp < 2.2) { // settle onto the nearest face, upright
      const a0 = insp.q.angleTo(qFace(0)), a1 = insp.q.angleTo(qFace(1)); insp.face = a1 < a0 ? 1 : 0;
      insp.q.slerp(qFace(insp.face), 1 - Math.exp(-dt * (sp < .4 ? 9 : 4)));
    }
  }
  if (insp.flipA) { const f = insp.flipA; f.t += dt / (RM ? .2 : .62); const e = easeInOutCubic(clamp(f.t, 0, 1));
    insp.q.copy(f.from).premultiply(tmpQ.setFromAxisAngle(f.axis, Math.PI * e)); if (f.t >= 1) { insp.flipA = null; insp.face ^= 1; } }
  insp.zoom = damp(insp.zoom, insp.zoomT, 10, dt); insp.pan.x = damp(insp.pan.x, insp.panT.x, 12, dt); insp.pan.y = damp(insp.pan.y, insp.panT.y, 12, dt);
  if (insp.kind === 'cover') cover.setOpen(damp(cover.open, coverOpenT, RM ? 20 : 5.5, dt));
  const tp = new THREE.Vector3(), tq = new THREE.Quaternion(); inspectPose(tp, tq, dt);
  if (insp.flipA) tp.addScaledVector(tmpV.set(0, 0, 1).applyQuaternion(camQ), Math.sin(Math.PI * clamp(insp.flipA.t, 0, 1)) * insp.fit * .18);
  if (insp.state === 'in') {
    insp.t += dt / (RM ? .25 : .75); const e = easeOutCubic(clamp(insp.t, 0, 1));
    o.root.position.lerpVectors(insp.from.pos, tp, e).y += Math.sin(Math.PI * e) * .5; o.root.quaternion.slerpQuaternions(insp.from.quat, tq, e); o.root.scale.setScalar(lerp(1, insp.scale, e));
    insp.veil = e; if (insp.t >= 1) { insp.state = 'on'; setUI(); }
  } else if (insp.state === 'on') {
    o.root.position.copy(tp); o.root.quaternion.copy(tq); o.root.scale.setScalar(insp.scale); insp.veil = 1;
  } else if (insp.state === 'out') {
    insp.t += dt / (RM ? .25 : .7); const e = easeInOutCubic(clamp(insp.t, 0, 1));
    o.root.position.lerpVectors(insp.from.pos, insp.rest.pos, e).y += Math.sin(Math.PI * e) * .35; o.root.quaternion.slerpQuaternions(insp.from.quat, insp.rest.quat, e); o.root.scale.setScalar(lerp(insp.from.s, 1, e));
    insp.veil = 1 - e;
    if (insp.t >= 1) {
      o.root.position.copy(insp.rest.pos); o.root.quaternion.copy(insp.rest.quat); o.root.scale.setScalar(1); setLayer(o.root, 0);
      if (insp.kind === 'photo') { scene.remove(o.root); o.rc.hidden = false; pileMesh.setMatrix(o.rc); hideShadow(o.rc, false); }
      if (insp.kind === 'cover') cover.setOpen(0);
      const cb = insp.onDone; insp.obj = null; insp.kind = ''; insp.state = ''; setUI(); cb && cb();
    }
  }
  veilMat.uniforms.uA.value = insp.veil * .985;
}
function hideShadow(rc, h) { const m = new THREE.Matrix4(); pileShadow.getMatrixAt(rc.shadowIdx, m);
  if (h) { if (!rc._sm) rc._sm = m.clone(); m.makeScale(0, 0, 0); } else if (rc._sm) m.copy(rc._sm); pileShadow.setMatrixAt(rc.shadowIdx, m); pileShadow.instanceMatrix.needsUpdate = true; }
function flip(dir = 1) { if (!insp.obj || insp.state !== 'on' || insp.flipA) return; insp.w.set(0, 0, 0); insp.zoomT = 1; insp.panT.set(0, 0);
  insp.flipA = { t: 0, from: qFace(insp.face).clone(), axis: new THREE.Vector3(0, dir, 0) }; buzz(6); }
function zoomToggle(x, y) { if (!insp.obj || insp.state !== 'on') return;
  if (insp.zoomT > 1.2) { insp.zoomT = 1; insp.panT.set(0, 0); return; }
  const z = insp.kind === 'letter' ? 2.6 : 2.1; insp.zoomT = z; insp.w.set(0, 0, 0);
  const h = x != null && hitAt(x, y, insp.obj.meshes, 1);
  if (h) { const loc = h.point.clone().sub(insp.obj.root.position).applyQuaternion(camQ.clone().invert()); insp.panT.set(loc.x / insp.scale * (1 / z - 1), loc.y / insp.scale * (1 / z - 1)); clampPan(); }
}
function clampPan() { const [sx, sy] = insp.obj.size(), z = insp.zoomT, mx = sx * (1 - 1 / z) * 1.02, my = sy * (1 - 1 / z) * 1.02 + .1;
  insp.panT.x = clamp(insp.panT.x, -mx, mx); insp.panT.y = clamp(insp.panT.y, -my, my); }

/* ---------------- record: out of the sleeve, onto the platter ---------------- */
let flight = null;
function takeRecordOut(fromInspect) {
  if (deck.st.hasRecord || flight) return;
  audio.unlock();
  const start = () => {
    // slide out of the top of the sleeve, then fly to the deck
    flight = { phase: 0, t: 0 };
    goTo(1);
    setUI();
  };
  if (fromInspect && cover.open < .5) { coverOpenT = 1; setTimeout(start, RM ? 50 : 650); } else start();
}
function flightUpdate(dt) {
  const f = flight; if (!f) return;
  if (f.phase === 0) { // slide
    f.t += dt / (RM ? .2 : .75); const e = easeInOutCubic(clamp(f.t, 0, 1));
    record.root.position.y = e * cover.SZ * .78;
    if (f.t >= 1) {
      f.phase = 1; f.t = 0;
      scene.attach(record.root); setLayer(record.root, insp.obj ? 1 : 0);
      f.p0 = record.root.position.clone(); f.q0 = record.root.quaternion.clone(); f.s0 = record.root.scale.x;
      if (insp.obj) putBack();
    }
  } else if (f.phase === 1) {
    f.t += dt / (RM ? .3 : 1.9); const k = clamp(f.t, 0, 1), e = easeInOutCubic(k);
    deck.root.updateMatrixWorld(true);
    const end = new THREE.Vector3(0, record.TH / 2, 0); deck.recSpin.localToWorld(end);
    const eq = new THREE.Quaternion(); deck.recSpin.getWorldQuaternion(eq);
    const top = Math.max(f.p0.y, end.y) + 1.6;
    const a = f.p0, b = new THREE.Vector3(a.x, top, a.z), c = new THREE.Vector3(end.x, top, end.z);
    const u = 1 - e, pos = a.clone().multiplyScalar(u * u * u).addScaledVector(b, 3 * u * u * e).addScaledVector(c, 3 * u * e * e).addScaledVector(end, e * e * e);
    record.root.position.copy(pos); record.root.scale.setScalar(lerp(f.s0, 1, sstep(0, .6, k)));
    record.root.quaternion.slerpQuaternions(f.q0, eq, sstep(.05, .85, k)).multiply(tmpQ.setFromAxisAngle(new THREE.Vector3(0, 1, 0), (1 - e) * 5));
    if (insp.veil < .35) setLayer(record.root, 0);
    if (f.t >= 1) { setLayer(record.root, 0); deck.attachRecord(record); flight = null; buzz(14); play(); setUI(); }
  }
}

/* ---------------- deck controls ---------------- */
function play() { audio.unlock(); const st = deck.st; st.press.start = 1; st.motor = true;
  if (st.hasRecord && !st.needle) { const pos01 = audio.duration ? audio.pos / audio.duration : 0; deck.cue(lerp(deck.cueYaw, deck.endYaw, pos01), true).then(() => { if (st.motor) st.needle = true; setUI(); }); }
  setUI(); }
function stop() { const st = deck.st; st.press.start = 1; st.needle = false; st.motor = false; deck.cue(deck.restYaw, true).then(setUI); setUI(); }
// the arm is thin: grab it anywhere within a finger's width of it on screen
function nearArm(x, y) { const a = new THREE.Vector3(), b = new THREE.Vector3(); deck.armYaw.getWorldPosition(a); deck.stylus.getWorldPosition(b);
  const pa = proj(a.x, a.y, a.z), pb = proj(b.x, b.y, b.z); if (pa[2] > 1 || pb[2] > 1) return false;
  const vx = pb[0] - pa[0], vy = pb[1] - pa[1], L = vx * vx + vy * vy || 1, t = clamp(((x - pa[0]) * vx + (y - pa[1]) * vy) / L, 0, 1);
  return Math.hypot(pa[0] + vx * t - x, pa[1] + vy * t - y) < (TOUCH ? 15 : 10); }
function onRecord(x, y) {
  ray.layers.set(0); ray.setFromCamera(ndcOf(x, y), camera);
  const wp = new THREE.Vector3(0, deck.recTop, 0); deck.deck.localToWorld(wp); recPlane.set(new THREE.Vector3(0, 1, 0), -wp.y);
  const hit = new THREE.Vector3(); if (!ray.ray.intersectPlane(recPlane, hit)) return false;
  deck.deck.worldToLocal(hit); return Math.hypot(hit.x - deck.PC.x, hit.z - deck.PC.z) < record.R * 1.02; }
function armAngleAt(x, y) {
  ray.layers.set(0); ray.setFromCamera(ndcOf(x, y), camera);
  const pv = new THREE.Vector3(); deck.armYaw.getWorldPosition(pv); recPlane.set(new THREE.Vector3(0, 1, 0), -pv.y);
  const hit = new THREE.Vector3(); if (!ray.ray.intersectPlane(recPlane, hit)) return null;
  deck.deck.worldToLocal(hit); const pl = deck.armYaw.position; return Math.atan2(-(hit.z - pl.z), hit.x - pl.x);
}
// let go of the arm: back on its rest, or drop the needle where it is and play from that point in the song
function dropArm() { const st = deck.st; st.armHeld = false; const y = st.armYaw;
  if (y > deck.cueYaw + .06) { st.needle = false; st.motor = false; deck.cue(deck.restYaw, true).then(setUI); setUI(); return; }
  const f = clamp((deck.cueYaw - y) / (deck.cueYaw - deck.endYaw), 0, 1); if (audio.duration) audio.seek(f * audio.duration);
  st.motor = true; buzz(8); deck.cue(y, true).then(() => { if (st.motor && !st.armHeld) st.needle = true; setUI(); }); setUI(); }
function toggleNeedle() { const st = deck.st; if (!st.hasRecord) return;
  if (st.needle) { st.needle = false; deck.cue(st.armYaw, false).then(setUI); }
  else { audio.unlock(); st.motor = true; deck.cue(st.armLift > .5 ? st.armYaw : lerp(deck.cueYaw, deck.endYaw, audio.duration ? audio.pos / audio.duration : 0), true).then(() => { st.needle = true; setUI(); }); }
  setUI(); }
let topT = 0, topK = 0, deckYawV = 0;
function setTop(v) { if (v && (!atDeck() || flight)) return; if (!!v === !!topT) return; topT = v ? 1 : 0; if (v) { audio.unlock(); deckYawV = 0; } buzz(6); setUI(); }
// top-down view of the whole deck: long side runs up the screen on phones
let deckExt = null; const Yax = new THREE.Vector3(0, 1, 0), topPos = new THREE.Vector3(), topQ = new THREE.Quaternion(), topC = new THREE.Vector3(), baseP = new THREE.Vector3(), baseQ = new THREE.Quaternion(), mTop = new THREE.Matrix4();
function deckExtents() { if (!deckExt) { const r = deck.root.rotation.y; deck.root.rotation.y = 0; deck.root.updateMatrixWorld(true);
    const b = new THREE.Box3().setFromObject(deck.deck); deck.root.rotation.y = r; deck.root.updateMatrixWorld(true);
    deckExt = { hx: (b.max.x - b.min.x) / 2, hz: (b.max.z - b.min.z) / 2, h: b.max.y - deck.root.position.y, c: b.getCenter(new THREE.Vector3()).sub(deck.root.position) }; } return deckExt; }
function topPose() { const e = deckExtents(), port = S.W < S.H, yr = deck.root.rotation.y;
  topC.copy(e.c).applyAxisAngle(Yax, yr).add(deck.root.position); topC.y = deck.root.position.y;
  const vf = THREE.MathUtils.degToRad(camera.fov) / 2, hf = Math.atan(Math.tan(vf) * S.W / S.H);
  const sv = port ? e.hx : e.hz, sh = port ? e.hz : e.hx;
  const d = Math.max(sh * 1.06 / Math.tan(hf), sv * 1.08 / Math.tan(vf) * (port ? 1.12 : 1.25)) + e.h;
  const up = (port ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, -1)).applyAxisAngle(Yax, yr);
  const tgt = topC.clone().addScaledVector(up, -d * Math.tan(vf) * (port ? .1 : .12)); // leave room for the buttons below
  topPos.set(tgt.x, tgt.y + d, tgt.z); mTop.lookAt(topPos, tgt, up); topQ.setFromRotationMatrix(mTop); topC.copy(tgt); }
const recPlane = new THREE.Plane();
function recAngleAt(x, y) {
  ray.layers.set(0); ray.setFromCamera(ndcOf(x, y), camera);
  const wp = new THREE.Vector3(0, deck.recTop, 0); deck.deck.localToWorld(wp); recPlane.set(new THREE.Vector3(0, 1, 0), -wp.y);
  const hit = new THREE.Vector3(); if (!ray.ray.intersectPlane(recPlane, hit)) return null;
  deck.deck.worldToLocal(hit); return Math.atan2(hit.z - deck.PC.z, hit.x - deck.PC.x);
}

/* ---------------- input ---------------- */
const ptrs = new Map(); let gest = null, lastTap = { t: 0, x: 0, y: 0 }, tapTimer = null;
canvas.addEventListener('pointerdown', e => {
  canvas.setPointerCapture(e.pointerId); askTilt();
  ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t0: performance.now(), lx: e.clientX, ly: e.clientY, lt: performance.now() });
  if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; gest = { type: 'pinch', d0: Math.hypot(a.x - b.x, a.y - b.y), z0: insp.obj ? insp.zoomT : topT }; return; }
  if (flight) { gest = { type: 'none' }; return; }
  const x = e.clientX, y = e.clientY;
  if (insp.obj) { gest = { type: 'insp', onObj: !!hitAt(x, y, insp.obj.meshes, 1) }; insp.held = gest.onObj || insp.zoomT > 1.05; if (insp.held) insp.w.set(0, 0, 0); return; }
  if (atDeck() && !topT) { // from afar the whole deck is one button: tap to look closer, swipe to scroll
    audio.unlock();
    if (hitAt(x, y, [deck.root])) { gest = { type: 'pending', pick: null, deckTap: true }; story.v = 0; story.travel = false; return; }
  }
  if (atDeck() && topT) {
    audio.unlock();
    if (nearArm(x, y) && deck.st.hasRecord && !deck.st.cueing) { gest = { type: 'arm', a0: armAngleAt(x, y), y0: deck.st.armYaw, moved: false }; return; }
    if (deck.st.hasRecord && onRecord(x, y)) { const a = recAngleAt(x, y); deck.st.held = true; deck.st.recW = 0; deck.st.scrAcc = 0; gest = { type: 'scratch', a, role: 'record' }; buzz(4); return; }
    const h = hitAt(x, y, [deck.root]);
    if (h) { let o = h.object; while (o && !o.userData.role) o = o.parent; const role = o ? o.userData.role : 'deck';
      if (role === 'record' && deck.st.hasRecord) { const a = recAngleAt(x, y); deck.st.held = true; deck.st.recW = 0; gest = { type: 'scratch', a, role }; buzz(4); return; }
      if (role === 'arm' && deck.st.hasRecord && !deck.st.cueing) { const a = armAngleAt(x, y); gest = { type: 'arm', a0: a, y0: deck.st.armYaw, moved: false }; return; }
      if (topT || role !== 'deck') { gest = { type: 'deck', role }; return; }
      gest = { type: 'pending', pick: null, deckTap: true }; story.v = 0; story.travel = false; return; }
    if (topT) { gest = { type: 'none' }; return; }
  }
  gest = { type: 'pending', pick: pickableAt(x, y) }; story.v = 0; story.travel = false;
});
canvas.addEventListener('pointermove', e => {
  const p = ptrs.get(e.pointerId);
  if (!p) { hover(e.clientX, e.clientY); return; }
  const now = performance.now(), dtm = Math.max(8, now - p.lt) / 1000, dx = e.clientX - p.x, dy = e.clientY - p.y;
  p.x = e.clientX; p.y = e.clientY; p.lt = now;
  if (!gest) return;
  if (gest.type === 'pinch') { if (ptrs.size < 2) return; const [a, b] = [...ptrs.values()]; const r = Math.hypot(a.x - b.x, a.y - b.y) / gest.d0;
    if (insp.obj) { insp.zoomT = clamp(gest.z0 * r, 1, 3.4); clampPan(); } else if (atDeck()) { if (!topT && r > 1.2) setTop(1); else if (topT && r < .82) setTop(0); } return; }
  const moved = Math.hypot(p.x - p.x0, p.y - p.y0) > 8;
  if (gest.type === 'pending' && moved) { gest.type = 'scroll'; story.drag = true; }
  if (gest.type === 'scroll') {
    const out = story.P < 0 || story.P > 1 ? .35 : 1;
    story.P -= dy / (S.H * SCREENS) * out * 1.0;
    story.v = lerp(story.v, -dy / (S.H * SCREENS) / dtm, .35);
  } else if (gest.type === 'insp' && insp.obj && insp.state === 'on') {
    if (insp.zoomT > 1.05) { const s = insp.fit / insp.zoom / (S.H / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)); insp.panT.x += dx * s; insp.panT.y -= dy * s; clampPan(); insp.pan.copy(insp.panT); }
    else if (moved || Math.hypot(dx, dy) > 0) {
      const k = 2.6 / Math.min(S.W, S.H) * Math.PI, ang = Math.hypot(dx, dy) * k; if (ang > 0) {
        const axis = new THREE.Vector3(dy, dx, 0).normalize(); insp.q.premultiply(tmpQ.setFromAxisAngle(axis, ang));
        insp.w.lerp(axis.multiplyScalar(ang / dtm), .5); insp.held = true; } }
  } else if (gest.type === 'scratch') {
    const a = recAngleAt(p.x, p.y); if (a != null && gest.a != null) { let da = a - gest.a; da = Math.atan2(Math.sin(da), Math.cos(da)); deck.st.recA += da; deck.st.scrAcc += da; } gest.a = a;
  } else if (gest.type === 'arm') {
    const a = armAngleAt(p.x, p.y);
    if (a != null && gest.a0 != null) { let da = a - gest.a0; da = Math.atan2(Math.sin(da), Math.cos(da));
      if (!gest.moved && Math.abs(da) > .03) { gest.moved = true; const st = deck.st; st.armHeld = true; st.needle = false; st.motor = true; audio.unlock(); }
      if (gest.moved) { const st = deck.st; st.armYaw = clamp(gest.y0 + da, deck.endYaw - .03, deck.restYaw); st.armLift = damp(st.armLift, 1, 18, dtm); setUI(); } }
  }
});
function endPtr(e, cancel) {
  const p = ptrs.get(e.pointerId); ptrs.delete(e.pointerId); if (!p || !gest) return;
  if (gest.type === 'pinch') { if (ptrs.size === 0) gest = null; return; }
  const tap = !cancel && Math.hypot(p.x - p.x0, p.y - p.y0) < 9 && performance.now() - p.t0 < 450;
  const g = gest; gest = null;
  if (g.type === 'scroll') { story.drag = false; }
  else if (g.type === 'pending' && tap && g.deckTap) { setTop(1); }
  else if (g.type === 'pending' && tap && g.pick) { pickUp(g.pick.kind, g.pick); }
  else if (g.type === 'arm') { if (!g.moved) { if (tap) { buzz(6); toggleNeedle(); } } else dropArm(); }
  else if (g.type === 'insp') {
    insp.held = false;
    if (tap) { const now = performance.now(), dbl = now - lastTap.t < 320 && Math.hypot(p.x - lastTap.x, p.y - lastTap.y) < 40;
      lastTap = { t: now, x: p.x, y: p.y };
      if (dbl) { clearTimeout(tapTimer); tapTimer = null; zoomToggle(p.x, p.y); lastTap.t = 0; }
      else if (g.onObj) { if (insp.zoomT > 1.05) { tapTimer = setTimeout(() => { tapTimer = null; }, 300); } else tapTimer = setTimeout(() => { tapTimer = null; flip(p.x > p.x0 - 1 ? 1 : -1); }, e.pointerType === 'mouse' ? 0 : 290); } }
  }
  else if (g.type === 'scratch') { deck.st.held = false; if (tap) toggleNeedle(); }
  else if (g.type === 'deck') {
    if (tap) { const r = g.role; buzz(6);
      if (r === 'start') deck.st.motor ? stop() : play();
      else if (r === 's33' || r === 's45') { deck.st.speed = r === 's33' ? 33 : 45; deck.st.press[r] = 1; setUI(); }
      else if (r === 'arm') toggleNeedle();
      else if (!topT) setTop(1);
    }
  }
}
canvas.addEventListener('pointerup', e => endPtr(e, false));
canvas.addEventListener('pointercancel', e => endPtr(e, true));
canvas.addEventListener('dblclick', e => { if (insp.obj) { clearTimeout(tapTimer); zoomToggle(e.clientX, e.clientY); } });
addEventListener('wheel', e => {
  e.preventDefault();
  const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * S.H : e.deltaY;
  if (insp.obj) { insp.zoomT = clamp(insp.zoomT * Math.exp(-dy * .0016), 1, 3.4); if (insp.zoomT < 1.03) insp.panT.set(0, 0); clampPan(); return; }
  if (topT) { if (dy < -6) setTop(0); return; }
  story.P = clamp(story.P + dy / (S.H * SCREENS) * 1.1, -.03, 1.03); story.v = 0; story.lastWheel = performance.now(); story.travel = false;
}, { passive: false });
addEventListener('keydown', e => {
  if (e.key === 'Escape') { if (insp.obj) putBack(); else if (topT) setTop(0); }
  if (insp.obj) { if (e.key === 'f') flip(); return; }
  const step = { ArrowDown: .025, PageDown: .08, ' ': .08, ArrowUp: -.025, PageUp: -.08 }[e.key];
  if (step) { e.preventDefault(); story.P = clamp(story.P + step, 0, 1); story.v = 0; story.lastWheel = performance.now(); }
});
// hover (mouse): lift the print under the cursor a touch
let hovered = null, hoverT = 0;
function hover(x, y) {
  if (TOUCH || insp.obj) return; const now = performance.now(); if (now - hoverT < 50) return; hoverT = now;
  if (atDeck()) { const h = hitAt(x, y, [deck.root]); canvas.style.cursor = h ? (h.object.userData.role === 'record' ? 'grab' : 'pointer') : 'default'; setHover(null); return; }
  const pk = pickableAt(x, y); canvas.style.cursor = pk ? 'pointer' : 'default'; setHover(pk && pk.kind === 'photo' ? pk.rc : null);
}
function setHover(rc) { if (hovered === rc) return; if (hovered) { hovered.lift = 0; pileMesh.setMatrix(hovered); } hovered = rc; }
// tilt (phones) / mouse parallax (desktop): moves the whole world rigidly
let tiltX = 0, tiltY = 0, tilted = false, mx = 0, my = 0;
addEventListener('pointermove', e => { if (e.pointerType === 'mouse') { mx = e.clientX / S.W * 2 - 1; my = e.clientY / S.H * 2 - 1; } }, { passive: true });
function askTilt() { if (tilted) return; tilted = true; const D = window.DeviceOrientationEvent; if (!D) return;
  const on = () => addEventListener('deviceorientation', ev => { if (ev.gamma == null) return; tiltX = clamp(ev.gamma / 30, -1, 1); tiltY = clamp((ev.beta - 45) / 30, -1, 1); });
  if (typeof D.requestPermission === 'function') D.requestPermission().then(s => s === 'granted' && on()).catch(() => {}); else on(); }
const buzz = ms => { try { if (TOUCH && navigator.vibrate) navigator.vibrate(ms); } catch (_) {} };

/* ---------------- UI ---------------- */
const chipsEl = $('#chips'), hintEl = $('#hint'), closeEl = $('#close'), railEl = $('#rail');
let uiKey = '', uiRectsDirty = true, uiRects = [];
function chip(label, fn, pri) { const b = document.createElement('button'); b.className = 'chip' + (pri ? ' pri' : ''); b.type = 'button'; b.textContent = label; b.onclick = ev => { ev.stopPropagation(); fn(); }; return b; }
function section() { const p = story.p; if (p < .05) return 'entry'; if (p > .4 && p < .63) return 'letter'; if (p > .73 && p < .85) return 'cover'; if (p > .955) return 'deck'; return 'glide'; }
function setUI(force) {
  const sec = insp.obj ? 'insp-' + insp.kind + (insp.state === 'on' ? '' : '-t') + (insp.kind === 'cover' ? (coverOpenT ? '-o' : '-c') : '') : flight ? 'flight' : section();
  const st = deck.st, k = sec + '|' + (sec === 'deck' ? [st.hasRecord, st.motor, st.needle, st.speed, topT].join() : '') + (sec === 'letter' ? (letterMax >= .999 ? 'w' : 'n') : '');
  if (k === uiKey && !force) return; uiKey = k; chipsEl.innerHTML = ''; uiRectsDirty = true;
  const verb = TOUCH ? 'tap' : 'click';
  let hint = '';
  document.body.dataset.sec = sec.split('-')[0]; document.body.classList.toggle('top', !!topT);
  if (sec === 'entry') hint = 'swipe up';
  else if (sec === 'letter') hint = letterMax >= .999 ? `${verb} the letter to pick it up` : 'keep swiping, we’re writing';
  else if (sec === 'cover') hint = `${verb} the sleeve to pick it up`;
  else if (sec === 'deck') {
    if (!st.hasRecord) { hint = 'the record is still in its sleeve'; chipsEl.append(chip('Bring the record', () => takeRecordOut(false), true)); }
    else { hint = topT ? (st.needle ? 'scratch the record · drag the arm to skip' : `${verb} or drag the arm onto the record`) : `${verb} the turntable to look closer`;
      chipsEl.append(chip(st.motor ? 'Stop' : 'Play', () => st.motor ? stop() : play(), true));
      if (topT) chipsEl.append(chip(st.speed === 45 ? '33⅓' : '45', () => { st.speed = st.speed === 45 ? 33 : 45; st.press[st.speed === 45 ? 's45' : 's33'] = 1; setUI(); })); }
    chipsEl.append(chip(topT ? 'Back' : 'Look closer', () => setTop(!topT), !st.hasRecord ? false : false));
  }
  else if (sec.startsWith('insp-') && insp.state === 'on') {
    hint = TOUCH ? 'drag to spin · tap to flip · double-tap to zoom' : 'drag to spin · click to flip · scroll to zoom';
    if (insp.kind === 'cover') { chipsEl.append(chip(coverOpenT ? 'Close' : 'Open', () => { coverOpenT = coverOpenT ? 0 : 1; insp.q.copy(qFace(0)); insp.face = 0; insp.zoomT = 1; insp.panT.set(0, 0); setUI(true); }));
      if (!deck.st.hasRecord) chipsEl.append(chip('Play the record', () => takeRecordOut(true), true)); }
    chipsEl.append(chip('Flip', () => flip()));
    chipsEl.append(chip(insp.zoomT > 1.2 ? 'Zoom out' : 'Zoom', () => { zoomToggle(); setUI(true); }));
  }
  hintEl.textContent = hint; hintEl.classList.toggle('on', !!hint);
  closeEl.classList.toggle('on', (!!insp.obj && insp.state === 'on') || (!!topT && !insp.obj));
  [...railEl.children].forEach(b => b.classList.toggle('on', Math.abs(+b.dataset.p - story.P) < .06 || (+b.dataset.p === .43 && story.p > .4 && story.p < .63)));
}
closeEl.onclick = () => { if (insp.obj) putBack(); else setTop(0); };
railEl.querySelectorAll('button').forEach(b => b.onclick = () => { topT = 0; if (insp.obj) putBack(() => goTo(+b.dataset.p)); else goTo(+b.dataset.p); });
function getUIRects() {
  if (!uiRectsDirty) return uiRects; uiRectsDirty = false;
  uiRects = [...document.querySelectorAll('.occ')].filter(el => getComputedStyle(el).opacity > .05 && el.offsetParent !== null).map(el => { const r = el.getBoundingClientRect(); return [r.left - 6, r.top - 6, r.right + 6, r.bottom + 6]; }).filter(r => r[2] - r[0] > 2);
  return uiRects;
}
setInterval(() => { uiRectsDirty = true; }, 400);

/* ---------------- runtime face guard ---------------- */
// The pile is laid out so prints never cover faces. This catches the rest: UI on top of the canvas,
// and objects while they move (letter turning over, the record flying, the deck turning).
const fv = new THREE.Vector3(), boxes = new Map();
function localBox(o) { if (!boxes.has(o)) { const inv = o.matrixWorld.clone().invert(); const b = new THREE.Box3(); o.updateMatrixWorld(true);
    o.traverse(c => { if (c.isMesh && c.geometry) { c.geometry.computeBoundingBox(); const bb = c.geometry.boundingBox.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, c.matrixWorld)); b.union(bb); } });
    boxes.set(o, b); } return boxes.get(o); }
const proj = (x, y, z) => { fv.set(x, y, z).project(camera); return [(fv.x + 1) / 2 * S.W, (1 - fv.y) / 2 * S.H, fv.z]; };
function objHull(o) { const b = localBox(o), pts = [];
  for (const x of [b.min.x, b.max.x]) for (const y of [b.min.y, b.max.y]) for (const z of [b.min.z, b.max.z]) { fv.set(x, y, z).applyMatrix4(o.matrixWorld).project(camera); if (fv.z > 1) continue; pts.push([(fv.x + 1) / 2 * S.W, (1 - fv.y) / 2 * S.H]); }
  return pts.length > 2 ? hull(pts) : null; }
let guardFrame = 0;
function faceGuard(dt, intro) {
  if (!recs.length) return;
  const occ = insp.veil > .98 ? [] : getUIRects().map(rectPoly);
  if (insp.veil < .98) {
    if (letter.flip > .001 && letter.flip < .999 || (insp.obj && insp.kind === 'letter')) { const h = objHull(letter.root); h && occ.push(h); }
    if (insp.obj && insp.kind !== 'letter') { const h = objHull(insp.obj.root); h && occ.push(h); }
    if (flight || (!deck.st.hasRecord && record.root.parent === scene)) { const h = objHull(record.root); h && occ.push(h); }
    if (Math.abs(deck.root.rotation.y - YAW.deck) > .01 || topK > .02) { const h = objHull(deck.root); h && occ.push(h); }
    if (introT < 1) { const h = objHull(title.mesh); h && occ.push(h); }
  }
  const checkNow = (guardFrame++ & 1) === 0 || insp.obj || flight;
  const pt = [0, 0, 0];
  for (const rc of recs) {
    if (rc.hidden) continue;
    let target = 1;
    if (!checkNow) { target = rc.occT ?? 1; }
    else if (occ.length) {
      const c = proj(rc.x, rc.y, rc.z);
      if (c[2] < 1 && c[0] > -300 && c[0] < S.W + 300 && c[1] > -300 && c[1] < S.H + 300) {
        for (const f of rc.ph.faces) {
          const m = .03 / rc.cw, n = .03 / rc.ch;
          const q = [[f[0] - m, f[1] - n], [f[2] + m, f[1] - n], [f[2] + m, f[3] + n], [f[0] - m, f[3] + n]].map(([a, b]) => { cardPt(rc, a, b, pt); const s = proj(pt[0], pt[1], pt[2]); return [s[0], s[1]]; });
          if (occ.some(o => polyOverlap(q, o))) { target = 0; break; }
        }
      }
    }
    if (checkNow) rc.occT = target;
    const introF = intro < 1 ? clamp(intro * 5 - rc.d0 / 4, 0, 1) : 1;
    rc.fadeT = Math.min(target, introF);
    const nf = rc.fadeT < rc.fade ? damp(rc.fade, rc.fadeT, 22, dt) : damp(rc.fade, rc.fadeT, 6, dt);
    if (Math.abs(nf - rc.fade) > .002 || (rc.fadeT === 0 && rc.fade !== 0 && nf < .01) || (rc.fadeT === 1 && rc.fade !== 1 && nf > .99)) { rc.fade = nf < .01 && rc.fadeT === 0 ? 0 : nf > .99 && rc.fadeT === 1 ? 1 : nf; const a = rc.mesh.geometry.attributes.aFade; a.array[rc.k] = rc.fade; a.needsUpdate = true;
      const sv = rc.fade > .6; if (sv !== (rc.shadowOn !== false)) { rc.shadowOn = sv; hideShadow(rc, !sv); } }
  }
}

/* ---------------- debug overlay (?faces) ---------------- */
const dbg = qs.has('faces') ? (() => { const c = document.createElement('canvas'); c.id = 'faceDebug'; document.body.appendChild(c); return c; })() : null;
function drawDebug() {
  const g = dbg.getContext('2d'); if (dbg.width !== S.W) { dbg.width = S.W; dbg.height = S.H; } g.clearRect(0, 0, S.W, S.H); const pt = [0, 0, 0];
  g.strokeStyle = '#0f0'; for (const r of getUIRects()) g.strokeRect(r[0], r[1], r[2] - r[0], r[3] - r[1]);
  for (const rc of recs) { if (rc.hidden || rc.fade < .5) continue; const c = proj(rc.x, rc.y, rc.z); if (c[2] > 1 || c[0] < -50 || c[0] > S.W + 50 || c[1] < -50 || c[1] > S.H + 50) continue;
    g.strokeStyle = '#e0245e'; for (const f of rc.ph.faces) { const q = [[f[0], f[1]], [f[2], f[1]], [f[2], f[3]], [f[0], f[3]]].map(([a, b]) => { cardPt(rc, a, b, pt); return proj(pt[0], pt[1], pt[2]); }); g.beginPath(); q.forEach((s, i) => i ? g.lineTo(s[0], s[1]) : g.moveTo(s[0], s[1])); g.closePath(); g.stroke(); } }
}

/* ---------------- main loop ---------------- */
let last = performance.now(), introT = 0, letterMax = 0, ftBuf = [], lowFor = 0, shadowSig = 0;
const clock = { t: 0 };
function frame(now) {
  const dt = Math.min(.05, (now - last) / 1000); last = now; clock.t += dt; S.time = clock.t;
  if (!S.t0) S.t0 = now; introT = Math.min(1, (now - S.t0) / (RM ? 300 : 2400));
  storyUpdate(dt);
  // camera
  const v = pathAt(story.p), ie = easeOutCubic(introT);
  const deckW = sstep(.93, .99, story.p);
  if (deckW < .5 && topT) { topT = 0; setUI(); }
  topK = RM ? topT : damp(topK, topT, 3.2, dt); if (Math.abs(topK - topT) < .001) topK = topT;
  const drift = RM || insp.obj ? 0 : 1 - topK;
  const ex = {
    dmul: 1 + (1 - ie) * .9,
    dy: drift * (Math.sin(clock.t * .23) * .9 + (TOUCH ? tiltX * 3 : mx * 2.2)) * (1 - insp.veil),
    dp: drift * (Math.sin(clock.t * .17) * .6 + (TOUCH ? -tiltY * 2 : -my * 1.4)) * (1 - insp.veil),
  };
  if (!insp.obj || insp.state !== 'on') {
    poseCamera(camera, v, ex);
    if (topK > 0) { topPose(); const e = easeInOutCubic(topK); baseP.copy(camera.position); baseQ.copy(camera.quaternion);
      camera.position.lerpVectors(baseP, topPos, e); camera.quaternion.slerpQuaternions(baseQ, topQ, e); camT.lerp(topC, e);
      camera.position.y += Math.sin(e * Math.PI) * .6; }
  }
  camera.updateMatrixWorld();
  { const cd = camera.position.distanceTo(camT); scene.fog.near = cd + 2.5; scene.fog.far = cd + 15; }
  // light follows the action
  key.position.set(camT.x - 3.2, 7, camT.z + 3.6); key.target.position.copy(camT); key.target.updateMatrixWorld();
  pool.position.set(camT.x + .4, 6.5, camT.z + 1.6); pool.target.position.copy(camT); pool.target.updateMatrixWorld();
  // title settles in
  const ts = RM ? 1 : 1 + .06 * (1 - easeOutCubic(clamp((introT - .25) / .5, 0, 1)));
  title.mesh.scale.setScalar(ts); title.mesh.material.opacity = clamp((introT - .2) / .3, 0, 1);
  // letter writes itself as you scroll; it stays written
  const lf = clamp((story.p - .435) / (.595 - .435), 0, 1); if (lf > letterMax) letterMax = lf;
  if (!(insp.obj && insp.kind === 'letter')) letter.setProgress(letterMax);
  const fl = letter.flip; letter.inner.rotation.y = fl * Math.PI; letter.inner.position.z = Math.sin(fl * Math.PI) * letter.LW * .45;
  // deck turning inertia + springs back to its spot when you leave
  if (!gest || gest.type !== 'deck') { deck.root.rotation.y += deckYawV * dt; deckYawV *= Math.exp(-dt * 3); if (deckW < .5 || topT) deck.root.rotation.y = damp(deck.root.rotation.y, YAW.deck, 3, dt); deck.root.rotation.y = clamp(deck.root.rotation.y, -1.1, 1.1); }
  // physics
  inspectUpdate(dt); flightUpdate(dt);
  const st = deck.st;
  deck.update(dt, audio.duration ? audio.pos / audio.duration : 0);
  const rate = st.hasRecord && ((st.needle && !st.cueing) || st.held) ? st.recW / deck.W33 : 0;
  audio.update(rate, dt);
  // hover lift
  if (hovered && !hovered.hidden) { hovered.lift = damp(hovered.lift || 0, 1, 12, dt); pileMesh.setMatrix(hovered, hovered.lift * .03, 1 + hovered.lift * .02); }
  if (dust) { dust.material.uniforms.uT.value = clock.t; dust.material.uniforms.uPx.value = DPR * (S.H / 900) * 2; }
  faceGuard(dt, introT);
  setUI();
  // render: table → veil → picked-up object on top
  // shadows only re-render when something that casts them moves
  { const sg = camT.x * 1.3 + camT.z * 7.1 + camT.y * 3.7 + letter.flip * 3 + cover.open * 5 + deck.root.rotation.y * 11 + deck.st.armYaw * 13 + deck.st.armLift * 17 + (insp.obj ? insp.veil * 19 + insp.obj.root.position.x * 23 + insp.obj.root.position.y * 29 + insp.obj.root.quaternion.x * 31 : 0) + (flight ? clock.t : 0);
    if (Math.abs(sg - shadowSig) > 1e-4) { renderer.shadowMap.needsUpdate = true; shadowSig = sg; } }
  { const w = wantDPR(); if (Math.abs(w - DPR) > .01) { DPR = w; renderer.setPixelRatio(DPR); renderer.setSize(S.W, S.H, false); } }
  renderer.clear();
  if (insp.veil < .985) { camera.layers.set(0); renderer.render(scene, camera); }
  if (insp.veil > .001) { renderer.render(vscene, vcam); renderer.clearDepth(); camera.layers.set(1); const fg = scene.fog; scene.fog = null; renderer.render(scene, camera); scene.fog = fg; camera.layers.set(0); }
  if (dbg) drawDebug();
  // adaptive resolution on slow phones
  // (median frame time, so one-off hitches like shader compiles don't count; never below 1.5x so it stays sharp)
  S.fn = (S.fn || 0) + 1; ftBuf.push(dt);
  if (ftBuf.length >= 90) { const med = ftBuf.sort((a, b) => a - b)[45]; ftBuf = []; S.fps = 1 / med;
    if (!insp.obj && clock.t > 5 && med > 1 / 40 && baseDPR > 1.51) { if (++lowFor >= 2) { baseDPR = Math.max(1.5, baseDPR - .25); lowFor = 0; } } else lowFor = 0; }
  requestAnimationFrame(frame);
}

/* ---------------- boot ---------------- */
let rzT; addEventListener('resize', () => { clearTimeout(rzT); rzT = setTimeout(resize, 120); });
resize();
setLoad(1);
renderer.compile(scene, camera);
$('#loader').classList.add('done');
requestAnimationFrame(t => { last = t; frame(t); });
setUI(true);
window.__S = { S, story, insp, deck, letter, cover, record, audio, get recs() { return recs; }, goTo, pickUp, putBack, flip, zoomToggle, takeRecordOut, play, stop, setP: p => { story.P = story.p = p; story.v = 0; }, camera, pathAt, keys: () => keys, section, setTop, get topT() { return topT; }, get topK() { return topK; } };
