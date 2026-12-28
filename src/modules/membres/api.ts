import type { SupabaseClient } from '@supabase/supabase-js';
import { ErreurMetier, traduire } from '../association/api';

export interface Membre {
  id: string; nom: string; telephone: string | null; qualite: string | null; role_bureau: string | null;
  acces_bureau: boolean; date_adhesion: string | null; active: boolean;
}
export interface ResumeMembre {
  membre_id: string; rang: number | null; cotise_annee: number; epargne_solde: number; emprunt_reste: number;
  code_defini: boolean | null; code_bloque: boolean | null;
}
export interface Inscription {
  id: string; nom: string; telephone: string | null; qualite: string | null; marraine: string | null;
  date_demande: string; frais: number; payee: boolean; date_paiement: string | null; validee: boolean;
  statut: 'en_attente' | 'validee' | 'refusee'; membre_id: string | null; notes: string | null;
}

const num = (v: unknown) => Number(v ?? 0);

export async function listerMembres(c: SupabaseClient, assocId: string): Promise<Membre[]> {
  const { data, error } = await c.from('membres').select('id,nom,telephone,qualite,role_bureau,acces_bureau,date_adhesion,active')
    .eq('association_id', assocId).order('nom');
  if (error) throw traduire(error);
  return data as Membre[];
}

export async function resumeMembres(c: SupabaseClient, assocId: string): Promise<ResumeMembre[]> {
  const { data, error } = await c.rpc('resume_membres', { p_assoc: assocId });
  if (error) throw traduire(error);
  return (data as ResumeMembre[]).map((r) => ({ ...r, cotise_annee: num(r.cotise_annee), epargne_solde: num(r.epargne_solde), emprunt_reste: num(r.emprunt_reste) }));
}

export type DonneesMembre = Pick<Membre, 'nom' | 'telephone' | 'qualite' | 'role_bureau' | 'acces_bureau' | 'date_adhesion' | 'active'>;

export async function creerMembre(c: SupabaseClient, assocId: string, m: DonneesMembre): Promise<void> {
  const { error } = await c.from('membres').insert({ ...m, association_id: assocId });
  if (error) throw traduire(error);
}
export async function majMembre(c: SupabaseClient, id: string, m: Partial<DonneesMembre>): Promise<void> {
  const { error } = await c.from('membres').update(m).eq('id', id);
  if (error) throw traduire(error);
}
export async function supprimerMembre(c: SupabaseClient, id: string): Promise<void> {
  const { error } = await c.from('membres').delete().eq('id', id);
  if (error) {
    if (error.code === '23503') throw new ErreurMetier("Cette membre a des opérations enregistrées : on ne peut pas la supprimer sans effacer l'historique. Désactivez-la plutôt (case « Active » dans Modifier).");
    throw traduire(error);
  }
}
/** Génère un code PIN aléatoire. Le code en clair n'est renvoyé qu'une fois. */
export async function genererPin(c: SupabaseClient, membreId: string): Promise<string> {
  const { data, error } = await c.rpc('generer_pin', { p_membre_id: membreId });
  if (error) throw traduire(error);
  return data as string;
}

export async function listerInscriptions(c: SupabaseClient, assocId: string): Promise<Inscription[]> {
  const { data, error } = await c.from('inscriptions').select('*').eq('association_id', assocId).order('created_at', { ascending: false });
  if (error) throw traduire(error);
  return data as Inscription[];
}
export type DonneesInscription = Pick<Inscription, 'nom' | 'telephone' | 'qualite' | 'marraine' | 'frais' | 'notes'>;

export async function creerInscription(c: SupabaseClient, assocId: string, i: DonneesInscription): Promise<void> {
  const { error } = await c.from('inscriptions').insert({ ...i, association_id: assocId });
  if (error) throw traduire(error);
}
export async function majInscription(c: SupabaseClient, id: string, patch: Partial<Inscription>): Promise<void> {
  const { error } = await c.from('inscriptions').update(patch).eq('id', id);
  if (error) throw traduire(error);
}
export async function supprimerInscription(c: SupabaseClient, id: string): Promise<void> {
  const { error } = await c.from('inscriptions').delete().eq('id', id);
  if (error) throw traduire(error);
}
export async function encaisserInscription(c: SupabaseClient, id: string, caisseId: string, date: string): Promise<void> {
  const { error } = await c.rpc('encaisser_inscription', { p_id: id, p_caisse: caisseId, p_date: date });
  if (error) throw traduire(error);
}
