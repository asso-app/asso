import { Link } from 'react-router-dom';
import { t } from '../../i18n/fr';
import { Coque, MarquePlateforme } from './Coque';

/** Écran vu sans lien d'association : aucune donnée, aucune requête. */
export function LoginAccueil() {
  return (
    <Coque>
      <div className="text-center text-principale"><MarquePlateforme /></div>
      <h1 className="titre text-center text-3xl">{t.app.nom}</h1>
      <p className="text-center text-doux">{t.accueil.texte}</p>
      <Link to="/admin" className="btn btn-doux">{t.accueil.lienAdmin}</Link>
    </Coque>
  );
}
