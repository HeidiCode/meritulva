// Meritulvat Helsingissä – karttanäkymä ja paneeli. Laskenta on tiedostossa malli.js, aineistot kansiossa data/.
'use strict';
const TASOT = [
  { id: 'nyt', m: 1.81, meri: 0.20, lisa: 1.61, nimi: 'Vuosi 2023', lyh: '2023', vuosi: 'Vuonna 2023', kuvaus: 'tulva, joka toistuu keskimäärin kerran 50 vuodessa' },
  { id: 'k2100', m: 2.06, meri: 0.45, lisa: 1.61, nimi: 'Vuosi 2100, keskitaso', lyh: '2100 keski', vuosi: 'Vuonna 2100, keskitaso', kuvaus: 'maltillinen päästöskenaario (RCP4.5, mediaani), tulva kerran 50 vuodessa' },
  { id: 'h2100', m: 2.81, meri: 1.08, lisa: 1.73, nimi: 'Vuosi 2100, korkea', lyh: '2100 korkea', vuosi: 'Vuonna 2100, korkea', kuvaus: 'korkea päästöskenaario (RCP8.5, 83 %), tulva kerran 100 vuodessa' },
];
// Värit (Figma: Meritulvakartta, muuttujat)
const V = { syva: [74, 134, 198], tulva: [154, 199, 244], alla: '#15395e', kuiva: '#ffe398', valittu: '#f08533', reuna: '#6f6a5e', rajaus: '#144e8a', korostus: '#ffd66a', maa: '#c2a277', maaviiva: '#956b34', painanne: '#b9bcc8', tulvaviiva: '#15395e', yhteys: '#1d63a8', yhteysReuna: '#fbfbf2', kartta: '#e6f3f9', ulkona: '#cfd9e0' };
const px = (c, a) => (a << 24) | (c[2] << 16) | (c[1] << 8) | c[0];

// Taustakartta Helsingin kaupungin avoimesta karttapalvelusta. Kaksi harmaata karttaa, joista kumpikin
// on terävä omalla mittakaava-alueellaan: karttasarja kaukaa, opaskartta lähempää.
const KARTTAPALVELU = 'https://kartta.hel.fi/ws/geoserver/avoindata';
const LAHIZOOM = 13;            // tästä zoomaustasosta alkaen opaskartta
const TARKKA = devicePixelRatio > 1.25 ? 2 : 1; // tarkoilla näytöillä haetaan kaksinkertainen kuva
const wms = (taso, koko) => `${KARTTAPALVELU}/wms?service=WMS&version=1.1.1&request=GetMap&layers=avoindata:${taso}&styles=&srs=EPSG:3857&bbox={bbox-epsg-3857}&width=${koko * TARKKA}&height=${koko * TARKKA}&format=image/png&format_options=dpi:${120 * TARKKA}`;
const wmts = taso => `${KARTTAPALVELU}/gwc/service/wmts?service=WMTS&request=GetTile&version=1.0.0&layer=avoindata:${taso}&style=&format=image/png&tilematrixset=EPSG:3857&tilematrix=EPSG:3857:{z}&tilecol={x}&tilerow={y}`;
const UPOTETTU = window.self !== window.top; // iframessa sivun vieritys ei saa jäädä jumiin karttaan

const $ = id => document.getElementById(id);
const fmt = (v, d = 2) => v.toFixed(d).replace('.', ',');
const KAPEA = matchMedia('(max-width: 640px)'); // sama raja kuin tyyli.css:ssä
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const setSel = f => map.setFilter('rak-sel-tayte', f);
let S = null; // nykyinen data ja esilaskenta
let selArea = null, baseOn = true, map, level = 1.81, pitsOn = true, areaOn = true, shoreOn = true, markers = [], selected = null, hoverArea = null;
let waterImg, waterU32, playTimer;

