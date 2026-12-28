import { useState, type FormEvent } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Modal } from '../../components/Modal';
import { creerCaisse } from '../association/api';
import { COULEURS_CAISSE } from '../association/modeles';
import type { Association, Caisse } from '../association/types';
import { PiedSection, useEnregistrer } from '../association/ui';

/** Caisses ajoutées pendant que l'écran est ouvert : elles s'ajoutent à la liste reçue sans attendre son rechargement. */
export function useCaissesAjoutees(caisses: Caisse[]) {
  const [ajoutees, setAjoutees] = useState<Caisse[]>([]);
  const toutes = [...caisses, ...ajoutees.filter((a) => !caisses.some((c) => c.id === a.id))];
  return { toutes, ajouter: (c: Caisse) => setAjoutees((l) => [...l, c]) };
}

/**
 * Ajoute une caisse en cours de séance (projet social, projet récréatif, fête de fin d'année…).
 * Elle est tout de suite une colonne de la saisie, et apparaît dans la fiche de chaque membre.
 */
export function NouvelleCaisse({ client, assoc, existantes, onClose, onCreee }: {
  client: SupabaseClient; assoc: Association; existantes: Caisse[]; onClose: () => void; onCreee: (c: Caisse) => void;
}) {
  const [nom, setNom] = useState('');
  const [montant, setMontant] = useState(0);
  const libre = COULEURS_CAISSE.find((c) => !existantes.some((e) => e.couleur.toLowerCase() === c)) ?? COULEURS_CAISSE[existantes.length % COULEURS_CAISSE.length];
  const [couleur, setCouleur] = useState(libre);
  const [objectif, setObjectif] = useState(0);
  const [dateObjectif, setDateObjectif] = useState('');
  const { occupe, erreur, lancer, setErreur } = useEnregistrer();

  function envoyer(e: FormEvent) {
    e.preventDefault();
    const n = nom.trim();
    if (!n) { setErreur('Donnez un nom à la caisse.'); return; }
    if (existantes.some((c) => c.nom.trim().toLowerCase() === n.toLowerCase())) { setErreur('Une caisse porte déjà ce nom.'); return; }
    void lancer(async () => {
      const ordre = existantes.reduce((m, c) => Math.max(m, c.ordre), 0) + 1;
      onCreee(await creerCaisse(client, assoc.id, { nom: n, couleur, montant_defaut: montant, objectif: objectif || null, objectif_date: dateObjectif || null }, ordre));
    });
  }
  return (
    <Modal titre="Nouvelle caisse" onClose={onClose}>
      <form onSubmit={envoyer} className="flex flex-col gap-4">
        <p className="text-xs text-doux">Par exemple « Projet social » ou « Projet récréatif ». La caisse sert tout de suite dans cette saisie et apparaît dans la fiche de chaque membre. Vous pourrez la renommer ou la retirer dans Réglages › Caisses.</p>
        <label className="flex flex-col gap-1 text-sm font-medium">Nom de la caisse
          <input className="champ" required autoFocus value={nom} onChange={(e) => setNom(e.target.value)} placeholder="Projet social" maxLength={60} />
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">Montant habituel par membre ({assoc.devise})
          <input className="champ" type="number" inputMode="numeric" min={0} step={1} value={montant || ''} placeholder="0 = montant libre" onChange={(e) => setMontant(Math.max(0, Math.round(Number(e.target.value) || 0)))} />
          <span className="text-xs font-normal text-doux">Facultatif : pré-remplit la case de chaque membre à chaque séance.</span>
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">Objectif à atteindre ({assoc.devise})
          <input className="champ" type="number" inputMode="numeric" min={0} step={1} value={objectif || ''} placeholder="Aucun objectif" onChange={(e) => setObjectif(Math.max(0, Math.round(Number(e.target.value) || 0)))} />
          <span className="text-xs font-normal text-doux">Facultatif : une jauge montre où en est la caisse (ex. 500 000 F pour un projet social).</span>
        </label>
        {objectif > 0 && (
          <label className="flex flex-col gap-1 text-sm font-medium">À atteindre avant le (facultatif)
            <input className="champ" type="date" value={dateObjectif} onChange={(e) => setDateObjectif(e.target.value)} />
          </label>
        )}
        <label className="flex items-center justify-between gap-3 text-sm font-medium">Couleur
          <input type="color" value={couleur} onChange={(e) => setCouleur(e.target.value)} aria-label="Couleur de la caisse" className="h-12 w-14 cursor-pointer rounded-xl border-2 border-bord bg-transparent p-1" />
        </label>
        <PiedSection libelle="Ajouter la caisse" occupe={occupe} erreur={erreur} onRetour={onClose} />
      </form>
    </Modal>
  );
}
