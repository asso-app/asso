import { useAssociation } from '../association/AssociationContext';
import { AccesMembres } from '../association/sections/AccesMembres';
import { Caisses } from '../association/sections/Caisses';
import { Equipe } from '../association/sections/Equipe';
import { ExerciceReglage } from '../association/sections/ExerciceReglage';
import { Formule } from '../association/sections/Formule';
import { Demarches } from '../association/sections/Demarches';
import { Identite } from '../association/sections/Identite';
import { LogoCouleurs } from '../association/sections/LogoCouleurs';
import { BureauMandat } from '../bureau/BureauMandat';
import { Donnees } from '../export/Donnees';
import { Regles } from '../association/sections/Regles';
import { useCaisses } from '../association/useCaisses';
import { useState, type ReactNode } from 'react';

function Bloc({ titre, children, ouvert }: { titre: string; children: ReactNode; ouvert?: boolean }) {
  return (
    <details className="carte" open={ouvert}>
      <summary className="titre cursor-pointer text-lg" style={{ minHeight: 44, display: 'flex', alignItems: 'center' }}>{titre}</summary>
      <div className="pt-4">{children}</div>
    </details>
  );
}

/** Tous les réglages de l'assistant, modifiables à tout moment. */
export function Reglages() {
  const { assoc, remplacer } = useAssociation();
  const { caisses, recharger } = useCaisses(assoc!.id);
  const [confirmation, setConfirmation] = useState<string | null>(null);
  if (!assoc) return null;
  const sauve = (nom: string) => { setConfirmation(`${nom} : enregistré ✓`); setTimeout(() => setConfirmation(null), 3000); };

  return (
    <div className="flex flex-col gap-3">
      {confirmation && <p role="status" className="carte sticky top-16 z-10 text-center text-sm font-medium text-principale">{confirmation}</p>}
      <Bloc titre="Identité" ouvert>
        <Identite assoc={assoc} modeSlug="libre" libelle="Enregistrer" onSaved={(a) => { remplacer(a); sauve('Identité'); }} />
      </Bloc>
      <Bloc titre="Logo et couleurs">
        {caisses && <LogoCouleurs assoc={assoc} caisses={caisses} libelle="Enregistrer" onSaved={(a) => { remplacer(a); sauve('Logo et couleurs'); }} />}
      </Bloc>
      <Bloc titre="Caisses">
        {caisses && <Caisses key={caisses.map((c) => c.id + c.ordre).join()} assoc={assoc} caisses={caisses} libelle="Enregistrer" onSaved={() => { void recharger(); sauve('Caisses'); }} />}
      </Bloc>
      <Bloc titre="Exercice">
        <ExerciceReglage assoc={assoc} onSaved={(d) => { remplacer({ ...assoc, duree_exercice_mois: d }); sauve('Exercice'); }} />
      </Bloc>
      <Bloc titre="Règles">
        <Regles assoc={assoc} libelle="Enregistrer" onSaved={(a) => { remplacer(a); sauve('Règles'); }} />
      </Bloc>
      <Bloc titre="Bureau et mandat">
        <BureauMandat assoc={assoc} onChange={sauve} />
      </Bloc>
      <Bloc titre="Démarches administratives">
        <Demarches assoc={assoc} libelle="Enregistrer" onSaved={() => sauve('Démarches')} />
      </Bloc>
      <Bloc titre="Données, exports et sauvegarde">
        <Donnees assoc={assoc} surRestauration={() => { void recharger(); window.setTimeout(() => window.location.reload(), 2500); }} />
      </Bloc>
      <Bloc titre="Formule et abonnement">
        <Formule assoc={assoc} />
      </Bloc>
      <Bloc titre="Co-administrateurs">
        <Equipe assoc={assoc} onChange={sauve} />
      </Bloc>
      <Bloc titre="Accès des membres">
        <AccesMembres assoc={assoc} libelle="Enregistrer" onSaved={(a) => { remplacer(a); sauve('Accès des membres'); }} />
      </Bloc>
    </div>
  );
}
