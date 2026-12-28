import { useEffect, useState } from 'react';
import { libelleRecu, versementsParCaisse, type VersementCaisse } from './versements';
import { useDonnees } from '../../lib/donnees';
import { formaterMontant } from '../../lib/format';
import { useAssociation } from '../association/AssociationContext';
import { AmendeCarte } from '../tresorerie/AmendeCarte';
import { EmpruntCarte } from '../tresorerie/EmpruntCarte';
import { listerCaisses } from '../association/api';
import { listerExercices } from '../exercice/api';
import { versementsParExercice, type VersementExercice } from '../exercice/periode';
import { enteteDe } from '../export/api';
import { chargerFiche } from '../export/fiche';
import { pdfFicheMembre } from '../export/pdf';
import { telecharger } from '../export/telecharger';
import { synthesePresences, tauxPresence, type SynthesePresences } from '../seance/api';
import { suiviAmendes, suiviEmprunts, syntheseEpargne, totauxCaisses, type Amende, type Emprunt, type SyntheseEpargne } from '../tresorerie/api';

/** Épargne (versé, retiré, solde, taux, intérêts) et emprunts (taux, date limite, reste) d'une membre. */
export function SyntheseMembre({ membreId, possessif }: { membreId: string; possessif: 'ma' | 'sa' }) {
  const { assoc } = useAssociation();
  const { client } = useDonnees();
  const [epargne, setEpargne] = useState<SyntheseEpargne | null>(null);
  const [emprunts, setEmprunts] = useState<Emprunt[] | null>(null);
  const [amendes, setAmendes] = useState<Amende[] | null>(null);
  const [presences, setPresences] = useState<SynthesePresences | null>(null);
  const [versements, setVersements] = useState<VersementCaisse[] | null>(null);
  const [historique, setHistorique] = useState<VersementExercice[]>([]);
  const [erreur, setErreur] = useState(false);
  const [pdfEtat, setPdfEtat] = useState<string | null>(null);
  const f = (n: number) => formaterMontant(n, assoc!.devise);
  async function pdf() {
    setPdfEtat('Préparation du PDF…');
    try {
      const d = await chargerFiche(client, assoc!, membreId);
      telecharger(`${assoc!.slug}_fiche_${d.nom.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-')}.pdf`, await pdfFicheMembre(await enteteDe(assoc!), d), 'application/pdf');
      setPdfEtat('PDF téléchargé.');
    } catch { setPdfEtat('Le PDF n’a pas pu être créé. Vérifiez votre connexion.'); }
  }

  useEffect(() => {
    void Promise.all([syntheseEpargne(client, assoc!.id, membreId), suiviEmprunts(client, assoc!.id, membreId), synthesePresences(client, assoc!.id, membreId), suiviAmendes(client, assoc!.id, membreId),
      totauxCaisses(client, assoc!.id), client.from('operations').select('date,caisse_id,sens,montant,emprunt_id,amende_id').eq('association_id', assoc!.id).eq('membre_id', membreId),
      listerExercices(client, assoc!.id).catch(() => []), listerCaisses(assoc!.id, client).catch(() => [])])
      .then(([e, l, p, am, tot, ops, exos, toutes]) => {
        if (ops.error) throw ops.error;
        setEpargne(e); setEmprunts(l); setPresences(p); setAmendes(am);
        const lignes = ops.data as { date: string; caisse_id: string; sens: string; montant: number; emprunt_id: string | null; amende_id: string | null }[];
        setVersements(versementsParCaisse(tot, lignes));
        setHistorique(versementsParExercice(exos, lignes, toutes.map((c) => ({ id: c.id, nom: c.nom, couleur: c.couleur })))); setErreur(false);
      })
      .catch(() => setErreur(true));
  }, [client, assoc, membreId]);

  if (erreur) return <p role="alert" className="text-sm text-erreur">Chargement impossible. Vérifiez votre connexion.</p>;
  if (!epargne || !emprunts || !presences || !amendes || !versements) return <p className="text-doux">Chargement…</p>;
  const Mon = possessif === 'ma' ? 'Mon' : 'Son';
  const enCours = emprunts.filter((e) => e.statut === 'en_cours');
  const termines = emprunts.filter((e) => e.statut === 'rembourse');
  const resteAmendes = amendes.reduce((s, a) => s + a.reste, 0);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <button className="btn btn-doux" onClick={() => void pdf()}>{possessif === 'ma' ? 'Télécharger ma fiche (PDF)' : 'Télécharger la fiche (PDF)'}</button>
        {pdfEtat && <span role="status" className="text-sm text-doux">{pdfEtat}</span>}
      </div>
      <section aria-label="Versements par caisse" className="flex flex-col gap-2">
        <h2 className="titre text-xl">{possessif === 'ma' ? 'Mes' : 'Ses'} versements par caisse</h2>
        <ul className="flex flex-col gap-2" data-testid="versements-caisses">
          {versements.map((v) => (
            <li key={v.caisse_id} className="carte flex items-center justify-between gap-3 py-3" style={{ borderLeft: `6px solid ${v.couleur}` }}>
              <div className="min-w-0">
                <p className="font-medium">{v.nom}</p>
                {v.recu > 0 && <p className="text-xs text-doux">{libelleRecu(v.type)} : {f(v.recu)}</p>}
              </div>
              <p className="titre shrink-0 text-xl">{f(v.verse)}</p>
            </li>
          ))}
          {versements.length === 0 && <li className="carte text-center text-doux">🌱 Aucune caisse.</li>}
        </ul>
      </section>
      {historique.length > 0 && (
        <section aria-label="Historique par exercice" className="flex flex-col gap-2">
          <h2 className="titre text-xl">Historique par exercice</h2>
          <ul className="flex flex-col gap-2" data-testid="historique-exercices">
            {historique.map((h) => (
              <li key={h.exercice.id}>
                <details className="carte" open={h.exercice.date_fin === null}>
                  <summary className="flex cursor-pointer items-center justify-between gap-3" style={{ minHeight: 44 }}>
                    <span className="font-medium">Exercice n° {h.exercice.numero}{h.exercice.date_fin === null ? ' (en cours)' : ''}<span className="block text-xs font-normal text-doux">{new Date(h.exercice.date_debut).toLocaleDateString('fr-FR')} – {new Date(h.exercice.date_fin ?? h.exercice.date_fin_prevue).toLocaleDateString('fr-FR')}</span></span>
                    <span className="titre shrink-0 text-lg">{f(h.verse)}</span>
                  </summary>
                  <ul className="flex flex-col gap-1 pt-2 text-sm">
                    {h.parCaisse.map((c) => <li key={c.caisse_id} className="flex justify-between gap-3"><span>{c.nom}{c.recu > 0 ? <span className="text-xs text-doux"> · reçu {f(c.recu)}</span> : null}</span><b>{f(c.verse)}</b></li>)}
                    {h.parCaisse.length === 0 && <li className="text-doux">Aucun mouvement pour le moment.</li>}
                  </ul>
                </details>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section aria-label="Épargne" className="flex flex-col gap-2">
        <h2 className="titre text-xl">{Mon} épargne</h2>
        <div className="carte flex flex-col gap-3" data-testid="synthese-epargne">
          <div>
            <p className="text-xs text-doux">Solde</p>
            <p className="titre text-3xl">{f(epargne.solde)}</p>
          </div>
          <dl className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
            <div><dt className="text-doux">Total versé</dt><dd className="font-bold">{f(epargne.verse)}</dd></div>
            <div><dt className="text-doux">Total retiré</dt><dd className="font-bold">{f(epargne.retire)}</dd></div>
            <div><dt className="text-doux">Taux d'épargne</dt><dd className="font-bold">{epargne.taux > 0 ? `${String(epargne.taux).replace('.', ',')} % par an` : 'Aucun'}</dd></div>
            <div><dt className="text-doux">Intérêts cumulés</dt><dd className="font-bold">{epargne.taux > 0 ? f(epargne.interets) : '—'}</dd></div>
          </dl>
          {epargne.taux > 0 && <p className="text-xs text-doux">Intérêts calculés au prorata des jours, à ce jour ; ils ne sont pas encore versés.</p>}
        </div>
      </section>
      <section aria-label="Présences" className="flex flex-col gap-2">
        <h2 className="titre text-xl">{possessif === 'ma' ? 'Mes' : 'Ses'} présences</h2>
        <div className="carte flex flex-col gap-1" data-testid="synthese-presences">
          {presences.pointees === 0 ? <p className="text-sm text-doux">Aucune séance pointée pour le moment.</p> : (<>
            <p className="titre text-2xl">{tauxPresence(presences.presentes, presences.pointees)} %</p>
            <p className="text-sm">{presences.presentes} présente{presences.presentes > 1 ? 's' : ''} sur {presences.pointees} séance{presences.pointees > 1 ? 's' : ''} pointée{presences.pointees > 1 ? 's' : ''}</p>
            <p className="text-xs text-doux">{presences.excusees} excusée{presences.excusees > 1 ? 's' : ''} · {presences.absentes} absente{presences.absentes > 1 ? 's' : ''}</p>
          </>)}
        </div>
      </section>
      <section aria-label="Emprunts" className="flex flex-col gap-2">
        <h2 className="titre text-xl">{possessif === 'ma' ? 'Mes' : 'Ses'} emprunts</h2>
        {emprunts.length === 0 && <div className="carte text-center text-doux">🌱 Aucun emprunt.</div>}
        <ul className="flex flex-col gap-3">
          {enCours.map((e) => <EmpruntCarte key={e.id} e={e} devise={assoc!.devise} />)}
          {termines.map((e) => <EmpruntCarte key={e.id} e={e} devise={assoc!.devise} />)}
        </ul>
      </section>
      <section aria-label="Amendes" className="flex flex-col gap-2">
        <h2 className="titre text-xl">{possessif === 'ma' ? 'Mes' : 'Ses'} amendes</h2>
        {amendes.length === 0 && <div className="carte text-center text-doux">🌱 Aucune amende.</div>}
        {resteAmendes > 0 && <p className="carte py-3 text-sm" data-testid="reste-amendes">Reste à payer : <b>{f(resteAmendes)}</b></p>}
        <ul className="flex flex-col gap-3">
          {amendes.map((a) => <AmendeCarte key={a.id} a={a} devise={assoc!.devise} />)}
        </ul>
      </section>
    </div>
  );
}
