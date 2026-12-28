import type { SupabaseClient } from '@supabase/supabase-js';
import { traduire } from '../association/api';

const num = (v: unknown) => Number(v ?? 0);

export interface TotalCaisse { caisse_id: string; nom: string; type: 'tontine' | 'simple' | 'epargne' | 'amendes'; couleur: string; entrees: number; sorties: number; solde: number }
export interface Tour { id: string; caisse_id: string; rang: number; membre_id: string; date_prevue: string | null; date_remise: string | null; montant_remis: number | null; statut: 'a_venir' | 'servie' }
export interface Operation { id: string; date: string; caisse_id: string; sens: 'entree' | 'sortie'; membre_id: string | null; libelle: string | null; montant: number; numero_piece: string | null; seance_id: string | null; emprunt_id: string | null; amende_id: string | null }
export interface LigneEpargne { membre_id: string; nom: string; verse: number; retire: number; solde: number; interets: number }
export interface SyntheseEpargne { taux: number; verse: number; retire: number; solde: number; interets: number }
export interface Emprunt {
  id: string; membre_id: string; nom: string; caisse_id: string; caisse_nom: string; montant: number; taux: number; unite_taux: 'mois' | 'an';
  duree_mois: number; date_decaissement: string; date_limite: string; total_du: number; rembourse: number; reste: number;
  statut: 'en_cours' | 'rembourse'; en_retard: boolean; jours_restants: number; notes: string | null;
}
export interface TypeAmende { id: string; association_id: string; nom: string; montant_defaut: number; caisse_id: string; ordre: number; active: boolean }
export type StatutAmende = 'a_payer' | 'payee' | 'annulee';
export interface Amende {
  id: string; membre_id: string; nom: string; type_id: string; type_nom: string; caisse_id: string; caisse_nom: string;
  date: string; montant: number; motif: string | null; paye: number; reste: number; statut: StatutAmende;
}
export interface FiltreJournal { caisse: string; membre: string; annee: number | null }

export async function totauxCaisses(c: SupabaseClient, assocId: string): Promise<TotalCaisse[]> {
  const { data, error } = await c.rpc('totaux_caisses', { p_assoc: assocId });
  if (error) throw traduire(error);
  return (data as TotalCaisse[]).map((t) => ({ ...t, entrees: num(t.entrees), sorties: num(t.sorties), solde: num(t.solde) }));
}

export async function listerTours(c: SupabaseClient, caisseId: string): Promise<Tour[]> {
  const { data, error } = await c.from('tours').select('*').eq('caisse_id', caisseId).order('rang');
  if (error) throw traduire(error);
  return data as Tour[];
}
export async function ajouterTour(c: SupabaseClient, assocId: string, caisseId: string, membreId: string, rang: number, datePrevue: string | null): Promise<void> {
  const { error } = await c.from('tours').insert({ association_id: assocId, caisse_id: caisseId, membre_id: membreId, rang, date_prevue: datePrevue });
  if (error) throw traduire(error);
}
export async function majTour(c: SupabaseClient, id: string, patch: Partial<Tour>): Promise<void> {
  const { error } = await c.from('tours').update(patch).eq('id', id);
  if (error) throw traduire(error);
}
export async function supprimerTour(c: SupabaseClient, id: string, caisseId: string): Promise<void> {
  const { error } = await c.from('tours').delete().eq('id', id);
  if (error) throw traduire(error);
  await reordonnerTours(c, caisseId, null); // referme le trou dans la numérotation
}
export async function reordonnerTours(c: SupabaseClient, caisseId: string, ordre: string[] | null): Promise<void> {
  const { error } = await c.rpc('reordonner_tours', { p_caisse: caisseId, p_ordre: ordre });
  if (error) throw traduire(error);
}

export async function epargneMembres(c: SupabaseClient, assocId: string, caisseId: string): Promise<LigneEpargne[]> {
  const { data, error } = await c.rpc('epargne_membres', { p_assoc: assocId, p_caisse: caisseId });
  if (error) throw traduire(error);
  return (data as LigneEpargne[]).map((l) => ({ ...l, verse: num(l.verse), retire: num(l.retire), solde: num(l.solde), interets: num(l.interets) }));
}

