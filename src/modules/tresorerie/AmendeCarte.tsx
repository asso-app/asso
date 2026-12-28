import { formaterMontant } from '../../lib/format';
import type { Amende } from './api';
import { dateFr } from './EmpruntCarte';

/** Phrase de suivi d'une amende : « Payée », « Payée en partie », « À payer », « Annulée ». */
export function etatAmende(a: Amende) {
  if (a.statut === 'annulee') return { texte: 'Annulée', ton: 'neutre' as const };
  if (a.statut === 'payee') return { texte: 'Payée', ton: 'ok' as const };
  if (a.paye > 0) return { texte: 'Payée en partie', ton: 'attention' as const };
  return { texte: 'À payer', ton: 'alerte' as const };
}

/** Carte lecture seule d'une amende : type, date, motif, montant, payé, reste. */
export function AmendeCarte({ a, devise, avecNom, children }: { a: Amende; devise: string; avecNom?: boolean; children?: React.ReactNode }) {
  const f = (n: number) => formaterMontant(n, devise);
  const etat = etatAmende(a);
  const style = etat.ton === 'alerte' ? { color: 'var(--c-erreur)', borderColor: 'var(--c-erreur)' }
    : etat.ton === 'ok' ? { background: 'var(--c-secondaire)', color: '#fff', borderColor: 'transparent' }
    : etat.ton === 'attention' ? { background: 'var(--c-accent)', color: 'var(--c-sur-accent)', borderColor: 'transparent' } : undefined;
  return (
    <li className="carte flex flex-col gap-2" data-testid="amende" style={a.statut === 'annulee' ? { opacity: 0.7 } : undefined}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="titre text-lg">{a.type_nom}{avecNom ? ` · ${a.nom}` : ''}</h3>
        <span className="rounded-full border border-bord px-2 py-0.5 text-xs font-medium" style={style}>{etat.texte}</span>
      </div>
      <p className="text-sm text-doux">Le {dateFr(a.date)} · versée dans « {a.caisse_nom} »{a.motif ? ` · ${a.motif}` : ''}</p>
      <dl className="grid grid-cols-3 gap-2 text-xs">
        <div><dt className="text-doux">Montant</dt><dd className="font-bold">{f(a.montant)}</dd></div>
        <div><dt className="text-doux">Déjà payé</dt><dd className="font-bold">{f(a.paye)}</dd></div>
        <div><dt className="text-doux">Reste à payer</dt><dd className="font-bold" style={a.reste > 0 ? { color: 'var(--c-erreur)' } : undefined}>{f(a.reste)}</dd></div>
      </dl>
      {children}
    </li>
  );
}
