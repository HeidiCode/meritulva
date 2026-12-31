// Tulvamallin laskenta. Ajetaan taustasäikeessä (Web Worker), jotta sivu ei jumitu latauksen aikana.
// Saa korkeusmallin ja aineistot app.js:ltä, palauttaa tulvatäytön, rakennusten tasot, alueet ja rantaviivan.
'use strict';
const ALUE_OSUUS = 0.10, ALUE_MIN = 3; // korkeus, jolla meri "alkaa ulottua" alueen rakennuksiin: 10 % rakennuksista, vähintään 3

onmessage = ev => {
  try {
    const { dem, corners, bld, areas, links } = ev.data;
    const S = prepare(dem, corners, bld, areas, links);
    S.ranta = shoreline(S);
    postMessage({ S }, [S.e.buffer, S.fill.buffer, S.sea.buffer]);
  } catch (err) { postMessage({ virhe: err.message }); }
};

function prepare(dem, corners, bld, areas, links) {
  const { w, h, e } = dem, n = w * h;
  const west = Math.min(corners[0][0], corners[3][0]), east = Math.max(corners[1][0], corners[2][0]);
  const north = Math.max(corners[0][1], corners[1][1]), south = Math.min(corners[2][1], corners[3][1]);
  const toPx = (lon, lat) => [(lon - west) / (east - west) * w, (north - lat) / (north - south) * h];

  // Meri: arvon 0 pikselit, jotka ovat yhteydessä kuvan reunaan
  const sea = new Uint8Array(n), st = [];
  const seedIf = i => { if (!sea[i] && e[i] === 0) { sea[i] = 1; st.push(i); } };
  for (let x = 0; x < w; x++) { seedIf(x); seedIf((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { seedIf(y * w); seedIf(y * w + w - 1); }
  while (st.length) {
    const i = st.pop(), x = i % w;
    if (x > 0) seedIf(i - 1); if (x < w - 1) seedIf(i + 1); if (i >= w) seedIf(i - w); if (i < n - w) seedIf(i + w);
  }
  // Käsin piirretyt yhteydet (sillat, rummut): poltetaan korkeuteen 0 vain tulvatäyttöä varten
  const eF = e.slice(), linkFeats = [];
  for (const f of links?.features || []) {
    const g = f.geometry; if (!g) continue;
    const lines = g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : [];
    if (!lines.length) continue; linkFeats.push({ type: 'Feature', geometry: g, properties: {} });
    for (const ln of lines) for (let k = 1; k < ln.length; k++) {
      const [ax, ay] = toPx(ln[k - 1][0], ln[k - 1][1]), [bx, by] = toPx(ln[k][0], ln[k][1]);
      const steps = Math.ceil(Math.hypot(bx - ax, by - ay) * 2) + 1;
      for (let t = 0; t <= steps; t++) {
        const px = Math.floor(ax + (bx - ax) * t / steps), py = Math.floor(ay + (by - ay) * t / steps);
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const x = px + dx, y = py + dy; if (x >= 0 && y >= 0 && x < w && y < h) eF[y * w + x] = 0;
        }
      }
    }
  }
  // Tulvatäyttö (priority flood): pienin vedenkorkeus, jolla pikseli saa pintayhteyden mereen
  const fill = new Uint8Array(n).fill(255), done = new Uint8Array(n);
  const buckets = Array.from({ length: 256 }, () => []);
  for (let i = 0; i < n; i++) if (sea[i]) { fill[i] = 0; buckets[0].push(i); done[i] = 1; }
  if (!buckets[0].length) for (let x = 0; x < w; x++) { const i = (h - 1) * w + x; fill[i] = e[i]; buckets[e[i]].push(i); done[i] = 1; }
  for (let b = 0; b < 256; b++) {
    const q = buckets[b];
    while (q.length) {
      const i = q.pop(), x = i % w;
      const nb = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i >= w ? i - w : -1, i < n - w ? i + w : -1];
      for (const j of nb) {
        if (j < 0 || done[j]) continue;
        done[j] = 1; const f = Math.max(b, eF[j]); fill[j] = f; buckets[f].push(j);
      }
    }
  }
  // Rakennukset: alin korkeus ja yhteystaso
  const feats = [];
  bld.features.forEach((f, k) => {
    const rings = polys(f.geometry); if (!rings.length) return;
    let minE = 255, minF = 255, cx = 0, cy = 0, cnt = 0, bb = bbox(rings);
    const [x0, y0] = toPx(bb[0], bb[3]), [x1, y1] = toPx(bb[2], bb[1]);
    for (let y = Math.max(0, Math.floor(y0)); y <= Math.min(h - 1, Math.floor(y1)); y++)
      for (let x = Math.max(0, Math.floor(x0)); x <= Math.min(w - 1, Math.floor(x1)); x++) {
        const lon = west + (x + .5) / w * (east - west), lat = north - (y + .5) / h * (north - south);
        if (!inPolys(lon, lat, rings)) continue;
        const i = y * w + x; minE = Math.min(minE, e[i]); minF = Math.min(minF, fill[i]);
      }
    const c = centroid(rings);
    if (c[0] < west || c[0] > east || c[1] < south || c[1] > north) return; // korkeusmallin ulkopuolella
    if (minF === 255) { const [px, py] = toPx(c[0], c[1]); const i = clampI(px, py, w, h); minE = e[i]; minF = fill[i]; }
    const z = Number.isFinite(+f.properties?.z_min) && f.properties?.z_min !== null ? +f.properties.z_min : minE / 50;
    const conn = Math.max(z, minF / 50);
    feats.push({ type: 'Feature', id: k, geometry: f.geometry, properties: { z_min: z, _conn: minF >= 255 ? 99 : conn, _lon: c[0], _lat: c[1] } });
  });
  // Lisätietoalueet
  const areaList = (areas?.features || []).map((f, i) => {
    const rings = polys(f.geometry);
    const inside = feats.filter(b => inPolys(b.properties._lon, b.properties._lat, rings)).map(b => b.properties._conn).sort((a, b) => a - b);
    let trig = null;
    if (inside.length) { const k = Math.max(ALUE_MIN, Math.ceil(inside.length * ALUE_OSUUS)); trig = inside.length >= k ? inside[k - 1] : null; }
    if (trig !== null && trig > 50) trig = null;
    return { i, inside, nimi: f.properties?.nimi || 'Nimetön alue', kuvaus: f.properties?.kuvaus || '', kuva: /^data\/[\w.-]+\.(jpe?g|png|webp)$/i.test(f.properties?.kuva || '') ? f.properties.kuva : '', kuvateksti: f.properties?.kuvateksti || '', kuvalahde: f.properties?.kuvalahde || '', trig, rings, bb: bbox(rings), c: centroid(rings), feat: { type: 'Feature', id: i, geometry: f.geometry, properties: { i } } };
  });
  return { w, h, e, fill, sea, linkFeats, corners: [[west, north], [east, north], [east, south], [west, south]], bounds: [[west, south], [east, north]], feats, areaList };
}
function polys(g) { if (!g) return []; if (g.type === 'Polygon') return [g.coordinates]; if (g.type === 'MultiPolygon') return g.coordinates; return []; }
function bbox(ps) { let a = 1e9, b = 1e9, c = -1e9, d = -1e9; ps.forEach(p => p[0].forEach(([x, y]) => { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y); })); return [a, b, c, d]; }
function centroid(ps) { const r = ps[0][0]; let x = 0, y = 0; r.forEach(p => { x += p[0]; y += p[1]; }); return [x / r.length, y / r.length]; }
function inRing(x, y, r) { let o = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, yi] = r[i], [xj, yj] = r[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) o = !o; } return o; }
function inPolys(x, y, ps) { return ps.some(p => inRing(x, y, p[0]) && !p.slice(1).some(hh => inRing(x, y, hh))); }
function clampI(px, py, w, h) { return Math.min(h - 1, Math.max(0, Math.floor(py))) * w + Math.min(w - 1, Math.max(0, Math.floor(px))); }

