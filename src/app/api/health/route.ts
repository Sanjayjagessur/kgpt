import { createClient } from "@supabase/supabase-js";
import { supabaseAnonKey, supabaseUrl } from "@/lib/supabase/env";
import { healthResponse, passes } from "@/server/health";

export const dynamic = "force-dynamic";

/** For the up-time checker: does the database answer? Public, no details. */
export async function GET() {
  const ok = await passes(async () => {
    const db = createClient(supabaseUrl, supabaseAnonKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { error } = await db.from("subjects").select("id").limit(1);
    return !error;
  });
  return healthResponse(ok);
}
