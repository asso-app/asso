import type { SupabaseClient } from '@supabase/supabase-js';
import { majAssociation, traduire } from '../association/api';
import type { Association } from '../association/types';
import { messageConfirmation, type ConfirmationBureau, type ResultatAction } from '../exercice/api';
import { finDeMandat, type Affectation } from './regles';

export interface PersonneBureau { membre_id: string; nom: string; fonction: string | null; acces_bureau: boolean; reconduit?: boolean }
export interface Passation {
  id: string; date_effet: string; duree_mois: number; mandat_fin: string;
  confirme_par_nom: string | null; note: string | null; sortant: PersonneBureau[]; entrant: PersonneBureau[]; created_at: string;
}

export async function listerPassations(c: SupabaseClient, assocId: string): Promise<Passation[]> {
  const { data, error } = await c.from('passations_bureau')
    .select('id,date_effet,duree_mois,mandat_fin,confirme_par_nom,note,sortant,entrant,created_at')
    .eq('association_id', assocId).order('date_effet', { ascending: false }).order('created_at', { ascending: false });
  if (error) throw traduire(error);
  return (data as Passation[]).map((p) => ({ ...p, sortant: p.sortant ?? [], entrant: p.entrant ?? [] }));
}

export interface DonneesPassation {
  date: string; dureeMois: number; affectations: Affectation[]; note: string;
  /** Null quand il n'y a pas encore de bureau : personne ne peut (ni n'a besoin de) confirmer. */
  confirmation: ConfirmationBureau | null;
}

export async function passerBureau(c: SupabaseClient, assocId: string, d: DonneesPassation): Promise<ResultatAction> {
  const { data, error } = await c.rpc('passer_bureau', {
    p_assoc: assocId, p_date: d.date, p_duree: d.dureeMois, p_affectations: d.affectations, p_note: d.note.trim() || null,
    p_confirmant: d.confirmation?.membre ?? null, p_code: d.confirmation?.code ?? null,
  });
  if (error) throw traduire(error);
  const j = data as { ok?: boolean; erreur?: string; essais_restants?: number } | null;
  if (!j?.ok) return { ok: false, message: messageConfirmation(j ?? {}) };
  return { ok: true };
}

/** Début et durée du mandat en cours (sans changer le bureau) : pour un bureau élu avant l'arrivée de l'appli. */
export function reglerMandat(assocId: string, debut: string, dureeMois: number): Promise<Association> {
  return majAssociation(assocId, { mandat_debut: debut, mandat_fin: finDeMandat(debut, dureeMois), duree_mandat_mois: dureeMois });
}
