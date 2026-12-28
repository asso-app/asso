import { useState, type ReactNode } from 'react';
import { ErreurMetier } from './api';

export function Champ({ label, aide, children }: { label: string; aide?: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-sm font-medium">
      {label}
      {children}
      {aide && <span className="text-xs font-normal text-doux">{aide}</span>}
    </label>
  );
}

/** Enveloppe un enregistrement : état « en cours », message d'erreur lisible. */
export function useEnregistrer() {
  const [occupe, setOccupe] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  async function lancer(action: () => Promise<void>) {
    setOccupe(true); setErreur(null);
    try { await action(); }
    catch (e) { setErreur(e instanceof ErreurMetier ? e.message : 'Une erreur est survenue. Réessayez.'); }
    setOccupe(false);
  }
  return { occupe, erreur, lancer, setErreur };
}

export function PiedSection({ libelle, occupe, erreur, onRetour, desactive }: {
  libelle: string; occupe: boolean; erreur: string | null; onRetour?: () => void; desactive?: boolean;
}) {
  return (
    <div className="flex flex-col gap-3 pt-2">
      {erreur && <p role="alert" className="text-sm font-medium text-erreur">{erreur}</p>}
      <div className="flex gap-3">
        {onRetour && <button type="button" className="btn btn-doux" onClick={onRetour}>Retour</button>}
        <button className="btn flex-1" disabled={occupe || desactive}>{occupe ? 'Enregistrement…' : libelle}</button>
      </div>
    </div>
  );
}

/** Liste de mots modifiable (qualités des membres, rôles du bureau). */
export function ListeEditable({ valeurs, onChange, exemple }: { valeurs: string[]; onChange: (v: string[]) => void; exemple: string }) {
  const [nouveau, setNouveau] = useState('');
  const ajouter = () => {
    const v = nouveau.trim();
    if (v && !valeurs.some((x) => x.toLowerCase() === v.toLowerCase())) onChange([...valeurs, v]);
    setNouveau('');
  };
  return (
    <div className="flex flex-col gap-2">
      <ul className="flex flex-wrap gap-2">
        {valeurs.map((v) => (
          <li key={v} className="flex items-center gap-1 rounded-full border-2 border-bord bg-carte py-1 pl-3 pr-1 text-sm">
            {v}
            <button type="button" className="flex h-9 w-9 items-center justify-center rounded-full text-doux" aria-label={`Retirer ${v}`} onClick={() => onChange(valeurs.filter((x) => x !== v))}>✕</button>
          </li>
        ))}
        {valeurs.length === 0 && <li className="text-sm text-doux">Aucun élément pour le moment.</li>}
      </ul>
      <div className="flex gap-2">
        <input className="champ" value={nouveau} placeholder={exemple} onChange={(e) => setNouveau(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); ajouter(); } }} aria-label={`Ajouter : ${exemple}`} />
        <button type="button" className="btn btn-doux" onClick={ajouter}>Ajouter</button>
      </div>
    </div>
  );
}
