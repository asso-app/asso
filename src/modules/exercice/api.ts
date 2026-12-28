import type { SupabaseClient } from '@supabase/supabase-js';
import { ErreurMetier, traduire } from '../association/api';

export interface Exercice {
  id: string; numero: number; date_debut: string; date_fin_prevue: string; date_fin: string | null;
  cloture_le: string | null; confirme_par_nom: string | null; note: string | null;
}
export type MotifCloture = 'fin_exercice' | 'projet_realise' | 'autre';
export type DestinationCloture = 'report' | 'transfert' | 'partage' | 'aucune';
export type ModePartage = 'prorata' | 'egal' | 'epargne';
export interface Cloture {
  id: string; exercice_id: string; caisse_id: string; motif: MotifCloture; date: string;
  solde_avant: number; total_entrees: number; total_sorties: number; destination: DestinationCloture;
  caisse_destination_id: string | null; mode_partage: ModePartage | null; solde_apres: number;
  definitive: boolean; note: string | null; confirme_par_nom: string | null;
}
/** Le membre du bureau qui confirme, avec son code personnel. */
export interface ConfirmationBureau { membre: string; code: string }
export const confirmationComplete = (c: ConfirmationBureau) => !!c.membre && /^\d{4}$/.test(c.code);

export interface DecisionCaisse { caisse_id: string; destination: DestinationCloture; caisse_destination_id?: string | null; mode_partage?: 'prorata' | 'egal' | null; fermer?: boolean }
export interface PartApercu { membre_id: string; nom: string; montant: number }
export interface ApercuCloture { solde: number; entrees: number; sorties: number; mode: ModePartage; parts: PartApercu[]; erreur: string | null }
/** Résultat d'une action qui demande la confirmation du bureau : réussite, ou refus lisible (code faux, bloqué…). */
export type ResultatAction = { ok: true } | { ok: false; message: string };

const num = (v: unknown) => Number(v ?? 0);

export async function listerExercices(c: SupabaseClient, assocId: string): Promise<Exercice[]> {
  const { data, error } = await c.from('exercices')
    .select('id,numero,date_debut,date_fin_prevue,date_fin,cloture_le,confirme_par_nom,note').eq('association_id', assocId).order('numero');
  if (error) throw traduire(error);
  return data as Exercice[];
}

export async function listerClotures(c: SupabaseClient, assocId: string): Promise<Cloture[]> {
  const { data, error } = await c.from('clotures').select('*').eq('association_id', assocId).order('created_at');
  if (error) throw traduire(error);
  return (data as Cloture[]).map((k) => ({ ...k, solde_avant: num(k.solde_avant), total_entrees: num(k.total_entrees), total_sorties: num(k.total_sorties), solde_apres: num(k.solde_apres) }));
}

export async function reglerExercice(c: SupabaseClient, assocId: string, debut: string, dureeMois: number): Promise<void> {
  const { error } = await c.rpc('regler_exercice', { p_assoc: assocId, p_date_debut: debut, p_duree: dureeMois });
  if (error) throw traduire(error);
}

export async function apercuCloture(c: SupabaseClient, assocId: string, caisseId: string, date: string, mode: 'prorata' | 'egal'): Promise<ApercuCloture> {
  const { data, error } = await c.rpc('apercu_cloture', { p_assoc: assocId, p_caisse: caisseId, p_date: date || null, p_mode: mode });
  if (error) throw traduire(error);
  const d = data as ApercuCloture;
  return { ...d, solde: num(d.solde), entrees: num(d.entrees), sorties: num(d.sorties), parts: (d.parts ?? []).map((p) => ({ ...p, montant: num(p.montant) })) };
}

/** Message lisible quand la confirmation du bureau est refusée. */
export function messageConfirmation(j: { erreur?: string; essais_restants?: number }): string {
  switch (j.erreur) {
    case 'bloque': return "Trop d'essais : le code de ce membre est bloqué pendant 30 minutes.";
    case 'confirmant': return "Cette personne ne peut pas confirmer : elle doit être une membre active du bureau.";
    case 'sans_code': return "Ce membre du bureau n'a pas encore de code. Générez-lui un code dans l'onglet Membres.";
    default: {
      const n = j.essais_restants;
      return n === undefined ? 'Code incorrect.' : `Code incorrect (${n} essai${n > 1 ? 's' : ''} restant${n > 1 ? 's' : ''}).`;
    }
  }
}

async function appeler(c: SupabaseClient, fonction: string, args: Record<string, unknown>): Promise<ResultatAction> {
  const { data, error } = await c.rpc(fonction, args);
  if (error) throw traduire(error);
  const j = data as { ok?: boolean; erreur?: string; essais_restants?: number } | null;
  if (!j?.ok) return { ok: false, message: messageConfirmation(j ?? {}) };
  return { ok: true };
}

export interface DonneesClotureCaisse {
  caisse: string; motif: 'projet_realise' | 'autre'; destination: 'transfert' | 'partage' | 'aucune'; caisseDestination: string | null;
  mode: 'prorata' | 'egal'; date: string; note: string; confirmation: ConfirmationBureau;
}
export const cloturerCaisse = (c: SupabaseClient, assocId: string, d: DonneesClotureCaisse) => appeler(c, 'cloturer_caisse', {
  p_assoc: assocId, p_caisse: d.caisse, p_motif: d.motif, p_destination: d.destination, p_caisse_destination: d.destination === 'transfert' ? d.caisseDestination : null,
  p_mode_partage: d.destination === 'partage' ? d.mode : null, p_date: d.date || null, p_note: d.note.trim() || null, p_confirmant: d.confirmation.membre, p_code: d.confirmation.code,
});

export const cloturerExercice = (c: SupabaseClient, assocId: string, d: { date: string; decisions: DecisionCaisse[]; note: string; confirmation: ConfirmationBureau }) => appeler(c, 'cloturer_exercice', {
  p_assoc: assocId, p_date: d.date || null, p_decisions: d.decisions, p_note: d.note.trim() || null, p_confirmant: d.confirmation.membre, p_code: d.confirmation.code,
});

export const rouvrirCaisse = (c: SupabaseClient, assocId: string, caisse: string, conf: ConfirmationBureau) =>
  appeler(c, 'rouvrir_caisse', { p_assoc: assocId, p_caisse: caisse, p_confirmant: conf.membre, p_code: conf.code });

export const rouvrirExercice = (c: SupabaseClient, assocId: string, conf: ConfirmationBureau) =>
  appeler(c, 'rouvrir_exercice', { p_assoc: assocId, p_confirmant: conf.membre, p_code: conf.code });

export { ErreurMetier };
