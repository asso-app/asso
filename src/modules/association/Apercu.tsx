import { formaterMontant } from '../../lib/format';
import { texteSurAccent } from '../../lib/theme';

interface Props {
  nom: string; sousTitre?: string | null; logoUrl?: string | null; devise?: string;
  principale: string; secondaire: string; accent: string;
  caisses?: { nom: string; couleur: string }[];
}

/**
 * Aperçu en direct de l'en-tête et du tableau de bord.
 * Les couleurs sont passées en variables CSS LOCALES : l'aperçu change sans toucher au reste de la page.
 * (Montants d'exemple, pas de vraies données.)
 */
export function Apercu({ nom, sousTitre, logoUrl, devise = 'FCFA', principale, secondaire, accent, caisses = [] }: Props) {
  const style = { '--c-principale': principale, '--c-secondaire': secondaire, '--c-accent': accent, '--c-sur-principale': '#ffffff', '--c-sur-accent': texteSurAccent(accent) } as React.CSSProperties;
  const exemples = [420000, 185000, 96000, 310000, 54000];
  const liste = caisses.length ? caisses : [{ nom: 'Cotisation', couleur: principale }, { nom: 'Caisse secours', couleur: secondaire }];
  const total = liste.reduce((s, _c, i) => s + exemples[i % exemples.length], 0);
  return (
    <div style={style} className="overflow-hidden rounded-[20px] border border-bord" aria-label="Aperçu">
      <p className="bg-fond px-4 pt-3 text-xs font-medium uppercase tracking-wide text-doux">Aperçu</p>
      <div className="flex items-center gap-3 bg-fond px-4 py-3">
        {logoUrl
          ? <img src={logoUrl} alt="" className="h-12 w-12 rounded-full border-2 object-cover" style={{ borderColor: 'var(--c-accent)' }} />
          : <span className="flex h-12 w-12 items-center justify-center rounded-full text-lg" style={{ background: 'var(--c-principale)', color: 'var(--c-sur-principale)' }}>{(nom || '?').charAt(0).toUpperCase()}</span>}
        <div className="min-w-0">
          <p className="titre truncate text-lg leading-tight" style={{ color: 'var(--c-principale)' }}>{nom || 'Nom de l’association'}</p>
          {sousTitre && <p className="truncate text-xs text-doux">{sousTitre}</p>}
        </div>
      </div>
      <div className="flex flex-col gap-3 bg-fond px-4 pb-4">
        <div className="rounded-2xl p-4" style={{ background: 'var(--c-principale)', color: 'var(--c-sur-principale)' }}>
          <p className="text-xs opacity-80">Solde total</p>
          <p className="titre text-2xl">{formaterMontant(total, devise)}</p>
          <ul className="mt-3 flex flex-col gap-2">
            {liste.slice(0, 5).map((c, i) => (
              <li key={c.nom + i} className="text-xs">
                <div className="flex justify-between"><span>{c.nom}</span><span>{formaterMontant(exemples[i % exemples.length], devise)}</span></div>
                <div className="mt-1 h-1.5 rounded-full bg-white/25"><div className="h-1.5 rounded-full" style={{ width: `${30 + ((i * 23) % 60)}%`, background: i === 0 ? 'var(--c-secondaire)' : c.couleur }} /></div>
              </li>
            ))}
          </ul>
        </div>
        <div className="rounded-2xl p-4" style={{ background: 'var(--c-accent)', color: 'var(--c-sur-accent)' }}>
          <p className="text-xs opacity-90">Prochaine bénéficiaire</p>
          <p className="titre text-xl">Exemple Marie B.</p>
        </div>
      </div>
    </div>
  );
}
