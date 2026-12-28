import { describe, expect, it } from 'vitest';
import { envoyerOuMettreEnFile, FileSaisies, type Appeler, type Saisie } from './file';
import { MagasinMemoire } from './magasin';

const nouvelle = () => { let n = 0; return new FileSaisies(new MagasinMemoire<Saisie>(), () => `s${++n}`); };
const saisie = (libelle: string, assoc = 'A') => ({ assoc_id: assoc, rpc: 'enregistrer_versements_seance' as const, params: { p_date: '2026-12-28' }, libelle });
const reseauHs: Appeler = async () => ({ error: { message: 'TypeError: Failed to fetch' } });
const ok: Appeler = async () => ({ data: { total: 1 }, error: null });

describe('envoi ou mise en file', () => {
  it('envoie directement quand le réseau est là', async () => {
    const f = nouvelle();
    expect(await envoyerOuMettreEnFile(ok, f, saisie('x'))).toMatchObject({ etat: 'envoye' });
    expect(await f.lister()).toHaveLength(0);
  });
  it('garde la saisie quand le réseau manque (erreur renvoyée ou exception)', async () => {
    const f = nouvelle();
    expect(await envoyerOuMettreEnFile(reseauHs, f, saisie('a'))).toEqual({ etat: 'en_file' });
    expect(await envoyerOuMettreEnFile(async () => { throw new TypeError('x'); }, f, saisie('b'))).toEqual({ etat: 'en_file' });
    expect((await f.lister()).map((s) => s.libelle)).toEqual(['a', 'b']);
  });
  it('ne met PAS en file une vraie erreur de la base (droits, règle métier)', async () => {
    const f = nouvelle();
    const r = await envoyerOuMettreEnFile(async () => ({ error: { code: '42501', message: 'Action non autorisée' } }), f, saisie('x'));
    expect(r).toMatchObject({ etat: 'erreur' });
    expect(await f.lister()).toHaveLength(0);
  });
});

describe('synchronisation', () => {
  it('envoie dans l’ordre et vide la file', async () => {
    const f = nouvelle(); await f.ajouter(saisie('1')); await f.ajouter(saisie('2'));
    const vus: string[] = [];
    const b = await f.synchroniser(async (_r, p) => { vus.push(String(p.p_date)); return { error: null }; }, 'A');
    expect(b).toEqual({ envoyees: 2, conflits: 0, horsLigne: false });
    expect(await f.lister()).toHaveLength(0);
  });
  it('s’arrête au premier défaut de réseau et garde TOUT ce qui reste', async () => {
    const f = nouvelle(); await f.ajouter(saisie('1')); await f.ajouter(saisie('2')); await f.ajouter(saisie('3'));
    let n = 0;
    const b = await f.synchroniser(async () => (++n === 2 ? { error: { message: 'Failed to fetch' } } : { error: null }), 'A');
    expect(b).toEqual({ envoyees: 1, conflits: 0, horsLigne: true });
    expect((await f.lister()).map((s) => s.libelle)).toEqual(['2', '3']);
  });
  it('un refus du serveur met la saisie en conflit AVEC son message, sans la supprimer, et continue avec les suivantes', async () => {
    const f = nouvelle(); await f.ajouter(saisie('1')); await f.ajouter(saisie('2'));
    let n = 0;
    const b = await f.synchroniser(async () => (++n === 1 ? { error: { code: 'P0001', message: 'Des versements ont déjà été saisis pour la séance du 28/12/2026.' } } : { error: null }), 'A');
    expect(b).toEqual({ envoyees: 1, conflits: 1, horsLigne: false });
    const reste = await f.lister();
    expect(reste).toHaveLength(1);
    expect(reste[0]).toMatchObject({ libelle: '1', statut: 'conflit', message: expect.stringContaining('déjà été saisis') });
    expect(reste[0].params).toEqual({ p_date: '2026-12-28' });         // le contenu n’est pas perdu
  });
  it('une saisie en conflit n’est pas renvoyée en boucle ; « réessayer » la remet en attente ; « abandonner » la retire', async () => {
    const f = nouvelle(); const s = await f.ajouter(saisie('1'));
    await f.synchroniser(async () => ({ error: { code: 'P0001', message: 'non' } }), 'A');
    let appels = 0;
    await f.synchroniser(async () => { appels++; return { error: null }; }, 'A');
    expect(appels).toBe(0);
    await f.reessayer(s.id);
    await f.synchroniser(async () => { appels++; return { error: null }; }, 'A');
    expect(appels).toBe(1);
    const t = await f.ajouter(saisie('2')); await f.abandonner(t.id);
    expect(await f.lister()).toHaveLength(0);
  });
  it('ne touche pas aux saisies d’une autre association', async () => {
    const f = nouvelle(); await f.ajouter(saisie('mienne', 'A')); await f.ajouter(saisie('autre', 'B'));
    await f.synchroniser(ok, 'A');
    expect((await f.lister()).map((s) => s.libelle)).toEqual(['autre']);
  });
  it('deux synchronisations en même temps n’envoient pas deux fois', async () => {
    const f = nouvelle(); await f.ajouter(saisie('1'));
    let appels = 0;
    const lent: Appeler = async () => { appels++; await new Promise((r) => setTimeout(r, 20)); return { error: null }; };
    await Promise.all([f.synchroniser(lent, 'A'), f.synchroniser(lent, 'A')]);
    expect(appels).toBe(1);
  });
  it('prévient les abonnés à chaque changement', async () => {
    const f = nouvelle(); let n = 0; f.abonner(() => n++);
    await f.ajouter(saisie('1')); await f.synchroniser(ok, 'A');
    expect(n).toBeGreaterThanOrEqual(2);
  });
});
