import { estErreurReseau } from './reseau';
import { magasinIdb, MagasinMemoire, type Magasin } from './magasin';

/**
 * File d'attente des saisies faites sans réseau (versements d'une séance, rapport de séance).
 * Règle d'or : jamais de perte silencieuse. Une saisie quitte la file seulement quand le serveur l'a acceptée
 * ou quand la responsable l'abandonne elle-même. Refusée (déjà saisi ce jour, date prise…), elle reste en « conflit »
 * avec le message du serveur, à côté de la version déjà enregistrée : la responsable décide.
 */
export type RpcFile = 'enregistrer_versements_seance' | 'enregistrer_rapport_seance';
export interface Saisie {
  id: string; assoc_id: string; rpc: RpcFile; params: Record<string, unknown>; libelle: string; cree_le: string;
  statut: 'en_attente' | 'conflit'; message: string | null;
}
export type Appeler = (rpc: RpcFile, params: Record<string, unknown>) => Promise<{ data?: unknown; error: { code?: string; message?: string; status?: number } | null }>;
export interface BilanSynchro { envoyees: number; conflits: number; horsLigne: boolean }

export class FileSaisies {
  private ecouteurs = new Set<() => void>();
  private enCours = false;
  constructor(private magasin: Magasin<Saisie>, private identifiant: () => string = () => crypto.randomUUID()) {}

  abonner(f: () => void) { this.ecouteurs.add(f); return () => { this.ecouteurs.delete(f); }; }
  private signaler() { this.ecouteurs.forEach((f) => f()); }

  async lister(assocId?: string): Promise<Saisie[]> {
    return (await this.magasin.tout()).filter((s) => !assocId || s.assoc_id === assocId).sort((a, b) => a.cree_le.localeCompare(b.cree_le));
  }
  async ajouter(s: Pick<Saisie, 'assoc_id' | 'rpc' | 'params' | 'libelle'>): Promise<Saisie> {
    const saisie: Saisie = { ...s, id: this.identifiant(), cree_le: new Date().toISOString(), statut: 'en_attente', message: null };
    await this.magasin.ecrire(saisie.id, saisie); this.signaler(); return saisie;
  }
  async abandonner(id: string) { await this.magasin.supprimer(id); this.signaler(); }
  async reessayer(id: string) {
    const s = await this.magasin.lire(id);
    if (s) { await this.magasin.ecrire(id, { ...s, statut: 'en_attente', message: null }); this.signaler(); }
  }

  /** Envoie dans l'ordre les saisies en attente. S'arrête au premier défaut de réseau ; marque en conflit les refus du serveur. */
  async synchroniser(appeler: Appeler, assocId: string): Promise<BilanSynchro> {
    const bilan: BilanSynchro = { envoyees: 0, conflits: 0, horsLigne: false };
    if (this.enCours) return bilan;
    this.enCours = true;
    try {
      for (const s of (await this.lister(assocId)).filter((x) => x.statut === 'en_attente')) {
        let r: Awaited<ReturnType<Appeler>>;
        try { r = await appeler(s.rpc, s.params); } catch { bilan.horsLigne = true; break; }
        if (!r.error) { await this.magasin.supprimer(s.id); bilan.envoyees++; }
        else if (estErreurReseau(r.error)) { bilan.horsLigne = true; break; }
        else { await this.magasin.ecrire(s.id, { ...s, statut: 'conflit', message: r.error.message ?? 'Refusée par le serveur.' }); bilan.conflits++; }
      }
    } finally { this.enCours = false; this.signaler(); }
    return bilan;
  }
}

export const fileSaisies = new FileSaisies(typeof indexedDB === 'undefined' ? new MagasinMemoire<Saisie>() : magasinIdb<Saisie>('file', 'id'));

/**
 * Envoie tout de suite ; si le réseau manque, garde la saisie dans la file (état « en_file ») au lieu de la perdre.
 * Toute autre erreur (droits, règle métier) remonte normalement à l'écran.
 */
export async function envoyerOuMettreEnFile<T>(
  appeler: Appeler, file: FileSaisies, s: Pick<Saisie, 'assoc_id' | 'rpc' | 'params' | 'libelle'>,
): Promise<{ etat: 'envoye'; data: T } | { etat: 'en_file' } | { etat: 'erreur'; erreur: { code?: string; message?: string } }> {
  let r: Awaited<ReturnType<Appeler>>;
  try { r = await appeler(s.rpc, s.params); } catch { r = { error: { message: 'Failed to fetch' } }; }
  if (!r.error) return { etat: 'envoye', data: r.data as T };
  if (estErreurReseau(r.error)) { await file.ajouter(s); return { etat: 'en_file' }; }
  return { etat: 'erreur', erreur: r.error };
}
