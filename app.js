import { unwrapContentKey, openBundle } from "./crypto.js";

const $ = (s, r = document) => r.querySelector(s);
const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
const DPR = Math.min(2, window.devicePixelRatio || 1);
const FPS = 24;

const strip = $("#strip");
const reel = $("#reel");
const gate = $("#gate");
const form = $("#gate-form");
const input = $("#answer");
const msg = $("#gate-msg");
const btn = $("#develop");
const tape = $("#tape");
const soundBtn = $("#sound");
const soundLabel = $("#sound-label");
const edgeRun = $("#edge-run");

/* ---------- загрузка шифра заранее ---------- */
// ключи всегда свежие; имя шифра в них содержит хеш, поэтому старый шифр из кэша к новым ключам не попадёт
let keyFileP = null;
const getKeyFile = () =>
  (keyFileP ??= fetch("k.json", { cache: "no-store" }).then((r) => {
    if (!r.ok) throw new Error("k.json " + r.status);
    return r.json();
  }).catch((e) => {
    keyFileP = null;
    throw e;
  }));
const fetchBundle = (cache) =>
  getKeyFile()
    .then((k) => fetch(k.bundle, { cache }))
    .then((r) => {
      if (!r.ok) throw new Error("bundle " + r.status);
      return r.arrayBuffer();
    });
let bundleP = null;
const getBundle = () => (bundleP ??= fetchBundle("default").catch((e) => {
  bundleP = null;
  throw e;
}));
setTimeout(() => getBundle().catch(() => {}), 700);

const NO_NET = "Плёнка не загрузилась: нет связи. Нажмите «Проявить» ещё раз.";

/* ---------- кромка плёнки ---------- */
let edgePeriod = 0;
function fillEdge(words) {
  edgeRun.textContent = "";
  for (let i = 0; i < 14; i++) {
    const unit = document.createElement("span");
    unit.className = "edge__unit";
    words.forEach((w) => {
      unit.append(w);
      const t = document.createElement("i");
      t.className = "tri";
      unit.append(t);
    });
    edgeRun.append(unit);
  }
  const first = edgeRun.firstElementChild;
  edgePeriod = first ? first.getBoundingClientRect().height : 0;
}
fillEdge(["Плёнка 16 мм", "для мамы", "29.11.2026"]);
document.fonts?.ready.then(() => {
  const first = edgeRun.firstElementChild;
  if (first) edgePeriod = first.getBoundingClientRect().height;
});

/* ---------- плитки: зерно эмульсии и воск карандаша ---------- */
function tileUrl(size, paint) {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const x = c.getContext("2d");
  const img = x.createImageData(size, size);
  paint(img.data, size);
  x.putImageData(img, 0, 0);
  return new Promise((res) => c.toBlob((b) => res(URL.createObjectURL(b)), "image/png"));
}
// зерно: плитка 256 px показывается в 128 css px, то есть мельче пикселя на ретине
const grainTiles = Promise.all([0, 1, 2].map(() => tileUrl(256, (d) => {
  for (let i = 0; i < d.length; i += 4) {
    const v = (Math.random() * 255) | 0;
    d[i] = d[i + 1] = d[i + 2] = v;
    d[i + 3] = 255;
  }
})));
// воск: почти сплошная маска с сухими пропусками и неровной плотностью
tileUrl(150, (d, n) => {
  const blot = Array.from({ length: 16 }, () => [Math.random() * n, Math.random() * n, 6 + Math.random() * 16]);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const i = (y * n + x) * 4;
      let a = 0.84 + Math.random() * 0.16;
      for (const [bx, by, r] of blot) {
        const dx = Math.min(Math.abs(x - bx), n - Math.abs(x - bx));
        const dy = Math.min(Math.abs(y - by), n - Math.abs(y - by));
        if (dx * dx + dy * dy < r * r) a -= 0.1;
      }
      if (Math.random() < 0.05) a *= 0.25;
      d[i] = d[i + 1] = d[i + 2] = 0;
      d[i + 3] = Math.max(0, Math.min(1, a)) * 255;
    }
  }
}).then((u) => document.documentElement.style.setProperty("--wax", `url("${u}")`));