// ---------- Datan luku ----------
async function hae(nimi, tyyppi = 'json') {
  const r = await fetch('data/' + nimi);
  if (!r.ok) throw new Error(`tiedostoa ${nimi} ei voitu ladata (${r.status})`);
  return r[tyyppi]();
}
// Korkeudet puretaan PNG:stä itse. Canvasin kautta luettuna osa selaimista (mm. iPhonen Safari) lisää
// pikseleihin yksityisyyssyistä kohinaa, jolloin korkeudet muuttuvat ja merelle ilmestyy pilkkuja.
async function decodeDem(blob) {
  const b = new Uint8Array(await blob.arrayBuffer()), dv = new DataView(b.buffer), osat = [];
  let w = 0, h = 0, syvyys = 0, tyyppi = 0, lomitus = 0;
  for (let p = 8; p < b.length;) {
    const n = dv.getUint32(p), nimi = String.fromCharCode(...b.subarray(p + 4, p + 8)), d = p + 8;
    if (nimi === 'IHDR') { w = dv.getUint32(d); h = dv.getUint32(d + 4); syvyys = b[d + 8]; tyyppi = b[d + 9]; lomitus = b[d + 12]; }
    if (nimi === 'IDAT') osat.push(b.subarray(d, d + n));
    p = d + n + 4;
  }
  const kan = { 0: 1, 2: 3, 4: 2, 6: 4 }[tyyppi];
  if (syvyys !== 8 || !kan || lomitus) throw new Error('korkeus.png pitää olla 8-bittinen harmaasävykuva ilman lomitusta');
  const r = new Uint8Array(await new Response(new Blob(osat).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
  const rivi = w * kan, e = new Uint8Array(w * h);
  let ed = new Uint8Array(rivi), nyt = new Uint8Array(rivi);
  for (let y = 0, q = 0; y < h; y++) {
    const f = r[q++];
    for (let x = 0; x < rivi; x++, q++) {
      const A = x >= kan ? nyt[x - kan] : 0, B = ed[x], C = x >= kan ? ed[x - kan] : 0;
      let k = 0;
      if (f === 1) k = A; else if (f === 2) k = B; else if (f === 3) k = (A + B) >> 1;
      else if (f === 4) { const v = A + B - C, pa = Math.abs(v - A), pb = Math.abs(v - B), pc = Math.abs(v - C); k = pa <= pb && pa <= pc ? A : pb <= pc ? B : C; }
      nyt[x] = r[q] + k;
    }
    for (let x = 0; x < w; x++) e[y * w + x] = (kan === 2 || kan === 4) && nyt[x * kan + kan - 1] < 128 ? 0 : nyt[x * kan];
    [ed, nyt] = [nyt, ed];
  }
  return { w, h, e };
}

// ---------- Piirto ----------
function drawBase() {
  const { w, h, e, sea } = S, img = new ImageData(w, h), d = img.data;
  for (let i = 0; i < w * h; i++) {
    const p = i * 4;
    if (sea[i]) { d[p] = 191; d[p + 1] = 227; d[p + 2] = 238; d[p + 3] = 255; continue; }
    const xx = i % w, v = e[i];
    const gx = e[xx < w - 1 ? i + 1 : i] - e[xx > 0 ? i - 1 : i], gy = e[i < w * (h - 1) ? i + w : i] - e[i >= w ? i - w : i];
    const shade = Math.max(-28, Math.min(28, (gx + gy) * -3));
    const t = v / 255;
    let r = 251 - t * 22 + shade, g = 251 - t * 26 + shade, b = 242 - t * 40 + shade;
    const m = Math.floor(v / 50), mr = xx < w - 1 ? Math.floor(e[i + 1] / 50) : m, md = i < w * (h - 1) ? Math.floor(e[i + w] / 50) : m;
    if (v < 255 && (m !== mr || m !== md)) { r = r * .6 + 67; g = g * .6 + 34; b = b * .6 + 11; }
    d[p] = r; d[p + 1] = g; d[p + 2] = b; d[p + 3] = 255;
  }
  return img;
}
function drawWater() {
  const { w, h, e, fill, sea } = S, u = level * 50, m = meriTaso() * 50, n = w * h, W = waterU32;
  const SY = px(V.syva, 215), TU = px(V.tulva, 215), P1 = px(V.syva, 200), P2 = px([229, 230, 234], 70);
  for (let i = 0; i < n; i++) {
    if (sea[i]) { W[i] = SY; continue; }   // nykyinen meri
    const v = e[i];
    if (v >= u) { W[i] = 0; continue; }
    if (fill[i] < u) W[i] = v < m ? SY : TU;   // merenpinnan alla / tulvalisän alla
    else if (pitsOn) { const x = i % w, y = (i / w) | 0; W[i] = ((x + y) % 6) < 2 ? P1 : P2; }
    else W[i] = 0;
  }
  const src = map.getSource('vesi');
  if (src) { src.play(); clearTimeout(playTimer); playTimer = setTimeout(() => src.pause(), 250); }
}
const nykyTaso = () => TASOT.find(t => Math.abs(t.m - level) < 0.005) || TASOT[0];
const meriTaso = () => nykyTaso().meri;
function drawPylvas() {
  const t = nykyTaso(), k = 50, H = 150, mh = t.meri * k, th = t.lisa * k, top = H - mh - th;
  $('pylvas').innerHTML = `<rect x=".5" y=".5" width="119" height="${top}" fill="#fff" stroke="#d9dcd4" stroke-dasharray="4 3"/>`
    + `<rect x="0" y="${top}" width="120" height="${th}" fill="rgb(${V.tulva})"/><rect x="0" y="${H - mh}" width="120" height="${mh}" fill="rgb(${V.syva})"/>`
    + `<text x="60" y="${top + 21}" text-anchor="middle" font-size="14" fill="#15395e" font-family="KoHo,sans-serif">Tulvakorkeus</text>`;
}
function update() {
  const t = nykyTaso();
  $('lvlnum').textContent = fmt(t.m) + ' m';
  $('lvlnear').textContent = t.vuosi;
  $('lvlsum').textContent = `Merenpinta ${fmt(t.meri)} m + tulvalisä ${fmt(t.lisa)} m. ${t.kuvaus[0].toUpperCase() + t.kuvaus.slice(1)}.`;
  document.querySelectorAll('#stops button').forEach(b => { const on = Math.abs(+b.dataset.m - level) < 0.005; b.classList.toggle('cur', on); b.setAttribute('aria-pressed', on); });
  drawPylvas();
  if (!S || !map?.getLayer('rak')) return;
  drawWater();
  map.setPaintProperty('rak', 'fill-color', ['case', ['<', ['get', '_conn'], level], V.alla, V.kuiva]);
  if (selected !== null) showCard(selected); else if (selArea !== null) showAreaCard(selArea);
}
function areaHl() {
  if (!map?.getLayer('alue-hl')) return;
  const ids = [hoverArea, selArea].filter(v => v !== null).map(i => S.areaList[i].i);
  const f = ['in', ['get', 'i'], ['literal', ids]];
  map.setFilter('alue-hl', f); map.setFilter('alue-hl-reuna', f);
  markers.forEach((m, k) => m.getElement().classList.toggle('sel', k === selArea));
}

// ---------- Rakennuskortti ----------
const OSUUS = [[0.05, 'ei juuri yhtään', 0.06], [0.25, 'osa', 0.33], [0.5, 'merkittävä osa', 0.66], [1.01, 'suurin osa', 1]];
function showAreaCard(i) {
  const a = S.areaList[i]; if (!a) return;
  selected = null; selArea = i; setSel(['==', ['id'], -1]); areaHl();
  const first = TASOT.find(t => a.trig !== null && a.trig < t.m);
  const when = a.trig === null ? 'Meri ei ulotu alueen rakennuksiin 0–3 metrin tulvalla.' : first ? `Meri alkaa ulottua alueen rakennuksiin noin ${fmt(a.trig, 1)} metrin kohdalla, eli ${first.id === 'nyt' ? 'jo vuoden 2023 tulvatasolla' : 'tasolla ' + first.lyh} .`.replace(' .', '.') : `Meri alkaa ulottua alueen rakennuksiin vasta noin ${fmt(a.trig, 1)} metrin kohdalla, korkeimman tulvatason yläpuolella.`;
  const rows = TASOT.map(t => {
    const sh = a.inside.length ? a.inside.filter(v => v < t.m).length / a.inside.length : 0;
    const o = OSUUS.find(q => sh < q[0]);
    return `<div class="ar"><span>${esc(t.lyh)}</span><i><b style="width:${sh === 0 ? 0 : o[2] * 100}%"></b></i><small>${esc(o[1])}</small></div>`;
  }).join('');
  $('cardotsikko').textContent = a.nimi;
  $('cardbody').innerHTML = `<div class="acard">${a.kuva ? `<figure class="akuva"><img src="${esc(a.kuva)}" alt="${esc(a.kuvateksti)}"><figcaption>${esc(a.kuvateksti)}${a.kuvalahde ? ` <span>${esc(a.kuvalahde)}</span>` : ''}</figcaption></figure>` : ''}<div>${a.kuvaus ? `<p>${esc(a.kuvaus)}</p>` : ''}<p style="margin-top:16px">${when}</p></div><div><p>Alueen matalalla olevista rakennuksista (maanpinta alle 3,5 m) veden alla:</p>${rows}</div><p class="note" style="margin:0">Osuudet ovat suuntaa-antavia luokkia, eivät tarkkoja määriä.</p></div>`;
  $('card').setAttribute('aria-label', 'Aluekortti');
  if (KAPEA.matches && asento === 'auki') asetaAsento('vilkaisu');
  $('card').classList.add('on');
}
function showCard(id) {
  if (selArea !== null) { selArea = null; areaHl(); }
  const f = S.feats.find(x => x.id === id); if (!f) return;
  selected = id;
  const z = f.properties.z_min, conn = f.properties._conn, t = nykyTaso();
  const st = conn < level ? 'Maanpinta on mereen yhteydessä olevan veden alla.' : z < level ? 'Maanpinta on tason alla, mutta pintayhteyttä mereen ei todennäköisesti ole.' : 'Maanpinta on tämän tason yläpuolella.';
  const W = 308, H = 252, top = 10, bot = 242, max = 3.5, Y = v => bot - (v / max) * (bot - top), X0 = 36, X1 = 140, F = 'font-family="KoHo,sans-serif"';
  let s = `<svg class="kaavio" viewBox="0 0 ${W} ${H}" role="img" aria-label="Pystyasteikko: maanpinta ${fmt(z)} m, tulvataso ${fmt(t.m)} m"><defs><pattern id="raita" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill="#e5e6ea"/><rect width="2" height="6" fill="rgb(${V.syva})"/></pattern></defs>`;
  for (let v = 0; v <= 3.5; v += 0.5) s += `<line x1="${X0 - 4}" x2="${X0}" y1="${Y(v)}" y2="${Y(v)}" stroke="#55666e"/><text x="${X0 - 8}" y="${Y(v) + 4}" font-size="12" text-anchor="end" fill="#55666e" ${F}>${fmt(v, 1)}</text>`;
  s += `<line x1="${X0}" x2="${X0}" y1="${top}" y2="${bot}" stroke="#55666e"/>`;
  const wl = Math.min(level, max), zc = Math.max(0, Math.min(z, max));
  if (wl > zc) s += `<rect x="${X0 + 1}" y="${Y(wl)}" width="${X1 - X0 - 1}" height="${Y(zc) - Y(wl)}" fill="${conn < level ? `rgb(${V.tulva})` : 'url(#raita)'}"/>`;
  s += `<rect x="${X0 + 1}" y="${Y(zc)}" width="${X1 - X0 - 1}" height="${bot - Y(zc)}" fill="${V.maa}"/><line x1="${X0}" x2="${X1}" y1="${Y(zc)}" y2="${Y(zc)}" stroke="${V.maaviiva}" stroke-width="2"/>`;
  const labs = TASOT.map(q => ({ y: Y(q.m), txt: `${esc(q.lyh)} ${fmt(q.m)} m`, cur: q === t }));
  labs.push({ y: Y(zc), txt: `Maanpinta ${fmt(z)} m`, col: V.maaviiva, bold: true, ground: true });
  const ys = []; labs.sort((a, b) => a.y - b.y || (a.cur ? -1 : 1)).forEach(l => {
    let ty = l.y + 5; while (ys.some(q => Math.abs(q - ty) < 16)) ty += 16; ys.push(ty);
    const c = l.col || V.tulvaviiva;
    if (!l.ground) s += l.cur ? `<line x1="${X0}" x2="${X1 + 6}" y1="${l.y}" y2="${l.y}" stroke="${c}" stroke-width="2.5"/>` : `<line x1="${X0}" x2="${X1 + 6}" y1="${l.y}" y2="${l.y}" stroke="${c}" stroke-dasharray="3 3"/>`;
    else s += `<line x1="${X1}" x2="${X1 + 6}" y1="${l.y}" y2="${l.y}" stroke="${c}"/>`;
    s += `<line x1="${X1 + 6}" x2="${X1 + 12}" y1="${l.y}" y2="${ty - 5}" stroke="${c}"/><text x="${X1 + 14}" y="${ty}" font-size="14"${l.bold || l.cur ? ' font-weight="600"' : ''} fill="${c}" ${F}>${l.txt}</text>`;
  });
  s += '</svg>';
  $('cardotsikko').textContent = 'Rakennus';
  $('cardbody').innerHTML = `<p>${st}</p>${s}<p class="note">Maanpinnan alin korkeus rakennuksen kohdalla, ei sokkelin korkeus.${conn < 50 && conn > z + 0.01 ? ` Pintayhteys mereen syntyy noin tasolla ${fmt(conn)} m.` : ''}</p>`;
  $('card').setAttribute('aria-label', 'Rakennuskortti');
  if (KAPEA.matches && asento === 'auki') asetaAsento('vilkaisu');
  $('card').classList.add('on');
}
$('info').addEventListener('click', () => $('drawer').classList.add('on'));
$('drawerx').addEventListener('click', () => $('drawer').classList.remove('on'));
$('drawer').addEventListener('click', e => { if (e.target.id === 'drawer') $('drawer').classList.remove('on'); });
addEventListener('keydown', e => { if (e.key === 'Escape') { $('drawer').classList.remove('on'); if ($('card').classList.contains('on')) closeCard(); } });
// Alkunäkymä: leveällä näytöllä koko aineisto, kapeammassa lisätietoalueet,
// puhelimessa keskusta niin läheltä, että kartta täyttää koko näytön
const KESKUSTA = 24.948; // pituusaste
const alku = () => {
  if (KAPEA.matches) return [[KESKUSTA - 0.001, S.bounds[0][1]], [KESKUSTA + 0.001, S.bounds[1][1]]];
  if (innerWidth > 1080 || !S.areaList.length) return S.bounds;
  const bb = S.areaList.map(a => a.bb);
  return [[Math.min(...bb.map(b => b[0])), Math.min(...bb.map(b => b[1]))], [Math.max(...bb.map(b => b[2])), Math.max(...bb.map(b => b[3]))]];
};
const alkuPad = () => KAPEA.matches ? 0 : pad();
const home = () => map.fitBounds(alku(), { padding: alkuPad() });
const closeCard = () => { const wasArea = selArea !== null; if (map) setSel(['==', ['id'], -1]); $('card').classList.remove('on'); selected = null; selArea = null; areaHl(); if (wasArea) home(); };
$('cardx').addEventListener('click', closeCard);

// ---------- Kartta ----------
const pad = (p = 20) => !KAPEA.matches ? { top: p, bottom: p, right: p, left: 384 + p } : { top: p + 24, left: p, right: p, bottom: innerHeight * .5 + p };
// Taustakartan alla maasto on vaalean harmaa, jotta ruskeat laikut eivät välähdä, kun karttaruudut vielä latautuvat
// Sävy annetaan jo tasoa luotaessa ja ilman siirtymää: muuten MapLibre häivyttää sen ruskeasta harmaaseen
const maastonSavy = () => ({ 'raster-saturation': baseOn ? -1 : 0, 'raster-brightness-min': baseOn ? 0.75 : 0 });
const paivitaMaasto = () => { for (const [k, v] of Object.entries(maastonSavy())) map.setPaintProperty('maa', k, v); };
const rajat = m => { const [[w, s], [e, n]] = S.bounds, dx = (e - w) * m * 2, dy = (n - s) * m * 2; return [[w - dx, s - dy], [e + dx, n + dy]]; };
// Pikselit annetaan kartalle suoraan ImageDatana, ei canvasin kautta (sama kohinasyy kuin decodeDemissä).
// MapLibren canvas-lähde vaatii luotaessa canvas-elementin, joten se vaihdetaan kuvaan heti perään.
const kuvalahde = (id, kuva, animate) => {
  map.addSource(id, { type: 'canvas', canvas: Object.assign(document.createElement('canvas'), { width: 1, height: 1 }), coordinates: S.corners, animate });
  map.getSource(id).canvas = kuva;
};
// Teksti sille kartan reunalle, jonka ulkopuolella on eniten tyhjää. Seuraa reunan näkyvää osaa.
function reunateksti() {
  const el = $('reuna'), W = map.getContainer().clientWidth, H = map.getContainer().clientHeight;
  const x0 = KAPEA.matches ? 0 : $('ctl').getBoundingClientRect().right, y1 = H - (KAPEA.matches ? nakyva(asento === 'auki' ? 'vilkaisu' : asento) : 24);
  const [nw, ne, se, sw] = S.corners.map(c => map.project(c));
  const v = Math.max(nw.x, sw.x), o = Math.min(ne.x, se.x), y = Math.max(nw.y, ne.y), a = Math.min(sw.y, se.y);
  const vali = (p, q, min, max) => [Math.max(p, min), Math.min(q, max)];
  const [px0, px1] = vali(v, o, x0, W - 56), [py0, py1] = vali(y, a, 0, y1); // reunojen näkyvät osat, oikealla tilaa zoomausnapeille
  const kx = (px0 + px1) / 2, ky = (py0 + py1) / 2, vaaka = px1 - px0 > 190, pysty = py1 - py0 > 70;
  const paras = [
    { tila: vaaka ? y / 40 : 0, x: kx, y: y - 12, s: 'translate(-50%,-100%)' },
    { tila: vaaka ? (y1 - a) / 40 : 0, x: kx, y: a + 12, s: 'translate(-50%,0)' },
    { tila: pysty ? (v - x0) / 135 : 0, x: v - 14, y: ky, s: 'translate(-100%,-50%)', kapea: true },
    { tila: pysty ? (W - o) / 135 : 0, x: o + 14, y: ky, s: 'translate(0,-50%)', kapea: true },
  ].reduce((p, q) => q.tila > p.tila ? q : p);
  el.hidden = paras.tila < 1;
  el.classList.toggle('kapea', !!paras.kapea);
  el.style.transform = `translate(${Math.round(paras.x)}px,${Math.round(paras.y)}px) ${paras.s}`;
}
function buildMap() {
  const style = { version: 8, sources: {}, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': V.ulkona } }] };
  map = new maplibregl.Map({ container: 'map', style, bounds: alku(), fitBoundsOptions: { padding: alkuPad() }, attributionControl: false, dragRotate: false, pitchWithRotate: false, minZoom: 9.5, maxZoom: 17.5, maxBounds: rajat(0.6),
    cooperativeGestures: UPOTETTU, locale: { 'NavigationControl.ZoomIn': 'Lähennä', 'NavigationControl.ZoomOut': 'Loitonna', 'CooperativeGesturesHandler.WindowsHelpText': 'Zoomaa karttaa pitämällä Ctrl-näppäintä pohjassa ja vierittämällä', 'CooperativeGesturesHandler.MacHelpText': 'Zoomaa karttaa pitämällä ⌘-näppäintä pohjassa ja vierittämällä', 'CooperativeGesturesHandler.MobileHelpText': 'Siirrä karttaa kahdella sormella' } });
  map.touchZoomRotate.disableRotation();
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
  map.addControl({ onAdd() { const d = document.createElement('div'); d.className = 'maplibregl-ctrl maplibregl-ctrl-group'; d.innerHTML = '<button type="button" title="Koko alue" aria-label="Näytä koko alue" style="font-size:16px">⤢</button>'; d.firstChild.addEventListener('click', home); return d; }, onRemove() {} }, 'top-right');
  map.on('load', () => {
    $('load').style.display = 'none';
    const base = drawBase();
    waterImg = new ImageData(S.w, S.h); waterU32 = new Uint32Array(waterImg.data.buffer);
    // Korkeusmallista piirretty maasto jää alimmaiseksi: se näkyy, jos taustakartta on pois päältä tai karttapalvelu ei vastaa
    kuvalahde('maa', base, false);
    map.addLayer({ id: 'maa', type: 'raster', source: 'maa', paint: { 'raster-fade-duration': 0, 'raster-saturation-transition': { duration: 0 }, 'raster-brightness-min-transition': { duration: 0 }, ...maastonSavy() } });
    const nakyy = { visibility: baseOn ? 'visible' : 'none' }, b = S.bounds.flat();
    // Pienempi ruutukoko hakee tarkemman tason: karttasarja on rasteri, joka suttaantuu suurennettuna
    map.addSource('tausta-kauko', { type: 'raster', tiles: [wmts('Karttasarja_harmaa')], tileSize: TARKKA > 1 ? 128 : 181, bounds: b });
    map.addLayer({ id: 'tausta-kauko', type: 'raster', source: 'tausta-kauko', maxzoom: LAHIZOOM, layout: nakyy });
    map.addSource('tausta-lahi', { type: 'raster', tiles: [wms('Opaskarttasarja_Helsinki_harmaa', 512)], tileSize: 512, bounds: b });
    map.addLayer({ id: 'tausta-lahi', type: 'raster', source: 'tausta-lahi', minzoom: LAHIZOOM, layout: nakyy });
    // Karttalehdet ulottuvat aineiston reunan yli: peitetään alue, jolta tulvaa ei ole laskettu
    const [nw, ne, se, sw] = S.corners;
    map.addSource('peite', { type: 'geojson', data: { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[[20, 58], [30, 58], [30, 62], [20, 62], [20, 58]], [nw, ne, se, sw, nw]] } } });
    map.addLayer({ id: 'peite', type: 'fill', source: 'peite', paint: { 'fill-color': V.ulkona, 'fill-antialias': false } });
    kuvalahde('vesi', waterImg, true);
    map.addLayer({ id: 'vesi', type: 'raster', source: 'vesi', paint: { 'raster-fade-duration': 0, 'raster-resampling': 'nearest' } });
    map.addSource('ranta', { type: 'geojson', data: S.ranta });
    map.addLayer({ id: 'ranta', type: 'line', source: 'ranta', layout: { visibility: shoreOn ? 'visible' : 'none', 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 1, 16, 2.5] } });
    map.addSource('rak', { type: 'geojson', data: { type: 'FeatureCollection', features: S.feats } });
    map.addLayer({ id: 'rak', type: 'fill', source: 'rak', paint: { 'fill-color': V.kuiva } });
    map.addLayer({ id: 'rak-v', type: 'line', source: 'rak', paint: { 'line-color': V.reuna, 'line-width': ['interpolate', ['linear'], ['zoom'], 13, .2, 17, 1], 'line-opacity': .5 } });
    map.addLayer({ id: 'rak-hover', type: 'fill', source: 'rak', filter: ['==', ['id'], -1], paint: { 'fill-color': V.korostus } });
    map.addLayer({ id: 'rak-sel-tayte', type: 'fill', source: 'rak', filter: ['==', ['id'], -1], paint: { 'fill-color': V.valittu } });
    map.addSource('yhteydet', { type: 'geojson', data: { type: 'FeatureCollection', features: S.linkFeats } });
    map.addLayer({ id: 'yhteydet-a', type: 'line', source: 'yhteydet', paint: { 'line-color': V.yhteysReuna, 'line-width': 5 } });
    map.addLayer({ id: 'yhteydet', type: 'line', source: 'yhteydet', paint: { 'line-color': V.yhteys, 'line-width': 2.5, 'line-dasharray': [1.5, 1] } });
    map.addSource('alueet', { type: 'geojson', data: { type: 'FeatureCollection', features: S.areaList.map(a => a.feat) } });
    const nak = areaOn ? 'visible' : 'none';
    map.addLayer({ id: 'alue-viiva', type: 'line', source: 'alueet', layout: { visibility: nak }, paint: { 'line-color': V.rajaus, 'line-width': 2, 'line-dasharray': [3, 2] } });
    map.addLayer({ id: 'alue-hl-reuna', type: 'line', source: 'alueet', filter: ['in', ['get', 'i'], ['literal', []]], layout: { visibility: nak, 'line-join': 'round' }, paint: { 'line-color': V.rajaus, 'line-width': 6 } });
    map.addLayer({ id: 'alue-hl', type: 'line', source: 'alueet', filter: ['in', ['get', 'i'], ['literal', []]], layout: { visibility: nak, 'line-join': 'round' }, paint: { 'line-color': V.korostus, 'line-width': 3.5 } });
    // Kartan reuna: viiva ja teksti kertovat, että alue päättyy eikä kartta ole enää latautumassa
    map.addSource('kehys', { type: 'geojson', data: { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [nw, ne, se, sw, nw] } } });
    map.addLayer({ id: 'kehys', type: 'line', source: 'kehys', layout: { 'line-join': 'miter', 'line-cap': 'square' }, paint: { 'line-color': V.alla, 'line-width': 2 } });
    map.on('move', reunateksti); map.on('resize', reunateksti); reunateksti();
    S.areaList.forEach((a, k) => {
      const el = document.createElement('button'); el.type = 'button'; el.className = 'alab';
      el.innerHTML = `<span>${esc(a.nimi)}</span><svg class="ic" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M6 3.5l4.5 4.5L6 12.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg><svg class="ix" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 3.5l9 9M12.5 3.5l-9 9" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`;
      el.title = 'Avaa alueen tiedot';
      el.addEventListener('click', ev => { ev.stopPropagation(); if (selArea === k) closeCard(); else goArea(k); });
      el.addEventListener('mouseenter', () => { hoverArea = k; areaHl(); });
      el.addEventListener('mouseleave', () => { hoverArea = null; areaHl(); });
      el.style.display = areaOn ? '' : 'none';
      markers.push(new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat([a.c[0], a.bb[3]]).addTo(map));
    });
    map.on('click', 'rak', ev => { const f = ev.features[0]; showCard(f.id); $('cardbody').scrollTop = 0; esiin(ev.point); setSel(['==', ['id'], f.id]); });
    // Hover vain hiirellä: kosketusnäytöllä korostus jäisi päälle napautuksen jälkeen
    if (matchMedia('(hover: hover)').matches) {
      let hoverRak = -1;
      const korosta = id => { if (id === hoverRak) return; hoverRak = id; map.setFilter('rak-hover', ['==', ['id'], id]); map.getCanvas().style.cursor = id < 0 ? '' : 'pointer'; };
      map.on('mousemove', 'rak', ev => korosta(ev.features[0].id));
      map.on('mouseleave', 'rak', () => korosta(-1));
    }
    $('cardx').addEventListener('click', () => setSel(['==', ['id'], -1]));
    update();
  });
}

