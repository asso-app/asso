import { useEffect, useState } from 'react';
import { NavLink, Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { useDonnees } from '../../lib/donnees';
import { effacerSessionMembre } from '../../lib/sessionMembre';
import { t } from '../../i18n/fr';
import { useAssociation } from '../association/AssociationContext';
import { Assistant } from '../association/Assistant';
import { EtatReseau } from '../../components/EtatReseau';
import { Icone, type NomIcone } from '../../components/Icones';
import { LogoAsso } from '../../components/LogoAsso';
import { Modal } from '../../components/Modal';
import { fileSaisies } from '../../lib/horsligne/file';
import { espaceSuspendu } from '../plateforme/api';
import { useSuperAdmin } from '../plateforme/useSuperAdmin';
import { viderCache } from '../../lib/horsligne/cache';

/**
 * Coque commune : en-tête + onglets collants.
 *  - responsable : assistant au premier passage, puis Tableau de bord / Membres / Trésorerie / Réglages
 *  - bureau : mêmes écrans sauf Réglages, en lecture seule
 *  - membre : sa fiche seulement
 */
export function EspaceAdmin() {
  const { assoc, charge, erreur, recharger } = useAssociation();
  const { role, base, slug } = useDonnees();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [plus, setPlus] = useState(false);
  const estMembre = role !== 'admin';
  const superAdmin = useSuperAdmin(!estMembre);
  // Responsable sans association visible : suspendue (on le dit) ou pas encore créée (assistant)
  const [suspendue, setSuspendue] = useState<string | null | undefined>(undefined);
  useEffect(() => { if (!estMembre && charge && !erreur && !assoc) void espaceSuspendu().then(setSuspendue); }, [estMembre, charge, erreur, assoc]);

  // Accès retiré (code régénéré, membre désactivée, association suspendue) : le serveur ne renvoie plus rien.
  useEffect(() => {
    if (estMembre && charge && !erreur && !assoc) { effacerSessionMembre(); navigate(`/a/${slug}`, { replace: true }); }
  }, [estMembre, charge, erreur, assoc, slug, navigate]);

  if (!charge) return <main className="mx-auto max-w-xl p-8 text-center text-doux">{t.app.chargement}</main>;
  if (erreur) {
    return (
      <main className="mx-auto flex max-w-xl flex-col items-center gap-4 p-8 text-center">
        <p className="text-erreur" role="alert">Impossible de charger votre association. Vérifiez votre connexion.</p>
        <button className="btn" onClick={() => void recharger()}>Réessayer</button>
      </main>
    );
  }
  if (!assoc && !estMembre) {
    if (suspendue === undefined || superAdmin === null) return <main className="mx-auto max-w-xl p-8 text-center text-doux">{t.app.chargement}</main>;
    if (suspendue) return <Suspendu nom={suspendue} />;
    if (superAdmin) return <Navigate to="/plateforme" replace />;
  }
  if (!assoc) return estMembre ? <main className="p-8 text-center text-doux">{t.app.chargement}</main> : <Assistant />;
  if (!estMembre && !assoc.options.assistant_termine) return <Assistant />;

  const date = new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const pastille = ({ isActive }: { isActive: boolean }) =>
    `inline-flex min-h-11 shrink-0 items-center rounded-full border-2 px-4 text-sm font-bold ${isActive ? 'border-principale bg-principale text-sur-principale' : 'border-bord bg-carte text-texte'}`;
  // Les écrans, dans l'ordre : les 4 premiers vont dans la barre du bas (téléphone), les autres sous « Plus »
  const ecrans: { to: string; libelle: string; icone: NomIcone; fin?: boolean }[] = [
    { to: base, libelle: role === 'membre' ? 'Ma fiche' : 'Tableau de bord', icone: 'accueil', fin: true },
    ...(role !== 'membre' ? [{ to: `${base}/membres`, libelle: 'Membres', icone: 'membres' as const }, { to: `${base}/tresorerie`, libelle: 'Trésorerie', icone: 'tresorerie' as const }] : []),
    { to: `${base}/calendrier`, libelle: 'Calendrier', icone: 'calendrier' },
    ...(role !== 'membre' || assoc.options.rapports_visibles_membres ? [{ to: `${base}/seances`, libelle: 'Séances', icone: 'seances' as const }] : []),
    { to: `${base}/activites`, libelle: 'Activités', icone: 'activites' },
    { to: `${base}/projets`, libelle: 'Projets', icone: 'projets' },
    { to: `${base}/demarches`, libelle: 'Démarches', icone: 'demarches' },
    ...(role === 'admin' ? [{ to: `${base}/reglages`, libelle: 'Réglages', icone: 'reglages' as const }] : []),
    ...(superAdmin ? [{ to: '/plateforme', libelle: 'Plateforme', icone: 'plateforme' as const }] : []),
  ];
  const dansLaBarre = ecrans.length > 5 ? ecrans.slice(0, 4) : ecrans;
  const sousPlus = ecrans.slice(dansLaBarre.length);
  const actif = (e: { to: string; fin?: boolean }) => (e.fin ? pathname === e.to || pathname === `${e.to}/` : pathname === e.to || pathname.startsWith(`${e.to}/`));
  const plusActif = sousPlus.some(actif);
  const deconnecter = async () => {
    const enAttente = (await fileSaisies.lister(assoc.id)).length;
    if (enAttente > 0 && !window.confirm(`${enAttente} saisie${enAttente > 1 ? 's' : ''} n'${enAttente > 1 ? 'ont' : 'a'} pas encore été envoyée${enAttente > 1 ? 's' : ''}. Elles restent gardées sur cet appareil et partiront à votre prochaine connexion. Se déconnecter quand même ?`)) return;
    await viderCache();
    if (estMembre) { effacerSessionMembre(); navigate(`/a/${slug}`, { replace: true }); }
    else { await supabase.auth.signOut(); navigate('/', { replace: true }); }
  };

  return (
    <div className="mx-auto min-h-screen max-w-3xl">
      <header className="flex items-center gap-3 px-4 pb-3 pt-5">
        {assoc.logo_url
          ? <img src={assoc.logo_url} alt="" className="h-14 w-14 shrink-0 rounded-full border-2 border-accent object-cover" />
          : <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full border border-bord bg-carte shadow-sm"><LogoAsso taille={42} /></span>}
        <div className="min-w-0 flex-1">
          <h1 className="titre text-xl leading-tight text-principale">{assoc.nom}</h1>
          {assoc.sous_titre && <p className="text-sm leading-snug text-doux">{assoc.sous_titre}</p>}
          <p className="mt-0.5 text-[11px] italic leading-tight text-doux"><span className="first-letter:uppercase">{date}</span>{role === 'bureau' ? ` · ${t.connecte.badgeBureau}` : ''}</p>
        </div>
        {/* Sur téléphone : simple icône, pour laisser toute la largeur au nom et au sous-titre */}
        <button className="btn btn-doux shrink-0 gap-2 px-3 text-sm" aria-label={t.app.deconnexion} title={t.app.deconnexion} onClick={() => void deconnecter()}>
          <Icone nom="deconnexion" taille={20} /><span className="hidden md:inline">{t.app.deconnexion}</span>
        </button>
      </header>
      <nav aria-label="Sections" className="sticky top-0 z-10 hidden gap-2 overflow-x-auto bg-fond/95 px-4 py-2 backdrop-blur md:flex">
        {ecrans.map((e) => <NavLink key={e.to} to={e.to} end={e.fin} className={pastille}>{e.libelle}</NavLink>)}
      </nav>
      <nav aria-label="Navigation du téléphone" className="barre-bas md:hidden" data-testid="barre-bas">
        {dansLaBarre.map((e) => (
          <NavLink key={e.to} to={e.to} end={e.fin} className="onglet-bas"><Icone nom={e.icone} /><span>{e.libelle === 'Tableau de bord' ? 'Accueil' : e.libelle}</span></NavLink>
        ))}
        {sousPlus.length > 0 && (
          <button type="button" className={`onglet-bas ${plusActif ? 'actif' : ''}`} aria-haspopup="dialog" onClick={() => setPlus(true)}><Icone nom="plus" /><span>Plus</span></button>
        )}
      </nav>
      {plus && (
        <Modal titre="Plus" onClose={() => setPlus(false)}>
          <ul className="flex flex-col gap-2">
            {sousPlus.map((e) => (
              <li key={e.to}><NavLink to={e.to} onClick={() => setPlus(false)} className={({ isActive }) => `btn w-full justify-start ${isActive ? '' : 'btn-doux'}`}><Icone nom={e.icone} />{e.libelle}</NavLink></li>
            ))}
          </ul>
        </Modal>
      )}
      <EtatReseau />
      <div className="px-4 pb-28 pt-4 md:pb-16"><Outlet /></div>
    </div>
  );
}

/** Espace suspendu par la plateforme : rien n'est perdu, l'accès est simplement fermé. */
function Suspendu({ nom }: { nom: string }) {
  const navigate = useNavigate();
  return (
    <main className="mx-auto flex max-w-xl flex-col items-center gap-4 p-8 text-center">
      <h1 className="titre text-2xl text-principale">Espace suspendu</h1>
      <p>L'espace « {nom} » est suspendu pour le moment. Vos données sont conservées. Contactez l'équipe de la plateforme pour le rouvrir.</p>
      <button className="btn btn-doux" onClick={() => void supabase.auth.signOut().then(() => navigate('/', { replace: true }))}>Se déconnecter</button>
    </main>
  );
}

/** Page d'accueil de chaque profil : tableau de bord (responsable, bureau) ou fiche (membre). */
export function Accueil({ tableau, fiche }: { tableau: React.ReactNode; fiche: React.ReactNode }) {
  const { role } = useDonnees();
  return <>{role === 'membre' ? fiche : tableau}</>;
}
export function ReservePourResponsables({ children }: { children: React.ReactNode }) {
  const { role, base } = useDonnees();
  return role === 'membre' ? <Navigate to={base} replace /> : <>{children}</>;
}
/** Rapports de séance : les membres n'y accèdent que si la responsable l'a autorisé (réglage « Ce que voient les membres »). */
export function ReserveRapports({ children }: { children: React.ReactNode }) {
  const { role, base } = useDonnees();
  const { assoc } = useAssociation();
  return role === 'membre' && !assoc?.options.rapports_visibles_membres ? <Navigate to={base} replace /> : <>{children}</>;
}
export function ReserveAuResponsable({ children }: { children: React.ReactNode }) {
  const { role, base } = useDonnees();
  return role !== 'admin' ? <Navigate to={base} replace /> : <>{children}</>;
}
