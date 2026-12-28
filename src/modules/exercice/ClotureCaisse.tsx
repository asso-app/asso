import { useEffect, useState, type FormEvent } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Confirmation, Modal } from '../../components/Modal';
import { formaterMontant } from '../../lib/format';
import { ErreurMetier } from '../association/api';
import type { Association, Caisse } from '../association/types';
import { Champ, PiedSection, useEnregistrer } from '../association/ui';
import { apercuCloture, cloturerCaisse, confirmationComplete, type ApercuCloture, type ConfirmationBureau as Conf } from './api';
import { ConfirmationBureau } from './ConfirmationBureau';
import { aujourdhui } from './periode';

/** Fermer une caisse en cours d'exercice (projet réalisé…) : que devient son solde ? Confirmé par le bureau. */
export function ClotureCaisse({ assoc, client, caisse, solde, caisses, onClose, onFait }: {
  assoc: Association; client: SupabaseClient; caisse: { id: string; nom: string; type: Caisse['type'] }; solde: number; caisses: Caisse[];
  onClose: () => void; onFait: (message: string) => void;
}) {
  const f = (n: number) => formaterMontant(n, assoc.devise);
  const cibles = caisses.filter((c) => c.active && !c.cloturee_le && c.id !== caisse.id && (c.type === 'simple' || c.type === 'tontine'));
  const [motif, setMotif] = useState<'projet_realise' | 'autre'>('projet_realise');
  const [date, setDate] = useState(aujourdhui());
  const [destination, setDestination] = useState<'transfert' | 'partage' | 'aucune'>(solde === 0 ? 'aucune' : 'partage');
  const [vers, setVers] = useState(cibles[0]?.id ?? '');
  const [mode, setMode] = useState<'prorata' | 'egal'>('prorata');
  const [note, setNote] = useState('');
  const [conf, setConf] = useState<Conf>({ membre: '', code: '' });
  const [apercu, setApercu] = useState<ApercuCloture | null>(null);
  const [aConfirmer, setAConfirmer] = useState(false);
  const { occupe, erreur, lancer, setErreur } = useEnregistrer();
  const epargne = caisse.type === 'epargne';

  useEffect(() => {
    if (destination !== 'partage' || solde <= 0) { setApercu(null); return; }
    let annule = false;
    setApercu(null);
    apercuCloture(client, assoc.id, caisse.id, date, mode)
      .then((a) => { if (!annule) setApercu(a); })
      .catch((e) => { if (!annule) setApercu({ solde, entrees: 0, sorties: 0, mode, parts: [], erreur: e instanceof ErreurMetier ? e.message : 'Aperçu indisponible.' }); });
    return () => { annule = true; };
  }, [client, assoc.id, caisse.id, destination, mode, date, solde]);

  function envoyer(e: FormEvent) {
    e.preventDefault();
    if (destination === 'transfert' && !vers) { setErreur('Choisissez la caisse qui reçoit le solde.'); return; }
    if (destination === 'partage' && apercu?.erreur) { setErreur(apercu.erreur); return; }
    if (!confirmationComplete(conf)) { setErreur('Le membre du bureau doit choisir son nom et taper son code à 4 chiffres.'); return; }
    setErreur(null); setAConfirmer(true);
  }
  function confirmer() {
    void lancer(async () => {
      try {
        const r = await cloturerCaisse(client, assoc.id, { caisse: caisse.id, motif, destination, caisseDestination: vers, mode, date, note, confirmation: conf });
        if (!r.ok) throw new ErreurMetier(r.message);
        onFait(`La caisse « ${caisse.nom} » est clôturée.`);
      } catch (e) { setAConfirmer(false); throw e; }
    });
  }
  const nomVers = cibles.find((c) => c.id === vers)?.nom ?? '';
  const resume = destination === 'transfert' ? `${f(solde)} iront dans « ${nomVers} ».` : destination === 'partage' ? `${f(solde)} seront versés aux membres.` : 'Aucune écriture : le solde est nul.';

  return (
    <Modal titre={`Clôturer « ${caisse.nom} »`} onClose={onClose}>
      <form onSubmit={envoyer} className="flex flex-col gap-4">
        <p className="text-sm">Solde actuel : <b>{f(solde)}</b>. Une caisse clôturée ne reçoit plus d'opération ; son historique reste visible dans les fiches et le journal.</p>
        <Champ label="Pourquoi la clôturer ?">
          <select className="champ" value={motif} onChange={(e) => setMotif(e.target.value as 'projet_realise' | 'autre')}>
            <option value="projet_realise">Le projet est réalisé</option>
            <option value="autre">Autre raison</option>
          </select>
        </Champ>
        <Champ label="Date de clôture"><input className="champ" type="date" required max={aujourdhui()} value={date} onChange={(e) => setDate(e.target.value)} /></Champ>
        {solde > 0 ? (
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-medium">Que devient le solde ?</legend>
            {([['partage', epargne ? 'Rendre à chaque membre son épargne' : 'Le partager entre les membres'], ['transfert', 'Le verser à une autre caisse']] as const).map(([v, l]) => (
              <label key={v} className="flex min-h-11 items-center gap-2 text-sm"><input type="radio" name="dest" checked={destination === v} onChange={() => setDestination(v)} /> {l}</label>
            ))}
          </fieldset>
        ) : <p className="text-sm text-doux">Le solde est nul : rien à répartir.</p>}
        {destination === 'transfert' && (cibles.length === 0
          ? <p className="text-sm text-erreur">Aucune autre caisse ouverte pour recevoir le solde.</p>
          : <Champ label="Caisse qui reçoit le solde"><select className="champ" value={vers} onChange={(e) => setVers(e.target.value)}>{cibles.map((c) => <option key={c.id} value={c.id}>{c.nom}</option>)}</select></Champ>)}
        {destination === 'partage' && !epargne && (
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-medium">Comment le partager ?</legend>
            {([['prorata', 'Au prorata de ce que chacune a versé'], ['egal', 'À parts égales entre les membres actives']] as const).map(([v, l]) => (
              <label key={v} className="flex min-h-11 items-center gap-2 text-sm"><input type="radio" name="mode" checked={mode === v} onChange={() => setMode(v)} /> {l}</label>
            ))}
          </fieldset>
        )}
        {destination === 'partage' && solde > 0 && (
          <div className="carte flex flex-col gap-1 text-sm" data-testid="apercu-parts">
            <p className="font-medium">Parts de chacune</p>
            {!apercu && <p className="text-doux">Calcul…</p>}
            {apercu?.erreur && <p className="text-erreur">{apercu.erreur}</p>}
            {apercu && !apercu.erreur && (<ul>{apercu.parts.map((p) => <li key={p.membre_id} className="flex justify-between gap-3"><span>{p.nom}</span><b>{f(p.montant)}</b></li>)}</ul>)}
          </div>
        )}
        <Champ label="Note (facultatif)"><textarea className="champ py-2" rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ex. : fête de fin de projet organisée le 12 mars" /></Champ>
        <ConfirmationBureau client={client} assocId={assoc.id} valeur={conf} onChange={setConf} />
        <PiedSection libelle="Clôturer la caisse" occupe={occupe} erreur={erreur} onRetour={onClose} />
      </form>
      {aConfirmer && (
        <Confirmation titre="Clôturer cette caisse ?" libelle="Oui, clôturer" occupe={occupe} erreur={erreur} onNon={() => setAConfirmer(false)} onOui={confirmer}
          message={`« ${caisse.nom} » sera clôturée au ${new Date(date).toLocaleDateString('fr-FR')}. ${resume} Vous pourrez la rouvrir avec le code d'un membre du bureau.`} />
      )}
    </Modal>
  );
}