const grain = $("#grain");
const scratch = $("#scratch");
let grainTimer = 0;
let grainK = 0;
let tiles = [];
grainTiles.then((t) => {
  tiles = t.map((u) => `url("${u}")`);
  grainLoop();
});
function grainLoop() {
  if (!tiles.length) return;
  grain.style.setProperty("--grain-tile", tiles[grainK++ % tiles.length]);
  grain.style.backgroundPosition = `${(Math.random() * 128) | 0}px ${(Math.random() * 128) | 0}px`;
  const r = strip.getBoundingClientRect();
  const on = !reduce && Math.random() < 0.12;
  scratch.classList.toggle("is-on", on);
  if (on) scratch.style.setProperty("--scratch-x", `${(r.left + 40 + Math.random() * (r.width - 80)) | 0}px`);
  if (!reduce && !document.hidden) grainTimer = setTimeout(grainLoop, 1000 / 12);
}

/* ---------- эмульсия (непроявленный кадр) ---------- */
function makeFog(seed) {
  const c = document.createElement("canvas");
  c.width = 120;
  c.height = 160;
  const x = c.getContext("2d");
  const g = x.createLinearGradient(0, 0, 0, c.height);
  g.addColorStop(0, "#62676b");
  g.addColorStop(1, "#45494d");
  x.fillStyle = g;
  x.fillRect(0, 0, c.width, c.height);
  let s = seed * 9301 + 49297;
  const rnd = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  for (let i = 0; i < 7; i++) {
    const cx = rnd() * c.width;
    const cy = rnd() * c.height;
    const rad = 14 + rnd() * 46;
    const rg = x.createRadialGradient(cx, cy, 0, cx, cy, rad);
    rg.addColorStop(0, `rgba(200,176,137,${0.1 + rnd() * 0.16})`);
    rg.addColorStop(1, "rgba(200,176,137,0)");
    x.fillStyle = rg;
    x.fillRect(0, 0, c.width, c.height);
  }
  const img = x.getImageData(0, 0, c.width, c.height);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (rnd() - 0.5) * 34;
    img.data[i] += n;
    img.data[i + 1] += n;
    img.data[i + 2] += n;
  }
  x.putImageData(img, 0, 0);
  return c;
}
const fogs = [makeFog(1), makeFog(2), makeFog(3)];

function sizeCanvas(c) {
  const b = c.getBoundingClientRect();
  c.width = Math.max(2, Math.round(b.width * DPR));
  c.height = Math.max(2, Math.round(b.height * DPR));
  return c.getContext("2d");
}
function paintFog(c, i = 0) {
  const ctx = sizeCanvas(c);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(fogs[i % fogs.length], 0, 0, c.width, c.height);
}

/* ---------- вход ---------- */
const gateFog = $("#gate-fog");
paintFog(gateFog);
let churnTimer = 0;
function churn(on) {
  clearTimeout(churnTimer);
  if (!on || reduce) return;
  let i = 0;
  const step = () => {
    const ctx = gateFog.getContext("2d");
    ctx.drawImage(fogs[i++ % fogs.length], (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 6, gateFog.width, gateFog.height);
    churnTimer = setTimeout(step, 1000 / 12);
  };
  step();
}

const audio = new Audio();
audio.preload = "auto";
audio.loop = true;
audio.setAttribute("playsinline", "");
function unlockAudio() {
  // вызывается прямо в обработчике касания: iOS запоминает разрешение для этого элемента
  try {
    audio.src = "silence.m4a";
    const p = audio.play();
    if (p) p.catch(() => {});
  } catch {}
}

let busy = false;
function setBusy(on, text = "") {
  busy = on;
  btn.setAttribute("aria-busy", on ? "true" : "false");
  btn.querySelector(".tape-btn__label").textContent = on ? "Проявляю" : "Проявить";
  msg.textContent = text;
  churn(on);
}
function wrong(text) {
  msg.textContent = text;
  tape.classList.remove("is-wrong");
  void tape.offsetWidth;
  tape.classList.add("is-wrong");
  input.select();
}
tape.addEventListener("animationend", () => tape.classList.remove("is-wrong"));

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (busy) return;
  const answer = input.value;
  if (!answer.trim()) {
    wrong("Напишите имя на скотче.");
    return;
  }
  unlockAudio();
  setBusy(true);
  let keyFile;
  try {
    keyFile = await getKeyFile();
  } catch {
    setBusy(false, NO_NET);
    return;
  }
  const rawKey = await unwrapContentKey(answer, keyFile);
  if (!rawKey) {
    setBusy(false);
    wrong("Не проявилось. Нужно имя одного из ваших детей.");
    return;
  }
  msg.textContent = "Проявляю плёнку…";
  let buf;
  try {
    buf = await getBundle();
  } catch {
    setBusy(false, NO_NET);
    return;
  }
  let opened;
  try {
    opened = await openBundle(rawKey, buf);
  } catch {
    // шифр не сошёлся с ключом: один раз перекачиваем мимо кэша
    try {
      opened = await openBundle(rawKey, await fetchBundle("reload"));
    } catch {
      setBusy(false, "Плёнка не открылась. Закройте страницу и откройте ссылку заново.");
      return;
    }
  }
  input.blur();
  gate.querySelector(".frame").classList.add("is-live");
  await buildReel(opened.manifest, opened.file);
  churn(false);
  await countdown();
  showReel(opened.manifest);
});

