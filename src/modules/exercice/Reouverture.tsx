import { useState, type FormEvent } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Modal } from '../../components/Modal';
import { ErreurMetier } from '../association/api';
import { PiedSection, useEnregistrer } from '../association/ui';
import { confirmationComplete, type ConfirmationBureau as Conf, type ResultatAction } from './api';
import { ConfirmationBureau } from './ConfirmationBureau';

/** Rouvrir une caisse ou le dernier exercice : même confirmation du bureau que pour clôturer. */
export function Reouverture({ client, assocId, titre, message, libelle, action, onClose, onFait }: {
  client: SupabaseClient; assocId: string; titre: string; message: string; libelle: string;
  action: (conf: Conf) => Promise<ResultatAction>; onClose: () => void; onFait: () => void;
}) {
  const [conf, setConf] = useState<Conf>({ membre: '', code: '' });
  const { occupe, erreur, lancer, setErreur } = useEnregistrer();
  function envoyer(e: FormEvent) {
    e.preventDefault();
    if (!confirmationComplete(conf)) { setErreur('Le membre du bureau doit choisir son nom et taper son code à 4 chiffres.'); return; }
    void lancer(async () => {
      const r = await action(conf);
      if (!r.ok) throw new ErreurMetier(r.message);
      onFait();
    });
  }
  return (
    <Modal titre={titre} onClose={onClose}>
      <form onSubmit={envoyer} className="flex flex-col gap-4">
        <p className="text-sm">{message}</p>
        <ConfirmationBureau client={client} assocId={assocId} valeur={conf} onChange={setConf} />
        <PiedSection libelle={libelle} occupe={occupe} erreur={erreur} onRetour={onClose} />
      </form>
    </Modal>
  );
}
