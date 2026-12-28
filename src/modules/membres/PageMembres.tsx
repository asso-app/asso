import { useSearchParams } from 'react-router-dom';
import { Membres } from './Membres';
export function PageMembres() { const [p] = useSearchParams(); return <Membres ouvrirInscription={p.get('inscription') === '1'} />; }
