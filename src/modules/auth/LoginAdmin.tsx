import { racineSite } from '../../lib/base';
import { useState, type FormEvent } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { t } from '../../i18n/fr';
import { Coque } from './Coque';
import { messageInscription, verifierInscription } from './inscription';
import type { useSession } from './useSession';

type Etat = ReturnType<typeof useSession>;

export function LoginAdmin({ session }: { session: Etat }) {
  const [email, setEmail] = useState('');
  const [mdp, setMdp] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [occupe, setOccupe] = useState(false);
  const [oubli, setOubli] = useState(false);
  const [creation, setCreation] = useState(false);
  const [mdp2, setMdp2] = useState('');

  if (session.recuperation) return <NouveauMotDePasse onFin={session.finRecuperation} />;
  if (session.admin) return <Navigate to="/espace" replace />;

  async function connexion(e: FormEvent) {
    e.preventDefault();
    setOccupe(true); setErreur(null); setMessage(null);
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password: mdp });
    if (error) setErreur(error.status === 400 || error.status === 401 ? t.admin.erreur : t.admin.reseau);
    setOccupe(false);
  }

  async function creerCompte(e: FormEvent) {
    e.preventDefault();
    const probleme = verifierInscription(email, mdp, mdp2);
    if (probleme) { setErreur(probleme); return; }
    setOccupe(true); setErreur(null); setMessage(null);
    const { data, error } = await supabase.auth.signUp({ email: email.trim(), password: mdp, options: { emailRedirectTo: `${racineSite()}/admin` } });
    if (error) setErreur(messageInscription(error.status, error.code));
    else if (!data.session) setMessage(t.admin.confirmationEnvoyee); // sinon la session s'ouvre et l'appli passe seule à l'espace
    setOccupe(false);
  }

  async function reinitialiser(e: FormEvent) {
    e.preventDefault();
    setOccupe(true); setErreur(null);
    await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: `${racineSite()}/admin` });
    setMessage(t.admin.envoye); // même message que l'adresse existe ou non
    setOccupe(false);
  }

  return (
    <Coque entete={<h1 className="titre text-center text-3xl">{creation ? t.admin.titreCreer : t.admin.titre}</h1>}>
      <form onSubmit={creation ? creerCompte : oubli ? reinitialiser : connexion} className="carte flex flex-col gap-4">
        {creation && <p className="text-sm text-doux">{t.admin.aideCreer}</p>}
        <label className="flex flex-col gap-1 text-sm font-medium">
          {t.admin.email}
          <input className="champ" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        {!oubli && (
          <label className="flex flex-col gap-1 text-sm font-medium">
            {t.admin.motDePasse}
            <input className="champ" type="password" autoComplete={creation ? 'new-password' : 'current-password'} required minLength={creation ? 8 : undefined} value={mdp} onChange={(e) => setMdp(e.target.value)} />
          </label>
        )}
        {creation && (
          <label className="flex flex-col gap-1 text-sm font-medium">
            {t.admin.confirmerMdp}
            <input className="champ" type="password" autoComplete="new-password" required value={mdp2} onChange={(e) => setMdp2(e.target.value)} />
          </label>
        )}
        {erreur && <p role="alert" className="text-sm text-erreur">{erreur}</p>}
        {message && <p role="status" className="text-sm text-principale">{message}</p>}
        <button className="btn" disabled={occupe}>{creation ? t.admin.creer : oubli ? t.admin.reinit : t.admin.connexion}</button>
        {!creation && <button type="button" className="text-sm text-doux underline" style={{ minHeight: 44 }} onClick={() => { setOubli(!oubli); setErreur(null); setMessage(null); }}>
          {oubli ? t.app.retour : t.admin.oublie}
        </button>}
        <button type="button" className="text-sm text-doux underline" style={{ minHeight: 44 }} onClick={() => { setCreation(!creation); setOubli(false); setErreur(null); setMessage(null); }}>
          {creation ? t.admin.dejaUnCompte : t.admin.pasDeCompte}
        </button>
      </form>
      <Link to="/" className="text-center text-sm text-doux underline">{t.app.retour}</Link>
    </Coque>
  );
}

function NouveauMotDePasse({ onFin }: { onFin: () => void }) {
  const [mdp, setMdp] = useState('');
  const [erreur, setErreur] = useState<string | null>(null);
  async function enregistrer(e: FormEvent) {
    e.preventDefault();
    if (mdp.length < 8) { setErreur(t.admin.mdpCourt); return; }
    const { error } = await supabase.auth.updateUser({ password: mdp });
    if (error) setErreur(error.message); else onFin();
  }
  return (
    <Coque entete={<h1 className="titre text-center text-2xl">{t.admin.nouveauMdp}</h1>}>
      <form onSubmit={enregistrer} className="carte flex flex-col gap-4">
        <input className="champ" type="password" autoComplete="new-password" required minLength={8} value={mdp} onChange={(e) => setMdp(e.target.value)} />
        {erreur && <p role="alert" className="text-sm text-erreur">{erreur}</p>}
        <button className="btn">{t.admin.enregistrer}</button>
      </form>
    </Coque>
  );
}
