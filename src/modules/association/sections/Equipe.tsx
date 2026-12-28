import { BASE } from '../../../lib/base';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Confirmation } from '../../../components/Modal';
import { supabase } from '../../../lib/supabase';
import { ajouterCoAdmin, inviterParEmail, listerEquipe, retirerCoAdmin, transfererAdministration, type MembreEquipe } from '../../plateforme/api';
import { ErreurMetier } from '../api';
import type { Association } from '../types';

const MAX_CO_ADMINS = 2;
const messageErreur = (e: unknown) => (e instanceof ErreurMetier ? e.message : 'Une erreur est survenue. Réessayez.');

/** Co-administrateurs : jusqu'à deux personnes qui gèrent l'association avec vous. Seule l'administratrice principale les nomme. */
export function Equipe({ assoc, onChange }: { assoc: Association; onChange?: (message: string) => void }) {
  const [equipe, setEquipe] = useState<MembreEquipe[] | null>(null);
  const [email, setEmail] = useState('');
  const [inconnu, setInconnu] = useState<string | null>(null);
  const [aRetirer, setARetirer] = useState<MembreEquipe | null>(null);
  const [occupe, setOccupe] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [passerMain, setPasserMain] = useState(false);
  const [vers, setVers] = useState('');
  const [garder, setGarder] = useState(true);
  const [aTransferer, setATransferer] = useState(false);

  const charger = useCallback(async () => {
    try { setEquipe(await listerEquipe(assoc.id)); } catch (e) { setErreur(messageErreur(e)); }
  }, [assoc.id]);
  useEffect(() => { void charger(); }, [charger]);

  const principale = equipe?.some((m) => m.moi && m.role === 'admin') ?? false;
  const coAdmins = equipe?.filter((m) => m.role === 'co_admin') ?? [];
  const complet = coAdmins.length >= MAX_CO_ADMINS;

  async function agir(action: () => Promise<void>) {
    setOccupe(true); setErreur(null); setInfo(null);
    try { await action(); } catch (e) { setErreur(messageErreur(e)); }
    setOccupe(false);
  }
  function ajouter(e: FormEvent) {
    e.preventDefault();
    const mail = email.trim();
    void agir(async () => {
      if ((await ajouterCoAdmin(assoc.id, mail)) === 'inconnu') { setInconnu(mail); return; }
      setEmail(''); setInconnu(null); setInfo(`${mail} est maintenant co-admin.`); onChange?.('Co-administrateurs'); await charger();
    });
  }
  const inviter = () => agir(async () => {
    if (!inconnu) return;
    await inviterParEmail(inconnu);
    if ((await ajouterCoAdmin(assoc.id, inconnu)) === 'inconnu') throw new ErreurMetier("Le compte n'est pas encore créé. Réessayez dans un instant.");
    setInfo(`Invitation envoyée à ${inconnu}. La personne est nommée co-admin ; elle définira son mot de passe avec le lien reçu par e-mail.`);
    setEmail(''); setInconnu(null); onChange?.('Co-administrateurs'); await charger();
  });
  const retirer = () => agir(async () => {
    if (!aRetirer) return;
    await retirerCoAdmin(aRetirer.id);
    setInfo(`${aRetirer.email} n'est plus co-admin.`); setARetirer(null); onChange?.('Co-administrateurs'); await charger();
  });

  const cible = coAdmins.find((m) => m.user_id === vers) ?? coAdmins[0];
  const transferer = () => agir(async () => {
    if (!cible) return;
    await transfererAdministration(assoc.id, cible.user_id, garder);
    setATransferer(false); setPasserMain(false);
    if (!garder) { await supabase.auth.signOut(); window.location.assign(`${BASE}/`); return; }
    setInfo(`${cible.email} est maintenant l'administratrice principale. Vous restez co-admin.`); onChange?.('Co-administrateurs'); await charger();
  });

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-doux">
        Un co-admin gère l'association comme vous (membres, trésorerie, séances, réglages). Il ne peut pas nommer d'autres co-admins ni retirer quelqu'un.
        {` ${MAX_CO_ADMINS} au maximum.`} Donner ce rôle à l'équipe de la plateforme est aussi le moyen de l'inviter à voir vos données pour vous aider.
      </p>
      {equipe === null && !erreur && <p className="text-doux">Chargement…</p>}
      <ul className="flex flex-col gap-2" data-testid="equipe-admin">
        {equipe?.map((m) => (
          <li key={m.id} className="carte flex items-center gap-3">
            <div className="min-w-0 flex-1">
              <p className="break-all text-sm font-medium">{m.email}{m.moi ? ' (vous)' : ''}</p>
              <p className="text-xs text-doux">{m.role === 'admin' ? 'Administratrice principale' : 'Co-admin'}</p>
            </div>
            {principale && m.role === 'co_admin' && <button className="btn btn-doux px-3 text-erreur" onClick={() => setARetirer(m)} aria-label={`Retirer ${m.email}`}>Retirer</button>}
          </li>
        ))}
      </ul>

      {principale ? (
        complet ? <p className="text-sm text-doux">Vous avez nommé {MAX_CO_ADMINS} co-admins : retirez-en un pour en nommer un autre.</p> : (
          <form onSubmit={ajouter} className="flex flex-col gap-3">
            <label className="flex flex-col gap-1 text-sm font-medium">E-mail de la personne à nommer
              <input className="champ" type="email" inputMode="email" autoComplete="off" required value={email} onChange={(e) => { setEmail(e.target.value); setInconnu(null); }} placeholder="prenom@exemple.org" />
            </label>
            {inconnu ? (
              <div className="carte flex flex-col gap-2" role="status">
                <p className="text-sm">Aucun compte n'existe avec <b className="break-all">{inconnu}</b>. Voulez-vous lui envoyer une invitation par e-mail ? Elle sera nommée co-admin tout de suite et choisira son mot de passe avec le lien reçu.</p>
                <button type="button" className="btn" disabled={occupe} onClick={() => void inviter()}>{occupe ? 'Envoi…' : 'Envoyer l’invitation'}</button>
              </div>
            ) : <button className="btn btn-doux" disabled={occupe || !email.trim()}>{occupe ? 'Ajout…' : 'Nommer co-admin'}</button>}
          </form>
        )
      ) : equipe && <p className="text-sm text-doux">Seule l'administratrice principale peut nommer ou retirer des co-admins, ou passer la main.</p>}

      {principale && (
        <div className="flex flex-col gap-3 rounded-xl border-2 border-bord p-3" data-testid="passer-la-main">
          <p className="text-sm font-bold">Changement de responsable</p>
          <p className="text-sm text-doux">Quand la personne qui gère l'association change (fin de mandat, départ), vous lui passez la main : elle devient administratrice principale. Elle doit d'abord être nommée co-admin.</p>
          {coAdmins.length === 0 ? <p className="text-sm text-doux">Nommez d'abord la future responsable comme co-admin ci-dessus.</p> : !passerMain
            ? <button className="btn btn-doux self-start" onClick={() => { setPasserMain(true); setVers(coAdmins[0].user_id); }}>Passer la main à un co-admin</button>
            : (
              <div className="flex flex-col gap-3">
                <label className="flex flex-col gap-1 text-sm font-medium">Nouvelle administratrice principale
                  <select className="champ" value={cible?.user_id} onChange={(e) => setVers(e.target.value)}>{coAdmins.map((m) => <option key={m.user_id} value={m.user_id}>{m.email}</option>)}</select>
                </label>
                <fieldset className="flex flex-col gap-1 text-sm">
                  <legend className="mb-1 font-medium">Et vous ?</legend>
                  <label className="flex items-center gap-3" style={{ minHeight: 44 }}><input type="radio" name="garder" className="h-5 w-5" checked={garder} onChange={() => setGarder(true)} /> Je reste co-admin (je continue à aider)</label>
                  <label className="flex items-center gap-3" style={{ minHeight: 44 }}><input type="radio" name="garder" className="h-5 w-5" checked={!garder} onChange={() => setGarder(false)} /> Je n'ai plus aucun accès à l'association</label>
                </fieldset>
                <div className="flex gap-3"><button className="btn btn-doux" onClick={() => setPasserMain(false)}>Annuler</button><button className="btn flex-1" onClick={() => setATransferer(true)}>Passer la main</button></div>
              </div>
            )}
        </div>
      )}

      {info && <p role="status" className="text-sm font-medium text-principale">{info}</p>}
      {erreur && <p role="alert" className="text-sm text-erreur">{erreur}</p>}
      {aTransferer && cible && (
        <Confirmation titre="Passer la main ?" libelle="Oui, passer la main" danger={!garder} occupe={occupe} erreur={erreur}
          message={`${cible.email} devient administratrice principale de ${assoc.nom} : elle pourra nommer et retirer des co-admins. ${garder ? 'Vous restez co-admin.' : 'Vous perdez tout accès à cette association (votre compte n\'est pas supprimé) et serez déconnectée.'}`}
          onOui={() => void transferer()} onNon={() => { setATransferer(false); setErreur(null); }} />
      )}
      {aRetirer && (
        <Confirmation titre="Retirer ce co-admin ?" libelle="Retirer" danger occupe={occupe} erreur={erreur}
          message={`${aRetirer.email} ne pourra plus rien voir ni modifier dans ${assoc.nom}. Son compte n'est pas supprimé.`}
          onOui={() => void retirer()} onNon={() => { setARetirer(null); setErreur(null); }} />
      )}
    </div>
  );
}
