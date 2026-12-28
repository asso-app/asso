import type { SupabaseClient } from '@supabase/supabase-js';
import { traduire } from '../association/api';
import type { Association } from '../association/types';
import { logoEnImage, type EnteteAssociation } from './pdf';

export async function enteteDe(a: Association): Promise<EnteteAssociation> {
  return { nom: a.nom, sous_titre: a.sous_titre, devise: a.devise, couleur_principale: a.couleur_principale, couleur_accent: a.couleur_accent, logo: await logoEnImage(a.logo_url) };
}

export interface Sauvegarde { format: string; version: number; date: string; association_id: string; [liste: string]: unknown }

export async function exporterSauvegarde(c: SupabaseClient, assocId: string): Promise<Sauvegarde> {
  const { data, error } = await c.rpc('exporter_sauvegarde', { p_assoc: assocId });
  if (error) throw traduire(error);
  return data as Sauvegarde;
}

/** Lit un fichier choisi par l'utilisatrice et vérifie qu'il ressemble à une sauvegarde de CETTE association (la base revérifie tout). */
export function lireSauvegarde(texte: string, assocId: string): Sauvegarde {
  let d: unknown;
  try { d = JSON.parse(texte); } catch { throw traduire({ code: '22023', message: 'Ce fichier n’est pas une sauvegarde lisible.' }); }
  const s = d as Partial<Sauvegarde> | null;
  if (!s || s.format !== 'graines-davenir-sauvegarde') throw traduire({ code: '22023', message: 'Ce fichier n’est pas une sauvegarde de cette application.' });
  if (s.version !== 1) throw traduire({ code: '22023', message: 'Version de sauvegarde non prise en charge.' });
  if (s.association_id !== assocId) throw traduire({ code: '22023', message: 'Cette sauvegarde appartient à une autre association : elle ne peut pas être restaurée ici.' });
  return s as Sauvegarde;
}

export async function restaurerSauvegarde(c: SupabaseClient, assocId: string, s: Sauvegarde): Promise<Record<string, number>> {
  const { data, error } = await c.rpc('restaurer_sauvegarde', { p_assoc: assocId, p_sauvegarde: s });
  if (error) throw traduire(error);
  return data as Record<string, number>;
}
