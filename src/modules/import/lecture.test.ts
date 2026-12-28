import { describe, expect, it } from 'vitest';
import { decoder, lireXlsx, parseCsv } from './lecture';

describe('CSV', () => {
  it('lit le format Excel français (« ; », BOM, guillemets, fins de ligne Windows)', () => {
    const t = '\uFEFFNom;Montant\r\n"Ngo; Marie";"5 000"\r\n"Dit ""Mimi""";1000\r\n';
    expect(parseCsv(t)).toEqual([['Nom', 'Montant'], ['Ngo; Marie', '5 000'], ['Dit "Mimi"', '1000']]);
  });
  it('devine la virgule et la tabulation', () => {
    expect(parseCsv('a,b,c\n1,2,3')).toEqual([['a', 'b', 'c'], ['1', '2', '3']]);
    expect(parseCsv('a\tb\n1\t2\n')).toEqual([['a', 'b'], ['1', '2']]);
  });
  it('garde les retours à la ligne entre guillemets et les lignes vides', () => {
    expect(parseCsv('a;b\n"x\ny";2\n\n3;4')).toEqual([['a', 'b'], ['x\ny', '2'], [''], ['3', '4']]);
  });
  it('une virgule décimale ne casse pas un fichier à « ; »', () => {
    expect(parseCsv('Montant;Nom\n2 500,50;Marie')[1]).toEqual(['2 500,50', 'Marie']);
  });
});

describe('encodage', () => {
  it('UTF-8, avec ou sans BOM', () => {
    expect(decoder(new TextEncoder().encode('Éloïse'))).toBe('Éloïse');
    expect(decoder(new Uint8Array([0xef, 0xbb, 0xbf, 0x41]))).toBe('A');
  });
  it('Windows-1252 quand ce n’est pas de l’UTF-8', () => {
    expect(decoder(new Uint8Array([0x45, 0x6c, 0x6f, 0xef, 0x73, 0x65, 0x20, 0xe9]))).toBe('Eloïse é');
  });
});

// ---- Mini classeur .xlsx fabriqué à la main (zip « stocké » et « deflate »)
const enc = new TextEncoder();
async function deflate(b: Uint8Array) { return new Uint8Array(await new Response(new Blob([b as BlobPart]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer()); }
async function zip(fichiers: Record<string, string>, compresser: boolean): Promise<Uint8Array> {
  const parts: Uint8Array[] = [], centre: Uint8Array[] = []; let pos = 0;
  for (const [nom, texte] of Object.entries(fichiers)) {
    const brut = enc.encode(texte), data = compresser ? await deflate(brut) : brut, n = enc.encode(nom);
    const loc = new Uint8Array(30 + n.length); const dv = new DataView(loc.buffer);
    dv.setUint32(0, 0x04034b50, true); dv.setUint16(8, compresser ? 8 : 0, true); dv.setUint32(18, data.length, true); dv.setUint32(22, brut.length, true); dv.setUint16(26, n.length, true); loc.set(n, 30);
    const cd = new Uint8Array(46 + n.length); const cv = new DataView(cd.buffer);
    cv.setUint32(0, 0x02014b50, true); cv.setUint16(10, compresser ? 8 : 0, true); cv.setUint32(20, data.length, true); cv.setUint32(24, brut.length, true); cv.setUint16(28, n.length, true); cv.setUint32(42, pos, true); cd.set(n, 46);
    parts.push(loc, data); centre.push(cd); pos += loc.length + data.length;
  }
  const taille = centre.reduce((s, c) => s + c.length, 0);
  const fin = new Uint8Array(22); const fv = new DataView(fin.buffer);
  fv.setUint32(0, 0x06054b50, true); fv.setUint16(8, centre.length, true); fv.setUint16(10, centre.length, true); fv.setUint32(12, taille, true); fv.setUint32(16, pos, true);
  const tout = new Uint8Array(pos + taille + 22); let o = 0; for (const p of [...parts, ...centre, fin]) { tout.set(p, o); o += p.length; }
  return tout;
}
const classeur = {
  'xl/workbook.xml': '<workbook><sheets><sheet name="Membres" sheetId="1" r:id="rId2"/></sheets></workbook>',
  'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="worksheets/sheet2.xml"/></Relationships>',
  'xl/sharedStrings.xml': '<sst><si><t>Nom</t></si><si><t>Date</t></si><si><t>Montant</t></si><si><r><t>Éloïse </t></r><r><t>N&amp;go</t></r></si></sst>',
  'xl/styles.xml': '<styleSheet><numFmts count="1"><numFmt numFmtId="164" formatCode="dd\\/mm\\/yyyy"/></numFmts><cellXfs count="3"><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="164"/></cellXfs></styleSheet>',
  'xl/worksheets/sheet1.xml': '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>MAUVAISE FEUILLE</t></is></c></row></sheetData></worksheet>',
  'xl/worksheets/sheet2.xml': '<worksheet><sheetData>'
    + '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c></row>'
    + '<row r="3"><c r="A3" t="s"><v>3</v></c><c r="B3" s="1"><v>46095</v></c><c r="C3"><v>5000</v></c></row>'
    + '<row r="4"><c r="A4" t="inlineStr"><is><t>Julie</t></is></c><c r="B4" s="2"><v>46096</v></c><c r="D4" t="str"><v>x &lt; y</v></c></row>'
    + '</sheetData></worksheet>',
};
const attendu = [['Nom', 'Date', 'Montant'], [], ['Éloïse N&go', '2026-03-14', '5000'], ['Julie', '2026-03-15', '', 'x < y']];

describe('Excel .xlsx', () => {
  it('lit la bonne feuille, les textes partagés, les dates et les entités (zip compressé)', async () => {
    expect(await lireXlsx(await zip(classeur, true))).toEqual(attendu);
  });
  it('lit aussi un zip non compressé', async () => {
    expect(await lireXlsx(await zip(classeur, false))).toEqual(attendu);
  });
  it('refuse proprement un fichier qui n’est pas un zip', async () => {
    await expect(lireXlsx(enc.encode('pas un zip du tout, vraiment pas'))).rejects.toThrow();
  });
});