/* ---------- сборка ленты ---------- */
const urls = new Map();
function urlOf(file, name) {
  if (!urls.has(name)) {
    const { bytes, type } = file(name);
    urls.set(name, URL.createObjectURL(new Blob([bytes], { type })));
  }
  return urls.get(name);
}
async function loadImg(src) {
  const im = new Image();
  im.decoding = "async";
  im.src = src;
  try { await im.decode(); } catch {}
  return im;
}
const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
};
let frameNo = 0;
const sections = [];
const runs = [];

function makeWindow(img, focus, aspect) {
  const frame = el("div", "frame");
  const win = el("div", "window");
  win.style.aspectRatio = aspect;
  img.style.objectPosition = focus;
  img.alt = "";
  const canvas = el("canvas");
  win.append(img, canvas, el("div", "leak"));
  frameNo += 1;
  const num = el("span", "numeral", String(frameNo).padStart(2, "0"));
  num.setAttribute("aria-hidden", "true");
  frame.append(win, num);
  return { frame, win, canvas };
}

async function buildReel(manifest, file) {
  songUrl = urlOf(file, manifest.song);
  for (const s of manifest.sections) {
    const sec = el("section", "shot is-pending");
    const items = [];
    if (s.kind === "run") {
      sec.classList.add("shot--run");
      sec.setAttribute("aria-label", "Фотографии");
      for (const f of s.frames) {
        const img = await loadImg(urlOf(file, f.src));
        const ar = img.naturalWidth / img.naturalHeight || 1;
        const w = makeWindow(img, f.focus, `${img.naturalWidth} / ${img.naturalHeight}`);
        w.ar = ar;
        sec.append(w.frame);
        items.push({ canvas: w.canvas, img, focus: f.focus, win: w.win, ar });
      }
      runs.push({ sec, items });
    } else {
      const m = s.media;
      let img;
      let extra = null;
      if (m.type === "video") {
        img = await loadImg(urlOf(file, m.poster));
        const v = document.createElement("video");
        v.muted = true;
        v.defaultMuted = true;
        v.loop = true;
        v.playsInline = true;
        v.setAttribute("muted", "");
        v.setAttribute("playsinline", "");
        v.setAttribute("webkit-playsinline", "");
        v.preload = "auto";
        v.poster = urlOf(file, m.poster);
        v.src = urlOf(file, m.src);
        v.style.objectPosition = s.focus;
        v.setAttribute("aria-hidden", "true");
        extra = { video: v };
      } else {
        img = await loadImg(urlOf(file, m.src));
      }
      const w = makeWindow(img, s.focus, frameAspect(img));
      if (extra?.video) w.win.insertBefore(extra.video, w.canvas);
      sec.classList.add(s.kind === "end" ? "shot--end" : "shot--frame");
      sec.append(w.frame);
      if (s.kind === "end") {
        // последний кадр с фото несёт первые строки, главная фраза уходит на отдельный чёрный экран
        const lines = el("div", "end__lines");
        s.lines.slice(0, -1).forEach((t) => lines.append(el("p", null, t)));
        sec.append(lines);
      } else {
        sec.append(el("p", "line", s.text));
      }
      items.push({ canvas: w.canvas, img, focus: s.focus, win: w.win, ...extra });
    }
    sec._items = items;
    sec._decor = (s.decor ?? []).map((d) => {
      const node = d.t === "cassette" ? makeCassette(d.text) : makeHeart(d.fill);
      if (d.t === "heart") node.style.width = node.style.height = `${d.size}px`;
      node.style.setProperty("--rot", `${d.rot ?? 0}deg`);
      sec.append(node);
      return { node, ...d };
    });
    sections.push(sec);
    reel.append(sec);
    if (s.kind === "end") {
      const fin = el("section", "shot shot--final is-pending");
      fin.setAttribute("aria-label", "Последний кадр");
      const again = el("button", "end__replay");
      again.type = "button";
      again.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3M4.5 4.5v4h4" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>';
      again.append(el("span", null, "посмотреть ещё раз"));
      again.addEventListener("click", replay);
      fin.append(el("p", "final__line", s.lines.at(-1)), el("p", "end__sign", s.sign), again);
      fin._items = [];
      sections.push(fin);
      reel.append(fin);
    }
  }
  const hint = el("div", "hint");
  hint.innerHTML = '<svg viewBox="0 0 20 26" aria-hidden="true"><path d="M10 24V3M3.5 9.5 10 3l6.5 6.5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  hint.append(el("span", null, "листайте вверх"));
  sections[0].append(hint);
}

