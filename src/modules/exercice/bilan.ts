import type { SupabaseClient } from '@supabase/supabase-js';
import { traduire } from '../association/api';
import type { Association, Caisse } from '../association/types';
import { listerMembres } from '../membres/api';
import { suiviEmprunts } from '../tresorerie/api';
import type { DonneesBilan } from '../export/pdf';
import { libelleDestination } from './libelles';
import type { Cloture, Exercice } from './api';

export interface LigneBilan { date: string; caisse_id: string; sens: string; membre_id: string | null; montant: number; emprunt_id: string | null; amende_id: string | null }

/** Ce que chaque membre a versé et reçu pendant la période (mouvements d'emprunt et d'amende exclus), les plus gros versements d'abord. */
export function contributionsParMembre(ops: LigneBilan[], noms: Record<string, string>): { nom: string; verse: number; recu: number }[] {
  const t = new Map<string, { verse: number; recu: number }>();
  for (const o of ops) {
    if (!o.membre_id || o.emprunt_id || o.amende_id) continue;
    const v = t.get(o.membre_id) ?? { verse: 0, recu: 0 };
    if (o.sens === 'entree') v.verse += o.montant; else v.recu += o.montant;
    t.set(o.membre_id, v);
  }
  return [...t.entries()].map(([id, v]) => ({ nom: noms[id] ?? 'Ancienne membre', ...v })).sort((a, b) => b.verse - a.verse || a.nom.localeCompare(b.nom, 'fr'));
}

/** Rassemble le bilan d'un exercice CLÔTURÉ avec les droits de celui qui regarde (la base filtre). */
export async function chargerBilan(c: SupabaseClient, a: Association, exercice: Exercice, clotures: Cloture[], caisses: Caisse[]): Promise<DonneesBilan> {
  if (!exercice.date_fin) throw traduire({ code: '22023', message: "Le bilan n'existe que pour un exercice clôturé." });
  const nomCaisse = (id: string) => caisses.find((x) => x.id === id)?.nom ?? 'caisse supprimée';
  const [ops, membres, emprunts] = await Promise.all([
    c.from('operations').select('date,caisse_id,sens,membre_id,montant,emprunt_id,amende_id').eq('association_id', a.id).gte('date', exercice.date_debut).lte('date', exercice.date_fin),
    listerMembres(c, a.id),
    suiviEmprunts(c, a.id).catch(() => []),
  ]);
  if (ops.error) throw traduire(ops.error);
  const lignes = ops.data as LigneBilan[];
  const noms = Object.fromEntries(membres.map((m) => [m.id, m.nom]));
  const ks = clotures.filter((k) => k.exercice_id === exercice.id && k.motif === 'fin_exercice');
  const fermees = clotures.filter((k) => k.exercice_id === exercice.id && k.motif !== 'fin_exercice');
  const photo = (k: Cloture) => ({ caisse: nomCaisse(k.caisse_id), solde_avant: k.solde_avant, entrees: k.total_entrees, sorties: k.total_sorties, destination: libelleDestination(k, nomCaisse), reste: k.solde_apres });
  return {
    exercice: { numero: exercice.numero, debut: exercice.date_debut, fin: exercice.date_fin, cloture_le: exercice.cloture_le, confirme_par: exercice.confirme_par_nom, note: exercice.note, duree_mois: a.duree_exercice_mois },
    caisses: ks.map(photo),
    caisses_fermees: fermees.map((k) => ({ ...photo(k), date: k.date, note: k.note })),
    membres: contributionsParMembre(lignes, noms),
    amendes_payees: lignes.filter((o) => o.amende_id && o.sens === 'entree').reduce((s, o) => s + o.montant, 0),
    emprunts: emprunts.filter((e) => e.date_decaissement >= exercice.date_debut && e.date_decaissement <= exercice.date_fin!)
      .map((e) => ({ nom: e.nom, montant: e.montant, reste: e.reste, rembourse: e.statut === 'rembourse' })),
  };
}
