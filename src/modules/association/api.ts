// Accès aux données de l'association (client « responsable »).
// La sécurité est faite par la RLS côté base : ces fonctions n'ont pas à la dupliquer.
import type { SupabaseClient } from '@supabase/supabase-js';
import { supabase } from '../../lib/supabase';
import type { Association, Caisse, Demarche } from './types';
import type { ModeleDemarches } from './modeles';

export class ErreurMetier extends Error {}

export function traduire(e: { code?: string; message: string }): ErreurMetier {
  if (e.code === '23505') {
    if (/caisses_nom_unique/.test(e.message)) return new ErreurMetier('Une caisse porte déjà ce nom.');
    if (/types_amende|amendes_nom/.test(e.message)) return new ErreurMetier('Ce nom est déjà pris.');
    return new ErreurMetier("Ce lien n'est pas disponible. Choisissez-en un autre.");
  }
  if (e.code === '23514' || e.code === 'P0001' || e.code === '22023') return new ErreurMetier(e.message);
  if (e.code === '42501') return new ErreurMetier("Vous n'avez pas le droit de faire cette action.");
  if (e.code === '23503') return new ErreurMetier('Cet élément est utilisé ailleurs et ne peut pas être supprimé.');
  if (!e.code && /fetch|network|load failed/i.test(e.message)) return new ErreurMetier('Pas de réseau pour le moment. Vérifiez votre connexion et réessayez.');
  return new ErreurMetier('Enregistrement impossible pour le moment. Réessayez.');
}

const normaliser = (a: Association): Association => ({
  ...a,
  qualites: Array.isArray(a.qualites) ? a.qualites : [],
  roles_bureau: Array.isArray(a.roles_bureau) ? a.roles_bureau : [],
  options: a.options ?? {},
  inscription_payante: a.inscription_payante !== false,
  taux_epargne: Number(a.taux_epargne ?? 0),
  taux_emprunt: Number(a.taux_emprunt ?? 0),
  unite_taux_emprunt: a.unite_taux_emprunt === 'an' ? 'an' : 'mois',
  duree_emprunt_mois: Number(a.duree_emprunt_mois ?? 6),
  duree_exercice_mois: Number(a.duree_exercice_mois ?? 12),
  duree_mandat_mois: Number(a.duree_mandat_mois ?? 24),
  mandat_debut: a.mandat_debut ?? null,
  mandat_fin: a.mandat_fin ?? null,
});

/** Les associations dont l'utilisateur connecté est administrateur (la RLS filtre). */
export async function listerMesAssociations(client: SupabaseClient = supabase): Promise<Association[]> {
  const { data, error } = await client.from('associations').select('*').order('created_at');
  if (error) throw traduire(error);
  return (data as Association[]).map(normaliser);
}

export async function creerAssociation(a: { nom: string; slug: string; sous_titre: string; ville: string; pays: string; devise: string }): Promise<string> {
  const { data, error } = await supabase.rpc('creer_association', {
    p_nom: a.nom, p_slug: a.slug, p_sous_titre: a.sous_titre || null, p_ville: a.ville || null, p_pays: a.pays || null, p_devise: a.devise || 'FCFA',
  });
  if (error) throw traduire(error);
  return data as string;
}

export async function majAssociation(id: string, patch: Partial<Association>): Promise<Association> {
  const { data, error } = await supabase.from('associations').update(patch).eq('id', id).select('*');
  if (error) throw traduire(error);
  if (!data || data.length !== 1) throw new ErreurMetier("Enregistrement refusé.");
  return normaliser(data[0] as Association);
}

export async function listerCaisses(associationId: string, client: SupabaseClient = supabase): Promise<Caisse[]> {
  const { data, error } = await client.from('caisses').select('*').eq('association_id', associationId).order('ordre');
  if (error) throw traduire(error);
  return data as Caisse[];
}

/**
 * Enregistre la liste complète des caisses : ajouts, renommages, ordre, suppressions.
 * Une caisse qui contient déjà des opérations n'est pas supprimée mais désactivée (l'historique reste).
 */
export async function enregistrerCaisses(associationId: string, liste: Caisse[], retirees: Caisse[]): Promise<{ desactivees: string[] }> {
  const desactivees: string[] = [];
  for (const c of retirees) {
    const { error } = await supabase.from('caisses').delete().eq('id', c.id);
    if (error) {
      if (error.code === '23503') {
        const r = await supabase.from('caisses').update({ active: false }).eq('id', c.id);
        if (r.error) throw traduire(r.error);
        desactivees.push(c.nom);
      } else throw traduire(error);
    }
  }
  for (const [i, c] of liste.entries()) {
    const ligne = { nom: c.nom.trim(), type: c.type, couleur: c.couleur, montant_defaut: c.montant_defaut, ordre: i + 1, active: c.active, objectif: c.objectif && c.objectif > 0 ? c.objectif : null, objectif_date: c.objectif && c.objectif > 0 ? c.objectif_date || null : null };
    const r = c.id.startsWith('nouvelle-')
      ? await supabase.from('caisses').insert({ ...ligne, association_id: associationId })
      : await supabase.from('caisses').update(ligne).eq('id', c.id);
    if (r.error) throw traduire(r.error);
  }
  return { desactivees };
}

/** Ajoute une caisse simple (projet social, projet récréatif…) et la renvoie. */
export async function creerCaisse(client: SupabaseClient, associationId: string, c: { nom: string; couleur: string; montant_defaut: number; objectif?: number | null; objectif_date?: string | null }, ordre: number): Promise<Caisse> {
  const { data, error } = await client.from('caisses').insert({ association_id: associationId, nom: c.nom.trim(), type: 'simple', couleur: c.couleur, montant_defaut: c.montant_defaut, ordre, active: true, objectif: c.objectif || null, objectif_date: c.objectif ? c.objectif_date || null : null }).select('*');
  if (error) throw traduire(error);
  if (!data || data.length !== 1) throw new ErreurMetier('Ajout refusé.');
  return data[0] as Caisse;
}

export async function listerDemarches(associationId: string): Promise<Demarche[]> {
  const { data, error } = await supabase.from('demarches').select('id,dossier,titre,ordre,fait').eq('association_id', associationId).order('ordre');
  if (error) throw traduire(error);
  return data as Demarche[];
}

/** Ajoute un modèle de démarches, sauf s'il existe déjà (même dossier). */
export async function ajouterModeleDemarches(associationId: string, m: ModeleDemarches, existantes: Demarche[]): Promise<boolean> {
  if (existantes.some((d) => d.dossier === m.titre)) return false;
  const debut = existantes.reduce((max, d) => Math.max(max, d.ordre), 0);
  const { error } = await supabase.from('demarches').insert(
    m.etapes.map((titre, i) => ({ association_id: associationId, dossier: m.titre, titre, ordre: debut + i + 1 })),
  );
  if (error) throw traduire(error);
  return true;
}

/** Envoie le logo (PNG carré) dans le dossier de l'association ; renvoie l'adresse publique. */
export async function televerserLogo(associationId: string, png: Blob): Promise<string> {
  const chemin = `${associationId}/logo.png`;
  const { error } = await supabase.storage.from('logos').upload(chemin, png, { upsert: true, contentType: 'image/png', cacheControl: '3600' });
  if (error) throw new ErreurMetier("L'envoi du logo a échoué. Vérifiez votre connexion.");
  const { data } = supabase.storage.from('logos').getPublicUrl(chemin);
  return `${data.publicUrl}?v=${Date.now()}`; // ?v= : force le rafraîchissement du cache
}
