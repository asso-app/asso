/**
 * Lecture de fichiers tableur sans dépendance : CSV (« ; », « , » ou tabulation, UTF-8 ou Windows-1252) et Excel .xlsx.
 * Le résultat est toujours une grille de textes ; les dates Excel sont déjà converties en AAAA-MM-JJ.
 */

/** UTF-8 si le fichier en est, sinon Windows-1252 (l'encodage de la plupart des CSV d'Excel en français). */
export function decoder(octets: ArrayBuffer | Uint8Array): string {
  const u = octets instanceof Uint8Array ? octets : new Uint8Array(octets);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(u).replace(/^\uFEFF/, ''); }
  catch { return new TextDecoder('windows-1252').decode(u); }
}

export function parseCsv(texte: string): string[][] {
  const t = texte.replace(/^\uFEFF/, '');
  // Séparateur : le plus fréquent sur la première ligne non vide, hors guillemets
  let dans = false; const compte: Record<string, number> = { ';': 0, ',': 0, '\t': 0 };
  for (const ch of t) {
    if (ch === '"') dans = !dans;
    else if (!dans && ch === '\n') { if (Object.values(compte).some((n) => n > 0)) break; }
    else if (!dans && ch in compte) compte[ch]++;
  }
  const sep = (Object.entries(compte).sort((a, b) => b[1] - a[1])[0]?.[1] ?? 0) > 0 ? Object.entries(compte).sort((a, b) => b[1] - a[1])[0][0] : ';';
  const lignes: string[][] = []; let ligne: string[] = []; let cell = ''; dans = false;
  const finCell = () => { ligne.push(cell.trim()); cell = ''; };
  const finLigne = () => { finCell(); lignes.push(ligne); ligne = []; };
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (dans) {
      if (ch === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else dans = false; } else cell += ch;
    } else if (ch === '"' && cell === '') dans = true;
    else if (ch === sep) finCell();
    else if (ch === '\r') { if (t[i + 1] === '\n') i++; finLigne(); }
    else if (ch === '\n') finLigne();
    else cell += ch;
  }
  if (cell !== '' || ligne.length > 0) finLigne();
  return lignes;
}

// ---------------------------------------------------------------- XLSX (zip + XML)
const u16 = (v: DataView, o: number) => v.getUint16(o, true);
const u32 = (v: DataView, o: number) => v.getUint32(o, true);

/** Fichiers d'une archive zip (méthodes « stocké » et « deflate »). */
export async function lireZip(octets: Uint8Array): Promise<Map<string, Uint8Array>> {
  const v = new DataView(octets.buffer, octets.byteOffset, octets.byteLength);
  let fin = -1;
  for (let i = octets.length - 22; i >= Math.max(0, octets.length - 22 - 65535); i--) if (u32(v, i) === 0x06054b50) { fin = i; break; }
  if (fin < 0) throw new Error('zip');
  const nb = u16(v, fin + 10); let p = u32(v, fin + 16);
  const sortie = new Map<string, Uint8Array>();
  for (let k = 0; k < nb; k++) {
    if (u32(v, p) !== 0x02014b50) throw new Error('zip');
    const methode = u16(v, p + 10), taille = u32(v, p + 20), ln = u16(v, p + 28), le = u16(v, p + 30), lc = u16(v, p + 32), local = u32(v, p + 42);
    const nom = new TextDecoder().decode(octets.subarray(p + 46, p + 46 + ln));
    const debut = local + 30 + u16(v, local + 26) + u16(v, local + 28);
    const brut = octets.subarray(debut, debut + taille);
    if (/^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|styles\.xml|worksheets\/[^/]+\.xml)$/.test(nom)) {
      if (methode === 0) sortie.set(nom, brut);
      else if (methode === 8) sortie.set(nom, new Uint8Array(await new Response(new Blob([brut as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()));
    }
    p += 46 + ln + le + lc;
  }
  return sortie;
}

const entites = (s: string) => s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e: string) => {
  if (e[0] === '#') return String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
  return ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" } as Record<string, string>)[e.toLowerCase()];
});
const textes = (xml: string) => [...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => entites(m[1])).join('');
const utf8 = (u: Uint8Array | undefined) => (u ? new TextDecoder('utf-8').decode(u).replace(/^\uFEFF/, '') : '');

