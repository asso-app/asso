import { useEffect, useRef, type ReactNode } from 'react';

/** Fenêtre de dialogue native (<dialog>) : focus piégé, Échap pour fermer, lecteurs d'écran informés. */
export function Modal({ titre, onClose, children, plein }: { titre: string; onClose: () => void; children: ReactNode; plein?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current; if (d && !d.open) d.showModal(); return () => d?.close(); }, []);
  return (
    <dialog ref={ref} onCancel={(e) => { e.preventDefault(); onClose(); }} aria-label={titre}
      className={plein
        ? 'm-0 h-full max-h-none w-full max-w-none border-0 bg-fond p-0 text-texte backdrop:bg-black/50'
        : 'm-auto w-[calc(100%-24px)] max-w-lg rounded-[20px] border border-bord bg-carte p-0 text-texte backdrop:bg-black/50'}>
      <div className={plein ? 'flex h-full flex-col' : 'max-h-[88vh] overflow-y-auto p-5'}>
        <div className={`flex items-center justify-between gap-3 ${plein ? 'border-b border-bord bg-carte px-4 py-3' : 'mb-4'}`}>
          <h2 className="titre text-xl">{titre}</h2>
          <button type="button" className="btn btn-doux px-3" onClick={onClose} aria-label="Fermer">✕</button>
        </div>
        <div className={plein ? 'min-h-0 flex-1 overflow-auto' : ''}>{children}</div>
      </div>
    </dialog>
  );
}

/** Demande de confirmation simple (suppression, régénération de code…). */
export function Confirmation({ titre, message, libelle, onOui, onNon, occupe, erreur, danger }: {
  titre: string; message: string; libelle: string; onOui: () => void; onNon: () => void; occupe?: boolean; erreur?: string | null; danger?: boolean;
}) {
  return (
    <Modal titre={titre} onClose={onNon}>
      <p className="text-sm">{message}</p>
      {erreur && <p role="alert" className="mt-3 text-sm font-medium text-erreur">{erreur}</p>}
      <div className="mt-5 flex gap-3">
        <button className="btn btn-doux" onClick={onNon}>Annuler</button>
        <button className="btn flex-1" style={danger ? { background: 'var(--c-erreur)' } : undefined} disabled={occupe} onClick={onOui}>{occupe ? 'En cours…' : libelle}</button>
      </div>
    </Modal>
  );
}
