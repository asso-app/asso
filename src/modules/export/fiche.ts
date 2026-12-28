import type { SupabaseClient } from '@supabase/supabase-js';
import { traduire } from '../association/api';
import type { Association } from '../association/types';
import { synthesePresences } from '../seance/api';
import { versementsParCaisse } from '../fiche/versements';
import { listerCaisses } from '../association/api';
import { listerExercices } from '../exercice/api';
import { versementsParExercice } from '../exercice/periode';
import { listerTours, suiviAmendes, suiviEmprunts, syntheseEpargne, totauxCaisses } from '../tresorerie/api';
import type { DonneesFiche } from './pdf';

/** Rassemble ce qu'il faut pour la fiche d'une membre, avec les droits de celui qui regarde (la base filtre). */
export async function chargerFiche(c: SupabaseClient, a: Association, membreId: string): Promise<DonneesFiche> {
  const [fiche, ops, ins, totaux, epargne, emprunts, presences, amendes, exos, toutesCaisses] = await Promise.all([
    c.from('membres').select('nom,qualite,role_bureau,telephone,date_adhesion').eq('id', membreId),
    c.from('operations').select('date,caisse_id,sens,montant,emprunt_id,amende_id').eq('association_id', a.id).eq('membre_id', membreId),
    c.from('inscriptions').select('frais,payee,date_paiement').eq('association_id', a.id).eq('membre_id', membreId),
    totauxCaisses(c, a.id), syntheseEpargne(c, a.id, membreId), suiviEmprunts(c, a.id, membreId), synthesePresences(c, a.id, membreId), suiviAmendes(c, a.id, membreId),
    listerExercices(c, a.id).catch(() => []), listerCaisses(a.id, c).catch(() => []),
  ]);
  if (fiche.error) throw traduire(fiche.error);
  if (ops.error) throw traduire(ops.error);
  const m = fiche.data?.[0];
  if (!m) throw traduire({ code: '22023', message: 'Fiche introuvable.' });

  // Toutes les caisses actives (une caisse récente sans versement y figure à 0), avec ce qui est ressorti de la caisse
  const versements = versementsParCaisse(totaux, ops.data as { caisse_id: string; sens: string; montant: number; emprunt_id: string | null; amende_id: string | null }[])
    .map((v) => ({ caisse: v.nom, type: v.type, total: v.verse, recu: v.recu }));

  const fr = (d: string) => new Date(d).toLocaleDateString('fr-FR');
  const exercices = versementsParExercice(exos, ops.data as { date: string; caisse_id: string; sens: string; montant: number; emprunt_id: string | null; amende_id: string | null }[],
    toutesCaisses.map((x) => ({ id: x.id, nom: x.nom, couleur: x.couleur })))
    .map((x) => ({ libelle: `Exercice n° ${x.exercice.numero} (${fr(x.exercice.date_debut)} – ${x.exercice.date_fin ? fr(x.exercice.date_fin) : 'en cours'})`, verse: x.verse, recu: x.recu }));

  // Rang : par le classement lisible de tous (la membre ne lit que le sien, grâce à « est_moi »), sinon par la table des tours
  let rang: DonneesFiche['rang'] = null;
  const tontine = totaux.find((t) => t.type === 'tontine');
  if (tontine) {
    const r = await c.rpc('classement_cotisation', { p_caisse: tontine.caisse_id, p_assoc: a.id });
    const moi = !r.error ? (r.data as { rang: number; statut: string; est_moi: boolean }[]).find((x) => x.est_moi) : undefined;
    if (moi) rang = { caisse: tontine.nom, rang: moi.rang, servie: moi.statut === 'servie' };
    else { const t = (await listerTours(c, tontine.caisse_id).catch(() => [])).find((x) => x.membre_id === membreId); if (t) rang = { caisse: tontine.nom, rang: t.rang, servie: t.statut === 'servie' }; }
  }
  const i = ins.data?.[0] as { frais: number; payee: boolean; date_paiement: string | null } | undefined;
  return { ...m, inscription: i ? { frais: Number(i.frais), payee: i.payee, date_paiement: i.date_paiement } : null, versements, exercices, rang, epargne, emprunts, amendes, presences };
}
