// ============================================================
// Edge Function « member-login » — guichet de connexion des membres.
//
// Entrée  : POST { slug, membre_id? | telephone?, pin }
// Sortie  : { access_token, expires_at, membre_id, association_id, acces_bureau }
//
// Toute la logique sensible (vérification bcrypt, compteur d'essais, blocage
// de 30 minutes) est dans la fonction SQL connexion_membre(), atomique.
// Cette fonction ne fait que : valider l'entrée, appeler la base avec la clé
// service_role (jamais exposée au navigateur), puis signer un JWT de 30 jours.
//
// Secrets à définir (supabase secrets set …) :
//   MEMBER_JWT_SECRET  = le « JWT Secret » du projet (Settings → API → JWT Settings)
//   (SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY sont fournis automatiquement)
// ============================================================
import { createClient } from "npm:@supabase/supabase-js@2";
import { SignJWT } from "npm:jose@5";

const DUREE_SESSION_SECONDES = 30 * 24 * 3600; // 30 jours

// Origines autorisées (liste séparée par des virgules). À restreindre en production.
const ORIGINES = (Deno.env.get("ALLOWED_ORIGINS") ?? "*").split(",").map((s) => s.trim());

function entetesCors(origine: string | null) {
  const autorisee = ORIGINES.includes("*") ? "*" : (origine && ORIGINES.includes(origine) ? origine : ORIGINES[0]);
  return {
    "Access-Control-Allow-Origin": autorisee,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

function reponse(corps: unknown, statut: number, origine: string | null) {
  return new Response(JSON.stringify(corps), {
    status: statut,
    headers: { ...entetesCors(origine), "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(async (req) => {
  const origine = req.headers.get("origin");
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: entetesCors(origine) });
  if (req.method !== "POST") return reponse({ erreur: "methode" }, 405, origine);

  let corps: Record<string, unknown>;
  try { corps = await req.json(); } catch { return reponse({ erreur: "requete" }, 400, origine); }

  const slug = typeof corps.slug === "string" ? corps.slug.slice(0, 60) : "";
  const pin = typeof corps.pin === "string" ? corps.pin : "";
  const membreId = typeof corps.membre_id === "string" && UUID.test(corps.membre_id) ? corps.membre_id : null;
  const telephone = typeof corps.telephone === "string" ? corps.telephone.slice(0, 30) : null;

  if (!slug || !/^\d{4}$/.test(pin) || (!membreId && !telephone)) {
    return reponse({ erreur: "identifiants" }, 400, origine);
  }

  const secret = Deno.env.get("MEMBER_JWT_SECRET");
  if (!secret) return reponse({ erreur: "configuration" }, 500, origine);

  const base = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });

  const { data, error } = await base.rpc("connexion_membre", {
    p_slug: slug, p_membre_id: membreId, p_telephone: telephone, p_pin: pin,
  });
  if (error || !data) return reponse({ erreur: "serveur" }, 500, origine);

  if (!data.ok) {
    // Réponse volontairement générique : on ne dit pas si c'est le nom ou le code qui est faux.
    const statut = data.erreur === "bloque" ? 429 : 401;
    return reponse(
      { erreur: data.erreur, bloque_jusqua: data.bloque_jusqua ?? null, essais_restants: data.essais_restants ?? null },
      statut, origine,
    );
  }

  const maintenant = Math.floor(Date.now() / 1000);
  const jeton = await new SignJWT({
    role: "authenticated",           // rôle Postgres utilisé par PostgREST
    type: "membre",                  // distingue une membre d'un admin (lu par la RLS)
    association_id: data.association_id,
    pv: data.pin_version,            // version du PIN : régénérer le PIN coupe la session
  })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setSubject(data.membre_id)
    .setAudience("authenticated")
    .setIssuedAt(maintenant)
    .setExpirationTime(maintenant + DUREE_SESSION_SECONDES)
    .sign(new TextEncoder().encode(secret));

  return reponse({
    access_token: jeton,
    expires_at: maintenant + DUREE_SESSION_SECONDES,
    membre_id: data.membre_id,
    association_id: data.association_id,
    acces_bureau: data.acces_bureau,
  }, 200, origine);
});
