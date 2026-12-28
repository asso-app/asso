import type { ReactNode } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { useSession } from './modules/auth/useSession';
import { LoginAccueil } from './modules/auth/LoginAccueil';
import { LoginAdmin } from './modules/auth/LoginAdmin';
import { LoginMembre } from './modules/auth/LoginMembre';
import { AssociationProvider } from './modules/association/AssociationContext';
import { Accueil, EspaceAdmin, ReserveAuResponsable, ReservePourResponsables, ReserveRapports } from './modules/espace/EspaceAdmin';
import { DonneesProvider } from './lib/donnees';
import { MaFiche } from './modules/fiche/MaFiche';
import { PageMembres } from './modules/membres/PageMembres';
import { Tresorerie } from './modules/tresorerie/Tresorerie';
import { Reglages } from './modules/espace/Reglages';
import { TableauDeBord } from './modules/espace/TableauDeBord';
import { Seances } from './modules/seance/Seances';
import { Activites } from './modules/vie/Activites';
import { Calendrier } from './modules/calendrier/Calendrier';
import { Projets } from './modules/vie/Projets';
import { DemarchesPage } from './modules/vie/Demarches';
import { Coque } from './modules/auth/Coque';
import { Plateforme } from './modules/plateforme/Plateforme';
import { t } from './i18n/fr';

export function App() {
  const session = useSession();

  // Tant qu'on ne sait pas s'il y a une session, on n'affiche rien de sensible.
  if (!session.pret) return <Coque><p className="text-center text-doux">{t.app.chargement}</p></Coque>;

  const protege = (ok: boolean, versOu: string, page: ReactNode) => (ok ? page : <Navigate to={versOu} replace />);

  return (
    <Routes>
      <Route path="/" element={
        session.admin ? <Navigate to="/espace" replace />
        : session.membre ? <Navigate to="/mon-espace" replace />
        : <LoginAccueil />} />
      <Route path="/admin" element={<LoginAdmin session={session} />} />
      <Route path="/plateforme" element={protege(!!session.admin, '/admin', <Plateforme />)} />
      <Route path="/a/:slug" element={<LoginMembre session={session} />} />
      <Route path="/espace" element={protege(!!session.admin, '/admin', <DonneesProvider><AssociationProvider><EspaceAdmin /></AssociationProvider></DonneesProvider>)}>
        <Route index element={<TableauDeBord />} />
        <Route path="membres" element={<PageMembres />} />
        <Route path="tresorerie" element={<Tresorerie />} />
        <Route path="seances" element={<Seances />} />
        <Route path="calendrier" element={<Calendrier />} />
        <Route path="activites" element={<Activites />} />
        <Route path="projets" element={<Projets />} />
        <Route path="demarches" element={<DemarchesPage />} />
        <Route path="reglages" element={<Reglages />} />
      </Route>
      <Route path="/mon-espace" element={protege(!!session.membre, '/', <DonneesProvider membre={session.membre}><AssociationProvider><EspaceAdmin /></AssociationProvider></DonneesProvider>)}>
        <Route index element={<Accueil tableau={<TableauDeBord />} fiche={<MaFiche />} />} />
        <Route path="membres" element={<ReservePourResponsables><PageMembres /></ReservePourResponsables>} />
        <Route path="tresorerie" element={<ReservePourResponsables><Tresorerie /></ReservePourResponsables>} />
        <Route path="seances" element={<ReserveRapports><Seances /></ReserveRapports>} />
        <Route path="calendrier" element={<Calendrier />} />
        <Route path="activites" element={<Activites />} />
        <Route path="projets" element={<Projets />} />
        <Route path="demarches" element={<DemarchesPage />} />
        <Route path="reglages" element={<ReserveAuResponsable><Reglages /></ReserveAuResponsable>} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
