import { lienMembres } from '../../lib/base';
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useDonnees } from '../../lib/donnees';
import { formaterMontant } from '../../lib/format';
import { JaugeObjectif } from '../association/JaugeObjectif';
import { useAssociation } from '../association/AssociationContext';
import { ErreurMetier } from '../association/api';
import { useCaisses } from '../association/useCaisses';
import { AccesMembres } from '../association/sections/AccesMembres';
import { listerInscriptions, listerMembres, type Membre } from '../membres/api';
import { SaisieSeance } from '../seance/SaisieSeance';
import { FormRapport } from '../seance/FormRapport';
import { VieAssociation } from '../vie/VieAssociation';
import { FormOperation } from '../tresorerie/FormOperation';
import { RappelsProches } from '../calendrier/RappelsProches';
import { RappelExercice } from '../exercice/RappelExercice';
import { listerTours, totauxCaisses, totauxJournal, type Tour, type TotalCaisse } from '../tresorerie/api';

/** Tableau de bord : solde, soldes par caisse, prochaine bénéficiaire, raccourcis (responsable). */
export function TableauDeBord() {
  const { assoc, remplacer } = useAssociation();
  const { client, ecriture, base } = useDonnees();
  const navigate = useNavigate();
  const { caisses, recharger: rechargerCaisses } = useCaisses(assoc!.id);
  const [membres, setMembres] = useState<Membre[]>([]);
  const [totaux, setTotaux] = useState<TotalCaisse[] | null>(null);
  const [tours, setTours] = useState<Tour[]>([]);
  const [enCours, setEnCours] = useState(0);
  const [entreesAnnee, setEntreesAnnee] = useState(0);
  const [erreur, setErreur] = useState<string | null>(null);
  const [dialogue, setDialogue] = useState<'seance' | 'operation' | 'rapport' | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const charger = useCallback(async () => {
    try {
      const [m, t, a, i] = await Promise.all([
        listerMembres(client, assoc!.id), totauxCaisses(client, assoc!.id),
        totauxJournal(client, assoc!.id, { caisse: '', membre: '', annee: new Date().getFullYear() }),
        ecriture ? listerInscriptions(client, assoc!.id) : Promise.resolve([]),
      ]);
      setMembres(m); setTotaux(t); setEntreesAnnee(a.entrees); setEnCours(i.filter((x) => !x.membre_id && x.statut !== 'refusee').length);
      const tontine = t.find((x) => x.type === 'tontine');
      setTours(tontine && ecriture ? await listerTours(client, tontine.caisse_id) : []);
      setErreur(null);
    } catch (e) { setErreur(e instanceof ErreurMetier ? e.message : 'Chargement impossible.'); }
  }, [client, assoc, ecriture]);
  useEffect(() => { void charger(); }, [charger]);

  if (!assoc) return null;
  const f = (n: number) => formaterMontant(n, assoc.devise);
  const total = (totaux ?? []).reduce((s, t) => s + t.solde, 0);
  const max = Math.max(1, ...(totaux ?? []).map((t) => Math.abs(t.solde)));
  const prochain = tours.find((t) => t.statut === 'a_venir');
  const lien = lienMembres(assoc.slug);
  const apres = (msg: string) => { setDialogue(null); setMessage(msg); void charger(); void rechargerCaisses(); };

  return (
    <div className="flex flex-col gap-4">
      {erreur && <p role="alert" className="text-erreur">{erreur}</p>}
      {message && <p role="status" className="carte border-principale text-sm font-medium text-principale">{message}</p>}
      <RappelExercice />
      <RappelsProches />
      <div className="carte-solde">
        <p className="text-xs opacity-90">Solde total de l'association</p>
        <p className="titre text-4xl" data-testid="solde-total">{totaux ? f(total) : '…'}</p>
      </div>

      {ecriture && (
        <div className="grid gap-2 sm:grid-cols-2">
          <button className="btn" onClick={() => { setMessage(null); setDialogue('seance'); }}>Saisir les versements</button>
          <button className="btn btn-doux" onClick={() => navigate(`${base}/membres?inscription=1`)}>Nouvelle inscription</button>
          <button className="btn btn-doux" onClick={() => { setMessage(null); setDialogue('rapport'); }}>Rapport de séance</button>
          <button className="btn btn-doux" onClick={() => { setMessage(null); setDialogue('operation'); }}>Autre opération</button>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3">
        <div className="carte"><p className="text-xs text-doux">Membres actives</p><p className="titre text-2xl">{membres.filter((m) => m.active).length}</p>{ecriture && enCours > 0 && <p className="text-xs text-doux">{enCours} inscription{enCours > 1 ? 's' : ''} en cours</p>}</div>
        <div className="carte"><p className="text-xs text-doux">Entrées de {new Date().getFullYear()}</p><p className="titre text-2xl">{f(entreesAnnee)}</p></div>
      </div>

      {ecriture && totaux?.some((t) => t.type === 'tontine') && (
        <div className="carte" style={{ borderLeft: '6px solid var(--c-accent)' }}>
          <p className="text-xs text-doux">Prochaine bénéficiaire</p>
          {tours.length === 0 ? <p className="font-medium text-doux">Classement à établir</p>
            : prochain ? <p className="titre text-xl">{prochain.rang}. {membres.find((m) => m.id === prochain.membre_id)?.nom ?? '—'}</p>
            : <p className="font-medium">Tous les rangs sont servis</p>}
        </div>
      )}

      <div className="carte flex flex-col gap-3">
        <h2 className="titre text-lg">Soldes par caisse</h2>
        {(totaux ?? []).map((t) => (
          <div key={t.caisse_id} data-testid="barre-caisse">
            <div className="flex justify-between text-sm"><span>{t.nom}</span><b>{f(t.solde)}</b></div>
            <div className="h-3 overflow-hidden rounded-full bg-bord" role="img" aria-label={`${t.nom} : ${f(t.solde)}`}>
              <div className="h-full rounded-full" style={{ width: `${Math.max(2, (Math.max(0, t.solde) / max) * 100)}%`, background: t.couleur }} />
            </div>
            <div className="mt-1"><JaugeObjectif caisse={caisses?.find((c) => c.id === t.caisse_id)} solde={t.solde} devise={assoc!.devise} couleur={t.couleur} /></div>
          </div>
        ))}
        <Link to={`${base}/tresorerie`} className="text-sm font-medium text-principale underline">Voir la trésorerie</Link>
      </div>

      <VieAssociation />

      {ecriture && (<>
        <div className="carte flex flex-col gap-1">
          <h2 className="titre text-lg">Lien des membres</h2>
          <p className="break-all text-sm text-principale">{lien}</p>
          <p className="text-xs text-doux">Chaque membre entre avec ce lien et son code personnel (générez-le depuis la fiche de la membre).</p>
        </div>
        <details className="carte"><summary className="titre cursor-pointer text-lg" style={{ minHeight: 44, display: 'flex', alignItems: 'center' }}>Ce que voient les membres</summary>
          <div className="pt-4"><AccesMembres assoc={assoc} libelle="Enregistrer" onSaved={remplacer} /></div>
        </details>
      </>)}

      {dialogue === 'seance' && <SaisieSeance caisses={caisses ?? []} membres={membres} onClose={() => setDialogue(null)} onSaved={apres} onCaissesChange={() => void rechargerCaisses()} />}
      {dialogue === 'rapport' && <FormRapport seanceId={null} membres={membres} onClose={() => setDialogue(null)} onSaved={() => { setDialogue(null); navigate(`${base}/seances`); }} />}
      {dialogue === 'operation' && <FormOperation assoc={assoc} caisses={caisses ?? []} membres={membres} onClose={() => setDialogue(null)} onCaissesChange={() => void rechargerCaisses()} onSaved={() => apres('Opération enregistrée.')} />}
    </div>
  );
}