/* ---------- записки-кассеты и сердечки ---------- */
const SVG_NS = "http://www.w3.org/2000/svg";
function svgEl(tag, attrs) {
  const n = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  return n;
}
function makeCassette(text) {
  const box = el("div", "cassette");
  box.setAttribute("aria-hidden", "true");
  const s = svgEl("svg", { viewBox: "0 0 120 76" });
  s.append(
    svgEl("rect", { x: 1, y: 1, width: 118, height: 74, rx: 6, fill: "#25292c", stroke: "#6e7377", "stroke-width": 1.4 }),
    svgEl("rect", { x: 8, y: 7, width: 104, height: 31, rx: 2, fill: "#e7e2d6" }),
    svgEl("rect", { x: 8, y: 31, width: 104, height: 3, fill: "#c8b089" }),
    svgEl("rect", { x: 33, y: 44, width: 54, height: 20, rx: 10, fill: "#101214", stroke: "#6e7377", "stroke-width": 1 }),
    svgEl("path", { d: "M26 75 L33 66 H87 L94 75", fill: "none", stroke: "#6e7377", "stroke-width": 1.2 }),
  );
  for (const cx of [45, 75]) {
    s.append(svgEl("circle", { cx, cy: 54, r: 7.2, fill: "#e7e2d6" }), svgEl("circle", { cx, cy: 54, r: 3, fill: "#101214" }));
    for (const a of [0, 60, 120]) {
      const r = (a * Math.PI) / 180;
      s.append(svgEl("line", { x1: cx + Math.cos(r) * 3.4, y1: 54 + Math.sin(r) * 3.4, x2: cx + Math.cos(r) * 6.4, y2: 54 + Math.sin(r) * 6.4, stroke: "#101214", "stroke-width": 1.2 }));
    }
  }
  for (const [cx, cy] of [[6, 6], [114, 6], [6, 70], [114, 70]]) s.append(svgEl("circle", { cx, cy, r: 1.6, fill: "#6e7377" }));
  box.append(s, el("span", "cassette__label", text));
  return box;
}
function makeHeart(filled) {
  const box = el("div", "heart");
  box.setAttribute("aria-hidden", "true");
  const s = svgEl("svg", { viewBox: "0 0 24 24" });
  // от руки: чуть кривое, контур не замкнут идеально
  s.append(svgEl("path", {
    d: "M12.2 20.6c-6-4.4-9.7-8.3-9.4-12.4.2-3 2.6-5 5.2-4.7 2.1.2 3.4 1.7 4.1 3.4.8-1.9 2.3-3.5 4.6-3.6 2.8-.1 4.9 2.2 4.6 5.1-.4 4.2-4 8.1-9.3 12.3",
    fill: filled ? "#d64b3c" : "none",
    stroke: "#d64b3c",
    "stroke-width": 2.3,
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
  }));
  box.append(s);
  return box;
}
/* украшения ставятся у своего кадра: сбоку, сверху или на угол, и не вылезают за поля плёнки */
function placeDecor() {
  for (const sec of sections) {
    if (!sec._decor?.length) continue;
    const S = sec.getBoundingClientRect();
    const cs = getComputedStyle(sec);
    const minX = parseFloat(cs.paddingLeft) - 10;
    const maxX = sec.clientWidth - parseFloat(cs.paddingRight) + 10;
    const frames = [...sec.querySelectorAll(".frame")];
    for (const d of sec._decor) {
      const a = frames[d.anchor]?.getBoundingClientRect();
      if (!a) continue;
      const w = d.node.offsetWidth;
      const h = d.node.offsetHeight;
      const L = a.left - S.left;
      const T = a.top - S.top;
      let x;
      let y;
      if (d.side === "left") { x = L - w * 0.72; y = T + a.height * (d.fy ?? 0.5) - h / 2; }
      else if (d.side === "right") { x = L + a.width - w * 0.28; y = T + a.height * (d.fy ?? 0.5) - h / 2; }
      else if (d.side === "top") { x = L + a.width * (d.fx ?? 0.5) - w / 2; y = T - h - 12; }
      else { x = L - w * 0.35; y = T + a.height - h * 0.6; }
      x = Math.max(minX, Math.min(maxX - w, x));
      y = Math.max(58, y);
      d.node.style.left = `${x.toFixed(0)}px`;
      d.node.style.top = `${y.toFixed(0)}px`;
    }
  }
}