// Nykyinen rantaviiva: marching squares meren reunasta, ketjutettuna viivoiksi
function shoreline(S) {
  const { w, h, sea, corners } = S, [[west, north], , [east, south]] = corners;
  const lon = x => west + (x + .5) / w * (east - west), lat = y => north - (y + .5) / h * (north - south);
  const M = (x, y) => sea[y * w + x] ? 1 : 0, segs = [];
  // reunapisteet ruudun (x,y)-(x+1,y+1) sivujen keskellä
  const T = (x, y) => [x + .5, y], R = (x, y) => [x + 1, y + .5], B = (x, y) => [x + .5, y + 1], L = (x, y) => [x, y + .5];
  const tab = { 1: [[L, T]], 2: [[T, R]], 3: [[L, R]], 4: [[R, B]], 5: [[L, T], [R, B]], 6: [[T, B]], 7: [[L, B]], 8: [[B, L]], 9: [[T, B]], 10: [[T, R], [B, L]], 11: [[R, B]], 12: [[R, L]], 13: [[T, R]], 14: [[L, T]] };
  for (let y = 0; y < h - 1; y++) for (let x = 0; x < w - 1; x++) {
    const c = M(x, y) | M(x + 1, y) << 1 | M(x + 1, y + 1) << 2 | M(x, y + 1) << 3;
    if (c === 0 || c === 15) continue;
    tab[c].forEach(([a, b]) => segs.push([a(x, y), b(x, y)]));
  }
  // ketjutus
  const key = p => p[0] * 2 + ',' + p[1] * 2, ends = new Map(), used = new Uint8Array(segs.length);
  segs.forEach((g, i) => g.forEach(p => { const k = key(p); (ends.get(k) || ends.set(k, []).get(k)).push(i); }));
  const lines = [];
  for (let i = 0; i < segs.length; i++) {
    if (used[i]) continue; used[i] = 1;
    const pts = [segs[i][0], segs[i][1]];
    for (const dir of [1, 0]) {
      for (;;) {
        const end = dir ? pts[pts.length - 1] : pts[0];
        const j = (ends.get(key(end)) || []).find(k => !used[k]); if (j === undefined) break;
        used[j] = 1; const g = segs[j], nx = key(g[0]) === key(end) ? g[1] : g[0];
        dir ? pts.push(nx) : pts.unshift(nx);
      }
    }
    if (pts.length > 3) lines.push(pts.map(([x, y]) => [lon(x - .5), lat(y - .5)]));
  }
  return { type: 'Feature', properties: {}, geometry: { type: 'MultiLineString', coordinates: lines } };
}
