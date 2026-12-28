import { useState, type FormEvent } from 'react';
import { Modal } from '../../components/Modal';
import { useDonnees } from '../../lib/donnees';
import { useAssociation } from '../association/AssociationContext';
import { Champ, PiedSection, useEnregistrer } from '../association/ui';
import { creerEvenement, majEvenement } from './api';
import type { Evenement, GenreEvenement, Repetition } from './agenda';
import { aujourdHui } from './dates';

const GENRES: Record<GenreEvenement, string> = { seance: 'Séance', reunion: 'Réunion', activite: 'Activité ou sortie', autre: 'Autre rendez-vous' };
const REPETITIONS: Record<Repetition, string> = { aucune: 'Une seule fois', hebdo: 'Chaque semaine', quinzaine: 'Tous les 15 jours', mensuelle: 'Chaque mois' };

/** Création / modification d'un rendez-vous (séance, réunion, sortie…), éventuellement répété. */
export function FormEvenement({ evenement, onClose, onSaved }: { evenement: Evenement | null; onClose: () => void; onSaved: () => void }) {
  const { assoc } = useAssociation();
  const { client } = useDonnees();
  const { occupe, erreur, lancer } = useEnregistrer();
  const [d, setD] = useState({
    titre: evenement?.titre ?? '', genre: evenement?.genre ?? ('seance' as GenreEvenement), date: evenement?.date ?? aujourdHui(), heure: evenement?.heure ?? '',
    lieu: evenement?.lieu ?? assoc!.lieu_habituel ?? '', note: evenement?.note ?? '', repetition: evenement?.repetition ?? ('aucune' as Repetition), fin_repetition: evenement?.fin_repetition ?? '',
  });
  const maj = <K extends keyof typeof d>(k: K, v: (typeof d)[K]) => setD((x) => ({ ...x, [k]: v }));
  async function envoyer(e: FormEvent) {
    e.preventDefault();
    await lancer(async () => {
      const v = { ...d, heure: d.heure || null, lieu: d.lieu || null, note: d.note || null, fin_repetition: d.fin_repetition || null, titre: d.titre || GENRES[d.genre] };
      if (evenement) await majEvenement(client, evenement.id, { ...v, exceptions: evenement.exceptions });
      else await creerEvenement(client, assoc!.id, v);
      onSaved();
    });
  }
  return (
    <Modal titre={evenement ? 'Modifier le rendez-vous' : 'Nouveau rendez-vous'} onClose={onClose}>
      <form onSubmit={envoyer} className="flex flex-col gap-4">
        <Champ label="Type">
          <select className="champ" value={d.genre} onChange={(e) => maj('genre', e.target.value as GenreEvenement)}>
            {Object.entries(GENRES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Champ>
        <Champ label="Titre" aide="Facultatif : par défaut, le type choisi."><input className="champ" value={d.titre} maxLength={120} placeholder={GENRES[d.genre]} onChange={(e) => maj('titre', e.target.value)} /></Champ>
        <div className="grid grid-cols-2 gap-3">
          <Champ label={d.repetition === 'aucune' ? 'Date' : 'Première date'}><input className="champ" type="date" required value={d.date} onChange={(e) => maj('date', e.target.value)} /></Champ>
          <Champ label="Heure (facultatif)"><input className="champ" type="time" value={d.heure} onChange={(e) => maj('heure', e.target.value)} /></Champ>
        </div>
        <Champ label="Lieu (facultatif)"><input className="champ" value={d.lieu} maxLength={120} onChange={(e) => maj('lieu', e.target.value)} /></Champ>
        <Champ label="Répétition">
          <select className="champ" value={d.repetition} onChange={(e) => maj('repetition', e.target.value as Repetition)}>
            {Object.entries(REPETITIONS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Champ>
        {d.repetition !== 'aucune' && (
          <Champ label="Jusqu'au (facultatif)" aide="Sans date, la série continue. Vous pourrez écarter une date précise (vacances, deuil…) depuis le calendrier.">
            <input className="champ" type="date" min={d.date} value={d.fin_repetition} onChange={(e) => maj('fin_repetition', e.target.value)} />
          </Champ>
        )}
        <Champ label="Note (facultatif)" aide="Ce qu'il faut apporter, le point à préparer…"><textarea className="champ" rows={2} maxLength={500} value={d.note} onChange={(e) => maj('note', e.target.value)} /></Champ>
        <PiedSection libelle={evenement ? 'Enregistrer' : 'Ajouter au calendrier'} occupe={occupe} erreur={erreur} onRetour={onClose} />
      </form>
    </Modal>
  );
}
