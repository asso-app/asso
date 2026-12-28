import { useEffect, useState, type FormEvent } from 'react';
import { supabase } from '../../../lib/supabase';
import { listerExercices, reglerExercice, type Exercice } from '../../exercice/api';
import { Champ, PiedSection, useEnregistrer } from '../ui';
import type { Association } from '../types';

/** Durée d'un exercice (12, 15, 18 mois ou autre) et début de l'exercice en cours. */
export function ExerciceReglage({ assoc, onSaved }: { assoc: Association; onSaved: (dureeMois: number) => void }) {
  const [courant, setCourant] = useState<Exercice | null>(null);
  const [duree, setDuree] = useState(assoc.duree_exercice_mois);
  const [debut, setDebut] = useState('');
  const { occupe, erreur, lancer } = useEnregistrer();
  const charger = () => { void listerExercices(supabase, assoc.id).then((l) => { const c = l.find((e) => e.date_fin === null) ?? null; setCourant(c); if (c) setDebut(c.date_debut); }).catch(() => setCourant(null)); };
  useEffect(charger, [assoc.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const fin = debut ? new Date(new Date(debut).setUTCMonth(new Date(debut).getUTCMonth() + duree) - 86_400_000).toISOString().slice(0, 10) : '';

  function envoyer(e: FormEvent) {
    e.preventDefault();
    void lancer(async () => { await reglerExercice(supabase, assoc.id, debut, duree); charger(); onSaved(duree); });
  }
  return (
    <form onSubmit={envoyer} className="flex flex-col gap-4">
      <p className="text-sm text-doux">Chaque association choisit la durée de son exercice : 12 mois, 15, 18 ou autre. À la fin, toutes les caisses sont clôturées (onglet Trésorerie) avec la confirmation d'un membre du bureau.</p>
      <Champ label="Durée de l'exercice (mois)">
        <div className="flex flex-wrap items-center gap-2">
          {[12, 15, 18].map((m) => <button key={m} type="button" className="btn" style={duree === m ? undefined : { background: 'transparent', color: 'var(--c-texte)', border: '2px solid var(--c-bord)' }} onClick={() => setDuree(m)}>{m} mois</button>)}
          <input className="champ w-28" type="number" inputMode="numeric" min={1} max={36} step={1} aria-label="Autre durée en mois" value={duree} onChange={(e) => setDuree(Math.min(36, Math.max(1, Math.round(Number(e.target.value) || 1))))} />
        </div>
      </Champ>
      {courant && (
        <Champ label={`Début de l'exercice n° ${courant.numero} en cours`} aide={fin ? `Fin prévue le ${new Date(fin).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })}.` : undefined}>
          <input className="champ" type="date" required value={debut} onChange={(e) => setDebut(e.target.value)} />
        </Champ>
      )}
      <PiedSection libelle="Enregistrer" occupe={occupe} erreur={erreur} />
    </form>
  );
}
