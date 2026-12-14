import "server-only";

import type Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import {
  markMcq,
  partKey,
  type MockAnswer,
  type MockMode,
  type MockPaper,
  type MockPart,
  type PartMark,
} from "@/lib/mock-exam";
import { anthropic } from "./client";
import { trackAiCall } from "./usage-log";
import { MODELS } from "./models";
import { MOCK_MARK_SYSTEM, mockMarkPrompt, type MarkItem } from "./prompts/mock-exam";

/** Questions per marking request; requests run in parallel to stay within the route's time limit. */
const MARK_GROUP = 15;

const MarkSchema = z.object({
  parts: z.array(
    z.object({
      id: z.string().describe("The part id, e.g. P3"),
      points: z.array(z.object({ awarded: z.number() })).describe("One per mark scheme point, in order"),
      comment: z.string(),
      readable: z.boolean(),
      transcription: z.string(),
      page: z.number().int().nullable(),
      option: z.number().int().min(0).max(3).nullable(),
    }),
  ),
});

type Mark = Omit<PartMark, "marks">;
type Entry = { key: string; question: number; part: MockPart; item: MarkItem };

function blank(a: MockAnswer | undefined) {
  return !a || (a.answer.trim() === "" && a.working.trim() === "" && a.option === null);
}

/** Sums the points, each clamped to its mark scheme maximum. */
function awardedFor(part: MockPart, points: { awarded: number }[]) {
  return part.markScheme.reduce((n, p, i) => {
    const a = Number(points[i]?.awarded);
    return n + (Number.isFinite(a) ? Math.max(0, Math.min(p.marks, a)) : 0);
  }, 0);
}

async function markGroup(
  entries: Entry[],
  mode: MockMode,
  images: Anthropic.ContentBlockParam[],
): Promise<Map<string, Mark>> {
  const started = Date.now();
  const response = await trackAiCall("mock_marking", MODELS.main, () =>
    anthropic()
      .messages.stream({
        model: MODELS.main,
        max_tokens: 16000,
        system: [{ type: "text", text: MOCK_MARK_SYSTEM, cache_control: { type: "ephemeral" } }],
        output_config: { effort: "medium", format: zodOutputFormat(MarkSchema) },
        messages: [
          {
            role: "user",
            content: [
              ...images,
              {
                type: "text",
                text: mockMarkPrompt(
                  entries.map((e) => e.item),
                  mode,
                ),
              },
            ],
          },
        ],
      })
      .finalMessage(),
  );
  console.info(
    `mock marking: ${entries.length} parts, ${Math.round((Date.now() - started) / 1000)}s, in ${response.usage.input_tokens}, out ${response.usage.output_tokens}`,
  );
  if (!response.parsed_output) throw new Error(`marking failed: ${response.stop_reason}`);

  const byId = new Map(response.parsed_output.parts.map((p) => [p.id.trim().toUpperCase(), p]));
  const out = new Map<string, Mark>();
  for (const e of entries) {
    const m = byId.get(e.item.id);
    if (!m) throw new Error(`marking skipped ${e.key}`);
    const readable = m.readable;
    let awarded = readable ? awardedFor(e.part, m.points) : 0;
    // A circled option on paper is compared in code, never judged by the model.
    if (e.part.options.length) awarded = readable && m.option === e.part.correctOption ? e.part.marks : 0;
    out.set(e.key, {
      key: e.key,
      awarded,
      comment: m.comment,
      readable,
      transcription: mode === "paper" ? m.transcription : "",
      page: mode === "paper" ? m.page : null,
    });
  }
  return out;
}

/**
 * Marks a script against the paper's mark scheme. On screen, multiple choice and
 * blank parts are marked in code; the rest goes to the model. On paper, every part
 * is read from the page images. `onlyKeys` limits marking to those parts (re-marks).
 */
export async function markMock(input: {
  paper: MockPaper;
  mode: MockMode;
  answers: Record<string, MockAnswer>;
  images: Anthropic.ContentBlockParam[];
  onlyKeys?: string[];
}): Promise<Map<string, Mark>> {
  const { paper, mode, answers } = input;
  const only = input.onlyKeys ? new Set(input.onlyKeys) : null;
  const out = new Map<string, Mark>();
  if (mode === "screen") {
    for (const [key, m] of markMcq(paper, answers)) if (!only || only.has(key)) out.set(key, m);
  }

  const entries: Entry[] = [];
  let n = 0;
  for (const q of paper.questions) {
    for (const p of q.parts) {
      const key = partKey(q, p);
      if (only && !only.has(key)) continue;
      if (mode === "screen" && p.options.length) continue;
      if (mode === "screen" && blank(answers[key])) {
        out.set(key, {
          key,
          awarded: 0,
          comment: "No answer was given.",
          readable: true,
          transcription: "",
          page: null,
        });
        continue;
      }
      entries.push({
        key,
        question: q.number,
        part: p,
        item: {
          id: `P${++n}`,
          question: `${q.number}${p.label ? `(${p.label})` : ""}${q.stem ? ` ${q.stem}` : ""}`,
          text: p.text,
          marks: p.marks,
          options: p.options,
          scheme: p.markScheme,
          answer:
            mode === "screen"
              ? { answer: answers[key]?.answer ?? "", working: answers[key]?.working ?? "" }
              : undefined,
        },
      });
    }
  }

  // Group by question so a question's parts are marked together.
  const groups: Entry[][] = [];
  let current: Entry[] = [];
  let questions = new Set<number>();
  for (const e of entries) {
    if (!questions.has(e.question) && questions.size === MARK_GROUP) {
      groups.push(current);
      current = [];
      questions = new Set();
    }
    current.push(e);
    questions.add(e.question);
  }
  if (current.length) groups.push(current);

  const marked = await Promise.all(groups.map((g) => markGroup(g, mode, input.images)));
  for (const m of marked) for (const [k, v] of m) out.set(k, v);
  return out;
}
