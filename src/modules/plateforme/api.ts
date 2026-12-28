// Espace plateforme : liste des associations, suspension, abonnements. Chaque appel est re-vérifié par la base
// (fonctions réservées au super-admin) ; ces fonctions ne renvoient JAMAIS de données financières ni de fiches de membres.
import type { SupabaseClient } from '@supabase/supabase-js';
import { supabase } from '../../lib/supabase';
import { traduire } from '../association/api';

export type Formule = 'gratuite' | 'payante';
export type StatutAbonnement = 'actif' | 'expire' | 'annule';

export interface AssociationPlateforme {
  id: string; nom: string; slug: string; ville: string | null; pays: string | null;
  statut: 'active' | 'suspendue'; created_at: string; nb_membres: number;
  formule: Formule; statut_abonnement: StatutAbonnement; max_membres: number | null; fin_abonnement: string | null;
  nb_co_admins: number; admin_email: string | null;
}
export interface LimitesAssociation {
  formule: Formule; statut: StatutAbonnement; max_membres: number | null; fin: string | null;
  nb_membres: number; nb_co_admins: number; co_admins_max: number;
}
export interface MembreEquipe { id: string; user_id: string; email: string; role: 'admin' | 'co_admin'; moi: boolean; created_at: string }
export interface DonneesAbonnement { formule: Formule; statut: StatutAbonnement; max_membres: number | null; fin: string | null; fournisseur: string; reference: string }

/** Le compte connecté est-il super-admin de la plateforme ? (faux en cas d'erreur : on n'ouvre rien par défaut) */
export async function estSuperAdmin(c: SupabaseClient = supabase): Promise<boolean> {
  const { data, error } = await c.rpc('est_super_admin');
  return !error && data === true;
}
/** Nom de l'association suspendue dont l'utilisateur est responsable, sinon null. */
export async function espaceSuspendu(c: SupabaseClient = supabase): Promise<string | null> {
  const { data, error } = await c.rpc('mon_espace_suspendu');
  return error ? null : ((data as string | null) ?? null);
}

export async function listerAssociationsPlateforme(c: SupabaseClient = supabase): Promise<AssociationPlateforme[]> {
  const { data, error } = await c.rpc('liste_associations_plateforme');
  if (error) throw traduire(error);
  return (data as AssociationPlateforme[]).map((a) => ({ ...a, nb_membres: Number(a.nb_membres), nb_co_admins: Number(a.nb_co_admins) }));
}
export async function changerStatutAssociation(id: string, statut: 'active' | 'suspendue', c: SupabaseClient = supabase): Promise<void> {
  const { error } = await c.rpc('changer_statut_association', { p_id: id, p_statut: statut });
  if (error) throw traduire(error);
}
export async function definirAbonnement(id: string, d: DonneesAbonnement, c: SupabaseClient = supabase): Promise<void> {
  const { error } = await c.rpc('definir_abonnement', {
    p_assoc: id, p_formule: d.formule, p_statut: d.statut, p_max_membres: d.max_membres, p_fin: d.fin || null,
    p_fournisseur: d.fournisseur || null, p_reference: d.reference || null,
  });
  if (error) throw traduire(error);
}

export async function limitesAssociation(assocId: string, c: SupabaseClient = supabase): Promise<LimitesAssociation> {
  const { data, error } = await c.rpc('limites_association', { p_assoc: assocId });
  if (error) throw traduire(error);
  const l = (data as LimitesAssociation[])[0];
  return { ...l, nb_membres: Number(l.nb_membres), nb_co_admins: Number(l.nb_co_admins) };
}

// ---- Équipe d'administration (co-admins) ----
export async function listerEquipe(assocId: string, c: SupabaseClient = supabase): Promise<MembreEquipe[]> {
  const { data, error } = await c.rpc('liste_equipe_admin', { p_assoc: assocId });
  if (error) throw traduire(error);
  return data as MembreEquipe[];
}
/** Renvoie 'inconnu' si aucun compte n'existe avec cet e-mail (l'appli propose alors une invitation). */
export async function ajouterCoAdmin(assocId: string, email: string, c: SupabaseClient = supabase): Promise<'ok' | 'inconnu'> {
  const { error } = await c.rpc('ajouter_co_admin', { p_assoc: assocId, p_email: email });
  if (error?.code === 'P0002') return 'inconnu';
  if (error) throw traduire(error);
  return 'ok';
}
export async function retirerCoAdmin(ligneId: string, c: SupabaseClient = supabase): Promise<void> {
  const { data, error } = await c.from('association_admins').delete().eq('id', ligneId).select('id');
  if (error) throw traduire(error);
  if (!data || data.length !== 1) throw traduire({ code: '42501', message: 'refusé' });
}
/** Passe l'administration principale à un co-admin ; `garder` = l'ancienne responsable reste co-admin. */
export async function transfererAdministration(assocId: string, userId: string, garder: boolean, c: SupabaseClient = supabase): Promise<void> {
  const { error } = await c.rpc('transferer_administration', { p_assoc: assocId, p_user: userId, p_garder: garder });
  if (error) throw traduire(error);
}
/** Super-admin : désigne la responsable principale d'une association (compte existant). */
export async function nommerResponsable(assocId: string, email: string, c: SupabaseClient = supabase): Promise<'ok' | 'inconnu'> {
  const { error } = await c.rpc('plateforme_nommer_responsable', { p_assoc: assocId, p_email: email });
  if (error?.code === 'P0002') return 'inconnu';
  if (error) throw traduire(error);
  return 'ok';
}
export async function inviterParEmail(email: string, c: SupabaseClient = supabase): Promise<void> {
  const { error } = await c.functions.invoke('inviter-admin', { body: { email } });
  if (error) throw traduire({ message: "L'invitation n'a pas pu être envoyée. Vérifiez l'adresse et réessayez." });
}
