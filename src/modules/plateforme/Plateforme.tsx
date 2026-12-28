import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { Confirmation, Modal } from '../../components/Modal';
import { ErreurMetier } from '../association/api';
import { PiedSection, useEnregistrer } from '../association/ui';
import {
  changerStatutAssociation, definirAbonnement, listerAssociationsPlateforme, nommerResponsable,
  type AssociationPlateforme, type Formule, type StatutAbonnement,
} from './api';
import { useSuperAdmin } from './useSuperAdmin';

const dateFr = (iso: string) => new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
const libelleFormule = (a: AssociationPlateforme) =>
  a.formule === 'payante' ? 'Payante' : a.statut_abonnement === 'expire' ? 'Gratuite (abonnement échu)' : 'Gratuite';

/**
 * Espace de la créatrice de la plateforme : liste des associations, activation/suspension, abonnement.
 * Aucun chiffre de trésorerie, aucune fiche de membre : la base ne les lui donne pas.
 */
export function Plateforme() {
  const superAdmin = useSuperAdmin();
  const [liste, setListe] = useState<AssociationPlateforme[] | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [recherche, setRecherche] = useState('');
  const [aSuspendre, setASuspendre] = useState<AssociationPlateforme | null>(null);
  const [aAbonner, setAAbonner] = useState<AssociationPlateforme | null>(null);
  const [aNommer, setANommer] = useState<AssociationPlateforme | null>(null);
  const [occupe, setOccupe] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [aUneAssociation, setAUneAssociation] = useState(false);

  const charger = useCallback(async () => {
    try { setListe(await listerAssociationsPlateforme()); setErreur(null); }
    catch (e) { setErreur(e instanceof ErreurMetier ? e.message : 'Chargement impossible.'); }
  }, []);
  useEffect(() => { if (superAdmin) void charger(); }, [superAdmin, charger]);
  useEffect(() => {
    if (superAdmin) void supabase.from('associations').select('id').limit(1).then(({ data }) => setAUneAssociation(!!data?.length));
  }, [superAdmin]);

  const visibles = useMemo(() => {
    const q = recherche.trim().toLowerCase();
    return (liste ?? []).filter((a) => !q || [a.nom, a.slug, a.ville ?? '', a.admin_email ?? ''].some((x) => x.toLowerCase().includes(q)));
  }, [liste, recherche]);

  if (superAdmin === null) return <main className="mx-auto max-w-3xl p-8 text-center text-doux">Chargement…</main>;
  if (!superAdmin) return <Navigate to="/espace" replace />;

  async function changerStatut(a: AssociationPlateforme) {
    setOccupe(true); setErreur(null);
    try {
      const vers = a.statut === 'active' ? 'suspendue' : 'active';
      await changerStatutAssociation(a.id, vers);
      setMessage(vers === 'suspendue' ? `« ${a.nom} » est suspendue.` : `« ${a.nom} » est de nouveau active.`);
      setASuspendre(null); await charger();
    } catch (e) { setErreur(e instanceof ErreurMetier ? e.message : 'Action impossible.'); }
    setOccupe(false);
  }

  const total = liste?.length ?? 0;
  const actives = liste?.filter((a) => a.statut === 'active').length ?? 0;
  const payantes = liste?.filter((a) => a.formule === 'payante').length ?? 0;
  const membres = liste?.reduce((n, a) => n + a.nb_membres, 0) ?? 0;

  return (
    <div className="mx-auto min-h-screen max-w-3xl px-4 pb-16 pt-5">
      <header className="mb-4 flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="titre text-2xl text-principale">Plateforme</h1>
          <p className="text-sm text-doux">Associations, accès et abonnements</p>
        </div>
        {aUneAssociation && <Link to="/espace" className="btn btn-doux shrink-0 px-3 text-sm">Mon association</Link>}
        <button className="btn btn-doux shrink-0 px-3 text-sm" onClick={() => { void supabase.auth.signOut(); }}>Se déconnecter</button>
      </header>

      <p className="carte mb-4 text-sm text-doux">🔒 Cet espace ne montre ni la trésorerie ni les fiches des membres. Pour aider une association, son administratrice peut vous nommer co-admin (Réglages › Co-administrateurs).</p>

      {message && <p role="status" className="carte mb-3 text-center text-sm font-medium text-principale">{message}</p>}
      {erreur && <p role="alert" className="carte mb-3 text-sm text-erreur">{erreur}</p>}

      <section aria-label="Chiffres" className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[['Associations', total], ['Actives', actives], ['Payantes', payantes], ['Membres actives', membres]].map(([l, v]) => (
          <div key={l as string} className="carte text-center"><div className="titre text-2xl text-principale" data-testid={`chiffre-${l}`}>{v}</div><div className="text-xs text-doux">{l}</div></div>
        ))}
      </section>

      <input className="champ mb-3" type="search" placeholder="Chercher une association, une ville, un e-mail…" aria-label="Chercher une association" value={recherche} onChange={(e) => setRecherche(e.target.value)} />

      {liste === null && !erreur && <p className="text-center text-doux">Chargement…</p>}
      {liste && visibles.length === 0 && <p className="carte text-center text-doux">🌱 {total === 0 ? 'Aucune association pour le moment.' : 'Aucun résultat.'}</p>}
      <ul className="flex flex-col gap-3">
        {visibles.map((a) => (
          <li key={a.id} className="carte flex flex-col gap-3" data-testid="association-plateforme" style={a.statut === 'suspendue' ? { opacity: 0.8 } : undefined}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="titre text-lg leading-tight">{a.nom}</h2>
                <p className="text-xs text-doux">{[a.ville, a.pays].filter(Boolean).join(', ') || 'Lieu non renseigné'} · créée le {dateFr(a.created_at)}</p>
              </div>
              <span className="shrink-0 rounded-full border-2 px-3 py-1 text-xs font-bold" style={{ borderColor: a.statut === 'active' ? 'var(--c-secondaire)' : 'var(--c-erreur)', color: a.statut === 'active' ? 'var(--c-principale)' : 'var(--c-erreur)' }}>
                {a.statut === 'active' ? 'Active' : 'Suspendue'}
              </span>
            </div>
            <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
              <dt className="text-doux">Membres actives</dt><dd>{a.nb_membres}{a.max_membres ? ` / ${a.max_membres}` : ' (illimité)'}</dd>
              <dt className="text-doux">Formule</dt><dd>{libelleFormule(a)}{a.fin_abonnement ? ` · jusqu'au ${dateFr(a.fin_abonnement)}` : ''}</dd>
              <dt className="text-doux">Co-admins</dt><dd>{a.nb_co_admins} / 2</dd>
              <dt className="text-doux">Contact</dt><dd className="break-all">{a.admin_email ?? '—'}</dd>
              <dt className="text-doux">Lien membres</dt><dd className="break-all">/a/{a.slug}</dd>
            </dl>
            <div className="flex flex-wrap gap-2">
              <button className="btn btn-doux flex-1" onClick={() => setAAbonner(a)}>Abonnement</button>
              <button className="btn btn-doux flex-1" onClick={() => setANommer(a)} data-testid="nommer-responsable">Responsable</button>
              {a.statut === 'active'
                ? <button className="btn btn-doux flex-1 text-erreur" onClick={() => setASuspendre(a)}>Suspendre</button>
                : <button className="btn flex-1" disabled={occupe} onClick={() => void changerStatut(a)}>Réactiver</button>}
            </div>
          </li>
        ))}
      </ul>

      {aSuspendre && (
        <Confirmation titre="Suspendre cette association ?" libelle="Suspendre" danger occupe={occupe} erreur={erreur}
          message={`« ${aSuspendre.nom} » ne sera plus accessible : ni ses responsables, ni ses membres ne pourront se connecter. Aucune donnée n'est supprimée ; vous pouvez réactiver à tout moment.`}
          onOui={() => void changerStatut(aSuspendre)} onNon={() => setASuspendre(null)} />
      )}
      {aNommer && <FormResponsable a={aNommer} onClose={() => setANommer(null)} onSaved={(m) => { setANommer(null); setMessage(m); void charger(); }} />}
      {aAbonner && <FormAbonnement a={aAbonner} onClose={() => setAAbonner(null)} onSaved={() => { setAAbonner(null); setMessage('Abonnement enregistré.'); void charger(); }} />}
    </div>
  );
}

