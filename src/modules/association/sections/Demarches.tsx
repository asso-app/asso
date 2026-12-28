import { useEffect, useState, type FormEvent } from 'react';
import { ajouterModeleDemarches, listerDemarches } from '../api';
import { AVERTISSEMENT_DEMARCHES, MODELES_DEMARCHES } from '../modeles';
import type { Demarche, PropsSection } from '../types';
import { PiedSection, useEnregistrer } from '../ui';

/** Étape 5 — Démarches : choisir un modèle ou une liste vide. Ne crée jamais de doublon. */
export function Demarches({ assoc, onSaved, libelle, onRetour }: PropsSection) {
  const [existantes, setExistantes] = useState<Demarche[] | null>(null);
  const [choix, setChoix] = useState<string>('aucun');
  const [info, setInfo] = useState<string | null>(null);
  const { occupe, erreur, lancer } = useEnregistrer();

  useEffect(() => { void listerDemarches(assoc.id).then(setExistantes).catch(() => setExistantes([])); }, [assoc.id]);

  function envoyer(e: FormEvent) {
    e.preventDefault();
    void lancer(async () => {
      const modele = MODELES_DEMARCHES.find((m) => m.id === choix);
      if (modele && existantes) {
        const ajoute = await ajouterModeleDemarches(assoc.id, modele, existantes);
        if (!ajoute) { setInfo('Ce modèle est déjà présent.'); }
        setExistantes(await listerDemarches(assoc.id));
      }
      onSaved(assoc);
    });
  }

  const dossiers = existantes ? [...new Set(existantes.map((d) => d.dossier ?? 'Sans dossier'))] : [];
  return (
    <form onSubmit={envoyer} className="flex flex-col gap-4">
      <p role="note" className="carte text-sm text-doux">{AVERTISSEMENT_DEMARCHES}</p>
      {dossiers.length > 0 && (
        <div className="text-sm">
          <p className="font-medium">Déjà dans votre liste :</p>
          <ul className="list-disc pl-5 text-doux">{dossiers.map((d) => <li key={d}>{d} ({existantes!.filter((x) => (x.dossier ?? 'Sans dossier') === d).length} étapes)</li>)}</ul>
        </div>
      )}
      <fieldset className="flex flex-col gap-3">
        <legend className="mb-1 text-sm font-medium">Ajouter un modèle de démarches</legend>
        {MODELES_DEMARCHES.map((m) => (
          <label key={m.id} className="carte flex cursor-pointer items-start gap-3" style={{ minHeight: 44 }}>
            <input type="radio" name="modele" className="mt-1 h-5 w-5" checked={choix === m.id} onChange={() => setChoix(m.id)} />
            <span><span className="block font-medium">{m.titre}</span><span className="block text-xs text-doux">{m.reference} · {m.etapes.length} étapes</span></span>
          </label>
        ))}
        <label className="carte flex cursor-pointer items-start gap-3" style={{ minHeight: 44 }}>
          <input type="radio" name="modele" className="mt-1 h-5 w-5" checked={choix === 'aucun'} onChange={() => setChoix('aucun')} />
          <span><span className="block font-medium">Aucun modèle (liste vide)</span><span className="block text-xs text-doux">Pour les autres pays, ou si vous préférez saisir vos étapes vous-même.</span></span>
        </label>
      </fieldset>
      {info && <p role="status" className="text-sm text-doux">{info}</p>}
      <PiedSection libelle={libelle} occupe={occupe} erreur={erreur} onRetour={onRetour} desactive={existantes === null} />
    </form>
  );
}