export async function totauxJournal(c: SupabaseClient, assocId: string, f: FiltreJournal) {
  const { data, error } = await c.rpc('totaux_journal', { p_assoc: assocId, p_caisse: f.caisse || null, p_membre: f.membre || null, p_annee: f.annee });
  if (error) throw traduire(error);
  const l = (data as { nb: unknown; entrees: unknown; sorties: unknown }[])[0];
  return { nb: num(l?.nb), entrees: num(l?.entrees), sorties: num(l?.sorties) };
}

export async function listerOperations(c: SupabaseClient, assocId: string, f: FiltreJournal, debut: number, taille: number): Promise<Operation[]> {
  let q = c.from('operations').select('*').eq('association_id', assocId);
  if (f.caisse) q = q.eq('caisse_id', f.caisse);
  if (f.membre) q = q.eq('membre_id', f.membre);
  if (f.annee) q = q.gte('date', `${f.annee}-01-01`).lte('date', `${f.annee}-12-31`);
  const { data, error } = await q.order('date', { ascending: false }).order('created_at', { ascending: false }).range(debut, debut + taille - 1);
  if (error) throw traduire(error);
  return data as Operation[];
}

export type DonneesOperation = Pick<Operation, 'date' | 'caisse_id' | 'sens' | 'membre_id' | 'libelle' | 'montant' | 'numero_piece'>;
export async function creerOperation(c: SupabaseClient, assocId: string, o: DonneesOperation): Promise<void> {
  const { error } = await c.from('operations').insert({ ...o, association_id: assocId });
  if (error) throw traduire(error);
}
export async function majOperation(c: SupabaseClient, id: string, o: DonneesOperation): Promise<void> {
  const { error } = await c.from('operations').update(o).eq('id', id);
  if (error) throw traduire(error);
}
export async function supprimerOperation(c: SupabaseClient, id: string): Promise<void> {
  const { error } = await c.from('operations').delete().eq('id', id);
  if (error) throw traduire(error);
}

// ---------------------------------------------------------------- Épargne (fiche) et emprunts
export async function syntheseEpargne(c: SupabaseClient, assocId: string, membreId: string): Promise<SyntheseEpargne> {
  const { data, error } = await c.rpc('synthese_epargne', { p_assoc: assocId, p_membre: membreId });
  if (error) throw traduire(error);
  const l = (data as Record<string, unknown>[])[0] ?? {};
  return { taux: num(l.taux), verse: num(l.verse), retire: num(l.retire), solde: num(l.solde), interets: num(l.interets) };
}

export async function suiviEmprunts(c: SupabaseClient, assocId: string, membreId?: string): Promise<Emprunt[]> {
  const { data, error } = await c.rpc('suivi_emprunts', { p_assoc: assocId, p_membre: membreId ?? null });
  if (error) throw traduire(error);
  return (data as Emprunt[]).map((e) => ({ ...e, taux: num(e.taux), rembourse: num(e.rembourse), reste: num(e.reste) }));
}

export interface DonneesEmprunt {
  membre_id: string; caisse_id: string; montant: number; taux: number; unite_taux: 'mois' | 'an'; duree_mois: number;
  date_decaissement: string; date_limite: string | null; notes: string | null;
}
export async function creerEmprunt(c: SupabaseClient, assocId: string, e: DonneesEmprunt): Promise<void> {
  const { error } = await c.from('emprunts').insert({ ...e, association_id: assocId });
  if (error) throw traduire(error);
}
export async function majEmprunt(c: SupabaseClient, id: string, patch: Partial<Pick<DonneesEmprunt, 'taux' | 'unite_taux' | 'duree_mois' | 'notes'>> & { date_limite?: string }): Promise<void> {
  const { error } = await c.from('emprunts').update(patch).eq('id', id);
  if (error) throw traduire(error);
}
export async function supprimerEmprunt(c: SupabaseClient, id: string): Promise<void> {
  const { error } = await c.from('emprunts').delete().eq('id', id);
  if (error) throw traduire(error);
}
/** Un remboursement est une entrée rattachée à l'emprunt : le serveur impose la caisse prêteuse et refuse de dépasser le reste dû. */
export async function rembourserEmprunt(c: SupabaseClient, assocId: string, e: Emprunt, montant: number, date: string, piece: string | null): Promise<void> {
  const { error } = await c.from('operations').insert({
    association_id: assocId, date, caisse_id: e.caisse_id, sens: 'entree', membre_id: e.membre_id, montant,
    libelle: 'Remboursement emprunt', numero_piece: piece, emprunt_id: e.id,
  });
  if (error) throw traduire(error);
}