/* раскладка серий без подписи: широкие кадры во всю ширину, вертикальные уже; всё в один экран */
function layoutRuns() {
  for (const { sec, items } of runs) {
    const cs = getComputedStyle(sec);
    const availW = sec.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const gap = parseFloat(cs.rowGap) || 12;
    const availH = reel.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom) - gap * (items.length - 1) - 8;
    const want = items.map((it) => (it.ar >= 1.25 ? availW : availW * (items.length > 2 ? 0.6 : 0.7)));
    const sumH = items.reduce((h, it, i) => h + want[i] / it.ar, 0);
    const k = Math.min(1, availH / sumH);
    items.forEach((it, i) => { it.win.parentElement.style.width = `${want[i] * k}px`; });
  }
}

/* одиночный кадр не бывает шире 4:3: широкие фото обрезаются по краям, а не сжимаются в полоску */
const frameAspect = (img) => (img.naturalWidth / img.naturalHeight > 4 / 3 ? "4 / 3" : `${img.naturalWidth} / ${img.naturalHeight}`);

/* ---------- проявка ---------- */
function coverRect(iw, ih, W, H, focus = "50% 50%") {
  const [fx, fy] = focus.split(" ").map((v) => parseFloat(v) / 100);
  const k = Math.max(W / iw, H / ih);
  const dw = iw * k;
  const dh = ih * k;
  return [(W - dw) * fx, (H - dh) * fy, dw, dh];
}
function makeField(w, h) {
  const gx = 7;
  const gy = Math.max(5, Math.round((7 * h) / w));
  const grid = Array.from({ length: (gx + 1) * (gy + 1) }, () => Math.random());
  const f = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const u = (x / w) * gx;
      const v = (y / h) * gy;
      const x0 = u | 0;
      const y0 = v | 0;
      const tx = u - x0;
      const ty = v - y0;
      const a = grid[y0 * (gx + 1) + x0];
      const b = grid[y0 * (gx + 1) + x0 + 1];
      const c = grid[(y0 + 1) * (gx + 1) + x0];
      const d = grid[(y0 + 1) * (gx + 1) + x0 + 1];
      const smooth = (t) => t * t * (3 - 2 * t);
      const top = a + (b - a) * smooth(tx);
      const bot = c + (d - c) * smooth(tx);
      f[y * w + x] = (top + (bot - top) * smooth(ty)) * 0.8 + Math.random() * 0.2;
    }
  }
  return f;
}
function develop(item) {
  return new Promise((resolve) => {
    const c = item.canvas;
    if (reduce) {
      c.classList.add("is-gone");
      resolve();
      return;
    }
    const ctx = sizeCanvas(c);
    const W = c.width;
    const H = c.height;
    const photo = document.createElement("canvas");
    photo.width = W;
    photo.height = H;
    const pctx = photo.getContext("2d");
    const [dx, dy, dw, dh] = coverRect(item.img.naturalWidth, item.img.naturalHeight, W, H, item.focus);
    pctx.drawImage(item.img, dx, dy, dw, dh);
    const mw = 72;
    const mh = Math.max(24, Math.round((mw * H) / W));
    const field = makeField(mw, mh);
    const mask = document.createElement("canvas");
    mask.width = mw;
    mask.height = mh;
    const mctx = mask.getContext("2d");
    const md = mctx.createImageData(mw, mh);
    const tmp = document.createElement("canvas");
    tmp.width = W;
    tmp.height = H;
    const tctx = tmp.getContext("2d");
    const fog = fogs[(Math.random() * fogs.length) | 0];
    // проявка должна читаться: 2 с, плавный разгон и торможение, пятна идут по всему кадру равномерно
    const dur = 2000;
    const start = performance.now();
    const tick = () => {
      const t = Math.min(1, (performance.now() - start) / dur);
      const e = t * t * (3 - 2 * t);
      for (let i = 0; i < field.length; i++) {
        const a = Math.max(0, Math.min(1, (e * 1.2 - field[i]) * 4));
        md.data[i * 4] = md.data[i * 4 + 1] = md.data[i * 4 + 2] = 255;
        md.data[i * 4 + 3] = a * 255;
      }
      mctx.putImageData(md, 0, 0);
      ctx.globalCompositeOperation = "source-over";
      ctx.drawImage(fog, 0, 0, W, H);
      tctx.globalCompositeOperation = "source-over";
      tctx.clearRect(0, 0, W, H);
      tctx.drawImage(photo, 0, 0);
      tctx.globalCompositeOperation = "destination-in";
      tctx.imageSmoothingEnabled = true;
      tctx.drawImage(mask, 0, 0, W, H);
      ctx.drawImage(tmp, 0, 0);
      ctx.globalCompositeOperation = "multiply";
      ctx.fillStyle = `rgba(214,150,86,${(1 - e) * 0.4})`;
      ctx.fillRect(0, 0, W, H);
      ctx.globalCompositeOperation = "source-over";
      if (t < 1) {
        setTimeout(tick, 1000 / FPS);
      } else {
        c.classList.add("is-gone");
        resolve();
      }
    };
    tick();
  });
}

