import { useCallback, useEffect, useState } from 'react';
import { useDonnees } from '../lib/donnees';
import { fileSaisies, type BilanSynchro, type Saisie } from '../lib/horsligne/file';
import { useHorsLigne } from '../lib/horsligne/reseau';
import { useAssociation } from '../modules/association/AssociationContext';

const heure = (iso: string) => new Date(iso).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** Installation : le navigateur propose « Ajouter à l'écran d'accueil » ; ce bouton déclenche cette proposition. */
function useInstallation() {
  const [evenement, setEvenement] = useState<(Event & { prompt: () => Promise<void> }) | null>(null);
  useEffect(() => {
    const f = (e: Event) => { e.preventDefault(); setEvenement(e as Event & { prompt: () => Promise<void> }); };
    const ok = () => setEvenement(null);
    window.addEventListener('beforeinstallprompt', f); window.addEventListener('appinstalled', ok);
    return () => { window.removeEventListener('beforeinstallprompt', f); window.removeEventListener('appinstalled', ok); };
  }, []);
  return evenement ? async () => { await evenement.prompt(); setEvenement(null); } : null;
}

/**
 * Bandeau d'état : hors connexion, saisies en attente d'envoi, conflits à trancher, installation.
 * Pour la responsable il lance aussi l'envoi automatique : au retour du réseau, au chargement, et toutes les 20 secondes tant qu'il reste des saisies.
 */
export function EtatReseau() {
  const { assoc } = useAssociation();
  const { client, ecriture } = useDonnees();
  const horsLigne = useHorsLigne();
  const [saisies, setSaisies] = useState<Saisie[]>([]);
  const [bilan, setBilan] = useState<BilanSynchro | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const installer = useInstallation();

  const recharger = useCallback(() => { void fileSaisies.lister(assoc?.id).then(setSaisies); }, [assoc?.id]);
  useEffect(() => { recharger(); return fileSaisies.abonner(recharger); }, [recharger]);

  const envoyer = useCallback(async () => {
    if (!assoc || !ecriture) return;
    setEnvoi(true);
    const b = await fileSaisies.synchroniser(async (rpc, params) => await client.rpc(rpc, params), assoc.id);
    setEnvoi(false);
    if (b.envoyees > 0 || b.conflits > 0) setBilan(b);
  }, [assoc, ecriture, client]);

  const enAttente = saisies.filter((s) => s.statut === 'en_attente');
  const conflits = saisies.filter((s) => s.statut === 'conflit');
  useEffect(() => {
    if (!ecriture || enAttente.length === 0) return;
    const t = window.setInterval(() => { void envoyer(); }, 20_000);
    const surRetour = () => { void envoyer(); };
    window.addEventListener('online', surRetour);
    void envoyer();
    return () => { window.clearInterval(t); window.removeEventListener('online', surRetour); };
  }, [ecriture, enAttente.length, envoyer]);

  if (!horsLigne && saisies.length === 0 && !bilan && !installer) return null;
  return (
    <div className="flex flex-col gap-2 px-4 pt-2" data-testid="etat-reseau">
      {horsLigne && (
        <p role="status" className="carte border-accent py-2 text-sm" data-testid="bandeau-hors-ligne">
          <b>Hors connexion.</b> Vous voyez les dernières données reçues sur cet appareil.{ecriture ? ' Les versements et rapports de séance saisis maintenant seront gardés puis envoyés au retour du réseau.' : ''}
        </p>
      )}
      {enAttente.length > 0 && (
        <div role="status" className="carte border-accent py-2 text-sm" data-testid="saisies-en-attente">
          <p className="font-bold">{enAttente.length} saisie{enAttente.length > 1 ? 's' : ''} en attente d'envoi</p>
          <ul className="mt-1 list-disc pl-5 text-doux">{enAttente.map((s) => <li key={s.id}>{s.libelle} — saisie le {heure(s.cree_le)}</li>)}</ul>
          {ecriture && <button className="btn btn-doux mt-2" disabled={envoi || horsLigne} onClick={() => void envoyer()}>{envoi ? 'Envoi…' : 'Envoyer maintenant'}</button>}
        </div>
      )}
      {conflits.map((s) => (
        <div key={s.id} role="alert" className="carte py-2 text-sm" style={{ borderColor: 'var(--c-erreur)' }} data-testid="saisie-conflit">
          <p className="font-bold" style={{ color: 'var(--c-erreur)' }}>À vérifier : {s.libelle}</p>
          <p>Le serveur a refusé cette saisie : « {s.message} ». Elle est gardée telle quelle, sans être perdue, et la version déjà enregistrée n'est pas touchée.</p>
          {ecriture && (
            <div className="mt-2 flex flex-wrap gap-2">
              <button className="btn btn-doux" onClick={() => void fileSaisies.reessayer(s.id)}>Réessayer</button>
              <button className="btn btn-doux text-erreur" onClick={() => { if (window.confirm('Abandonner cette saisie ? Son contenu sera définitivement effacé de cet appareil.')) void fileSaisies.abandonner(s.id); }}>Abandonner cette saisie</button>
            </div>
          )}
        </div>
      ))}
      {bilan && (
        <p role="status" className="carte border-principale py-2 text-sm text-principale" data-testid="bilan-synchro">
          {bilan.envoyees > 0 ? `${bilan.envoyees} saisie${bilan.envoyees > 1 ? 's' : ''} envoyée${bilan.envoyees > 1 ? 's' : ''} au serveur. ` : ''}
          {bilan.conflits > 0 ? `${bilan.conflits} à vérifier. ` : ''}
          <button className="underline" onClick={() => window.location.reload()}>Actualiser l'écran</button>
          <button className="ml-3 underline" onClick={() => setBilan(null)}>Fermer</button>
        </p>
      )}
      {installer && <button className="btn btn-doux self-start" onClick={() => void installer()}>Installer l'application sur cet appareil</button>}
    </div>
  );
}
