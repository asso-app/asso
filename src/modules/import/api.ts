import type { SupabaseClient } from '@supabase/supabase-js';
import { traduire } from '../association/api';
import type { Caisse } from '../association/types';
import { listerExercices } from '../exercice/api';
import { listerMembres } from '../membres/api';
import type { ContexteVersements, MembreImporte, VersementImporte } from './analyse';

export const MAX_LIGNES = 2000;

/** Ajoute toutes les membres d'un coup : tout passe ou rien (la limite de la formule est vérifiée par la base). */
export async function importerMembres(c: SupabaseClient, assocId: string, l: MembreImporte[]): Promise<number> {
  const { data, error } = await c.from('membres').insert(l.map((m) => ({ ...m, association_id: assocId, active: true, role_bureau: null, acces_bureau: false }))).select('id');
  if (error) throw traduire(error);
  return data?.length ?? 0;
}

/** Ajoute tous les versements d'un coup : une seule requête, donc tout passe ou rien. */
export async function importerVersements(c: SupabaseClient, assocId: string, l: VersementImporte[], fichier: string): Promise<number> {
  const { data, error } = await c.from('operations').insert(l.map((v) => ({ association_id: assocId, date: v.date, caisse_id: v.caisse_id, sens: 'entree', membre_id: v.membre_id, montant: v.montant, libelle: v.libelle ?? `Import ${fichier}`.slice(0, 120) }))).select('id');
  if (error) throw traduire(error);
  return data?.length ?? 0;
}

/** Ce qu'il faut connaître de l'association pour vérifier un fichier de versements (membres, caisses ouvertes, clôture, déjà enregistré). */
export async function contexteVersements(c: SupabaseClient, assocId: string, caisses: Caisse[], depuis: string | null): Promise<Omit<ContexteVersements, 'caisseParDefaut'>> {
  const [membres, exercices] = await Promise.all([listerMembres(c, assocId), listerExercices(c, assocId)]);
  const existants: ContexteVersements['existants'] = [];
  for (let debut = 0; debut < 50_000; debut += 1000) {
    let q = c.from('operations').select('date,membre_id,caisse_id,montant').eq('association_id', assocId).eq('sens', 'entree');
    if (depuis) q = q.gte('date', depuis);
    const { data, error } = await q.order('date').order('id').range(debut, debut + 999);
    if (error) throw traduire(error);
    existants.push(...(data as ContexteVersements['existants']));
    if (!data || data.length < 1000) break;
  }
  return {
    membres: membres.map((m) => ({ id: m.id, nom: m.nom, active: m.active })),
    caisses: caisses.filter((k) => k.active && k.type !== 'amendes' && !k.cloturee_le).map((k) => ({ id: k.id, nom: k.nom })),
    derniereCloture: exercices.filter((e) => e.date_fin).map((e) => e.date_fin as string).sort().pop() ?? null,
    existants,
  };
}
