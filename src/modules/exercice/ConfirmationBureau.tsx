import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { listerMembres, type Membre } from '../membres/api';
import type { ConfirmationBureau as Confirmation } from './api';

const estPresidence = (m: Membre) => /pr[ée]sident/i.test(m.role_bureau ?? '') && !/vice/i.test(m.role_bureau ?? '');

/**
 * Confirmation par un membre du bureau (de préférence la présidente ou le président) : elle choisit son nom
 * et tape SON code personnel à 4 chiffres. Sans cela, aucune clôture ni réouverture n'est possible.
 */
export function ConfirmationBureau({ client, assocId, valeur, onChange }: {
  client: SupabaseClient; assocId: string; valeur: Confirmation; onChange: (c: Confirmation) => void;
}) {
  const [bureau, setBureau] = useState<Membre[] | null>(null);
  useEffect(() => {
    void listerMembres(client, assocId).then((l) => {
      const b = l.filter((m) => m.active && m.acces_bureau).sort((a, c) => Number(estPresidence(c)) - Number(estPresidence(a)) || a.nom.localeCompare(c.nom, 'fr'));
      setBureau(b);
      if (b[0]) onChange({ membre: b[0].id, code: '' });
    }).catch(() => setBureau([]));
  }, [client, assocId]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <fieldset className="flex flex-col gap-3 rounded-xl border-2 border-bord p-3" data-testid="confirmation-bureau">
      <legend className="px-1 text-sm font-bold">Confirmation du bureau</legend>
      {bureau === null && <p className="text-sm text-doux">Chargement…</p>}
      {bureau && bureau.length === 0 && (
        <p className="text-sm text-erreur">Aucun membre actif n'a l'accès « bureau ». Donnez cet accès à la présidente ou au président dans l'onglet Membres, puis générez-lui un code.</p>
      )}
      {bureau && bureau.length > 0 && (<>
        <p className="text-xs text-doux">Un membre du bureau, de préférence la présidente ou le président, confirme avec son code personnel à 4 chiffres.</p>
        <label className="flex flex-col gap-1 text-sm font-medium">Qui confirme ?
          <select className="champ" value={valeur.membre} onChange={(e) => onChange({ membre: e.target.value, code: '' })}>
            {bureau.map((m) => <option key={m.id} value={m.id}>{m.nom}{m.role_bureau ? ` — ${m.role_bureau}` : ''}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">Son code personnel
          <input className="champ" type="password" inputMode="numeric" autoComplete="off" maxLength={4} pattern="\d{4}" placeholder="••••" aria-label="Code personnel du membre du bureau"
            value={valeur.code} onChange={(e) => onChange({ ...valeur, code: e.target.value.replace(/\D/g, '').slice(0, 4) })} />
        </label>
      </>)}
    </fieldset>
  );
}
