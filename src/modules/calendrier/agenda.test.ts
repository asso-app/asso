import { describe, expect, it } from 'vitest';
import { construireAgenda, occurrences, rappelsProches, SOURCES_VIDES, type Evenement } from './agenda';
import { aujourdHui, quand } from './dates';
import { agendaIcs, messageRappel } from './rappels';

const ev = (p: Partial<Evenement> = {}): Evenement => ({ id: 'e1', titre: 'Séance', genre: 'seance', date: '2027-01-09', heure: '15:00', lieu: 'Okong', note: null, repetition: 'aucune', fin_repetition: null, exceptions: [], ...p });

describe('occurrences', () => {
  it('un rendez-vous unique', () => {
    expect(occurrences(ev(), '2027-01-01', '2027-12-31')).toEqual(['2027-01-09']);
    expect(occurrences(ev(), '2027-01-10', '2027-12-31')).toEqual([]);
  });
  it('chaque semaine et tous les 15 jours, en commençant au bon endroit', () => {
    expect(occurrences(ev({ repetition: 'hebdo' }), '2027-01-20', '2027-02-03')).toEqual(['2027-01-23', '2027-01-30']);
    expect(occurrences(ev({ repetition: 'quinzaine' }), '2027-01-01', '2027-02-10')).toEqual(['2027-01-09', '2027-01-23', '2027-02-06']);
  });
  it('chaque mois, avec les fins de mois courtes', () => {
    expect(occurrences(ev({ date: '2027-01-31', repetition: 'mensuelle' }), '2027-01-01', '2027-04-30')).toEqual(['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30']);
    expect(occurrences(ev({ date: '2026-11-15', repetition: 'mensuelle' }), '2027-01-01', '2027-02-28')).toEqual(['2027-01-15', '2027-02-15']);
  });
  it('respecte la fin de série et les dates écartées', () => {
    expect(occurrences(ev({ repetition: 'hebdo', fin_repetition: '2027-01-23', exceptions: ['2027-01-16'] }), '2027-01-01', '2027-12-31')).toEqual(['2027-01-09', '2027-01-23']);
  });
});

describe('agenda', () => {
  const auJour = '2027-01-05';
  const sources = {
    ...SOURCES_VIDES,
    evenements: [ev({ repetition: 'mensuelle' })],
    tours: [{ rang: 2, nom: 'Julie', date_prevue: '2027-01-12', statut: 'a_venir', caisse: 'Tontine' }, { rang: 1, nom: 'Marie', date_prevue: '2026-12-01', statut: 'servie', caisse: 'Tontine' }],
    emprunts: [{ id: 'm1', nom: 'Dora', reste: 3000, date_limite: '2026-12-20', statut: 'en_cours' as const }, { id: 'm2', nom: 'Rose', reste: 0, date_limite: '2026-12-20', statut: 'rembourse' as const }],
    projets: [{ id: 'p1', titre: 'Puits', echeance: '2027-03-01', statut: 'en_cours' as const }, { id: 'p2', titre: 'Fini', echeance: '2026-01-01', statut: 'termine' as const }],
    etapes: [{ id: 'd1', titre: 'Déclaration', dossier: 'Préfecture', echeance: '2027-01-06', fait: false }, { id: 'd2', titre: 'Statuts', dossier: null, echeance: '2026-06-01', fait: true }],
    exercice: { numero: 2, date_fin_prevue: '2027-03-31' },
    objectifs: [{ id: 'c1', nom: 'Projet social', objectif: 100000, objectif_date: '2027-02-01', solde: 40000 }],
  };
  const items = construireAgenda(sources, auJour, 120, (n) => `${n} F`);
  it('trie : le retard d’abord, puis par date', () => {
    expect(items.map((i) => i.cle)).toEqual(['emprunt:m1', 'demarche:d1', 'ev:e1:2027-01-09', 'tour:Tontine:2', 'objectif:c1', 'ev:e1:2027-02-09', 'projet:p1', 'ev:e1:2027-03-09', 'exercice:2', 'ev:e1:2027-04-09']);
    expect(items[0].retard).toBe(true);
    expect(items.filter((i) => i.retard)).toHaveLength(1);
  });
  it('ignore ce qui est fait, remboursé, servi ou terminé', () => {
    const cles = items.map((i) => i.cle);
    for (const absent of ['emprunt:m2', 'demarche:d2', 'projet:p2']) expect(cles).not.toContain(absent);
    expect(cles.some((c) => c.startsWith('tour:Tontine:1'))).toBe(false);
  });
  it('un objectif atteint n’apparaît plus ; la jauge manquante est écrite', () => {
    expect(construireAgenda({ ...SOURCES_VIDES, objectifs: [{ id: 'c', nom: 'X', objectif: 10, objectif_date: '2027-02-01', solde: 10 }] }, auJour)).toEqual([]);
    expect(items.find((i) => i.cle === 'objectif:c1')?.detail).toBe('Il manque 60000 F');
  });
  it('un rendez-vous passé disparaît, hors horizon aussi', () => {
    expect(construireAgenda({ ...SOURCES_VIDES, evenements: [ev({ date: '2026-12-01' })] }, auJour)).toEqual([]);
    expect(construireAgenda({ ...SOURCES_VIDES, projets: [{ id: 'z', titre: 'Loin', echeance: '2028-01-01', statut: 'idee' }] }, auJour, 30)).toEqual([]);
  });
  it('rappels : retard + 7 prochains jours', () => {
    expect(rappelsProches(items, auJour, 7).map((i) => i.cle)).toEqual(['emprunt:m1', 'demarche:d1', 'ev:e1:2027-01-09', 'tour:Tontine:2']);
  });
});

