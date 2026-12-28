import { describe, expect, it } from 'vitest';
import { aImporter, analyserMembres, analyserVersements, CHAMPS_MEMBRES, CHAMPS_VERSEMENTS, cleNom, detecterColonnes, lireDate, lireMontant, resumer, type ContexteVersements } from './analyse';

describe('valeurs', () => {
  it('montants à la française', () => {
    expect(lireMontant('25000')).toBe(25000);
    expect(lireMontant('25 000')).toBe(25000);
    expect(lireMontant('25\u00a0000 F')).toBe(25000);
    expect(lireMontant('25.000')).toBe(25000);
    expect(lireMontant('1,500')).toBe(1500);
    expect(lireMontant('2 500,00')).toBe(2500);
    expect(lireMontant('12 FCFA')).toBe(12);
  });
  it('refuse décimales, négatifs et texte', () => {
    for (const x of ['1,5', '12.50', '-500', 'abc', '', '1 2 x']) expect(lireMontant(x)).toBeNull();
  });
  it('dates françaises, ISO et séries Excel', () => {
    expect(lireDate('14/03/2026')).toBe('2026-03-14');
    expect(lireDate('4-3-26')).toBe('2026-03-04');
    expect(lireDate('14.03.2026')).toBe('2026-03-14');
    expect(lireDate('2026-03-14')).toBe('2026-03-14');
    expect(lireDate('2026-03-14T10:00:00')).toBe('2026-03-14');
    expect(lireDate('46095')).toBe('2026-03-14');
  });
  it('refuse les dates impossibles', () => {
    for (const x of ['31/02/2026', '14/13/2026', 'hier', '', '14/03/1850']) expect(lireDate(x)).toBeNull();
  });
  it('compare les noms sans accents, majuscules ni ordre', () => {
    expect(cleNom('Éloïse NGO')).toBe(cleNom('ngo  eloise'));
    expect(cleNom('Marie-Claire Ngo')).toBe(cleNom('ngo marie claire'));
  });
});

describe('colonnes', () => {
  it('reconnaît les en-têtes usuels', () => {
    const m = detecterColonnes(['N°', 'Nom et prénom', 'Téléphone', 'Qualité', "Date d'adhésion"], CHAMPS_MEMBRES);
    expect(m).toMatchObject({ nom: 1, prenom: null, telephone: 2, qualite: 3, date_adhesion: 4 });
  });
  it('nom et prénom séparés ne se confondent pas', () => {
    expect(detecterColonnes(['Prénom', 'Nom', 'Tel'], CHAMPS_MEMBRES)).toMatchObject({ nom: 1, prenom: 0, telephone: 2 });
  });
  it('versements : en-têtes variés', () => {
    expect(detecterColonnes(['Date', 'Membre', 'Rubrique', 'Somme', 'Observations'], CHAMPS_VERSEMENTS)).toMatchObject({ date: 0, nom: 1, caisse: 2, montant: 3, libelle: 4 });
  });
});

describe('import des membres', () => {
  const grille = [
    ['Nom', 'Prénom', 'Tel', 'Qualité', 'Adhésion'],
    ['Ngo', 'Marie', '670 11 22 33', 'membre active', '01/02/2025'],
    ['', '', '', '', ''],
    ['MBARGA', 'Julie', '699445566', '', ''],
    ['Eto', 'Pauline', '', '', '31/02/2025'],
    ['', '', '655555555', '', ''],
    ['Ngo', 'marie', '', '', ''],
    ['Tamba', 'Rose', '670112233', '', ''],
    ['Fouda', 'Ida', '690000000', 'Membre Active', ''],
  ];
  const m = detecterColonnes(grille[0], CHAMPS_MEMBRES);
  const r = analyserMembres(grille, m, { existants: [{ nom: 'Julie Mbarga', telephone: null }], qualites: ['Membre active', 'Membre d’honneur'] });
  it('classe chaque ligne et ignore les lignes vides', () => {
    expect(r.map((x) => [x.ligne, x.statut])).toEqual([[2, 'ok'], [4, 'doublon'], [5, 'erreur'], [6, 'erreur'], [7, 'doublon'], [8, 'doublon'], [9, 'ok']]);
  });
  it('messages clairs', () => {
    expect(r[1].message).toContain('Julie Mbarga');
    expect(r[2].message).toContain('Date d\'adhésion illisible');
    expect(r[3].message).toBe('Nom manquant.');
    expect(r[4].message).toContain('Marie Ngo');            // doublon dans le fichier
    expect(r[5].message).toContain('Marie Ngo');            // même numéro
  });
  it('normalise les valeurs', () => {
    expect(r[0].donnees).toEqual({ nom: 'Marie Ngo', telephone: '670 11 22 33', qualite: 'Membre active', date_adhesion: '2025-02-01' });
    expect(r[6].donnees?.qualite).toBe('Membre active');   // casse alignée sur la liste de l'association
    expect(resumer(r)).toEqual({ ok: 2, doublons: 3, erreurs: 2 });
  });
});

