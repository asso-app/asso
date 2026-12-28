import { lienMembres } from '../../../lib/base';
import { useState, type FormEvent } from 'react';
import { creerAssociation, listerMesAssociations, majAssociation } from '../api';
import { PAYS } from '../modeles';
import { slugValide, slugifier, suffixeLien } from '../../../lib/format';
import type { Association, PropsSection } from '../types';
import { Champ, PiedSection, useEnregistrer } from '../ui';

/** Étape 1 — Identité. Sans association existante, elle la crée (assoc = null). */
export function Identite({ assoc, onSaved, libelle, modeSlug }: Omit<PropsSection, 'assoc' | 'onRetour'> & { assoc: Association | null; modeSlug: 'libre' | 'verrouille' }) {
  const [nom, setNom] = useState(assoc?.nom ?? '');
  const [sousTitre, setSousTitre] = useState(assoc?.sous_titre ?? '');
  const [ville, setVille] = useState(assoc?.ville ?? '');
  const [pays, setPays] = useState(assoc?.pays ?? 'Cameroun');
  const [devise, setDevise] = useState(assoc?.devise ?? 'FCFA');
  const [slug, setSlug] = useState(assoc?.slug ?? '');
  const [slugModifie, setSlugModifie] = useState(Boolean(assoc));
  const { occupe, erreur, lancer, setErreur } = useEnregistrer();

  // Lien proposé = nom + petit code au hasard : personne ne peut deviner le lien d'une autre association (modifiable)
  const [suffixe] = useState(suffixeLien);
  const propose = slugifier(nom).slice(0, 44).replace(/-+$/, '');
  const slugAffiche = slugModifie ? slug : propose ? `${propose}-${suffixe}` : '';
  const lien = lienMembres(slugAffiche || '…');

  function envoyer(e: FormEvent) {
    e.preventDefault();
    if (!slugValide(slugAffiche)) { setErreur('Le lien doit faire 3 à 50 caractères : lettres minuscules, chiffres et tirets.'); return; }
    void lancer(async () => {
      if (!assoc) {
        await creerAssociation({ nom, slug: slugAffiche, sous_titre: sousTitre, ville, pays, devise });
        const [creee] = await listerMesAssociations();
        onSaved(creee);
      } else {
        const patch: Partial<Association> = { nom: nom.trim(), sous_titre: sousTitre || null, ville: ville || null, pays: pays || null, devise: devise.trim() || 'FCFA' };
        if (modeSlug === 'libre' && slugAffiche !== assoc.slug) patch.slug = slugAffiche;
        onSaved(await majAssociation(assoc.id, patch));
      }
    });
  }

  return (
    <form onSubmit={envoyer} className="flex flex-col gap-4">
      <Champ label="Nom de l'association"><input className="champ" required value={nom} onChange={(e) => setNom(e.target.value)} placeholder="Graines d'avenir" /></Champ>
      <Champ label="Sous-titre" aide="Facultatif. Ex. : Femmes et filles d'Okong"><input className="champ" value={sousTitre} onChange={(e) => setSousTitre(e.target.value)} /></Champ>
      <div className="grid gap-4 sm:grid-cols-2">
        <Champ label="Ville ou village"><input className="champ" value={ville} onChange={(e) => setVille(e.target.value)} /></Champ>
        <Champ label="Pays">
          <select className="champ" value={pays} onChange={(e) => setPays(e.target.value)}>
            {[...new Set([pays, ...PAYS])].filter(Boolean).map((p) => <option key={p}>{p}</option>)}
          </select>
        </Champ>
      </div>
      <Champ label="Monnaie" aide="Affichée « 25 000 F » pour le FCFA.">
        <input className="champ" required value={devise} onChange={(e) => setDevise(e.target.value)} />
      </Champ>
      <Champ label="Lien de connexion des membres" aide={modeSlug === 'verrouille' && assoc ? 'Modifiable dans Réglages (les anciens liens cesseraient de fonctionner).' : 'Les membres entreront avec ce lien. Un petit code est ajouté pour que personne ne puisse le deviner : gardez-le ou changez-le.'}>
        <input className="champ" value={slugAffiche} disabled={modeSlug === 'verrouille' && Boolean(assoc)}
          onChange={(e) => { setSlugModifie(true); setSlug(slugifier(e.target.value)); }} />
        <span className="break-all text-xs font-normal text-doux">{lien}</span>
      </Champ>
      {modeSlug === 'libre' && assoc && <p className="text-xs text-erreur">Changer ce lien invalide les liens déjà envoyés aux membres.</p>}
      <PiedSection libelle={libelle} occupe={occupe} erreur={erreur} />
    </form>
  );
}