const FORMATS_DATE = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 45, 46, 47, 50, 51, 52, 53, 54, 55, 56, 57, 58]);
function stylesDates(xml: string): Set<number> {
  const perso = new Map<number, string>();
  for (const m of xml.matchAll(/<numFmt\b[^>]*numFmtId="(\d+)"[^>]*formatCode="([^"]*)"/g)) perso.set(Number(m[1]), entites(m[2]));
  const cellXfs = xml.match(/<cellXfs\b[\s\S]*?<\/cellXfs>/)?.[0] ?? '';
  const dates = new Set<number>(); let i = 0;
  for (const m of cellXfs.matchAll(/<xf\b[^>]*?numFmtId="(\d+)"/g)) {
    const id = Number(m[1]); const code = (perso.get(id) ?? '').replace(/"[^"]*"|\[[^\]]*\]|\\./g, '');
    if (FORMATS_DATE.has(id) || (perso.has(id) && /[dmy]/i.test(code) && !/^[0#?.,%\s]*$/.test(code))) dates.add(i);
    i++;
  }
  return dates;
}
const serieVersIso = (n: number) => new Date(Date.UTC(1899, 11, 30) + Math.floor(n) * 86_400_000).toISOString().slice(0, 10);
const colonne = (ref: string) => [...ref.replace(/\d+/g, '')].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;

export async function lireXlsx(octets: Uint8Array): Promise<string[][]> {
  const zip = await lireZip(octets);
  let feuille = 'xl/worksheets/sheet1.xml';
  const classeur = utf8(zip.get('xl/workbook.xml')), rels = utf8(zip.get('xl/_rels/workbook.xml.rels'));
  const rid = classeur.match(/<sheet\b[^>]*r:id="([^"]+)"/)?.[1];
  if (rid) {
    const cible = [...rels.matchAll(/<Relationship\b[^>]*>/g)].map((m) => m[0]).find((r) => new RegExp(`Id="${rid}"`).test(r))?.match(/Target="([^"]+)"/)?.[1];
    if (cible) feuille = cible.startsWith('/') ? cible.slice(1) : `xl/${cible.replace(/^\.\//, '')}`;
  }
  if (!zip.has(feuille)) feuille = [...zip.keys()].filter((k) => k.startsWith('xl/worksheets/')).sort()[0];
  if (!feuille) throw new Error('feuille');
  const partages = [...utf8(zip.get('xl/sharedStrings.xml')).matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)].map((m) => textes(m[1]));
  const dates = stylesDates(utf8(zip.get('xl/styles.xml')));
  const grille: string[][] = [];
  for (const m of utf8(zip.get(feuille)).matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
    const attrs = m[1], corps = m[2] ?? '';
    const ref = attrs.match(/\br="([A-Z]+)(\d+)"/); if (!ref) continue;
    const type = attrs.match(/\bt="([^"]+)"/)?.[1], style = Number(attrs.match(/\bs="(\d+)"/)?.[1] ?? -1);
    const v = corps.match(/<v>([\s\S]*?)<\/v>/)?.[1];
    let val = '';
    if (type === 's') val = partages[Number(v)] ?? '';
    else if (type === 'inlineStr') val = textes(corps);
    else if (type === 'str') val = entites(v ?? '');
    else if (type === 'b') val = v === '1' ? 'oui' : 'non';
    else if (type === 'e' || v === undefined) val = '';
    else val = dates.has(style) && /^\d+(\.\d+)?$/.test(v) ? serieVersIso(Number(v)) : v;
    const l = Number(ref[2]) - 1, c = colonne(ref[1] + '1');
    while (grille.length <= l) grille.push([]);
    while (grille[l].length <= c) grille[l].push('');
    grille[l][c] = val.trim();
  }
  return grille;
}

/** Lit un fichier choisi par l'utilisatrice : .xlsx, .csv, .txt. Les anciens .xls sont refusés avec un message clair. */
export async function lireFichier(f: File): Promise<string[][]> {
  const octets = new Uint8Array(await f.arrayBuffer());
  const zip = octets[0] === 0x50 && octets[1] === 0x4b;
  if (octets[0] === 0xd0 && octets[1] === 0xcf) throw new Error("Ce fichier est un ancien format Excel (.xls). Ouvrez-le dans Excel puis « Enregistrer sous » : « Classeur Excel (.xlsx) » ou « CSV ».");
  if (zip) {
    try { return await lireXlsx(octets); }
    catch { throw new Error("Ce fichier Excel n'a pas pu être lu. Enregistrez-le de nouveau en .xlsx ou en CSV."); }
  }
  return parseCsv(decoder(octets));
}
