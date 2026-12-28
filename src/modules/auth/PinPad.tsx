import { useEffect } from 'react';
import { t } from '../../i18n/fr';

/** Clavier à gros boutons pour saisir un code à 4 chiffres (pensé pour le téléphone). */
export function PinPad({ valeur, onChange, desactive }: { valeur: string; onChange: (v: string) => void; desactive?: boolean }) {
  const ajouter = (c: string) => { if (!desactive && valeur.length < 4) onChange(valeur + c); };
  const effacer = () => { if (!desactive) onChange(valeur.slice(0, -1)); };

  // Clavier physique (ordinateur)
  useEffect(() => {
    const touche = (e: KeyboardEvent) => {
      if (/^\d$/.test(e.key)) ajouter(e.key);
      else if (e.key === 'Backspace') effacer();
    };
    window.addEventListener('keydown', touche);
    return () => window.removeEventListener('keydown', touche);
  });

  return (
    <div>
      <div className="mb-4 flex justify-center gap-3" role="img" aria-label={`${valeur.length} chiffres sur 4 saisis`}>
        {[0, 1, 2, 3].map((i) => (
          <span key={i} className="h-4 w-4 rounded-full border-2 border-principale" style={{ background: i < valeur.length ? 'var(--c-principale)' : 'transparent' }} />
        ))}
      </div>
      <div className="grid grid-cols-3 gap-3">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((c) => (
          <button key={c} type="button" className="touche" onClick={() => ajouter(c)} disabled={desactive}>{c}</button>
        ))}
        <span />
        <button type="button" className="touche" onClick={() => ajouter('0')} disabled={desactive}>0</button>
        <button type="button" className="touche text-base" onClick={effacer} disabled={desactive} aria-label={t.membre.effacer}>⌫</button>
      </div>
    </div>
  );
}
