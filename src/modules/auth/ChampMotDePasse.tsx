import { useState } from 'react';
import { Icone } from '../../components/Icones';

/** Champ de mot de passe avec un petit œil pour vérifier ce qu'on a tapé (on peut se tromper en écrivant sur téléphone). */
export function ChampMotDePasse({ value, onChange, autoComplete, minLength }: {
  value: string; onChange: (v: string) => void; autoComplete: 'current-password' | 'new-password'; minLength?: number;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <span className="relative block">
      <input className="champ w-full" style={{ paddingRight: 52 }} type={visible ? 'text' : 'password'} autoComplete={autoComplete}
        autoCapitalize="none" autoCorrect="off" spellCheck={false} required minLength={minLength} value={value} onChange={(e) => onChange(e.target.value)} />
      <button type="button" onClick={() => setVisible((v) => !v)} aria-pressed={visible} data-testid="voir-mot-de-passe"
        aria-label={visible ? 'Cacher le mot de passe' : 'Voir le mot de passe'}
        className="absolute right-1 top-1/2 flex -translate-y-1/2 items-center justify-center rounded-lg text-doux" style={{ width: 44, height: 44 }}>
        <Icone nom={visible ? 'oeilBarre' : 'oeil'} taille={22} />
      </button>
    </span>
  );
}