describe('fin de mandat du bureau', () => {
  const auJour = '2027-01-05';
  const avec = (fin: string) => construireAgenda({ ...SOURCES_VIDES, mandat: { fin } }, auJour);
  it('apparaît dans l’agenda à sa date', () => {
    const i = avec('2027-03-01');
    expect(i).toHaveLength(1);
    expect(i[0]).toMatchObject({ categorie: 'mandat', titre: 'Fin du mandat du bureau', date: '2027-03-01', retard: false });
  });
  it('reste en retard tant que le bureau n’a pas été renouvelé', () => {
    const i = avec('2026-12-01');
    expect(i[0].retard).toBe(true);
  });
  it('est annoncée 60 jours à l’avance (les autres rendez-vous : 7 jours)', () => {
    expect(rappelsProches(avec('2027-03-01'), auJour)).toHaveLength(1);        // 55 jours
    expect(rappelsProches(avec('2027-04-15'), auJour)).toHaveLength(0);        // 100 jours
    const autre = construireAgenda({ ...SOURCES_VIDES, evenements: [ev({ date: '2027-02-01' })] }, auJour);
    expect(rappelsProches(autre, auJour)).toHaveLength(0);                       // 27 jours : trop tôt pour une séance
  });
  it('rien quand le mandat n’est pas renseigné', () => {
    expect(construireAgenda(SOURCES_VIDES, auJour)).toEqual([]);
  });
});

describe('dates et messages', () => {
  it('dit quand', () => {
    expect(quand('2027-01-05', '2027-01-05')).toBe("aujourd'hui");
    expect(quand('2027-01-06', '2027-01-05')).toBe('demain');
    expect(quand('2027-01-09', '2027-01-05')).toBe('dans 4 jours');
    expect(quand('2027-01-03', '2027-01-05')).toBe('en retard de 2 jours');
  });
  it('la date du jour suit l’horloge locale', () => {
    expect(aujourdHui(new Date(2027, 0, 5, 23, 30))).toBe('2027-01-05');
  });
  it('message de rappel WhatsApp', () => {
    const m = messageRappel('Graines d’avenir', { titre: 'Séance', date: '2027-01-09', heure: '15:00', lieu: 'Okong', detail: 'Okong' }, '2027-01-08');
    expect(m).toContain('*demain*, samedi 9 janvier à 15 h, Okong.');
    expect(m).not.toMatch(/Okong\n/);
  });
  it('fichier agenda valide, avec accents, virgules et journée entière', () => {
    const [a, b] = construireAgenda({ ...SOURCES_VIDES, evenements: [ev({ titre: 'Fête, danse; chants', lieu: null, heure: '23:00' })], projets: [{ id: 'p', titre: 'Puits', echeance: '2027-01-20', statut: 'idee' }] }, '2027-01-05');
    const ics = agendaIcs([a, b], 'Graines d’avenir', new Date('2027-01-05T10:00:00Z'));
    expect(ics.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(ics).toContain('SUMMARY:Fête\\, danse\\; chants');
    expect(ics).toContain('DTSTART:20270109T230000');
    expect(ics).toContain('DTEND:20270110T010000');           // passe minuit
    expect(ics).toContain('DTSTART;VALUE=DATE:20270120');
    expect(ics).toContain('DTEND;VALUE=DATE:20270121');
    expect(ics.split('\r\n').every((l) => l.length <= 75)).toBe(true);
    expect((ics.match(/BEGIN:VEVENT/g) ?? []).length).toBe(2);
  });
});
