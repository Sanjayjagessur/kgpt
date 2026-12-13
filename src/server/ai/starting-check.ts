import "server-only";

import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { CheckBankSchema, validateCheckBank, type CheckBank } from "@/lib/starting-check";
import type { LocaleCode } from "@/lib/supabase/database.types";
import { createAdminClient } from "@/server/supabase-admin";
import { anthropic } from "./client";
import { trackAiCall } from "./usage-log";
import { MODELS } from "./models";
import { CHECK_SYSTEM, checkPrompt } from "./prompts/check";
import { unitContext } from "./revision";

export class CheckGenerationError extends Error {}

/** The unit's cached check in this language, or null when none is usable. Admin client: students cannot read the table. */
export async function getUnitCheck(unitId: string, locale: LocaleCode): Promise<CheckBank | null> {
  const admin = createAdminClient();
  const [checkRes, lessonsRes] = await Promise.all([
    admin.from("unit_checks").select("content").eq("unit_id", unitId).eq("locale", locale).maybeSingle(),
    admin.from("lessons").select("id", { count: "exact", head: true }).eq("unit_id", unitId),
  ]);
  const error = checkRes.error ?? lessonsRes.error;
  if (error) {
    console.error("unit check read failed", unitId, locale, error.message);
    throw new CheckGenerationError(`cache read failed: ${error.message}`);
  }
  if (!checkRes.data) return null;
  // An empty or malformed row is treated as missing, so it gets regenerated (the upsert overwrites it).
  const parsed = CheckBankSchema.safeParse(checkRes.data.content);
  return parsed.success ? validateCheckBank(parsed.data, lessonsRes.count ?? 0) : null;
}

// De-duplicates concurrent generations of the same check within one server instance.
const inFlight = new Map<string, Promise<void>>();

/** Generates and caches a unit's check on first request. One generation per unit and language. */
export function ensureUnitCheck(unitId: string, locale: LocaleCode): Promise<void> {
  const key = `${unitId}:${locale}`;
  const pending = inFlight.get(key);
  if (pending) return pending;
  const job = generate(unitId, locale).finally(() => inFlight.delete(key));
  inFlight.set(key, job);
  return job;
}

async function generate(unitId: string, locale: LocaleCode) {
  if (await getUnitCheck(unitId, locale)) return;

  const admin = createAdminClient();
  const context = await unitContext(admin, unitId, locale);
  const response = await trackAiCall("starting_check", MODELS.main, () =>
    anthropic().messages.parse({
      model: MODELS.main,
      max_tokens: 8000,
      system: [{ type: "text", text: CHECK_SYSTEM, cache_control: { type: "ephemeral" } }],
      output_config: { effort: "medium", format: zodOutputFormat(CheckBankSchema) },
      messages: [{ role: "user", content: checkPrompt({ ...context, locale }) }],
    }),
  );
  if (response.stop_reason === "refusal" || !response.parsed_output) {
    throw new CheckGenerationError(`generation failed: ${response.stop_reason}`);
  }

  const bank = validateCheckBank(response.parsed_output, context.lessons.length);
  if (!bank) throw new CheckGenerationError("generated check failed validation");

  const { error } = await admin
    .from("unit_checks")
    .upsert({ unit_id: unitId, locale, content: bank, model: MODELS.main }, { onConflict: "unit_id,locale" });
  if (error) throw new CheckGenerationError(`cache write failed: ${error.message}`);
}
