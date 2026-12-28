import { useState, type FormEvent } from 'react';
import { majAssociation } from '../api';
import { FREQUENCES } from '../modeles';
import type { Frequence, PropsSection } from '../types';
import { Champ, ListeEditable, PiedSection, useEnregistrer } from '../ui';

/** Étape 4 — Règles : inscription payante ou non, séances, qualités, rôles, taux d'épargne et d'emprunt. */
export function Regles({ assoc, onSaved, libelle, onRetour }: PropsSection) {
  const [payante, setPayante] = useState(assoc.inscription_payante);
  const [frais, setFrais] = useState(assoc.frais_inscription);
  const [tauxEpargne, setTauxEpargne] = useState(assoc.taux_epargne);
  const [tauxEmprunt, setTauxEmprunt] = useState(assoc.taux_emprunt);
  const [unite, setUnite] = useState(assoc.unite_taux_emprunt);
  const [duree, setDuree] = useState(assoc.duree_emprunt_mois);
  const [frequence, setFrequence] = useState<Frequence>(assoc.frequence_seances);
  const [lieu, setLieu] = useState(assoc.lieu_habituel ?? '');
  const [qualites, setQualites] = useState(assoc.qualites);
  const [roles, setRoles] = useState(assoc.roles_bureau);
  const { occupe, erreur, lancer } = useEnregistrer();

  function envoyer(e: FormEvent) {
    e.preventDefault();
    void lancer(async () => onSaved(await majAssociation(assoc.id, {
      inscription_payante: payante, frais_inscription: payante ? frais : 0,
      taux_epargne: tauxEpargne, taux_emprunt: tauxEmprunt, unite_taux_emprunt: unite, duree_emprunt_mois: duree,
      frequence_seances: frequence, lieu_habituel: lieu.trim() || null, qualites, roles_bureau: roles,
    })));
  }

  return (
    <form onSubmit={envoyer} className="flex flex-col gap-5">
      <fieldset className="flex flex-col gap-3">
        <legend className="mb-1 text-sm font-medium">Inscription des nouvelles membres</legend>
        <div role="radiogroup" aria-label="Inscription payante ou gratuite" className="grid grid-cols-2 gap-2">
          {[{ v: true, l: 'Payante' }, { v: false, l: 'Gratuite' }].map((o) => (
            <label key={String(o.v)} className="btn btn-doux cursor-pointer" style={payante === o.v ? { background: 'var(--c-principale)', color: '#fff' } : undefined}>
              <input type="radio" name="payante" className="sr-only" checked={payante === o.v} onChange={() => setPayante(o.v)} />{o.l}
            </label>
          ))}
        </div>
        {payante
          ? <Champ label={`Frais d'inscription (${assoc.devise})`}>
              <input className="champ" type="number" inputMode="numeric" min={0} step={1} value={frais} onChange={(e) => setFrais(Math.max(0, Math.round(Number(e.target.value) || 0)))} />
            </Champ>
          : <p className="text-sm text-doux">Aucun paiement à l'inscription : la candidate devient membre dès que son inscription est validée.</p>}
      </fieldset>
      <Champ label="Séances">
        <select className="champ" value={frequence} onChange={(e) => setFrequence(e.target.value as Frequence)}>
          {FREQUENCES.map((f) => <option key={f.v} value={f.v}>{f.l}</option>)}
        </select>
      </Champ>
      <Champ label="Lieu habituel des séances"><input className="champ" value={lieu} onChange={(e) => setLieu(e.target.value)} placeholder="Ex. : chez la présidente" /></Champ>
      <fieldset className="flex flex-col gap-3">
        <legend className="mb-1 text-sm font-medium">Épargne et emprunts</legend>
        <Champ label="Taux d'épargne (% par an)" aide="Intérêts calculés au prorata des jours sur l'épargne de chaque membre. 0 = pas d'intérêts.">
          <input className="champ" type="number" inputMode="decimal" min={0} max={100} step={0.5} value={tauxEpargne} onChange={(e) => setTauxEpargne(Math.min(100, Math.max(0, Number(e.target.value) || 0)))} />
        </Champ>
        <div className="grid grid-cols-2 gap-3">
          <Champ label="Taux d'emprunt (%)">
            <input className="champ" type="number" inputMode="decimal" min={0} max={100} step={0.5} value={tauxEmprunt} onChange={(e) => setTauxEmprunt(Math.min(100, Math.max(0, Number(e.target.value) || 0)))} />
          </Champ>
          <Champ label="…par">
            <select className="champ" value={unite} onChange={(e) => setUnite(e.target.value as 'mois' | 'an')}><option value="mois">mois</option><option value="an">an</option></select>
          </Champ>
        </div>
        <Champ label="Durée habituelle d'un emprunt (mois)" aide="Proposée à chaque nouvel emprunt, modifiable cas par cas. Intérêts simples : capital × taux × durée.">
          <input className="champ" type="number" inputMode="numeric" min={1} max={120} value={duree} onChange={(e) => setDuree(Math.min(120, Math.max(1, Math.round(Number(e.target.value) || 1))))} />
        </Champ>
      </fieldset>
      <div className="flex flex-col gap-2">
        <p className="text-sm font-medium">Qualités des membres</p>
        <ListeEditable valeurs={qualites} onChange={setQualites} exemple="Ex. : Native" />
      </div>
      <div className="flex flex-col gap-2">
        <p className="text-sm font-medium">Rôles du bureau</p>
        <ListeEditable valeurs={roles} onChange={setRoles} exemple="Ex. : Trésorière" />
      </div>
      <PiedSection libelle={libelle} occupe={occupe} erreur={erreur} onRetour={onRetour} />
    </form>
  );
}
