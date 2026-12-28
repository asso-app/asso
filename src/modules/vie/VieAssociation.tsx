import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useDonnees } from '../../lib/donnees';
import { useAssociation } from '../association/AssociationContext';
import { listerSeances } from '../seance/api';
import { occurrences } from '../calendrier/agenda';
import { listerEvenements } from '../calendrier/api';
import { aujourdHui, ajouterJours, dateLongue, heureFr } from '../calendrier/dates';
import { listerActivites, listerEtapes, listerProjets, type Activite, type Etape, type Projet } from './api';
import { dateFr, parDossier, progression } from './calculs';
import { BarreAvancement } from './Projets';

/** Blocs d'information commune du tableau de bord : prochaines activités, démarches, projets, prochaine séance. Lecture seule. */
export function VieAssociation() {
  const { assoc } = useAssociation();
  const { client, role, base } = useDonnees();
  const [activites, setActivites] = useState<Activite[]>([]);
  const [projets, setProjets] = useState<Projet[]>([]);
  const [etapes, setEtapes] = useState<Etape[]>([]);
  const [prochaine, setProchaine] = useState<string | null>(null);
  const [rdv, setRdv] = useState<string | null>(null);
  const voitRapports = role !== 'membre' || assoc!.options.rapports_visibles_membres === true;

  useEffect(() => {
    void Promise.all([listerActivites(client, assoc!.id), listerProjets(client, assoc!.id), listerEtapes(client, assoc!.id)])
      .then(([a, p, e]) => { setActivites(a); setProjets(p); setEtapes(e); }).catch(() => undefined);
    // La prochaine séance vient du calendrier ; à défaut, de ce qui a été écrit dans le dernier rapport
    void listerEvenements(client, assoc!.id).then((l) => {
      const auJour = aujourdHui();
      const dates = l.filter((e) => e.genre === 'seance' || e.genre === 'reunion').flatMap((e) => occurrences(e, auJour, ajouterJours(auJour, 400)).map((d) => ({ d, h: e.heure })));
      dates.sort((a, b) => a.d.localeCompare(b.d) || (a.h ?? '').localeCompare(b.h ?? ''));
      setRdv(dates[0] ? `${dateLongue(dates[0].d)}${dates[0].h ? ` · ${heureFr(dates[0].h)}` : ''}` : null);
    }).catch(() => undefined);
    if (voitRapports) void listerSeances(client, assoc!.id).then((l) => setProchaine(l.find((s) => s.prochaine_seance)?.prochaine_seance ?? null)).catch(() => undefined);
  }, [client, assoc, voitRapports]);

  const aujourdhui = new Date().toISOString().slice(0, 10);
  const prochaines = activites.filter((a) => a.date && a.date >= aujourdhui && (a.statut === 'a_planifier' || a.statut === 'en_preparation')).slice(0, 3);
  const faites = etapes.filter((e) => e.fait).length;
  const dossiers = parDossier(etapes);

  return (
    <>
      <div className="grid grid-cols-2 gap-3">
        {(voitRapports || rdv) && <div className="carte" data-testid="prochaine-seance"><p className="text-xs text-doux">Prochaine séance</p><p className="text-sm font-bold first-letter:uppercase">{rdv ?? prochaine ?? 'À annoncer'}</p></div>}
        <div className="carte" data-testid="etapes-faites"><p className="text-xs text-doux">Étapes administratives faites</p><p className="titre text-2xl">{faites}/{etapes.length}</p></div>
      </div>

      <div className="carte flex flex-col gap-2" data-testid="bloc-activites">
        <h2 className="titre text-lg">Prochaines activités</h2>
        {prochaines.length === 0 ? <p className="text-sm text-doux">Aucune activité datée à venir.</p>
          : <ul className="flex flex-col gap-1 text-sm">{prochaines.map((a) => <li key={a.id} className="flex justify-between gap-2"><span>{a.titre}</span><b className="shrink-0">{dateFr(a.date)}</b></li>)}</ul>}
        <Link to={`${base}/activites`} className="text-sm font-medium text-principale underline">Voir le calendrier</Link>
      </div>

      {dossiers.length > 0 && (
        <div className="carte flex flex-col gap-3" data-testid="bloc-demarches">
          <h2 className="titre text-lg">Avancement des démarches</h2>
          {dossiers.map(({ dossier, etapes: es }) => {
            const p = progression(es);
            return (
              <div key={dossier}>
                <div className="flex justify-between gap-2 text-sm"><span>{dossier}</span><b>{p.faites}/{p.total}</b></div>
                <BarreAvancement pct={p.pct} titre={dossier} />
                <p className="text-xs text-doux">{p.prochaine ? `Prochaine étape : ${p.prochaine.titre}` : 'Toutes les étapes sont faites'}</p>
              </div>
            );
          })}
          <Link to={`${base}/demarches`} className="text-sm font-medium text-principale underline">Voir les démarches</Link>
        </div>
      )}

      {projets.length > 0 && (
        <div className="carte flex flex-col gap-3" data-testid="bloc-projets">
          <h2 className="titre text-lg">Projets</h2>
          {projets.map((p) => (
            <div key={p.id}>
              <div className="flex justify-between gap-2 text-sm"><span>{p.titre}</span><b>{p.avancement} %</b></div>
              <BarreAvancement pct={p.avancement} titre={p.titre} />
            </div>
          ))}
          <Link to={`${base}/projets`} className="text-sm font-medium text-principale underline">Voir les projets</Link>
        </div>
      )}
    </>
  );
}
