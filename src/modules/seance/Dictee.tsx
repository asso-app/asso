import { useEffect, useRef, useState } from 'react';

interface Reconnaissance {
  lang: string; continuous: boolean; interimResults: boolean;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onend: (() => void) | null; onerror: ((e: { error: string }) => void) | null;
  start(): void; stop(): void;
}
type Fabrique = new () => Reconnaissance;
const fabrique = (): Fabrique | null => {
  const w = window as unknown as { SpeechRecognition?: Fabrique; webkitSpeechRecognition?: Fabrique };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
};
export const dicteeDisponible = () => typeof window !== 'undefined' && fabrique() !== null;

/**
 * Dictée vocale en français (reconnaissance du navigateur). N'apparaît que si le navigateur la propose.
 * Attention : sur Chrome et Safari, le son est traité par le service vocal du navigateur (Google, Apple), pas par l'appli.
 */
export function BoutonDictee({ onTexte, nom }: { onTexte: (texte: string) => void; nom: string }) {
  const [ecoute, setEcoute] = useState(false);
  const [info, setInfo] = useState<string | null>(null);
  const rec = useRef<Reconnaissance | null>(null);
  useEffect(() => () => rec.current?.stop(), []);
  if (!dicteeDisponible()) return null;
  function basculer() {
    if (ecoute) { rec.current?.stop(); return; }
    const R = fabrique()!; const r = new R();
    r.lang = 'fr-FR'; r.continuous = true; r.interimResults = false;
    r.onresult = (e) => { for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) onTexte(e.results[i][0].transcript.trim()); };
    r.onerror = (e) => setInfo(e.error === 'not-allowed' ? "Le micro n'est pas autorisé : activez-le dans les réglages du navigateur." : e.error === 'no-speech' ? 'Aucune voix entendue.' : 'La dictée a été interrompue (connexion ?).');
    r.onend = () => setEcoute(false);
    rec.current = r; setInfo(null);
    try { r.start(); setEcoute(true); } catch { setInfo('La dictée ne peut pas démarrer.'); }
  }
  return (
    <span className="inline-flex items-center gap-2">
      <button type="button" className="btn btn-doux px-3 text-sm" aria-pressed={ecoute} aria-label={`${ecoute ? 'Arrêter la dictée' : 'Dicter'} : ${nom}`} onClick={basculer}
        style={ecoute ? { background: 'var(--c-erreur)', color: '#fff', borderColor: 'transparent' } : undefined}>
        {ecoute ? '● Arrêter' : '🎤 Dicter'}
      </button>
      {info && <span role="status" className="text-xs text-erreur">{info}</span>}
    </span>
  );
}
