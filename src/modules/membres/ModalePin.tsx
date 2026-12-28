import { lienMembres } from '../../lib/base';
import { useState } from 'react';
import { Modal } from '../../components/Modal';
import type { Association } from '../association/types';

/** Affiche le code UNE fois. Il n'est plus récupérable ensuite (seul le hash est conservé). */
export function ModalePin({ assoc, nom, pin, onClose }: { assoc: Association; nom: string; pin: string; onClose: () => void }) {
  const [copie, setCopie] = useState(false);
  const lien = lienMembres(assoc.slug);
  const message = `Bonjour ${nom.split(' ')[0]}, voici votre accès à « ${assoc.nom} » :\nLien : ${lien}\nVotre code secret : ${pin}\nNe le partagez avec personne.`;
  async function copier() { try { await navigator.clipboard.writeText(message); setCopie(true); } catch { /* le message reste affiché */ } }
  return (
    <Modal titre={`Code de ${nom}`} onClose={onClose}>
      <p className="text-sm text-doux">Notez-le ou envoyez-le maintenant : il ne sera <b>plus jamais affiché</b>. En cas d'oubli, il faudra en générer un nouveau.</p>
      <p className="my-5 text-center text-5xl font-bold tracking-[0.3em]" aria-label={`Code ${pin.split('').join(' ')}`} data-testid="pin">{pin}</p>
      <pre className="carte whitespace-pre-wrap text-xs">{message}</pre>
      <div className="mt-4 flex gap-3">
        <button className="btn btn-doux flex-1" onClick={() => void copier()}>{copie ? 'Message copié ✓' : 'Copier le message'}</button>
        <button className="btn flex-1" onClick={onClose}>J'ai noté le code</button>
      </div>
    </Modal>
  );
}
