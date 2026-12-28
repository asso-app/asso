import { formaterMontant } from '../../lib/format';
import type { Emprunt } from './api';

export const dateFr = (d: string | null) => (d ? new Date(d.length === 10 ? d + 'T12:00:00' : d).toLocaleDateString('fr-FR') : '—');

/** Phrase de suivi : « Remboursé », « En retard de 12 jours », « À rembourser avant le … (dans 20 jours) ». */
export function etatEmprunt(e: Emprunt) {
  if (e.statut === 'rembourse') return { texte: 'Remboursé', ton: 'ok' as const };
  const j = Math.abs(e.jours_restants);
  if (e.en_retard) return { texte: `En retard de ${j} jour${j > 1 ? 's' : ''}`, ton: 'alerte' as const };
  if (e.jours_restants === 0) return { texte: "À rembourser aujourd'hui", ton: 'attention' as const };
  return { texte: `Dans ${j} jour${j > 1 ? 's' : ''}`, ton: e.jours_restants <= 15 ? ('attention' as const) : ('neutre' as const) };
}

/** Carte lecture seule d'un emprunt : montant, taux, échéance, remboursé / reste, barre de progression. */
export function EmpruntCarte({ e, devise, avecNom, children }: { e: Emprunt; devise: string; avecNom?: boolean; children?: React.ReactNode }) {
  const f = (n: number) => formaterMontant(n, devise);
  const etat = etatEmprunt(e);
  const pct = Math.min(100, Math.round((e.rembourse / Math.max(1, e.total_du)) * 100));
  const style = etat.ton === 'alerte' ? { color: 'var(--c-erreur)', borderColor: 'var(--c-erreur)' }
    : etat.ton === 'ok' ? { background: 'var(--c-secondaire)', color: '#fff', borderColor: 'transparent' }
    : etat.ton === 'attention' ? { background: 'var(--c-accent)', color: 'var(--c-sur-accent)', borderColor: 'transparent' } : undefined;
  return (
    <li className="carte flex flex-col gap-2" data-testid="emprunt">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="titre text-lg">{avecNom ? e.nom : `Emprunt de ${f(e.montant)}`}</h3>
        <span className="rounded-full border border-bord px-2 py-0.5 text-xs font-medium" style={style}>{etat.texte}</span>
      </div>
      <p className="text-sm text-doux">
        {avecNom ? `${f(e.montant)} · ` : ''}pris le {dateFr(e.date_decaissement)} dans « {e.caisse_nom} » · {String(e.taux).replace('.', ',')} % par {e.unite_taux} sur {e.duree_mois} mois
      </p>
      <dl className="grid grid-cols-3 gap-2 text-xs">
        <div><dt className="text-doux">Total à rendre</dt><dd className="font-bold">{f(e.total_du)}</dd></div>
        <div><dt className="text-doux">Déjà remboursé</dt><dd className="font-bold">{f(e.rembourse)}</dd></div>
        <div><dt className="text-doux">Reste à payer</dt><dd className="font-bold" style={e.en_retard ? { color: 'var(--c-erreur)' } : undefined}>{f(e.reste)}</dd></div>
      </dl>
      <div className="h-2 overflow-hidden rounded-full bg-bord" role="img" aria-label={`Remboursé à ${pct} %`}>
        <div className="h-full rounded-full" style={{ width: `${pct}%`, background: 'var(--c-principale)' }} />
      </div>
      <p className="text-sm">Date limite : <b>{dateFr(e.date_limite)}</b></p>
      {e.notes && <p className="text-xs text-doux">{e.notes}</p>}
      {children}
    </li>
  );
}
