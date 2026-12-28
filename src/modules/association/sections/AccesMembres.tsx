import { lienMembres } from '../../../lib/base';
import { useState, type FormEvent } from 'react';
import { majAssociation } from '../api';
import type { PropsSection } from '../types';
import { PiedSection, useEnregistrer } from '../ui';

/** Ce que voient les membres + lien de connexion à leur envoyer. */
export function AccesMembres({ assoc, onSaved, libelle }: Omit<PropsSection, 'onRetour'>) {
  const [rapports, setRapports] = useState(Boolean(assoc.options.rapports_visibles_membres));
  const [liste, setListe] = useState(assoc.options.liste_noms_connexion !== false);
  const [copie, setCopie] = useState(false);
  const { occupe, erreur, lancer } = useEnregistrer();
  const lien = lienMembres(assoc.slug);

  function envoyer(e: FormEvent) {
    e.preventDefault();
    void lancer(async () => onSaved(await majAssociation(assoc.id, { options: { ...assoc.options, rapports_visibles_membres: rapports, liste_noms_connexion: liste } })));
  }
  async function copier() {
    try { await navigator.clipboard.writeText(lien); setCopie(true); setTimeout(() => setCopie(false), 2000); } catch { /* le lien reste affiché */ }
  }

  return (
    <form onSubmit={envoyer} className="flex flex-col gap-4">
      <div className="carte flex flex-col gap-2">
        <p className="text-sm font-medium">Lien de connexion à envoyer aux membres</p>
        <p className="break-all text-sm text-principale" data-testid="lien-membres">{lien}</p>
        <button type="button" className="btn btn-doux" onClick={() => void copier()}>{copie ? 'Lien copié ✓' : 'Copier le lien'}</button>
      </div>
      <label className="flex items-start gap-3 text-sm" style={{ minHeight: 44 }}>
        <input type="checkbox" className="mt-0.5 h-5 w-5" checked={rapports} onChange={(e) => setRapports(e.target.checked)} />
        <span><b>Les membres peuvent lire les rapports de séance.</b><br /><span className="text-doux">Désactivé : seules les personnes du bureau les voient.</span></span>
      </label>
      <label className="flex items-start gap-3 text-sm" style={{ minHeight: 44 }}>
        <input type="checkbox" className="mt-0.5 h-5 w-5" checked={liste} onChange={(e) => setListe(e.target.checked)} />
        <span><b>Afficher la liste des prénoms à la connexion.</b><br /><span className="text-doux">Désactivé : chaque membre saisit son numéro de téléphone. Plus discret, un peu moins simple.</span></span>
      </label>
      <PiedSection libelle={libelle} occupe={occupe} erreur={erreur} />
    </form>
  );
}
