import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { supabase } from '../../lib/supabase';
import { aujourdHui, dateComplete } from '../calendrier/dates';
import { useAssociation } from '../association/AssociationContext';
import type { Association } from '../association/types';
import { Champ, PiedSection, useEnregistrer } from '../association/ui';
import { listerMembres, type Membre } from '../membres/api';
import { listerPassations, reglerMandat, type Passation as Histo } from './api';
import { Passation } from './Passation';
import { etatMandat, finDeMandat } from './regles';

/** Réglages › Bureau et mandat : mandat en cours, bureau actuel, passation, historique. */
export function BureauMandat({ assoc, onChange }: { assoc: Association; onChange?: (nom: string) => void }) {
  const { remplacer, recharger } = useAssociation();
  const [membres, setMembres] = useState<Membre[] | null>(null);
  const [histo, setHisto] = useState<Histo[] | null>(null);
  const [passation, setPassation] = useState(false);
  const [dates, setDates] = useState(false);
  const [info, setInfo] = useState<string | null>(null);
  const charger = useCallback(async () => {
    try { const [m, h] = await Promise.all([listerMembres(supabase, assoc.id), listerPassations(supabase, assoc.id)]); setMembres(m); setHisto(h); }
    catch { setMembres([]); setHisto([]); }
  }, [assoc.id]);
  useEffect(() => { void charger(); }, [charger]);

  const bureau = (membres ?? []).filter((m) => m.active && (m.role_bureau || m.acces_bureau))
    .sort((a, b) => (a.role_bureau ?? '~').localeCompare(b.role_bureau ?? '~', 'fr') || a.nom.localeCompare(b.nom, 'fr'));
  const etat = etatMandat(assoc.mandat_fin, aujourdHui());

  return (
    <div className="flex flex-col gap-4" data-testid="bureau-mandat">
      {info && <p role="status" className="text-sm font-medium text-principale">{info}</p>}

      <section className="flex flex-col gap-2" aria-label="Mandat en cours">
        <h3 className="titre text-base">Mandat en cours</h3>
        {assoc.mandat_fin
          ? <p className="text-sm" data-testid="mandat-dates">{assoc.mandat_debut ? `Du ${dateComplete(assoc.mandat_debut)} au ` : "Jusqu'au "}<strong>{dateComplete(assoc.mandat_fin)}</strong> ({assoc.duree_mandat_mois} mois).</p>
          : <p className="text-sm text-doux">Les dates du mandat ne sont pas encore renseignées.</p>}
        {etat.etat === 'bientot' && <p className="rounded-lg border border-bord px-3 py-2 text-sm font-medium" style={{ background: 'color-mix(in srgb, var(--c-accent) 14%, var(--c-carte))' }} data-testid="mandat-bientot">⏳ Le mandat se termine {etat.jours === 0 ? "aujourd'hui" : `dans ${etat.jours} jour${etat.jours! > 1 ? 's' : ''}`} : prévoyez l'assemblée et la passation.</p>}
        {etat.etat === 'termine' && <p role="alert" className="rounded-lg border-2 px-3 py-2 text-sm font-medium" style={{ borderColor: 'var(--c-erreur)' }} data-testid="mandat-termine">Le mandat est terminé depuis {etat.jours} jour{etat.jours! > 1 ? 's' : ''}. Renouvelez ou changez le bureau avec « Passation de bureau ».</p>}
        <div className="flex flex-wrap gap-2">
          <button className="btn" onClick={() => { setInfo(null); setPassation(true); }} disabled={!membres}>Passation de bureau</button>
          <button className="btn btn-doux" onClick={() => setDates((v) => !v)} aria-expanded={dates}>Modifier les dates</button>
        </div>
        {dates && <FormDates assoc={assoc} onSaved={(a) => { remplacer(a); setDates(false); setInfo('Dates du mandat enregistrées.'); onChange?.('Mandat'); }} />}
      </section>

      <section className="flex flex-col gap-2" aria-label="Bureau actuel">
        <h3 className="titre text-base">Bureau actuel</h3>
        {!membres ? <p className="text-sm text-doux">Chargement…</p>
          : bureau.length === 0 ? <p className="text-sm text-doux">Aucune fonction n'est attribuée. Utilisez « Passation de bureau » pour composer le bureau.</p>
          : <ul className="flex flex-col gap-1">
              {bureau.map((m) => (
                <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-bord px-3 py-2 text-sm" data-testid="membre-bureau">
                  <span className="font-medium">{m.nom}</span>
                  <span className="text-doux">{m.role_bureau ?? 'Sans fonction'}{m.acces_bureau ? ' · accès bureau' : ''}</span>
                </li>
              ))}
            </ul>}
      </section>

      <section className="flex flex-col gap-2" aria-label="Historique des bureaux">
        <h3 className="titre text-base">Historique des bureaux</h3>
        {!histo ? <p className="text-sm text-doux">Chargement…</p>
          : histo.length === 0 ? <p className="text-sm text-doux">Aucune passation enregistrée pour le moment.</p>
          : <ul className="flex flex-col gap-2">
              {histo.map((p) => (
                <li key={p.id} data-testid="passation-historique">
                  <details className="rounded-xl border border-bord px-3 py-2">
                    <summary className="cursor-pointer text-sm font-medium" style={{ minHeight: 44, display: 'flex', alignItems: 'center' }}>{dateComplete(p.date_effet)} · mandat de {p.duree_mois} mois</summary>
                    <div className="flex flex-col gap-2 pb-2 text-sm">
                      <p className="text-doux">Jusqu'au {dateComplete(p.mandat_fin)}.{p.confirme_par_nom ? ` Confirmé par ${p.confirme_par_nom}.` : ''}</p>
                      <div><p className="font-bold">Bureau en place</p><ul>{p.entrant.map((e) => <li key={e.membre_id}>{e.fonction} : {e.nom}{e.reconduit ? ' (reconduite)' : ''}{e.acces_bureau ? '' : ' · sans accès bureau'}</li>)}{p.entrant.length === 0 && <li className="text-doux">Aucun bureau.</li>}</ul></div>
                      {p.sortant.length > 0 && <div><p className="font-bold">Bureau précédent</p><ul>{p.sortant.map((s) => <li key={s.membre_id}>{s.fonction ?? 'Sans fonction'} : {s.nom}</li>)}</ul></div>}
                      {p.note && <p className="whitespace-pre-wrap text-doux">{p.note}</p>}
                    </div>
                  </details>
                </li>
              ))}
            </ul>}
      </section>

      {passation && membres && (
        <Passation assoc={assoc} client={supabase} membres={membres} onClose={() => setPassation(false)}
          onFait={(m) => { setPassation(false); setInfo(m); onChange?.('Bureau'); void charger(); void recharger(); }} />
      )}
    </div>
  );
}

function FormDates({ assoc, onSaved }: { assoc: Association; onSaved: (a: Association) => void }) {
  const [debut, setDebut] = useState(assoc.mandat_debut ?? aujourdHui());
  const [duree, setDuree] = useState(assoc.duree_mandat_mois);
  const { occupe, erreur, lancer } = useEnregistrer();
  const fin = debut ? finDeMandat(debut, duree) : null;
  function envoyer(e: FormEvent) { e.preventDefault(); void lancer(async () => onSaved(await reglerMandat(assoc.id, debut, duree))); }
  return (
    <form onSubmit={envoyer} className="flex flex-col gap-3 rounded-xl border-2 border-bord p-3">
      <p className="text-xs text-doux">Pour un bureau élu avant l'arrivée de l'appli : indiquez le début et la durée de son mandat. Cela ne change ni les fonctions ni les accès.</p>
      <div className="grid grid-cols-2 gap-3">
        <Champ label="Début du mandat"><input className="champ" type="date" required value={debut} onChange={(e) => setDebut(e.target.value)} /></Champ>
        <Champ label="Durée (mois)"><input className="champ" type="number" inputMode="numeric" min={1} max={120} step={1} value={duree} onChange={(e) => setDuree(Math.min(120, Math.max(1, Math.round(Number(e.target.value) || 1))))} /></Champ>
      </div>
      {fin && <p className="text-sm text-doux">Fin prévue : <strong>{dateComplete(fin)}</strong>.</p>}
      <PiedSection libelle="Enregistrer les dates" occupe={occupe} erreur={erreur} />
    </form>
  );
}
