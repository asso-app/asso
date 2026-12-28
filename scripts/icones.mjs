// Génère les icônes par défaut de l'appli (une pousse blanche sur fond vert) : public/icon-192.png, icon-512.png, icon-maskable-512.png et icon.svg.
// Aucun outil externe : dessin au pixel avec lissage 3x3, encodage PNG avec zlib. À relancer seulement pour changer le dessin.
import fs from 'node:fs';
import zlib from 'node:zlib';

const FOND = [0x2f, 0x48, 0x58], BLANC = [255, 255, 255], CLAIR = [0xa9, 0xc4, 0xd0];

// Formes en coordonnées 0..512. Dessin : trois silhouettes (tête + épaules), celle du centre devant.
const disque = (cx, cy, r) => (x, y) => Math.hypot(x - cx, y - cy) <= r;
const epaules = (cx, bas, rx, ry) => (x, y) => y <= bas && ((x - cx) ** 2) / (rx * rx) + ((y - bas) ** 2) / (ry * ry) <= 1;
const formes = [
  [disque(138, 258, 32), CLAIR], [epaules(138, 392, 70, 66), CLAIR],
  [disque(374, 258, 32), CLAIR], [epaules(374, 392, 70, 66), CLAIR],
  [disque(256, 206, 44), BLANC], [epaules(256, 392, 100, 94), BLANC],
];

function dessiner(taille, { arrondi, echelle }) {
  const px = Buffer.alloc(taille * taille * 4), k = 512 / taille, N = 3;
  for (let j = 0; j < taille; j++) for (let i = 0; i < taille; i++) {
    let r = 0, g = 0, b = 0, a = 0;
    for (let sj = 0; sj < N; sj++) for (let si = 0; si < N; si++) {
      const X = (i + (si + 0.5) / N) * k, Y = (j + (sj + 0.5) / N) * k;
      const dansFond = !arrondi || ((Math.abs(X - 256) <= 256 - 96 || Math.abs(Y - 256) <= 256 - 96) ? true : Math.hypot(Math.abs(X - 256) - (256 - 96), Math.abs(Y - 256) - (256 - 96)) <= 96);
      if (!dansFond) continue;
      let c = FOND;
      const x = 256 + (X - 256) / echelle, y = 256 + (Y - 256) / echelle;     // le dessin rétrécit pour les icônes « maskable »
      for (const [f, col] of formes) if (f(x, y)) c = col;
      r += c[0]; g += c[1]; b += c[2]; a += 255;
    }
    const n = N * N, o = (j * taille + i) * 4;
    if (a > 0) { const m = a / 255; px[o] = r / m; px[o + 1] = g / m; px[o + 2] = b / m; px[o + 3] = Math.round(a / n); }
  }
  return px;
}
function png(taille, px) {
  const brut = Buffer.alloc((taille * 4 + 1) * taille);
  for (let j = 0; j < taille; j++) { brut[j * (taille * 4 + 1)] = 0; px.copy(brut, j * (taille * 4 + 1) + 1, j * taille * 4, (j + 1) * taille * 4); }
  const bloc = (type, data) => { const l = Buffer.alloc(4); l.writeUInt32BE(data.length); const t = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(zlib.crc32(t) >>> 0); return Buffer.concat([l, t, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(taille, 0); ihdr.writeUInt32BE(taille, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), bloc('IHDR', ihdr), bloc('IDAT', zlib.deflateSync(brut, { level: 9 })), bloc('IEND', Buffer.alloc(0))]);
}
fs.mkdirSync('public', { recursive: true });
fs.writeFileSync('public/icon-192.png', png(192, dessiner(192, { arrondi: true, echelle: 1 })));
fs.writeFileSync('public/icon-512.png', png(512, dessiner(512, { arrondi: true, echelle: 1 })));
fs.writeFileSync('public/icon-maskable-512.png', png(512, dessiner(512, { arrondi: false, echelle: 0.72 })));
const sil = (cx, tete, r, rx, ry, col) => `<circle cx="${cx}" cy="${tete}" r="${r}" fill="${col}"/><path d="M${cx - rx} 392A${rx} ${ry} 0 0 1 ${cx + rx} 392Z" fill="${col}"/>`;
fs.writeFileSync('public/icon.svg', `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="96" fill="#2f4858"/>${sil(138, 258, 32, 70, 66, '#a9c4d0')}${sil(374, 258, 32, 70, 66, '#a9c4d0')}${sil(256, 206, 44, 100, 94, '#fff')}</svg>`);
console.log('Icônes écrites dans public/');