describe('import des versements', () => {
  const ctx: ContexteVersements = {
    membres: [{ id: 'm1', nom: 'Marie Ngo', active: true }, { id: 'm2', nom: 'Julie Mbarga', active: true }, { id: 'm3', nom: 'Anne Eto', active: true }, { id: 'm4', nom: 'Anne Eto', active: false }],
    caisses: [{ id: 'c1', nom: 'Cotisation' }, { id: 'c2', nom: 'Caisse secours' }],
    caisseParDefaut: 'c1', derniereCloture: '2025-12-31',
    existants: [{ date: '2026-03-14', membre_id: 'm1', caisse_id: 'c1', montant: 5000 }],
  };
  const grille = [
    ['Date', 'Membre', 'Caisse', 'Montant', 'Motif'],
    ['14/03/2026', 'Marie Ngo', 'Cotisation', '5 000', ''],       // déjà enregistré
    ['14/03/2026', 'Marie Ngo', 'Cotisation', '5 000', ''],       // 2e identique : nouveau
    ['14/03/2026', 'NGO marie', 'caisse secours', '1000 F', 'secours'],
    ['14/03/2026', 'Inconnue', 'Cotisation', '5000', ''],
    ['14/03/2026', 'Anne Eto', 'Cotisation', '5000', ''],
    ['14/03/2026', 'Julie Mbarga', 'Projet', '5000', ''],
    ['14/03/2026', 'Julie Mbarga', '', '5000', ''],               // caisse par défaut
    ['14/03/2026', 'Julie Mbarga', 'Cotisation', '0', ''],
    ['14/03/2026', 'Julie Mbarga', 'Cotisation', '1,5', ''],
    ['10/12/2025', 'Julie Mbarga', 'Cotisation', '5000', ''],     // exercice clos
    ['14/03/2031', 'Julie Mbarga', 'Cotisation', '5000', ''],     // futur
    ['n’importe', 'Julie Mbarga', 'Cotisation', '5000', ''],
  ];
  const m = detecterColonnes(grille[0], CHAMPS_VERSEMENTS);
  const r = analyserVersements(grille, m, ctx, '2026-06-01');
  it('classe les lignes', () => {
    expect(r.map((x) => x.statut)).toEqual(['doublon', 'ok', 'ok', 'erreur', 'erreur', 'erreur', 'ok', 'erreur', 'erreur', 'erreur', 'erreur', 'erreur']);
  });
  it('explique chaque refus', () => {
    const msg = r.map((x) => x.message ?? '');
    expect(msg[3]).toContain('introuvable');
    expect(msg[4]).toContain('Plusieurs membres');
    expect(msg[5]).toContain('Caisse inconnue');
    expect(msg[7]).toContain('Montant illisible');
    expect(msg[8]).toContain('Montant illisible');
    expect(msg[9]).toContain('clôturé');
    expect(msg[10]).toContain('futur');
    expect(msg[11]).toContain('Date illisible');
  });
  it('une ré-importation ne crée aucun doublon', () => {
    const encore = analyserVersements(grille, m, { ...ctx, existants: [...ctx.existants, { date: '2026-03-14', membre_id: 'm1', caisse_id: 'c1', montant: 5000 }, { date: '2026-03-14', membre_id: 'm1', caisse_id: 'c2', montant: 1000 }, { date: '2026-03-14', membre_id: 'm2', caisse_id: 'c1', montant: 5000 }] }, '2026-06-01');
    expect(resumer(encore).ok).toBe(0);
    expect(aImporter(encore)).toEqual([]);
  });
  it('données prêtes pour la base', () => {
    expect(aImporter(r)[1]).toEqual({ date: '2026-03-14', membre_id: 'm1', caisse_id: 'c2', montant: 1000, libelle: 'secours' });
    expect(aImporter(r)[2]).toMatchObject({ membre_id: 'm2', caisse_id: 'c1', montant: 5000, libelle: null });
  });
});
