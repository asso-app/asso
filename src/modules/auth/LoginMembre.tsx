import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { connecterMembre, ecrireSessionMembre } from '../../lib/sessionMembre';
import { appliquerMarque, reinitialiserMarque, type Marque } from '../../lib/theme';
import { appliquerManifeste, reinitialiserManifeste } from '../../lib/manifeste';
import { t } from '../../i18n/fr';
import { Coque, MarquePlateforme } from './Coque';
import { PinPad } from './PinPad';
import type { useSession } from './useSession';

type Etat = ReturnType<typeof useSession>;
interface Infos extends Marque { liste_noms: boolean }
interface Nom { membre_id: string; nom_affiche: string }

/**
 * Connexion d'une membre via le lien de son association : /a/<slug>
 *   1. image de marque (infos_connexion)   2. son nom ou son téléphone   3. son code à 4 chiffres
 */
export function LoginMembre({ session }: { session: Etat }) {
  const { slug = '' } = useParams();
  const navigate = useNavigate();
  const [infos, setInfos] = useState<Infos | null | 'inconnu'>(null);
  const [noms, setNoms] = useState<Nom[]>([]);
  const [parTel, setParTel] = useState(false);
  const [membreId, setMembreId] = useState('');
  const [tel, setTel] = useState('');
  const [etape, setEtape] = useState<'qui' | 'code'>('qui');
  const [pin, setPin] = useState('');
  const [erreur, setErreur] = useState<string | null>(null);
  const [occupe, setOccupe] = useState(false);
  const envoi = useRef(false);

  useEffect(() => {
    let annule = false;
    (async () => {
      const { data: i } = await supabase.rpc('infos_connexion', { p_slug: slug });
      if (annule) return;
      const info = Array.isArray(i) ? i[0] : null;
      if (!info) { setInfos('inconnu'); return; }
      setInfos(info);
      appliquerMarque(info);
      appliquerManifeste({ ...info, slug }); // l'installation depuis ce lien prend le nom, les couleurs et le logo de l'association
      if (info.liste_noms) {
        const { data: l } = await supabase.rpc('liste_connexion', { p_slug: slug });
        if (!annule) setNoms((l as Nom[]) ?? []);
      } else setParTel(true);
    })();
    return () => { annule = true; reinitialiserMarque(); reinitialiserManifeste(); };
  }, [slug]);

  // Connexion automatique dès que les 4 chiffres sont saisis
  useEffect(() => {
    if (pin.length === 4 && etape === 'code' && !envoi.current) void valider();
  }, [pin]); // eslint-disable-line react-hooks/exhaustive-deps

  if (session.membre && session.membre.slug === slug) return <Navigate to="/mon-espace" replace />;

  async function valider() {
    envoi.current = true; setOccupe(true); setErreur(null);
    const res = await connecterMembre({ slug, pin, membreId: parTel ? undefined : membreId, telephone: parTel ? tel : undefined });
    if (res.ok) { ecrireSessionMembre(res.session); navigate('/mon-espace', { replace: true }); return; }
    if (res.erreur === 'bloque') {
      const h = res.bloqueJusqua?.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) ?? 'dans 30 minutes';
      setErreur(t.membre.bloque(h));
    } else if (res.erreur === 'identifiants') setErreur(t.membre.pinFaux(res.essaisRestants));
    else setErreur(t.membre.reseau);
    setPin(''); setOccupe(false); envoi.current = false;
  }

  function suite(e: FormEvent) { e.preventDefault(); setErreur(null); setEtape('code'); }

  if (infos === null) return <Coque><p className="text-center text-doux">{t.app.chargement}</p></Coque>;
  if (infos === 'inconnu') {
    return <Coque><div className="text-center text-principale"><MarquePlateforme /></div><p className="text-center text-doux">{t.membre.liensInconnu}</p></Coque>;
  }

  const entete = (
    <header className="flex flex-col items-center gap-2 text-center">
      {infos.logo_url
        ? <img src={infos.logo_url} alt="" className="h-20 w-20 rounded-full border-2 border-bord object-cover" />
        : <span className="text-principale"><MarquePlateforme /></span>}
      <h1 className="titre text-3xl text-principale">{infos.nom}</h1>
      {infos.sous_titre && <p className="text-doux">{infos.sous_titre}</p>}
    </header>
  );

  if (etape === 'code') {
    return (
      <Coque entete={entete}>
        <section className="carte flex flex-col gap-4">
          <h2 className="titre text-center text-xl">{t.membre.introPin}</h2>
          <p className="text-center text-sm text-doux">{t.membre.pinAide}</p>
          <PinPad valeur={pin} onChange={setPin} desactive={occupe} />
          {erreur && <p role="alert" className="text-center text-sm font-medium text-erreur">{erreur}</p>}
          <button type="button" className="btn btn-doux" onClick={() => { setEtape('qui'); setPin(''); setErreur(null); }}>{t.app.retour}</button>
        </section>
      </Coque>
    );
  }

  const peutContinuer = parTel ? tel.replace(/\D/g, '').length >= 8 : membreId !== '';
  return (
    <Coque entete={entete}>
      <form onSubmit={suite} className="carte flex flex-col gap-4">
        <h2 className="titre text-center text-xl">{t.membre.introNom}</h2>
        {parTel ? (
          <label className="flex flex-col gap-1 text-sm font-medium">
            {t.membre.telephone}
            <input className="champ" type="tel" inputMode="tel" autoComplete="tel" value={tel} onChange={(e) => setTel(e.target.value)} />
          </label>
        ) : (
          <label className="flex flex-col gap-1 text-sm font-medium">
            {t.membre.choisirNom}
            <select className="champ" value={membreId} onChange={(e) => setMembreId(e.target.value)}>
              <option value="">—</option>
              {noms.map((n) => <option key={n.membre_id} value={n.membre_id}>{n.nom_affiche}</option>)}
            </select>
          </label>
        )}
        {infos.liste_noms && (
          <button type="button" className="text-sm text-doux underline" style={{ minHeight: 44 }} onClick={() => { setParTel(!parTel); setMembreId(''); setTel(''); }}>
            {parTel ? t.membre.ouListe : t.membre.ouTelephone}
          </button>
        )}
        {!infos.liste_noms && <p className="text-sm text-doux">{t.membre.pasDeListe}</p>}
        {erreur && <p role="alert" className="text-sm text-erreur">{erreur}</p>}
        <button className="btn" disabled={!peutContinuer}>{t.membre.continuer}</button>
      </form>
    </Coque>
  );
}
