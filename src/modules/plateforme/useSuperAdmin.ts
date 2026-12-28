import { useEffect, useState } from 'react';
import { estSuperAdmin } from './api';

/** null = pas encore su ; true = super-admin de la plateforme. */
export function useSuperAdmin(actif = true): boolean | null {
  const [oui, setOui] = useState<boolean | null>(null);
  useEffect(() => { if (actif) void estSuperAdmin().then(setOui); }, [actif]);
  return actif ? oui : false;
}