function FormAbonnement({ a, onClose, onSaved }: { a: AssociationPlateforme; onClose: () => void; onSaved: () => void }) {
  const [formule, setFormule] = useState<Formule>(a.formule);
  const [statut, setStatut] = useState<StatutAbonnement>(a.formule === 'payante' || a.statut_abonnement !== 'expire' ? a.statut_abonnement : 'actif');
  const [illimite, setIllimite] = useState(a.max_membres === null);
  const [max, setMax] = useState(a.max_membres ?? 30);
  const [fin, setFin] = useState(a.fin_abonnement ?? '');
  const [fournisseur, setFournisseur] = useState('');
  const [reference, setReference] = useState('');
  const { occupe, erreur, lancer } = useEnregistrer();
  function envoyer(e: FormEvent) {
    e.preventDefault();
    void lancer(async () => {
      await definirAbonnement(a.id, { formule, statut, max_membres: formule === 'payante' && illimite ? null : Math.max(1, Math.round(max)), fin: fin || null, fournisseur, reference });
      onSaved();
    });
  }
  return (
    <Modal titre={`Abonnement – ${a.nom}`} onClose={onClose}>
      <form onSubmit={envoyer} className="flex flex-col gap-4">
        <p className="text-xs text-doux">Gratuite : 30 membres actives par défaut. Payante : plafond libre ou illimité. Les paiements Mobile Money seront reliés plus tard ; pour l'instant, vous définissez la formule à la main. Chaque changement est conservé dans l'historique.</p>
        <label className="flex flex-col gap-1 text-sm font-medium">Formule
          <select className="champ" value={formule} onChange={(e) => setFormule(e.target.value as Formule)}>
            <option value="gratuite">Gratuite</option><option value="payante">Payante</option>
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">État
          <select className="champ" value={statut} onChange={(e) => setStatut(e.target.value as StatutAbonnement)}>
            <option value="actif">Actif</option><option value="expire">Échu</option><option value="annule">Annulé</option>
          </select>
        </label>
        {formule === 'payante' && (
          <label className="flex items-center gap-3 text-sm" style={{ minHeight: 44 }}>
            <input type="checkbox" className="h-5 w-5" checked={illimite} onChange={(e) => setIllimite(e.target.checked)} /> Membres illimitées
          </label>
        )}
        {!(formule === 'payante' && illimite) && (
          <label className="flex flex-col gap-1 text-sm font-medium">Plafond de membres actives
            <input className="champ" type="number" inputMode="numeric" min={1} step={1} value={max} onChange={(e) => setMax(Number(e.target.value) || 1)} />
          </label>
        )}
        <label className="flex flex-col gap-1 text-sm font-medium">Fin de l'abonnement <span className="text-xs font-normal text-doux">Facultatif. Après cette date, l'association retombe sur la formule gratuite.</span>
          <input className="champ" type="date" value={fin} onChange={(e) => setFin(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">Moyen de paiement <span className="text-xs font-normal text-doux">Facultatif (ex. Orange Money, MTN MoMo, CinetPay).</span>
          <input className="champ" value={fournisseur} onChange={(e) => setFournisseur(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">Référence du paiement <span className="text-xs font-normal text-doux">Facultatif.</span>
          <input className="champ" value={reference} onChange={(e) => setReference(e.target.value)} />
        </label>
        <PiedSection libelle="Enregistrer l'abonnement" occupe={occupe} erreur={erreur} onRetour={onClose} />
      </form>
    </Modal>
  );
}

/** Quand la responsable d'une association n'est plus joignable : le super-admin désigne la nouvelle (compte existant). */
function FormResponsable({ a, onClose, onSaved }: { a: AssociationPlateforme; onClose: () => void; onSaved: (message: string) => void }) {
  const [email, setEmail] = useState('');
  const [inconnu, setInconnu] = useState(false);
  const { occupe, erreur, lancer } = useEnregistrer();
  function envoyer(e: FormEvent) {
    e.preventDefault();
    void lancer(async () => {
      if ((await nommerResponsable(a.id, email.trim())) === 'inconnu') { setInconnu(true); return; }
      onSaved(`${email.trim()} est maintenant la responsable principale de « ${a.nom} ».`);
    });
  }
  return (
    <Modal titre={`Responsable – ${a.nom}`} onClose={onClose}>
      <form onSubmit={envoyer} className="flex flex-col gap-4">
        <p className="text-sm text-doux">Responsable actuelle : <b className="break-all">{a.admin_email ?? '—'}</b>. Utilisez ceci seulement si elle n'est plus joignable et si l'association vous le demande : l'ancienne responsable devient co-admin (ou est retirée s'il n'y a plus de place). La nouvelle doit déjà avoir un compte.</p>
        <label className="flex flex-col gap-1 text-sm font-medium">E-mail de la nouvelle responsable
          <input className="champ" type="email" inputMode="email" autoComplete="off" required value={email} onChange={(e) => { setEmail(e.target.value); setInconnu(false); }} placeholder="prenom@exemple.org" />
        </label>
        {inconnu && <p role="alert" className="text-sm text-erreur">Aucun compte n'existe avec cet e-mail. Demandez à la personne de créer son compte d'abord.</p>}
        <PiedSection libelle="Nommer responsable" occupe={occupe} erreur={erreur} onRetour={onClose} />
      </form>
    </Modal>
  );
}