// ---------------------------------------------------------------- Amendes
export async function listerTypesAmende(c: SupabaseClient, assocId: string): Promise<TypeAmende[]> {
  const { data, error } = await c.from('types_amende').select('*').eq('association_id', assocId).order('ordre').order('nom');
  if (error) throw traduire(error);
  return data as TypeAmende[];
}
export type DonneesTypeAmende = Pick<TypeAmende, 'nom' | 'montant_defaut' | 'caisse_id' | 'active'>;
export async function creerTypeAmende(c: SupabaseClient, assocId: string, t: DonneesTypeAmende, ordre: number): Promise<void> {
  const { error } = await c.from('types_amende').insert({ ...t, association_id: assocId, ordre });
  if (error) throw traduire(error);
}
export async function majTypeAmende(c: SupabaseClient, id: string, t: Partial<DonneesTypeAmende> & { ordre?: number }): Promise<void> {
  const { error } = await c.from('types_amende').update(t).eq('id', id);
  if (error) throw traduire(error);
}
export async function supprimerTypeAmende(c: SupabaseClient, id: string): Promise<void> {
  const { error } = await c.from('types_amende').delete().eq('id', id);
  if (error) throw traduire(error);
}

export async function suiviAmendes(c: SupabaseClient, assocId: string, membreId?: string): Promise<Amende[]> {
  const { data, error } = await c.rpc('suivi_amendes', { p_assoc: assocId, p_membre: membreId ?? null });
  if (error) throw traduire(error);
  return (data as Amende[]).map((a) => ({ ...a, paye: num(a.paye), reste: num(a.reste) }));
}

export interface DonneesAmende { membre_id: string; type_id: string; date: string; montant: number | null; motif: string | null; payee: boolean }
/** Inflige une amende (et la marque payée sur-le-champ si demandé), en une seule opération côté serveur. */
export async function infligerAmende(c: SupabaseClient, assocId: string, a: DonneesAmende): Promise<void> {
  const { error } = await c.rpc('enregistrer_amende', {
    p_assoc: assocId, p_membre: a.membre_id, p_type: a.type_id, p_date: a.date, p_montant: a.montant, p_motif: a.motif, p_payee: a.payee,
  });
  if (error) throw traduire(error);
}
export async function majAmende(c: SupabaseClient, id: string, patch: Partial<{ type_id: string; montant: number; motif: string | null; date: string; statut: StatutAmende }>): Promise<void> {
  const { error } = await c.from('amendes').update(patch).eq('id', id);
  if (error) throw traduire(error);
}
export async function supprimerAmende(c: SupabaseClient, id: string): Promise<void> {
  const { error } = await c.from('amendes').delete().eq('id', id);
  if (error) throw traduire(error);
}
/** Un paiement est une entrée rattachée à l'amende : le serveur impose la caisse et refuse de dépasser le reste dû. */
export async function payerAmende(c: SupabaseClient, assocId: string, a: Amende, montant: number, date: string, piece: string | null): Promise<void> {
  const { error } = await c.from('operations').insert({
    association_id: assocId, date, caisse_id: a.caisse_id, sens: 'entree', membre_id: a.membre_id, montant, numero_piece: piece, amende_id: a.id,
  });
  if (error) throw traduire(error);
}
