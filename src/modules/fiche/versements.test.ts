import { describe, expect, it } from 'vitest';
import { libelleRecu, versementsParCaisse } from './versements';
import type { TotalCaisse } from '../tresorerie/api';

const caisse = (id: string, nom: string, type: TotalCaisse['type'] = 'simple'): TotalCaisse => ({ caisse_id: id, nom, type, couleur: '#000000', entrees: 0, sorties: 0, solde: 0 });

describe('versements par caisse (fiche membre)', () => {
  const caisses = [caisse('c1', 'Cotisation', 'tontine'), caisse('c2', 'Projet social'), caisse('c3', 'Amendes', 'amendes')];
  it('une caisse neuve sans versement apparaît à 0', () => {
    const v = versementsParCaisse(caisses, [{ caisse_id: 'c1', sens: 'entree', montant: 5000 }]);
    expect(v.map((x) => [x.nom, x.verse])).toEqual([['Cotisation', 5000], ['Projet social', 0]]);
  });
  it('additionne les entrées et sépare ce qui est ressorti', () => {
    const v = versementsParCaisse(caisses, [
      { caisse_id: 'c1', sens: 'entree', montant: 5000 }, { caisse_id: 'c1', sens: 'entree', montant: 5000 }, { caisse_id: 'c1', sens: 'sortie', montant: 40000 },
    ]);
    expect(v[0]).toMatchObject({ verse: 10000, recu: 40000 });
  });
  it('ignore les mouvements d’emprunt et d’amende et la caisse des amendes', () => {
    const v = versementsParCaisse(caisses, [
      { caisse_id: 'c2', sens: 'entree', montant: 1000, emprunt_id: 'e1' }, { caisse_id: 'c3', sens: 'entree', montant: 500, amende_id: 'a1' },
    ]);
    expect(v.find((x) => x.nom === 'Projet social')?.verse).toBe(0);
    expect(v.some((x) => x.nom === 'Amendes')).toBe(false);
  });
  it('libellés de sortie selon le type', () => {
    expect([libelleRecu('tontine'), libelleRecu('epargne'), libelleRecu('simple')]).toEqual(['Remis', 'Retiré', 'Reçu']);
  });
});
