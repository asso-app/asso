import type { TotalCaisse } from '../tresorerie/api';

export interface LigneOperation { caisse_id: string; sens: 'entree' | 'sortie' | string; montant: number; emprunt_id?: string | null; amende_id?: string | null }
export interface VersementCaisse { caisse_id: string; nom: string; couleur: string; type: string; verse: number; recu: number }

/**
 * Ce qu'une membre a versé dans CHAQUE caisse active, y compris celles où elle n'a encore rien versé
 * (une caisse créée hier apparaît donc tout de suite dans sa fiche). Les mouvements d'emprunt et d'amende
 * ont leur propre section. « recu » = ce qui lui est ressorti de la caisse (remise de tontine, retrait d'épargne…).
 */
export function versementsParCaisse(caisses: TotalCaisse[], operations: LigneOperation[]): VersementCaisse[] {
  const verse: Record<string, number> = {}, recu: Record<string, number> = {};
  for (const o of operations) {
    if (o.emprunt_id || o.amende_id) continue;
    const cible = o.sens === 'entree' ? verse : recu;
    cible[o.caisse_id] = (cible[o.caisse_id] ?? 0) + o.montant;
  }
  return caisses.filter((c) => c.type !== 'amendes')
    .map((c) => ({ caisse_id: c.caisse_id, nom: c.nom, couleur: c.couleur, type: c.type, verse: verse[c.caisse_id] ?? 0, recu: recu[c.caisse_id] ?? 0 }));
}

export const libelleRecu = (type: string) => (type === 'tontine' ? 'Remis' : type === 'epargne' ? 'Retiré' : 'Reçu');
