import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { consumeAiQuota, hasAiAccess, PLAN_REQUIRED } from "@/server/ai/quota";
import { ensureUnitCheck, getUnitCheck } from "@/server/ai/starting-check";
import { revisionLocale } from "@/server/revision";
import { getStudent } from "@/server/session";

// Generation takes 20–90 seconds on first request.
export const maxDuration = 180;

/** Generates (once) and caches a unit's starting check in the student's language. */
export async function POST(_req: Request, ctx: RouteContext<"/api/units/[unitId]/check">) {
  const { unitId } = await ctx.params;
  if (!z.uuid().safeParse(unitId).success) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const student = await getStudent();
  if (!student) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const supabase = await createClient();
  const { data: unit } = await supabase.from("units").select("subject_id, grade").eq("id", unitId).maybeSingle();
  if (!unit || unit.grade !== student.profile.grade) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const locale = revisionLocale(student, unit.subject_id);
  try {
    if (await getUnitCheck(unitId, locale)) return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "generation_failed" }, { status: 502 });
  }

  if (!(await hasAiAccess())) return NextResponse.json(PLAN_REQUIRED, { status: 402 });
  if (!(await consumeAiQuota())) return NextResponse.json({ error: "rate_limited" }, { status: 429 });

  try {
    await ensureUnitCheck(unitId, locale);
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("check generation failed", unitId, (err as Error).message);
    return NextResponse.json({ error: "generation_failed" }, { status: 502 });
  }
}
