import { useState, type FormEvent } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Confirmation, Modal } from '../../components/Modal';
import { formaterMontant } from '../../lib/format';
import { ErreurMetier } from '../association/api';
import type { Association } from '../association/types';
import { Champ, PiedSection, useEnregistrer } from '../association/ui';
import type { TotalCaisse } from '../tresorerie/api';
import { cloturerExercice, confirmationComplete, type ConfirmationBureau as Conf, type DecisionCaisse, type DestinationCloture, type Exercice } from './api';
import { ConfirmationBureau } from './ConfirmationBureau';
import { aujourdhui, jourSuivant } from './periode';

interface Choix { destination: DestinationCloture; vers: string; mode: 'prorata' | 'egal'; fermer: boolean }

/**
 * Fin d'exercice : TOUTES les caisses ouvertes sont clôturées pour la période. Pour chacune, on décide si le solde est
 * reporté, versé à une autre caisse ou partagé entre les membres ; on peut aussi fermer une caisse pour de bon.
 */
export function ClotureExercice({ assoc, client, exercice, totaux, onClose, onFait }: {
  assoc: Association; client: SupabaseClient; exercice: Exercice; totaux: TotalCaisse[]; onClose: () => void; onFait: (message: string) => void;
}) {
  const f = (n: number) => formaterMontant(n, assoc.devise);
  const [date, setDate] = useState(() => { const t = aujourdhui(); return t < exercice.date_debut ? exercice.date_debut : t; });
  const [choix, setChoix] = useState<Record<string, Choix>>(() => Object.fromEntries(totaux.map((t) => [t.caisse_id, { destination: 'report', vers: '', mode: 'prorata', fermer: false } as Choix])));
  const [note, setNote] = useState('');
  const [conf, setConf] = useState<Conf>({ membre: '', code: '' });
  const [aConfirmer, setAConfirmer] = useState(false);
  const { occupe, erreur, lancer, setErreur } = useEnregistrer();
  const maj = (id: string, patch: Partial<Choix>) => setChoix((c) => ({ ...c, [id]: { ...c[id], ...patch } }));
  const candidats = (id: string) => totaux.filter((t) => t.caisse_id !== id && (t.type === 'simple' || t.type === 'tontine') && choix[t.caisse_id].destination === 'report' && !choix[t.caisse_id].fermer);

  function decisions(): DecisionCaisse[] | string {
    const liste: DecisionCaisse[] = [];
    for (const t of totaux) {
      const c = choix[t.caisse_id];
      if (c.fermer && c.destination === 'report' && t.solde > 0) return `« ${t.nom} » : pour la fermer, choisissez un transfert ou un partage du solde.`;
      const destination: DestinationCloture = c.fermer && t.solde === 0 ? 'aucune' : c.destination;
      let vers: string | null = null;
      if (destination === 'transfert') {
        vers = candidats(t.caisse_id).find((x) => x.caisse_id === c.vers)?.caisse_id ?? candidats(t.caisse_id)[0]?.caisse_id ?? null;
        if (!vers) return `« ${t.nom} » : aucune caisse ne peut recevoir le transfert (elle doit rester ouverte et reportée).`;
      }
      liste.push({ caisse_id: t.caisse_id, destination, caisse_destination_id: vers, mode_partage: destination === 'partage' && t.type !== 'epargne' ? c.mode : null, fermer: c.fermer });
    }
    return liste;
  }

  function envoyer(e: FormEvent) {
    e.preventDefault();
    const d = decisions();
    if (typeof d === 'string') { setErreur(d); return; }
    if (!confirmationComplete(conf)) { setErreur('Le membre du bureau doit choisir son nom et taper son code à 4 chiffres.'); return; }
    setErreur(null); setAConfirmer(true);
  }
  function confirmer() {
    const d = decisions();
    if (typeof d === 'string') { setAConfirmer(false); setErreur(d); return; }
    void lancer(async () => {
      try {
        const r = await cloturerExercice(client, assoc.id, { date, decisions: d, note, confirmation: conf });
        if (!r.ok) throw new ErreurMetier(r.message);
        onFait(`L'exercice n° ${exercice.numero} est clôturé. L'exercice n° ${exercice.numero + 1} commence le ${new Date(jourSuivant(date)).toLocaleDateString('fr-FR')}.`);
      } catch (e) { setAConfirmer(false); throw e; }
    });
  }
  const total = totaux.reduce((s, t) => s + t.solde, 0);
  const frDate = (d: string) => new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });

  return (
    <Modal titre={`Clôturer l'exercice n° ${exercice.numero}`} onClose={onClose}>
      <form onSubmit={envoyer} className="flex flex-col gap-4">
        <p className="text-sm">Toutes les caisses ouvertes sont clôturées pour la période, avec une photo de leur solde. Décidez ce que devient chaque solde ; les caisses non fermées continuent au nouvel exercice.</p>
        <Champ label="Date de fin de l'exercice" aide={`L'exercice a débuté le ${frDate(exercice.date_debut)} (fin prévue le ${frDate(exercice.date_fin_prevue)}).`}>
          <input className="champ" type="date" required min={exercice.date_debut} max={aujourdhui()} value={date} onChange={(e) => setDate(e.target.value)} />
        </Champ>
        <ul className="flex flex-col gap-3" data-testid="decisions-caisses">
          {totaux.map((t) => {
            const c = choix[t.caisse_id];
            const cand = candidats(t.caisse_id);
            return (
              <li key={t.caisse_id} className="carte flex flex-col gap-2" style={{ borderLeft: `6px solid ${t.couleur}` }}>
                <div className="flex items-baseline justify-between gap-3"><p className="font-bold">{t.nom}</p><p className="titre text-lg">{f(t.solde)}</p></div>
                {t.solde > 0 ? (
                  <select className="champ" aria-label={`Que devient le solde de ${t.nom} ?`} value={c.destination} onChange={(e) => maj(t.caisse_id, { destination: e.target.value as DestinationCloture })}>
                    <option value="report">Reporté au nouvel exercice</option>
                    <option value="transfert">Versé à une autre caisse</option>
                    <option value="partage">{t.type === 'epargne' ? 'Rendu à chaque membre (son épargne)' : 'Partagé entre les membres'}</option>
                  </select>
                ) : <p className="text-xs text-doux">Solde nul : rien à répartir.</p>}
                {c.destination === 'transfert' && t.solde > 0 && (cand.length === 0
                  ? <p className="text-sm text-erreur">Aucune caisse ne peut recevoir ce transfert : elle doit rester ouverte et reportée.</p>
                  : <select className="champ" aria-label={`Caisse qui reçoit le solde de ${t.nom}`} value={cand.some((x) => x.caisse_id === c.vers) ? c.vers : cand[0].caisse_id} onChange={(e) => maj(t.caisse_id, { vers: e.target.value })}>
                    {cand.map((x) => <option key={x.caisse_id} value={x.caisse_id}>{x.nom}</option>)}</select>)}
                {c.destination === 'partage' && t.solde > 0 && t.type !== 'epargne' && (
                  <select className="champ" aria-label={`Mode de partage de ${t.nom}`} value={c.mode} onChange={(e) => maj(t.caisse_id, { mode: e.target.value as 'prorata' | 'egal' })}>
                    <option value="prorata">Au prorata de ce que chacune a versé</option>
                    <option value="egal">À parts égales entre les membres actives</option>
                  </select>
                )}
                {t.type !== 'amendes' && (
                  <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={c.fermer} onChange={(e) => maj(t.caisse_id, { fermer: e.target.checked })} /> Fermer cette caisse (projet réalisé)</label>
                )}
              </li>
            );
          })}
        </ul>
        <p className="text-sm">Solde total de l'association : <b>{f(total)}</b>. Le nouvel exercice commencera le <b>{frDate(jourSuivant(date))}</b> et durera {assoc.duree_exercice_mois} mois.</p>
        <p className="text-sm text-doux">Après la clôture, les opérations jusqu'au {frDate(date)} ne pourront plus être ajoutées, modifiées ni supprimées.</p>
        <Champ label="Note (facultatif)"><textarea className="champ py-2" rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ex. : assemblée générale du 20 décembre" /></Champ>
        <ConfirmationBureau client={client} assocId={assoc.id} valeur={conf} onChange={setConf} />
        <PiedSection libelle="Clôturer l'exercice" occupe={occupe} erreur={erreur} onRetour={onClose} />
      </form>
      {aConfirmer && (
        <Confirmation titre="Clôturer l'exercice ?" libelle="Oui, clôturer l'exercice" occupe={occupe} erreur={erreur} onNon={() => setAConfirmer(false)} onOui={confirmer}
          message={`L'exercice n° ${exercice.numero} sera clôturé au ${frDate(date)} : ${totaux.length} caisse${totaux.length > 1 ? 's' : ''} clôturée${totaux.length > 1 ? 's' : ''}, et les écritures de partage ou de transfert seront passées. Vous pourrez le rouvrir tant que rien n'est saisi dans le nouvel exercice.`} />
      )}
    </Modal>
  );
}