// ---------- Paneeli ----------
function goArea(i) {
  const a = S.areaList[i];
  map.fitBounds([[a.bb[0], a.bb[1]], [a.bb[2], a.bb[3]]], { padding: KAPEA.matches ? pad(30) : pad(60), maxZoom: 16 });
  showAreaCard(i); $('cardbody').scrollTop = 0;
}
function buildPanel() {
  $('stops').innerHTML = TASOT.map(t => `<button type="button" data-m="${t.m}" title="${esc(t.nimi + ': ' + t.kuvaus)}"><span>${esc(t.lyh)}</span><b>${fmt(t.m)} m</b></button>`).join('');
  document.querySelectorAll('#stops button').forEach(b => b.addEventListener('click', () => { level = +b.dataset.m; update(); }));
  $('tAreaL').style.display = S.areaList.length ? '' : 'none';
}

$('tBase').addEventListener('change', e => { baseOn = e.target.checked; if (map?.getLayer('maa')) paivitaMaasto(); ['tausta-kauko', 'tausta-lahi'].forEach(l => map?.getLayer(l) && map.setLayoutProperty(l, 'visibility', baseOn ? 'visible' : 'none')); });
$('tShore').addEventListener('change', e => { shoreOn = e.target.checked; if (map?.getLayer('ranta')) map.setLayoutProperty('ranta', 'visibility', shoreOn ? 'visible' : 'none'); });
$('tPit').addEventListener('change', e => { pitsOn = e.target.checked; update(); });
$('tArea').addEventListener('change', e => { areaOn = e.target.checked; const v = areaOn ? 'visible' : 'none'; markers.forEach(m => m.getElement().style.display = areaOn ? '' : 'none'); ['alue-viiva', 'alue-hl-reuna', 'alue-hl'].forEach(l => map?.getLayer(l) && map.setLayoutProperty(l, 'visibility', v)); if (!areaOn && selArea !== null) closeCard(); });