/* ---------- живой кадр ---------- */
let live = null;
function stopMotion(sec) {
  for (const it of sec._items) it.video?.pause();
}
function startMotion(sec) {
  for (const it of sec._items) {
    if (it.video) {
      it.img.style.visibility = "hidden";
      const p = it.video.play();
      if (p) p.catch(() => { it.img.style.visibility = ""; });
    }
  }
}
async function setLive(sec) {
  if (live === sec) return;
  if (live) {
    live.classList.remove("is-live");
    stopMotion(live);
  }
  live = sec;
  sec.classList.remove("is-live");
  void sec.offsetWidth;
  sec.classList.add("is-live");
  updateSpill();
  if (!sec.dataset.developed) {
    sec.dataset.developed = "1";
    for (const [i, it] of sec._items.entries()) {
      if (i) await new Promise((r) => setTimeout(r, 160));
      await develop(it);
    }
    reveal(sec);
  }
  if (live === sec) startMotion(sec);
}
function reveal(sec) {
  // на финальных экранах строки появляются по одной
  const parts = [...sec.querySelectorAll(".end__lines p, .final__line, .end__sign, .end__replay")];
  const step = sec.classList.contains("shot--final") ? [0, 1600, 2600] : parts.map((_, i) => i * 1100);
  parts.forEach((p, i) => { p.style.transitionDelay = reduce ? "0ms" : `${step[i] ?? i * 1100}ms`; });
  sec.classList.remove("is-pending");
}

/* засветка живого кадра переливается на правую перфорацию на высоте кадра */
function updateSpill() {
  const win = live?.querySelector(".window");
  if (!win) {
    strip.style.setProperty("--spill-on", "0");
    return;
  }
  const s = strip.getBoundingClientRect();
  const r = win.getBoundingClientRect();
  strip.style.setProperty("--spill-top", `${(r.top - s.top).toFixed(0)}px`);
  strip.style.setProperty("--spill-h", `${r.height.toFixed(0)}px`);
  strip.style.setProperty("--spill-on", "1");
}

