import type { SupabaseClient } from '@supabase/supabase-js';
import { ErreurMetier, traduire } from '../association/api';
import type { Caisse } from '../association/types';
import { listerExercices } from '../exercice/api';
import { listerMembres } from '../membres/api';
import { listerTours, suiviEmprunts, totauxCaisses } from '../tresorerie/api';
import { listerActivites, listerEtapes, listerProjets } from '../vie/api';
import { SOURCES_VIDES, type Evenement, type Sources } from './agenda';

const COLONNES = 'id,titre,genre,date,heure,lieu,note,repetition,fin_repetition,exceptions';
export type DonneesEvenement = Omit<Evenement, 'id' | 'exceptions'> & { exceptions?: string[] };

export async function listerEvenements(c: SupabaseClient, assocId: string): Promise<Evenement[]> {
  const { data, error } = await c.from('evenements').select(COLONNES).eq('association_id', assocId).order('date');
  if (error) throw traduire(error);
  return (data as Evenement[]).map((e) => ({ ...e, exceptions: e.exceptions ?? [] }));
}
const nettoyer = (v: DonneesEvenement) => ({
  titre: v.titre.trim(), genre: v.genre, date: v.date, heure: v.heure || null, lieu: v.lieu?.trim() || null, note: v.note?.trim() || null,
  repetition: v.repetition, fin_repetition: v.repetition === 'aucune' ? null : v.fin_repetition || null,
  ...(v.exceptions ? { exceptions: v.exceptions } : {}),
});
export async function creerEvenement(c: SupabaseClient, assocId: string, v: DonneesEvenement): Promise<void> {
  const { error } = await c.from('evenements').insert({ association_id: assocId, ...nettoyer(v) });
  if (error) throw traduire(error);
}
export async function majEvenement(c: SupabaseClient, id: string, v: DonneesEvenement): Promise<void> {
  const { data, error } = await c.from('evenements').update(nettoyer(v)).eq('id', id).select('id');
  if (error) throw traduire(error);
  if (!data?.length) throw new ErreurMetier('Modification refusée.');
}
export async function supprimerEvenement(c: SupabaseClient, id: string): Promise<void> {
  const { data, error } = await c.from('evenements').delete().eq('id', id).select('id');
  if (error) throw traduire(error);
  if (!data?.length) throw new ErreurMetier('Suppression refusée.');
}
/** Écarte UNE date d'une série (les autres restent). Une date unique est simplement supprimée. */
export async function ecarterOccurrence(c: SupabaseClient, e: Evenement, date: string): Promise<void> {
  if (e.repetition === 'aucune') return supprimerEvenement(c, e.id);
  const { data, error } = await c.from('evenements').update({ exceptions: [...new Set([...e.exceptions, date])].sort() }).eq('id', e.id).select('id');
  if (error) throw traduire(error);
  if (!data?.length) throw new ErreurMetier('Modification refusée.');
}

/**
 * Rassemble ce que la personne a le droit de voir (la base filtre) ; une source indisponible (pas de réseau, droit absent)
 * n'empêche pas d'afficher les autres.
 */
export async function chargerSources(c: SupabaseClient, assocId: string, caisses: Caisse[], mandatFin: string | null = null): Promise<{ sources: Sources; partiel: boolean }> {
  const [ev, to, em, pr, ac, et, ex, mem] = await Promise.allSettled([
    listerEvenements(c, assocId), totauxCaisses(c, assocId), suiviEmprunts(c, assocId), listerProjets(c, assocId), listerActivites(c, assocId),
    listerEtapes(c, assocId), listerExercices(c, assocId), listerMembres(c, assocId),
  ]);
  const ok = <T,>(r: PromiseSettledResult<T>, vide: T): T => (r.status === 'fulfilled' ? r.value : vide);
  const totaux = ok(to, []);
  const noms = new Map(ok(mem, []).map((m) => [m.id, m.nom]));
  const tontine = totaux.find((t) => t.type === 'tontine');
  let tours: Sources['tours'] = [], toursOk = true;
  if (tontine) {
    try { tours = (await listerTours(c, tontine.caisse_id)).map((t) => ({ rang: t.rang, nom: noms.get(t.membre_id) ?? 'une membre', date_prevue: t.date_prevue, statut: t.statut, caisse: tontine.nom })); }
    catch { toursOk = false; }
  }
  const exercice = ok(ex, []).find((e) => e.date_fin === null) ?? null;
  const sources: Sources = {
    ...SOURCES_VIDES,
    evenements: ok(ev, []), tours, emprunts: ok(em, []), projets: ok(pr, []), activites: ok(ac, []), etapes: ok(et, []),
    exercice: exercice ? { numero: exercice.numero, date_fin_prevue: exercice.date_fin_prevue } : null,
    mandat: mandatFin ? { fin: mandatFin } : null,
    objectifs: caisses.filter((k) => k.active && k.objectif && k.objectif_date).map((k) => ({ id: k.id, nom: k.nom, objectif: k.objectif!, objectif_date: k.objectif_date, solde: totaux.find((t) => t.caisse_id === k.id)?.solde ?? 0 })),
  };
  return { sources, partiel: !toursOk || [ev, to, em, pr, ac, et, ex].some((r) => r.status === 'rejected') };
}
