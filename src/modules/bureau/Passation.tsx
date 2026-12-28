import { useMemo, useState, type FormEvent } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Confirmation, Modal } from '../../components/Modal';
import { aujourdHui, dateComplete } from '../calendrier/dates';
import type { Association } from '../association/types';
import { Champ, useEnregistrer } from '../association/ui';
import { confirmationComplete, type ConfirmationBureau as Conf } from '../exercice/api';
import { ConfirmationBureau } from '../exercice/ConfirmationBureau';
import { passerBureau } from './api';
import { affectationsDe, finDeMandat, lignesInitiales, resumerPassation, verifierPassation, type LigneBureau, type MembreBureau } from './regles';

type Ligne = LigneBureau & { cle: number; libre: boolean };

/**
 * Passation de bureau : on décide d'un coup qui tient chaque fonction et qui garde l'accès « bureau ».
 * Un membre du bureau SORTANT confirme avec son code. L'ancien bureau est gardé dans l'historique.
 */
export function Passation({ assoc, client, membres, onClose, onFait }: {
  assoc: Association; client: SupabaseClient; membres: MembreBureau[]; onClose: () => void; onFait: (message: string) => void;
}) {
  const actives = useMemo(() => membres.filter((m) => m.active).sort((a, b) => a.nom.localeCompare(b.nom, 'fr')), [membres]);
  const bureauActuel = membres.some((m) => m.active && m.acces_bureau);
  const [lignes, setLignes] = useState<Ligne[]>(() => lignesInitiales(assoc.roles_bureau, membres).map((l, i) => ({ ...l, cle: i, libre: !assoc.roles_bureau.some((r) => r.trim().toLowerCase() === l.fonction.trim().toLowerCase()) })));
  const [date, setDate] = useState(aujourdHui());
  const [duree, setDuree] = useState(assoc.duree_mandat_mois);
  const [note, setNote] = useState('');
  const [conf, setConf] = useState<Conf>({ membre: '', code: '' });
  const [aConfirmer, setAConfirmer] = useState(false);
  const { occupe, erreur, lancer, setErreur } = useEnregistrer();

  const maj = (cle: number, patch: Partial<Ligne>) => setLignes((l) => l.map((x) => (x.cle === cle ? { ...x, ...patch } : x)));
  const ajouter = () => setLignes((l) => [...l, { cle: Math.max(-1, ...l.map((x) => x.cle)) + 1, fonction: '', membreId: '', acces: true, libre: true }]);
  const verif = useMemo(() => verifierPassation(lignes, membres), [lignes, membres]);
  const resume = useMemo(() => resumerPassation(lignes, membres), [lignes, membres]);
  const fin = date && duree >= 1 ? finDeMandat(date, duree) : null;

  function envoyer(e: FormEvent) {
    e.preventDefault();
    if (verif.erreurs.length) { setErreur(verif.erreurs[0]); return; }
    if (!date) { setErreur('Indiquez la date de la passation.'); return; }
    if (bureauActuel && !confirmationComplete(conf)) { setErreur('Un membre du bureau en place doit choisir son nom et taper son code à 4 chiffres.'); return; }
    setErreur(null); setAConfirmer(true);
  }
  function confirmer() {
    void lancer(async () => {
      const r = await passerBureau(client, assoc.id, { date, dureeMois: duree, affectations: affectationsDe(lignes), note, confirmation: bureauActuel ? conf : null });
      setAConfirmer(false);
      if (!r.ok) { setErreur(r.message); setConf((c) => ({ ...c, code: '' })); return; }
      onFait(`Le nouveau bureau est en place jusqu'au ${dateComplete(fin ?? date)}. L'ancien bureau est gardé dans l'historique.`);
    });
  }

  return (
    <Modal titre="Passation de bureau" onClose={onClose}>
      <form onSubmit={envoyer} className="flex flex-col gap-4" data-testid="passation">
        <p className="text-sm text-doux">Choisissez qui tient chaque fonction. Les personnes qui ne sont plus dans la liste perdent leur fonction et l'accès « bureau » ; elles restent membres de l'association.</p>

        <ul className="flex flex-col gap-3">
          {lignes.map((l) => (
            <li key={l.cle} className="flex flex-col gap-2 rounded-xl border-2 border-bord p-3" data-testid="ligne-bureau">
              {l.libre
                ? <div className="flex gap-2"><input className="champ" placeholder="Fonction (ex. Conseillère)" aria-label="Fonction" maxLength={60} value={l.fonction} onChange={(e) => maj(l.cle, { fonction: e.target.value })} />
                    <button type="button" className="btn btn-doux px-3" aria-label="Retirer cette ligne" onClick={() => setLignes((x) => x.filter((y) => y.cle !== l.cle))}>✕</button></div>
                : <p className="text-sm font-bold">{l.fonction}</p>}
              <select className="champ" aria-label={`Titulaire : ${l.fonction || 'nouvelle fonction'}`} value={l.membreId} onChange={(e) => maj(l.cle, { membreId: e.target.value })}>
                <option value="">— poste vacant —</option>
                {actives.map((m) => <option key={m.id} value={m.id}>{m.nom}</option>)}
              </select>
              {l.membreId && (
                <label className="flex items-center gap-3 text-sm" style={{ minHeight: 44 }}>
                  <input type="checkbox" className="h-5 w-5" checked={l.acces} onChange={(e) => maj(l.cle, { acces: e.target.checked })} />
                  Accès « bureau » (voit toute l'association, en lecture)
                </label>
              )}
            </li>
          ))}
        </ul>
        <button type="button" className="btn btn-doux self-start" onClick={ajouter}>+ Ajouter une fonction</button>

        <div className="grid grid-cols-2 gap-3">
          <Champ label="Date d'entrée en fonction"><input className="champ" type="date" required value={date} onChange={(e) => setDate(e.target.value)} /></Champ>
          <Champ label="Durée du mandat (mois)"><input className="champ" type="number" inputMode="numeric" min={1} max={120} step={1} value={duree} onChange={(e) => setDuree(Math.min(120, Math.max(1, Math.round(Number(e.target.value) || 1))))} /></Champ>
        </div>
        {fin && <p className="text-sm text-doux">Fin prévue du mandat : <strong>{dateComplete(fin)}</strong>.</p>}
        <Champ label="Note (facultatif)" aide="Ex. : « Assemblée générale du 14 mars, élection à main levée »."><textarea className="champ py-2" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></Champ>

        {verif.erreurs.map((m) => <p key={m} role="alert" className="text-sm font-medium text-erreur">{m}</p>)}
        {verif.avertissements.map((m) => <p key={m} className="rounded-lg border border-bord px-3 py-2 text-sm" style={{ background: 'color-mix(in srgb, var(--c-accent) 12%, var(--c-carte))' }}>⚠ {m}</p>)}

        <section aria-label="Ce qui va changer" className="rounded-xl border-2 border-bord p-3 text-sm" data-testid="resume-passation">
          <p className="mb-1 font-bold">Ce qui va changer</p>
          {resume.entrants.length + resume.sortants.length + resume.accesChange.length === 0
            ? <p className="text-doux">Rien ne change dans la composition : le mandat est simplement reconduit.</p>
            : <ul className="flex flex-col gap-1">
                {resume.entrants.map((e, k) => <li key={'e' + k}>➕ <strong>{e.nom}</strong> devient {e.fonction}</li>)}
                {resume.sortants.map((s, k) => <li key={'s' + k}>➖ <strong>{s.nom}</strong> quitte le bureau{s.fonction ? ` (était ${s.fonction})` : ''}</li>)}
                {resume.accesChange.map((a, k) => <li key={'a' + k}>🔑 <strong>{a.nom}</strong> {a.accorde ? 'reçoit' : 'perd'} l'accès « bureau »</li>)}
              </ul>}
          {resume.reconduits.length > 0 && <p className="mt-2 text-doux">Reconduites : {resume.reconduits.map((r) => `${r.nom} (${r.fonction})`).join(', ')}.</p>}
        </section>

        {bureauActuel
          ? <ConfirmationBureau client={client} assocId={assoc.id} valeur={conf} onChange={setConf} />
          : <p className="text-sm text-doux">Aucun bureau n'est encore en place : personne n'a à confirmer.</p>}

        {erreur && <p role="alert" className="text-sm font-medium text-erreur">{erreur}</p>}
        <div className="flex gap-3">
          <button type="button" className="btn btn-doux" onClick={onClose}>Annuler</button>
          <button className="btn flex-1" disabled={occupe || verif.erreurs.length > 0}>Changer le bureau</button>
        </div>
      </form>
      {aConfirmer && (
        <Confirmation titre="Changer le bureau ?" libelle="Oui, changer le bureau" occupe={occupe} erreur={erreur}
          message={`Le nouveau bureau entre en fonction le ${dateComplete(date)}${fin ? ` pour ${duree} mois (jusqu'au ${dateComplete(fin)})` : ''}. ${resume.sortants.length ? `${resume.sortants.map((s) => s.nom).join(', ')} perd${resume.sortants.length > 1 ? 'ent' : ''} immédiatement l'accès « bureau ». ` : ''}L'historique garde l'ancien bureau.`}
          onOui={confirmer} onNon={() => setAConfirmer(false)} />
      )}
    </Modal>
  );
}