/* ---------- показ ---------- */
let observer = null;
function showReel(manifest) {
  gate.hidden = true;
  reel.hidden = false;
  soundBtn.hidden = false;
  fillEdge([manifest.sections.at(-1).sign, "для мамы", "29.11.2026"]);
  layoutRuns();
  placeDecor();
  for (const s of sections) for (const it of s._items) paintFog(it.canvas, (Math.random() * 3) | 0);
  observer = new IntersectionObserver(
    (entries) => {
      for (const en of entries) if (en.isIntersecting && en.intersectionRatio >= 0.55) setLive(en.target);
    },
    { root: reel, threshold: [0.55] },
  );
  sections.forEach((s) => observer.observe(s));
  reel.focus({ preventScroll: true });
}

function sectionIndex() {
  return Math.max(0, sections.indexOf(live));
}
function go(i) {
  const s = sections[Math.max(0, Math.min(sections.length - 1, i))];
  s?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
}
function replay() {
  audio.currentTime = 0;
  go(0);
}
reel.addEventListener("click", (e) => {
  if (e.target.closest("button, a, input")) return;
  go(sectionIndex() + 1);
});
document.addEventListener("keydown", (e) => {
  if (reel.hidden) return;
  if (["ArrowDown", "PageDown", " "].includes(e.key)) { e.preventDefault(); go(sectionIndex() + 1); }
  if (["ArrowUp", "PageUp"].includes(e.key)) { e.preventDefault(); go(sectionIndex() - 1); }
});

let scrollRaf = 0;
reel.addEventListener("scroll", () => {
  if (scrollRaf) return;
  scrollRaf = requestAnimationFrame(() => {
    scrollRaf = 0;
    const y = reel.scrollTop;
    strip.style.setProperty("--perf-shift", (y % 34).toFixed(1));
    if (edgePeriod) strip.style.setProperty("--edge-shift", (y % edgePeriod).toFixed(1));
    if (y > 40) sections[0]?.querySelector(".hint")?.classList.add("is-gone");
    updateSpill();
  });
}, { passive: true });

/* ---------- отсчёт ---------- */
function countdown() {
  if (reduce) return Promise.resolve();
  const box = $("#countdown");
  const dial = $("#dial");
  const num = $("#count-num");
  box.hidden = false;
  box.classList.remove("is-out");
  startSong();
  return new Promise((resolve) => {
    let n = 3;
    let start = performance.now();
    const per = 850;
    const tick = () => {
      const t = (performance.now() - start) / per;
      if (t >= 1) {
        n -= 1;
        start = performance.now();
        if (n === 0) {
          box.classList.add("is-out");
          setTimeout(() => { box.hidden = true; resolve(); }, 380);
          return;
        }
      }
      num.textContent = String(n);
      dial.style.setProperty("--sweep", `${Math.min(1, t) * 360}deg`);
      dial.style.transform = `translate(${(Math.random() - 0.5) * 2}px, ${(Math.random() - 0.5) * 2}px)`;
      setTimeout(tick, 1000 / FPS);
    };
    tick();
  });
}

/* ---------- звук ---------- */
let songUrl = null;
function setSoundUi(state) {
  soundBtn.classList.toggle("is-asking", state === "ask");
  soundBtn.setAttribute("aria-pressed", state === "on" ? "true" : "false");
  soundLabel.textContent = state === "on" ? "звук" : state === "ask" ? "включить звук" : "без звука";
}
function startSong() {
  if (!songUrl) return;
  audio.src = songUrl;
  audio.muted = false;
  const p = audio.play();
  if (p) p.then(() => setSoundUi("on")).catch(() => setSoundUi("ask"));
  else setSoundUi("on");
}
soundBtn.addEventListener("click", () => {
  if (audio.paused) {
    audio.muted = false;
    audio.play().then(() => setSoundUi("on")).catch(() => setSoundUi("ask"));
    return;
  }
  audio.muted = !audio.muted;
  setSoundUi(audio.muted ? "off" : "on");
});
let resumeOnShow = false;
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    resumeOnShow = !audio.paused;
    audio.pause();
    clearTimeout(grainTimer);
  } else {
    if (resumeOnShow) audio.play().catch(() => setSoundUi("ask"));
    grainLoop();
  }
});

/* ---------- размеры ---------- */
let resizeTimer = 0;
addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    if (!gate.hidden) paintFog(gateFog);
    if (!reel.hidden) {
      layoutRuns();
      placeDecor();
      for (const s of sections) if (!s.dataset.developed) for (const it of s._items) paintFog(it.canvas);
    }
  }, 150);
});
