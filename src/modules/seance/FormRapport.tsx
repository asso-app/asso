import { useEffect, useState, type FormEvent } from 'react';
import { Modal } from '../../components/Modal';
import { useDonnees } from '../../lib/donnees';
import { useAssociation } from '../association/AssociationContext';
import { Champ, PiedSection, useEnregistrer } from '../association/ui';
import { formaterMontant } from '../../lib/format';
import { useCaisses } from '../association/useCaisses';
import { chargerSources } from '../calendrier/api';
import { SOURCES_VIDES } from '../calendrier/agenda';
import type { Membre } from '../membres/api';
import { suiviAmendes } from '../tresorerie/api';
import {
  enregistrerRapport, financesSeance, LIBELLES_PRESENCE, listerSeances, lireRapport, presencesRapport,
  type DonneesRapport, type ResumeSeance, type StatutPresence,
} from './api';
import { ajouterNumero, brouillonCompteRendu } from './brouillon';
import { BoutonDictee } from './Dictee';

const STATUTS: StatutPresence[] = ['presente', 'excusee', 'absente'];

/**
 * Rapport de séance : en-tête, présences membre par membre, ordre du jour, déroulement, décisions…
 * Les finances du jour ne se saisissent pas ici : elles sont reprises automatiquement des versements enregistrés à cette date.
 */