// ---------- Vedettävä paneeli puhelimessa ----------
// Kolme asentoa: 'auki', 'vilkaisu' (otsikko ja tasonapit) ja 'kahva' (vain kahva)
const KAHVA = 28;
let asento = 'vilkaisu';
const turva = () => parseFloat(getComputedStyle($('ctlsis')).paddingBottom) - 12 || 0; // iPhonen alareunan varattu alue
const vilkaisu = () => $('valinta').getBoundingClientRect().bottom - $('ctl').getBoundingClientRect().top + 14 + turva();
const nakyva = a => a === 'auki' ? $('ctl').offsetHeight : a === 'vilkaisu' ? vilkaisu() : KAHVA + turva();
function asetaAsento(a) {
  asento = a;
  const auki = a === 'auki', p = $('ctl');
  p.style.transform = '';
  if (!auki) $('ctlsis').scrollTop = 0;
  p.style.setProperty('--nakyy', nakyva(a) + 'px');
  p.classList.toggle('auki', auki);
  $('kahva').setAttribute('aria-expanded', auki);
  $('kahva').setAttribute('aria-label', auki ? 'Pienennä paneeli' : 'Avaa paneeli');
}
{
  const p = $('ctl'); let veto = null, estaKlikki = false;
  p.addEventListener('pointerdown', e => {
    estaKlikki = false;
    if (!KAPEA.matches || e.button || (asento === 'auki' && !e.target.closest('#ctlyla'))) return;
    veto = { id: e.pointerId, y0: e.clientY, alku: nakyva(asento), nyt: nakyva(asento), y: e.clientY, t: e.timeStamp, v: 0, liikkui: false };
  });
  addEventListener('pointermove', e => {
    if (!veto || e.pointerId !== veto.id) return;
    const dy = veto.y0 - e.clientY;
    if (!veto.liikkui) { if (Math.abs(dy) < 6) return; veto.liikkui = true; p.classList.add('veto'); p.setPointerCapture(veto.id); }
    const dt = e.timeStamp - veto.t; if (dt > 0) veto.v = (veto.y - e.clientY) / dt;
    veto.y = e.clientY; veto.t = e.timeStamp;
    veto.nyt = Math.max(KAHVA, Math.min(p.offsetHeight, veto.alku + dy));
    p.style.transform = `translateY(${p.offsetHeight - veto.nyt}px)`;
  });
  const loppu = e => {
    if (!veto || e.pointerId !== veto.id) return;
    const v = veto; veto = null; if (!v.liikkui) return;
    estaKlikki = true; p.classList.remove('veto');
    const jarj = ['kahva', 'vilkaisu', 'auki'], vauhti = e.timeStamp - v.t > 100 ? 0 : v.v;
    const kohde = v.nyt + vauhti * 180; // nopea pyyhkäisy vie seuraavaan asentoon
    asetaAsento(jarj.reduce((a, b) => Math.abs(nakyva(b) - kohde) < Math.abs(nakyva(a) - kohde) ? b : a));
  };
  addEventListener('pointerup', loppu); addEventListener('pointercancel', loppu);
  p.addEventListener('click', e => { if (estaKlikki) { estaKlikki = false; e.stopPropagation(); e.preventDefault(); } }, true);
  $('kahva').addEventListener('click', () => asetaAsento(asento === 'vilkaisu' ? 'auki' : 'vilkaisu'));
  // Näppäimistöllä piilossa olevaan kohtaan siirryttäessä paneeli avautuu
  $('ctlsis').addEventListener('focusin', e => { if (KAPEA.matches && asento !== 'auki' && e.target.getBoundingClientRect().bottom > innerHeight) asetaAsento('auki'); });
  addEventListener('resize', () => asetaAsento(asento));
}
// Siirtää karttaa, jos napautettu rakennus jäisi kortin alle
function esiin(pt) {
  if (!KAPEA.matches) return;
  const raja = $('card').getBoundingClientRect().top - 40;
  if (pt.y > raja) map.panBy([0, pt.y - raja * .6], { duration: 350 });
}

// ---------- Käynnistys ----------
const laske = syote => new Promise((ok, virhe) => {
  const w = new Worker('malli.js');
  w.onmessage = ev => { w.terminate(); ev.data.S ? ok(ev.data.S) : virhe(new Error(ev.data.virhe)); };
  w.onerror = ev => { w.terminate(); virhe(new Error(ev.message || 'laskenta ei käynnistynyt')); };
  w.postMessage(syote, [syote.dem.e.buffer]);
});
(async () => {
  try {
    const [png, meta, bld, areas, links] = await Promise.all([hae('korkeus.png', 'blob'), hae('korkeus.json'), hae('rakennukset.geojson'), hae('kohdealueet.geojson'), hae('yhteydet.geojson')]);
    S = await laske({ dem: await decodeDem(png), corners: meta.kulmat, bld, areas, links });
    buildPanel(); await document.fonts.ready; asetaAsento('vilkaisu'); buildMap();
  } catch (err) { $('load').textContent = 'Kartan lataus epäonnistui: ' + err.message; console.error(err); }
})();
