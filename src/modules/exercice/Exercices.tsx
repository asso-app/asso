import { useCallback, useEffect, useState } from 'react';
import { useDonnees } from '../../lib/donnees';
import { formaterMontant } from '../../lib/format';
import { useAssociation } from '../association/AssociationContext';
import { ErreurMetier } from '../association/api';
import type { Caisse } from '../association/types';
import type { TotalCaisse } from '../tresorerie/api';
import { enteteDe } from '../export/api';
import { pdfBilanExercice } from '../export/pdf';
import { telecharger } from '../export/telecharger';
import { chargerBilan } from './bilan';
import { listerClotures, listerExercices, rouvrirCaisse, rouvrirExercice, type Cloture, type Exercice } from './api';
import { ClotureExercice } from './ClotureExercice';
import { libelleDestination } from './libelles';
import { rappelFinExercice } from './periode';
import { Reouverture } from './Reouverture';

const fr = (d: string) => new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });

/** Exercice en cours, caisses clôturées et historique des exercices passés (photos de clôture). */
export function Exercices({ caisses, totaux, version, onChange }: { caisses: Caisse[]; totaux: TotalCaisse[]; version: number; onChange: () => void }) {
  const { assoc } = useAssociation();
  const { client, ecriture } = useDonnees();
  const [exercices, setExercices] = useState<Exercice[] | null>(null);
  const [clotures, setClotures] = useState<Cloture[]>([]);
  const [erreur, setErreur] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [cloture, setCloture] = useState(false);
  const [rouvrirC, setRouvrirC] = useState<Caisse | null>(null);
  const [rouvrirE, setRouvrirE] = useState<Exercice | null>(null);
  const [pdfEtat, setPdfEtat] = useState<string | null>(null);
  async function bilan(e: Exercice) {
    setPdfEtat('Préparation du bilan…');
    try {
      const d = await chargerBilan(client, assoc!, e, clotures, caisses);
      telecharger(`${assoc!.slug}_bilan_exercice_${e.numero}.pdf`, await pdfBilanExercice(await enteteDe(assoc!), d), 'application/pdf');
      setPdfEtat(`Bilan de l'exercice n° ${e.numero} téléchargé.`);
    } catch { setPdfEtat("Le bilan n'a pas pu être créé. Vérifiez votre connexion."); }
  }
  const f = (n: number) => formaterMontant(n, assoc!.devise);
  const nomCaisse = (id: string) => caisses.find((c) => c.id === id)?.nom ?? 'caisse supprimée';

  const charger = useCallback(async () => {
    try { const [e, k] = await Promise.all([listerExercices(client, assoc!.id), listerClotures(client, assoc!.id)]); setExercices(e); setClotures(k); setErreur(null); }
    catch (e) { setErreur(e instanceof ErreurMetier ? e.message : 'Exercices indisponibles pour le moment.'); }
  }, [client, assoc]);
  useEffect(() => { void charger(); }, [charger, version]);

  if (erreur) return <p role="alert" className="text-sm text-erreur">{erreur}</p>;
  if (!exercices) return null;
  const courant = exercices.find((e) => e.date_fin === null);
  const passes = exercices.filter((e) => e.date_fin !== null).sort((a, b) => b.numero - a.numero);
  const rappel = courant ? rappelFinExercice(courant) : null;
  const fermees = caisses.filter((c) => c.cloturee_le).map((c) => ({ caisse: c, cloture: [...clotures].reverse().find((k) => k.caisse_id === c.id && k.definitive) }));
  const apres = (m: string) => { setCloture(false); setRouvrirC(null); setRouvrirE(null); setMessage(m); void charger(); onChange(); };

  return (
    <section aria-label="Exercice" className="flex flex-col gap-3" data-testid="exercices">
      {message && <p role="status" className="carte border-principale text-sm font-medium text-principale">{message}</p>}
      {courant && (
        <div className="carte flex flex-col gap-2">
          <p className="text-xs text-doux">Exercice en cours</p>
          <p className="titre text-xl">Exercice n° {courant.numero}</p>
          <p className="text-sm">Du {fr(courant.date_debut)} au {fr(courant.date_fin_prevue)} ({assoc!.duree_exercice_mois} mois).</p>
          {rappel && <p role="status" className={`text-sm font-medium ${rappel.niveau === 'passe' ? 'text-erreur' : 'text-principale'}`}>
            {rappel.niveau === 'passe' ? `La fin prévue est passée depuis ${rappel.jours} jour${rappel.jours > 1 ? 's' : ''} : pensez à clôturer l'exercice.` : rappel.jours === 0 ? "L'exercice se termine aujourd'hui." : `L'exercice se termine dans ${rappel.jours} jour${rappel.jours > 1 ? 's' : ''}.`}</p>}
          {ecriture && <button className="btn self-start" onClick={() => setCloture(true)}>Clôturer l'exercice</button>}
        </div>
      )}
      {fermees.length > 0 && (
        <div className="carte flex flex-col gap-2" data-testid="caisses-cloturees">
          <p className="font-bold">Caisses clôturées</p>
          <ul className="flex flex-col gap-2">
            {fermees.map(({ caisse, cloture: k }) => {
              const ex = k ? exercices.find((e) => e.id === k.exercice_id) : undefined;
              return (
                <li key={caisse.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-bord pt-2 first:border-0 first:pt-0" style={{ borderLeft: `6px solid ${caisse.couleur}`, paddingLeft: 10 }}>
                  <div className="min-w-0"><p className="font-medium">{caisse.nom}</p>
                    <p className="text-xs text-doux">Clôturée le {fr(caisse.cloturee_le!)}{k ? ` · ${libelleDestination(k, nomCaisse)}${k.solde_avant ? ` (${f(k.solde_avant)})` : ''}` : ''}</p>
                    {k?.note && <p className="text-xs text-doux">{k.note}</p>}</div>
                  {ecriture && ex && ex.date_fin === null && <button className="btn btn-doux" onClick={() => setRouvrirC(caisse)}>Rouvrir</button>}
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {passes.length > 0 && (
        <div className="flex flex-col gap-2" data-testid="exercices-passes">
          <p className="titre text-lg">Exercices passés</p>
          {pdfEtat && <p role="status" className="text-sm text-doux">{pdfEtat}</p>}
          {passes.map((e, i) => {
            const ks = clotures.filter((k) => k.exercice_id === e.id && k.motif === 'fin_exercice');
            return (
              <details key={e.id} className="carte">
                <summary className="cursor-pointer font-medium" style={{ minHeight: 44, display: 'flex', alignItems: 'center' }}>Exercice n° {e.numero} · du {fr(e.date_debut)} au {fr(e.date_fin!)}</summary>
                <div className="flex flex-col gap-2 pt-2 text-sm">
                  <p className="text-xs text-doux">Clôturé{e.cloture_le ? ` le ${fr(e.cloture_le)}` : ''}{e.confirme_par_nom ? ` · confirmé par ${e.confirme_par_nom}` : ''}</p>
                  {e.note && <p>{e.note}</p>}
                  <ul className="flex flex-col gap-2">
                    {ks.map((k) => (
                      <li key={k.id} className="border-t border-bord pt-2">
                        <p className="font-medium">{nomCaisse(k.caisse_id)} <span className="font-normal text-doux">— solde de {f(k.solde_avant)}</span></p>
                        <p className="text-xs text-doux">Entrées {f(k.total_entrees)} · Sorties {f(k.total_sorties)}</p>
                        <p className="text-xs">{libelleDestination(k, nomCaisse)}{k.destination !== 'report' ? ` · reste ${f(k.solde_apres)}` : ''}</p>
                      </li>
                    ))}
                    {ks.length === 0 && <li className="text-doux">Aucune photo de caisse pour cet exercice.</li>}
                  </ul>
                  <button className="btn self-start" onClick={() => void bilan(e)}>Télécharger le bilan (PDF)</button>
                  {ecriture && i === 0 && <button className="btn btn-doux self-start" onClick={() => setRouvrirE(e)}>Rouvrir cet exercice</button>}
                </div>
              </details>
            );
          })}
        </div>
      )}
      {cloture && courant && <ClotureExercice assoc={assoc!} client={client} exercice={courant} totaux={totaux} onClose={() => setCloture(false)} onFait={apres} />}
      {rouvrirC && (
        <Reouverture client={client} assocId={assoc!.id} titre={`Rouvrir « ${rouvrirC.nom} »`} libelle="Rouvrir la caisse"
          message="La caisse reprend vie et accepte de nouveau des opérations. Les écritures de partage ou de transfert passées à la clôture restent au journal : corrigez-les au besoin."
          action={(conf) => rouvrirCaisse(client, assoc!.id, rouvrirC.id, conf)} onClose={() => setRouvrirC(null)} onFait={() => apres(`La caisse « ${rouvrirC.nom} » est rouverte.`)} />
      )}
      {rouvrirE && (
        <Reouverture client={client} assocId={assoc!.id} titre={`Rouvrir l'exercice n° ${rouvrirE.numero}`} libelle="Rouvrir l'exercice"
          message="Possible tant que rien n'a été saisi dans l'exercice suivant. Les photos de clôture sont supprimées, la période est de nouveau modifiable ; les écritures de partage ou de transfert restent au journal : corrigez-les au besoin."
          action={(conf) => rouvrirExercice(client, assoc!.id, conf)} onClose={() => setRouvrirE(null)} onFait={() => apres(`L'exercice n° ${rouvrirE.numero} est rouvert.`)} />
      )}
    </section>
  );
}
