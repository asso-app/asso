import type { SupabaseClient } from '@supabase/supabase-js';
import { traduire } from '../association/api';

export type StatutActivite = 'a_planifier' | 'en_preparation' | 'realisee' | 'annulee';
export type StatutProjet = 'idee' | 'en_cours' | 'en_pause' | 'termine';
export const LIBELLES_ACTIVITE: Record<StatutActivite, string> = { a_planifier: 'À planifier', en_preparation: 'En préparation', realisee: 'Réalisée', annulee: 'Annulée' };
export const LIBELLES_PROJET: Record<StatutProjet, string> = { idee: 'Idée', en_cours: 'En cours', en_pause: 'En pause', termine: 'Terminé' };

export interface Activite { id: string; titre: string; date: string | null; lieu: string | null; responsable: string | null; budget: number | null; statut: StatutActivite; notes: string | null }
export interface Projet { id: string; titre: string; objectif: string | null; responsable: string | null; budget: number | null; echeance: string | null; avancement: number; statut: StatutProjet }
export interface Etape { id: string; titre: string; dossier: string | null; ordre: number; echeance: string | null; fait: boolean; notes: string | null }

type Table = 'activites' | 'projets' | 'demarches';
const COLONNES: Record<Table, string> = {
  activites: 'id,titre,date,lieu,responsable,budget,statut,notes',
  projets: 'id,titre,objectif,responsable,budget,echeance,avancement,statut',
  demarches: 'id,titre,dossier,ordre,echeance,fait,notes',
};
const nombreOuNull = (v: unknown) => (v === null || v === undefined ? null : Number(v));

async function lister<T>(c: SupabaseClient, table: Table, assocId: string, tri: string): Promise<T[]> {
  const { data, error } = await c.from(table).select(COLONNES[table]).eq('association_id', assocId).order(tri, { ascending: true });
  if (error) throw traduire(error);
  return (data ?? []) as T[];
}
async function creer(c: SupabaseClient, table: Table, assocId: string, valeurs: object | object[]): Promise<void> {
  const lignes = (Array.isArray(valeurs) ? valeurs : [valeurs]).map((v) => ({ ...v, association_id: assocId }));
  const { error } = await c.from(table).insert(lignes);
  if (error) throw traduire(error);
}
async function modifier(c: SupabaseClient, table: Table, id: string, valeurs: object): Promise<void> {
  const { data, error } = await c.from(table).update(valeurs).eq('id', id).select('id');
  if (error) throw traduire(error);
  if (!data?.length) throw traduire({ code: '42501', message: 'refusé' });
}
async function retirer(c: SupabaseClient, table: Table, id: string): Promise<void> {
  const { error } = await c.from(table).delete().eq('id', id);
  if (error) throw traduire(error);
}

export const listerActivites = async (c: SupabaseClient, a: string) =>
  (await lister<Activite>(c, 'activites', a, 'date')).map((x) => ({ ...x, budget: nombreOuNull(x.budget) }));
export const creerActivite = (c: SupabaseClient, a: string, v: Omit<Activite, 'id'> | Omit<Activite, 'id'>[]) => creer(c, 'activites', a, v);
export const majActivite = (c: SupabaseClient, id: string, v: Partial<Activite>) => modifier(c, 'activites', id, v);
export const supprimerActivite = (c: SupabaseClient, id: string) => retirer(c, 'activites', id);

export const listerProjets = async (c: SupabaseClient, a: string) =>
  (await lister<Projet>(c, 'projets', a, 'created_at')).map((x) => ({ ...x, budget: nombreOuNull(x.budget), avancement: Number(x.avancement) }));
export const creerProjet = (c: SupabaseClient, a: string, v: Omit<Projet, 'id'> | Omit<Projet, 'id'>[]) => creer(c, 'projets', a, v);
export const majProjet = (c: SupabaseClient, id: string, v: Partial<Projet>) => modifier(c, 'projets', id, v);
export const supprimerProjet = (c: SupabaseClient, id: string) => retirer(c, 'projets', id);

export const listerEtapes = async (c: SupabaseClient, a: string) => (await lister<Etape>(c, 'demarches', a, 'ordre')).map((x) => ({ ...x, ordre: Number(x.ordre) }));
export const creerEtape = (c: SupabaseClient, a: string, v: Omit<Etape, 'id'> | Omit<Etape, 'id'>[]) => creer(c, 'demarches', a, v);
export const majEtape = (c: SupabaseClient, id: string, v: Partial<Etape>) => modifier(c, 'demarches', id, v);
export const supprimerEtape = (c: SupabaseClient, id: string) => retirer(c, 'demarches', id);