export function FormRapport({ seanceId, dateInitiale, membres, onClose, onSaved }: {
  seanceId: string | null; dateInitiale?: string; membres: Membre[]; onClose: () => void; onSaved: (id: string | null) => void;
}) {
  const { assoc } = useAssociation();
  const { client } = useDonnees();
  const actives = membres.filter((m) => m.active);
  const [d, setD] = useState<DonneesRapport>({
    date: dateInitiale ?? new Date().toISOString().slice(0, 10), lieu: assoc!.lieu_habituel ?? '', presidee_par: '', redige_par: '',
    ordre_du_jour: '', deroulement: '', decisions: '', divers: '', prochaine_seance: '',
  });
  const [pres, setPres] = useState<Record<string, StatutPresence>>(() => Object.fromEntries(actives.map((m) => [m.id, 'absente' as StatutPresence])));
  const [pret, setPret] = useState(seanceId === null);
  const { occupe, erreur, lancer, setErreur } = useEnregistrer();
  const { caisses } = useCaisses(assoc!.id);
  const [precedent, setPrecedent] = useState<ResumeSeance | null>(null);
  const [brouillonEtat, setBrouillonEtat] = useState<string | null>(null);
  const [prepare, setPrepare] = useState(false);

  // Dernier rapport avant cette séance : ses décisions sont à suivre
  useEffect(() => {
    void listerSeances(client, assoc!.id).then((l) => setPrecedent(l.filter((x) => x.date < d.date && x.seance_id !== seanceId).sort((a, b) => b.date.localeCompare(a.date))[0] ?? null)).catch(() => setPrecedent(null));
  }, [client, assoc, seanceId, d.date]);

  useEffect(() => {
    if (!seanceId) return;
    void (async () => {
      try {
        const [r, p] = await Promise.all([lireRapport(client, seanceId), presencesRapport(client, assoc!.id, seanceId)]);
        setD({
          date: r.date, lieu: r.lieu ?? '', presidee_par: r.presidee_par ?? '', redige_par: r.redige_par ?? '', ordre_du_jour: r.ordre_du_jour ?? '',
          deroulement: r.deroulement ?? '', decisions: r.decisions ?? '', divers: r.divers ?? '', prochaine_seance: r.prochaine_seance ?? '',
        });
        setPres((avant) => ({ ...avant, ...Object.fromEntries(p.map((x) => [x.membre_id, x.statut])) }));
      } catch { setErreur('Impossible de charger ce rapport.'); }
      setPret(true);
    })();
  }, [client, assoc, seanceId, setErreur]);

  const maj = (k: keyof DonneesRapport) => (e: { target: { value: string } }) => setD((x) => ({ ...x, [k]: e.target.value }));
  const nbPresentes = Object.values(pres).filter((s) => s === 'presente').length;

  const ajoute = (k: keyof DonneesRapport) => (t: string) => setD((x) => ({ ...x, [k]: x[k] + (x[k] && !/\s$/.test(x[k]) ? ' ' : '') + t }));

  /** Brouillon construit avec les données de l'appli : ne remplace jamais ce qui est déjà écrit. */
  async function preparer() {
    setPrepare(true); setBrouillonEtat(null);
    const devise = assoc!.devise;
    const [src, fin, am] = await Promise.allSettled([chargerSources(client, assoc!.id, caisses ?? []), financesSeance(client, assoc!.id, d.date), suiviAmendes(client, assoc!.id)]);
    const b = brouillonCompteRendu({
      date: d.date, lieu: d.lieu, presideePar: d.presidee_par, devise, format: (n) => formaterMontant(n, devise),
      presences: actives.map((m) => ({ nom: m.nom, statut: pres[m.id] ?? 'absente' })),
      finances: fin.status === 'fulfilled' ? fin.value : null,
      sources: src.status === 'fulfilled' ? src.value.sources : SOURCES_VIDES,
      amendes: am.status === 'fulfilled' ? am.value.filter((a) => a.statut === 'a_payer').map((a) => ({ nom: a.nom, reste: a.reste })) : [],
      precedent: precedent ? { date: precedent.date, decisions: precedent.decisions } : null,
      bureau: actives.map((m) => ({ nom: m.nom, role_bureau: m.role_bureau })),
    });
    const remplis: string[] = [], gardes: string[] = [];
    const prop: [keyof DonneesRapport, string | null, string][] = [
      ['presidee_par', b.presidee_par, 'présidente'], ['redige_par', b.redige_par, 'rédactrice'], ['ordre_du_jour', b.ordre_du_jour, 'ordre du jour'],
      ['deroulement', b.deroulement, 'déroulement'], ['prochaine_seance', b.prochaine_seance, 'prochaine séance'],
    ];
    for (const [k, v, nom] of prop) { if (!v) continue; if (d[k].trim()) gardes.push(nom); else remplis.push(nom); }
    setD((x) => {
      const n = { ...x };
      for (const [k, v] of prop) if (v && !x[k].trim()) n[k] = v;   // jamais par-dessus un texte déjà écrit
      return n;
    });
    setBrouillonEtat(
      (remplis.length ? `Brouillon prêt : ${remplis.join(', ')}.` : 'Rien à ajouter : tout est déjà rempli.')
      + (gardes.length ? ` Déjà remplis, conservés : ${gardes.join(', ')}.` : '')
      + (fin.status === 'rejected' || src.status === 'rejected' ? " Certaines données n'ont pas pu être chargées (connexion ?)." : '')
      + ' Relisez et complétez les discussions et les décisions.');
    setPrepare(false);
  }

  function envoyer(e: FormEvent) {
    e.preventDefault();
    void lancer(async () => {
      const id = await enregistrerRapport(client, assoc!.id, seanceId, d, actives.map((m) => ({ membre_id: m.id, statut: pres[m.id] ?? 'absente' })));
      onSaved(id);
    });
  }

  return (
    <Modal titre={seanceId ? 'Modifier le rapport' : 'Rapport de séance'} onClose={onClose} plein>
      <form onSubmit={envoyer} className="mx-auto flex max-w-2xl flex-col gap-4 p-4 pb-16">
        <div className="grid gap-3 sm:grid-cols-2">
          <Champ label="Date de la séance"><input className="champ" type="date" required value={d.date} onChange={maj('date')} /></Champ>
          <Champ label="Lieu"><input className="champ" value={d.lieu} onChange={maj('lieu')} /></Champ>
          <Champ label="Présidée par"><input className="champ" value={d.presidee_par} onChange={maj('presidee_par')} list="noms-membres" /></Champ>
          <Champ label="Rédigé par"><input className="champ" value={d.redige_par} onChange={maj('redige_par')} list="noms-membres" /></Champ>
        </div>
        <datalist id="noms-membres">{actives.map((m) => <option key={m.id} value={m.nom} />)}</datalist>

        {!seanceId && (
          <div className="carte flex flex-col gap-2" data-testid="assistant-cr">
            <p className="text-sm font-medium">Compte rendu assisté</p>
            <p className="text-xs text-doux">Cochez d'abord les présences ci-dessous. L'appli prépare alors un brouillon avec ce qu'elle sait déjà : présences, cotisations du jour, remise de la tontine, retards, démarches, prochaine séance du calendrier. Elle n'invente rien : les discussions et les décisions restent à écrire.</p>
            <button type="button" className="btn btn-doux self-start" disabled={prepare || !pret} onClick={() => void preparer()}>{prepare ? 'Préparation…' : 'Préparer un brouillon'}</button>
            {brouillonEtat && <p role="status" className="text-sm text-principale">{brouillonEtat}</p>}
          </div>
        )}
        {precedent?.decisions?.trim() && (
          <details className="carte" data-testid="decisions-precedentes">
            <summary className="cursor-pointer text-sm font-medium" style={{ minHeight: 44, display: 'flex', alignItems: 'center' }}>Décisions de la séance du {new Date(precedent.date + 'T12:00:00').toLocaleDateString('fr-FR')} (à suivre)</summary>
            <p className="whitespace-pre-wrap pt-2 text-sm">{precedent.decisions}</p>
          </details>
        )}

        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 flex w-full items-center justify-between gap-2 text-sm font-medium">
            <span>Présences ({nbPresentes}/{actives.length})</span>
            <button type="button" className="btn btn-doux px-3 text-sm" onClick={() => setPres(Object.fromEntries(actives.map((m) => [m.id, 'presente' as StatutPresence])))}>Toutes présentes</button>
          </legend>
          {actives.length === 0 && <p className="text-sm text-doux">Aucune membre active pour le moment.</p>}
          <ul className="carte flex flex-col divide-y divide-bord p-0">
            {actives.map((m) => (
              <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2" data-testid="ligne-presence">
                <span className="text-sm font-medium">{m.nom}</span>
                <div role="radiogroup" aria-label={`Présence de ${m.nom}`} className="flex gap-1">
                  {STATUTS.map((s) => (
                    <label key={s} className={`inline-flex min-h-11 cursor-pointer items-center rounded-full border-2 px-3 text-sm font-bold ${pres[m.id] === s ? 'border-principale bg-principale text-white' : 'border-bord'}`}>
                      <input type="radio" className="sr-only" name={`p-${m.id}`} value={s} checked={pres[m.id] === s} onChange={() => setPres((x) => ({ ...x, [m.id]: s }))} />
                      {LIBELLES_PRESENCE[s]}
                    </label>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        </fieldset>

        <div className="flex flex-col gap-1"><Champ label="Ordre du jour"><textarea className="champ" rows={6} value={d.ordre_du_jour} onChange={maj('ordre_du_jour')} /></Champ><BoutonDictee nom="ordre du jour" onTexte={ajoute('ordre_du_jour')} /></div>
        <div className="flex flex-col gap-1"><Champ label="Déroulement de la séance"><textarea className="champ" rows={8} value={d.deroulement} onChange={maj('deroulement')} /></Champ><BoutonDictee nom="déroulement" onTexte={ajoute('deroulement')} /></div>
        <div className="flex flex-col gap-1">
          <Champ label="Décisions et résolutions"><textarea className="champ" rows={5} value={d.decisions} onChange={maj('decisions')} /></Champ>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="btn btn-doux px-3 text-sm" onClick={() => setD((x) => ({ ...x, decisions: ajouterNumero(x.decisions) }))}>+ Décision numérotée</button>
            <BoutonDictee nom="décisions" onTexte={ajoute('decisions')} />
          </div>
        </div>
        <div className="flex flex-col gap-1"><Champ label="Divers"><textarea className="champ" rows={2} value={d.divers} onChange={maj('divers')} /></Champ><BoutonDictee nom="divers" onTexte={ajoute('divers')} /></div>
        <Champ label="Prochaine séance" aide="Date, lieu, point à préparer…"><input className="champ" value={d.prochaine_seance} onChange={maj('prochaine_seance')} /></Champ>
        <p className="carte py-3 text-sm text-doux">Les finances du jour (collecté par caisse, bénéficiaire, montant remis, sorties) s'ajoutent automatiquement au rapport à partir des versements saisis à cette date.</p>
        <PiedSection libelle="Enregistrer le rapport" occupe={occupe} erreur={erreur} onRetour={onClose} desactive={!pret} />
      </form>
    </Modal>
  );
}
