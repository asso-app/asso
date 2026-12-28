import type { SupabaseClient } from '@supabase/supabase-js';
import { traduire } from '../association/api';
import { envoyerOuMettreEnFile, fileSaisies } from '../../lib/horsligne/file';

const num = (v: unknown) => Number(v ?? 0);

export type StatutPresence = 'presente' | 'excusee' | 'absente';
export const LIBELLES_PRESENCE: Record<StatutPresence, string> = { presente: 'Présente', excusee: 'Excusée', absente: 'Absente' };

export interface Rapport {
  id: string; date: string; lieu: string | null; presidee_par: string | null; redige_par: string | null;
  ordre_du_jour: string | null; deroulement: string | null; decisions: string | null; divers: string | null; prochaine_seance: string | null;
}
export interface DonneesRapport {
  date: string; lieu: string; presidee_par: string; redige_par: string; ordre_du_jour: string;
  deroulement: string; decisions: string; divers: string; prochaine_seance: string;
}
export interface ResumeSeance { seance_id: string; date: string; lieu: string | null; decisions: string | null; prochaine_seance: string | null; nb_presentes: number; nb_pointes: number; collecte: number }
export interface LignePresence { membre_id: string; nom: string; statut: StatutPresence }
export interface FinancesSeance {
  collecte: { caisse_id: string; nom: string; couleur: string; total: number }[];
  total_collecte: number;
  remise: { rang: number; nom: string; montant: number; caisse: string } | null;
  sorties: { libelle: string; caisse: string; montant: number }[];
  total_sorties: number;
}
export interface SynthesePresences { presentes: number; excusees: number; absentes: number; pointees: number }

export async function listerSeances(c: SupabaseClient, assocId: string): Promise<ResumeSeance[]> {
  const { data, error } = await c.rpc('resume_seances', { p_assoc: assocId });
  if (error) throw traduire(error);
  return (data as ResumeSeance[]).map((s) => ({ ...s, collecte: num(s.collecte), nb_presentes: num(s.nb_presentes), nb_pointes: num(s.nb_pointes) }));
}

export async function lireRapport(c: SupabaseClient, id: string): Promise<Rapport> {
  const { data, error } = await c.from('seances').select('*').eq('id', id);
  if (error) throw traduire(error);
  if (!data?.length) throw traduire({ code: '22023', message: 'Rapport introuvable.' });
  return data[0] as Rapport;
}

export async function presencesRapport(c: SupabaseClient, assocId: string, seanceId: string): Promise<LignePresence[]> {
  const { data, error } = await c.rpc('presences_rapport', { p_assoc: assocId, p_seance: seanceId });
  if (error) throw traduire(error);
  return data as LignePresence[];
}

export async function financesSeance(c: SupabaseClient, assocId: string, date: string): Promise<FinancesSeance> {
  const { data, error } = await c.rpc('finances_seance', { p_assoc: assocId, p_date: date });
  if (error) throw traduire(error);
  const d = data as FinancesSeance;
  return {
    collecte: (d.collecte ?? []).map((x) => ({ ...x, total: num(x.total) })), total_collecte: num(d.total_collecte),
    remise: d.remise ? { ...d.remise, montant: num(d.remise.montant) } : null,
    sorties: (d.sorties ?? []).map((x) => ({ ...x, montant: num(x.montant) })), total_sorties: num(d.total_sorties),
  };
}

/** Renvoie l'identifiant de la séance, ou null si le rapport est gardé sur l'appareil faute de réseau (il partira tout seul). */
export async function enregistrerRapport(c: SupabaseClient, assocId: string, seanceId: string | null, d: DonneesRapport, presences: { membre_id: string; statut: StatutPresence }[]): Promise<string | null> {
  const res = await envoyerOuMettreEnFile<string>(async (rpc, p) => await c.rpc(rpc, p), fileSaisies, {
    assoc_id: assocId, rpc: 'enregistrer_rapport_seance', params: { p_assoc: assocId, p_seance: seanceId, p_donnees: d, p_presences: presences },
    libelle: `Rapport de séance du ${new Date(d.date + 'T12:00:00').toLocaleDateString('fr-FR')}`,
  });
  if (res.etat === 'erreur') throw traduire(res.erreur as { code?: string; message: string });
  return res.etat === 'envoye' ? res.data : null;
}

export async function supprimerRapport(c: SupabaseClient, id: string): Promise<void> {
  const { error } = await c.from('seances').delete().eq('id', id);
  if (error) throw traduire(error);
}

export async function synthesePresences(c: SupabaseClient, assocId: string, membreId: string): Promise<SynthesePresences> {
  const { data, error } = await c.rpc('synthese_presences', { p_assoc: assocId, p_membre: membreId });
  if (error) throw traduire(error);
  const l = (data as SynthesePresences[])[0];
  return { presentes: num(l?.presentes), excusees: num(l?.excusees), absentes: num(l?.absentes), pointees: num(l?.pointees) };
}

export const tauxPresence = (presentes: number, pointes: number) => (pointes > 0 ? Math.round((presentes / pointes) * 100) : null);
