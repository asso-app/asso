// ============================================================
// Edge Function « inviter-admin » — invitation par e-mail d'un futur co-admin.
//
// Entrée  : POST { email }   (en-tête Authorization : session de l'admin principal)
// Sortie  : { ok: true }     (volontairement identique que le compte existe déjà ou non)
//
// Pourquoi une fonction : créer ou inviter un compte Supabase Auth exige la clé service_role,
// qui ne doit jamais atteindre le navigateur. La fonction vérifie d'abord, avec la session de
// l'appelant (donc sous RLS), qu'il est bien ADMIN PRINCIPAL d'une association active ;
// seulement ensuite elle envoie l'invitation. La nomination elle-même (ajouter_co_admin) reste
// décidée par la base : l'invitation seule ne donne aucun accès.
//
// Secrets : SUPABASE_URL, SUPABASE_ANON_KEY et SUPABASE_SERVICE_ROLE_KEY sont fournis automatiquement.
//   SITE_URL (facultatif) = adresse de l'appli, où mène le lien du courriel (ex. https://mon-appli.app/admin)
// ============================================================
import { createClient } from "npm:@supabase/supabase-js@2";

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
const reponse = (corps: unknown, statut: number, origine: string | null) =>
  new Response(JSON.stringify(corps), { status: statut, headers: { ...entetesCors(origine), "Content-Type": "application/json", "Cache-Control": "no-store" } });

const COURRIEL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

Deno.serve(async (req) => {
  const origine = req.headers.get("origin");
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: entetesCors(origine) });
  if (req.method !== "POST") return reponse({ erreur: "methode" }, 405, origine);

  const autorisation = req.headers.get("authorization") ?? "";
  if (!autorisation.startsWith("Bearer ")) return reponse({ erreur: "non_connecte" }, 401, origine);

  let corps: Record<string, unknown>;
  try { corps = await req.json(); } catch { return reponse({ erreur: "requete" }, 400, origine); }
  const email = typeof corps.email === "string" ? corps.email.trim().toLowerCase().slice(0, 200) : "";
  if (!COURRIEL.test(email)) return reponse({ erreur: "email" }, 400, origine);

  // 1) Qui appelle ? Sous RLS, avec SA session : une membre (jeton PIN) ou un co-admin n'obtient rien.
  const appelant = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: autorisation } }, auth: { persistSession: false },
  });
  const { data: moi } = await appelant.auth.getUser();
  if (!moi?.user) return reponse({ erreur: "non_connecte" }, 401, origine);
  const { data: lignes } = await appelant.from("association_admins").select("association_id").eq("user_id", moi.user.id).eq("role", "admin");
  if (!lignes || lignes.length === 0) return reponse({ erreur: "interdit" }, 403, origine);
  const { data: actives } = await appelant.from("associations").select("id").in("id", lignes.map((l) => l.association_id));
  if (!actives || actives.length === 0) return reponse({ erreur: "interdit" }, 403, origine);

  // 2) Invitation (clé service_role, jamais exposée au navigateur)
  const service = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const redirection = Deno.env.get("SITE_URL") ?? undefined;
  const { error } = await service.auth.admin.inviteUserByEmail(email, redirection ? { redirectTo: redirection } : undefined);
  // Compte déjà existant : pas une erreur pour l'appelant (il peut ensuite le nommer), et on ne le révèle pas.
  if (error && !/already|registered|exists/i.test(error.message)) return reponse({ erreur: "envoi" }, 502, origine);
  return reponse({ ok: true }, 200, origine);
});
