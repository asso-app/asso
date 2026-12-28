import { describe, expect, it } from 'vitest';
import type { FinancesSeance, LignePresence, Rapport } from './api';
import { tauxPresence } from './api';
import { texteWhatsApp } from './rapportTexte';

const rapport: Rapport = { id: '1', date: '2026-03-14', lieu: 'Okong', presidee_par: 'Marie', redige_par: 'Pauline', ordre_du_jour: 'Cotisations', deroulement: null, decisions: 'Acheter 20 chaises', divers: '', prochaine_seance: '11 avril' };
const pres: LignePresence[] = [
  { membre_id: 'a', nom: 'Marie', statut: 'presente' }, { membre_id: 'b', nom: 'Julie', statut: 'excusee' }, { membre_id: 'c', nom: 'Pauline', statut: 'presente' }, { membre_id: 'd', nom: 'Rose', statut: 'absente' },
];
const fin: FinancesSeance = { collecte: [{ caisse_id: '1', nom: 'Cotisation', couleur: '#000', total: 100000 }, { caisse_id: '2', nom: 'Caisse secours', couleur: '#000', total: 20000 }], total_collecte: 120000, remise: { rang: 3, nom: 'Julie', montant: 100000, caisse: 'Cotisation' }, sorties: [], total_sorties: 0 };

describe('texte WhatsApp', () => {
  const t = texteWhatsApp('Graines d’avenir', rapport, pres, fin, 'FCFA');
  it('reprend l’entête, la présence et les montants exacts', () => {
    expect(t).toContain('*Graines d’avenir — Rapport de séance*');
    expect(t).toContain('*Présences* (2/4 · 50 %)');
    expect(t).toContain('Excusée : Julie');
    expect(t).toContain('Total collecté : 120\u00a0000\u00a0F');
    expect(t).toContain('Remis à Julie (rang 3) : 100\u00a0000\u00a0F');
  });
  it('omet les sections vides (déroulement, divers) mais garde les autres', () => {
    expect(t).not.toContain('Déroulement');
    expect(t).not.toContain('Divers');
    expect(t).toContain('*Décisions et résolutions*\nAcheter 20 chaises');
    expect(t).toContain('*Prochaine séance*\n11 avril');
  });
  it('sans pointage ni finances : pas de sections inutiles', () => {
    const s = texteWhatsApp('X', rapport, [], null, 'FCFA');
    expect(s).not.toContain('Présences');
    expect(s).not.toContain('Finances');
  });
  it('taux de présence', () => { expect(tauxPresence(2, 4)).toBe(50); expect(tauxPresence(0, 0)).toBeNull(); });
});
