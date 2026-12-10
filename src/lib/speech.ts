import { stripCalloutMarkers } from "./callouts";
import type { LessonContent } from "./lesson-content";

/** Languages that phones and computers have voices for. There is none for Kreol. */
export type SpeechLocale = "en" | "fr";

export function isSpeechLocale(locale: string): locale is SpeechLocale {
  return locale === "en" || locale === "fr";
}

type Words = {
  commands: Record<string, string>;
  symbols: Record<string, string>;
  over: string;
  allOver: string;
  squared: string;
  cubed: string;
  power: string;
  degrees: string;
  sqrt: string;
  cubeRoot: string;
  nthRoot: (n: string) => string;
  theSet: string;
  emptySet: string;
  of: string;
  open: string;
  close: string;
};

/** Commands that only change how maths looks. */
const SILENT = new Set(
  "left right big Big bigg Bigg displaystyle textstyle limits quad qquad mathrm mathbf mathit mathsf mathcal boldsymbol hline overline underline vec hat bar underbrace".split(" "),
);
const TEXT_COMMANDS = new Set(["text", "textbf", "textit", "textrm", "mathrm", "operatorname", "mbox"]);

const WORDS: Record<SpeechLocale, Words> = {
  en: {
    commands: {
      times: "times", cdot: "times", div: "divided by", pm: "plus or minus",
      le: "is less than or equal to", leq: "is less than or equal to",
      ge: "is greater than or equal to", geq: "is greater than or equal to",
      lt: "is less than", gt: "is greater than", ne: "is not equal to", neq: "is not equal to",
      approx: "is approximately", equiv: "is equivalent to", sim: "is similar to", cong: "is congruent to",
      propto: "is proportional to", infty: "infinity", cup: "union", cap: "intersection",
      in: "is in", notin: "is not in", subset: "is a proper subset of", subseteq: "is a subset of",
      varnothing: "the empty set", emptyset: "the empty set", to: "to", rightarrow: "to",
      Rightarrow: "so", implies: "so", therefore: "therefore", perp: "is perpendicular to",
      parallel: "is parallel to", angle: "angle", triangle: "triangle", mid: "such that",
      ldots: "and so on", dots: "and so on", cdots: "and so on", degree: "degrees", prime: "prime",
    },
    symbols: {
      "+": "plus", "-": "minus", "−": "minus", "=": "equals", "<": "is less than", ">": "is greater than",
      "/": "over", "×": "times", "÷": "divided by", "±": "plus or minus", "≤": "is less than or equal to",
      "≥": "is greater than or equal to", "≠": "is not equal to", "≈": "is approximately", "°": "degrees",
      "√": "square root of", "∪": "union", "∩": "intersection", "'": "prime", "→": "to",
    },
    over: "over", allOver: "all over", squared: "squared", cubed: "cubed", power: "to the power of",
    degrees: "degrees", sqrt: "square root of", cubeRoot: "cube root of", nthRoot: (n) => `root ${n} of`,
    theSet: "the set", emptySet: "the empty set", of: "of", open: "open bracket", close: "close bracket",
  },
  fr: {
    commands: {
      times: "fois", cdot: "fois", div: "divisé par", pm: "plus ou moins",
      le: "est inférieur ou égal à", leq: "est inférieur ou égal à",
      ge: "est supérieur ou égal à", geq: "est supérieur ou égal à",
      lt: "est inférieur à", gt: "est supérieur à", ne: "est différent de", neq: "est différent de",
      approx: "est environ égal à", equiv: "est équivalent à", sim: "est semblable à", cong: "est congru à",
      propto: "est proportionnel à", infty: "l'infini", cup: "union", cap: "inter",
      in: "appartient à", notin: "n'appartient pas à", subset: "est strictement inclus dans",
      subseteq: "est inclus dans", varnothing: "l'ensemble vide", emptyset: "l'ensemble vide",
      to: "vers", rightarrow: "vers", Rightarrow: "donc", implies: "donc", therefore: "donc",
      perp: "est perpendiculaire à", parallel: "est parallèle à", angle: "angle", triangle: "triangle",
      mid: "tel que", ldots: "et ainsi de suite", dots: "et ainsi de suite", cdots: "et ainsi de suite",
      degree: "degrés", prime: "prime",
    },
    symbols: {
      "+": "plus", "-": "moins", "−": "moins", "=": "égale", "<": "est inférieur à", ">": "est supérieur à",
      "/": "sur", "×": "fois", "÷": "divisé par", "±": "plus ou moins", "≤": "est inférieur ou égal à",
      "≥": "est supérieur ou égal à", "≠": "est différent de", "≈": "est environ égal à", "°": "degrés",
      "√": "racine carrée de", "∪": "union", "∩": "inter", "'": "prime", "→": "vers",
    },
    over: "sur", allOver: "le tout sur", squared: "au carré", cubed: "au cube", power: "puissance",
    degrees: "degrés", sqrt: "racine carrée de", cubeRoot: "racine cubique de",
    nthRoot: (n) => `racine d'ordre ${n} de`,
    theSet: "l'ensemble", emptySet: "l'ensemble vide", of: "de",
    open: "ouvrez la parenthèse", close: "fermez la parenthèse",
  },
};

function tidy(s: string) {
  return s
    .replace(/\s+/g, " ")
    .replace(/ ([,.;:!?%])/g, "$1")
    .trim();
}

/** One LaTeX expression as words. Never throws: unknown parts are read by name or skipped. */
function mathsToWords(tex: string, locale: SpeechLocale): string {
  const w = WORDS[locale];
  const s = tex;
  let i = 0;

  /** The text between `open` at position i and its matching close. */
  const balanced = (open: string, close: string): string => {
    let depth = 0;
    const start = i + 1;
    for (; i < s.length; i++) {
      if (s[i] === "\\") i++;
      else if (s[i] === open) depth++;
      else if (s[i] === close && --depth === 0) return s.slice(start, i++);
    }
    return s.slice(start);
  };
  const skipSpaces = () => {
    while (s[i] === " " || s[i] === "\n") i++;
  };
  /** The next {group}, command or single character, unconverted. */
  const argument = (): string => {
    skipSpaces();
    if (s[i] === "{") return balanced("{", "}");
    if (s[i] === "\\") {
      const m = /^\\([a-zA-Z]+|.)/.exec(s.slice(i));
      i += m ? m[0].length : 1;
      return m ? m[0] : "";
    }
    return i < s.length ? s[i++] : "";
  };
  const words = (t: string) => mathsToWords(t, locale);

  /** Items of a set or coordinates: a space after each comma, so "0,1" isn't read as a decimal. */
  const list = (t: string) => t.replace(/,\s*/g, ", ");

  let out = "";
  const say = (t: string) => {
    out += ` ${t} `;
  };

  while (i < s.length) {
    const c = s[i];
    if (c === "\\") {
      const m = /^\\([a-zA-Z]+)/.exec(s.slice(i));
      if (!m) {
        const next = s[i + 1] ?? "";
        if (next === "{") {
          const end = s.indexOf("\\}", i + 2);
          const inner = end === -1 ? s.slice(i + 2) : s.slice(i + 2, end);
          i = end === -1 ? s.length : end + 2;
          say(inner.trim() ? `${w.theSet} ${words(list(inner))}` : w.emptySet);
          continue;
        }
        if (next === "%" || next === "$") out += next;
        else out += next === "\\" ? ", " : " ";
        i += 2;
        continue;
      }
      const name = m[1];
      i += m[0].length;
      if (name === "frac" || name === "dfrac" || name === "tfrac") {
        const top = words(argument());
        const bottom = words(argument());
        say(top.includes(" ") ? `${top}, ${w.allOver} ${bottom}` : `${top} ${w.over} ${bottom}`);
      } else if (name === "sqrt") {
        const root = s[i] === "[" ? words(balanced("[", "]")) : "";
        const inner = words(argument());
        say(`${!root ? w.sqrt : root === "3" ? w.cubeRoot : w.nthRoot(root)} ${inner}`);
      } else if (TEXT_COMMANDS.has(name)) {
        out += argument();
      } else if (name === "begin" || name === "end") {
        argument();
      } else if (name === "circ") {
        say(w.degrees);
      } else if (!SILENT.has(name)) {
        say(w.commands[name] ?? name);
      }
      continue;
    }
    if (c === "^") {
      i++;
      const raw = argument().trim();
      if (raw === "\\circ") say(w.degrees);
      else if (raw === "\\prime" || raw === "'") say(w.symbols["'"]);
      else if (raw === "2") say(w.squared);
      else if (raw === "3") say(w.cubed);
      else if (/^\d*[+\-−]$/.test(raw)) say(words(raw)); // an ion's charge
      else if (raw) say(`${w.power} ${words(raw)}`);
      continue;
    }
    if (c === "_") {
      i++;
      say(words(argument()));
      continue;
    }
    if (c === "(") {
      const isFunction = /[nfghP]\s*$/.test(out) && !/[a-zA-Z][nfghP]\s*$/.test(out);
      const inner = balanced("(", ")");
      const spoken = words(list(inner));
      if (isFunction) say(`${w.of} ${spoken}`);
      else if (inner.includes(",") || /^[^+\-−=/\\^]*$/.test(inner)) say(spoken);
      else say(`${w.open} ${spoken} ${w.close}`);
      continue;
    }
    if (c === "{" || c === "}" || c === ")" || c === "&" || c === "~") {
      out += " ";
      i++;
      continue;
    }
    if (w.symbols[c]) say(w.symbols[c]);
    else out += c;
    i++;
  }
  return tidy(out);
}

/** Markdown with LaTeX as plain text to read aloud, one line per paragraph, heading or bullet. */
export function speechText(markdown: string, locale: SpeechLocale): string {
  return markdown
    .replace(/^\s{0,3}(```|~~~)[\s\S]*?^\s{0,3}\1[^\n]*$/gm, "")
    .replace(/\\\$/g, "\u0000")
    .replace(/\$\$([\s\S]+?)\$\$|\$([^$\n]+?)\$/g, (_, block?: string, inline?: string) =>
      block !== undefined ? `\n${mathsToWords(block, locale)}\n` : mathsToWords(inline ?? "", locale),
    )
    .replace(/\u0000/g, "$")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .split("\n")
    .map((line) => {
      let l = line.trim().replace(/^(>\s*)+/, "");
      if (/^\|?[\s:|-]+\|?$/.test(l)) return ""; // table rule or horizontal line
      if (l.startsWith("|")) l = l.split("|").map((x) => x.trim()).filter(Boolean).join(", ");
      l = l.replace(/^(#{1,6}|[-+*])\s+/, "");
      return tidy(l.replace(/[*`~|]+|_{1,}(?=\W|$)|(?<=\W|^)_+/g, ""));
    })
    .filter(Boolean)
    .join("\n");
}

const MAX_CHUNK = 200;

/** Splits text into short pieces: some browsers stop speaking part-way through long ones. */
export function speechChunks(text: string): string[] {
  const chunks: string[] = [];
  for (const line of text.split("\n")) {
    let current = "";
    for (const sentence of line.trim().split(/(?<=[.!?;:])\s+/)) {
      for (const piece of sentence.length <= MAX_CHUNK ? [sentence] : sentence.split(/\s+/)) {
        if (current && current.length + 1 + piece.length > MAX_CHUNK) {
          chunks.push(current);
          current = "";
        }
        current = current ? `${current} ${piece}` : piece;
      }
    }
    if (current) chunks.push(current);
  }
  return chunks;
}

/**
 * What the Listen button reads: the teaching text and the summary. Worked
 * examples and questions are left out, because their answers start hidden.
 */
export function lessonSpeech(
  content: LessonContent,
  locale: string,
  labels: { keyPoints: string; keyTerms: string },
): string[] {
  if (!isSpeechLocale(locale)) return [];
  const read = (markdown: string) => speechText(markdown, locale);
  return [
    read(content.hook),
    ...content.sections.flatMap((s) => [read(s.heading), read(s.body)]),
    ...(content.keyPoints.length ? [labels.keyPoints, ...content.keyPoints.map(read)] : []),
    ...(content.keyTerms.length
      ? [labels.keyTerms, ...content.keyTerms.map((k) => `${read(k.term)}: ${read(k.definition)}`)]
      : []),
  ].flatMap(speechChunks);
}

/** A tutor reply as pieces to read aloud, without the callout markers. */
export function replySpeech(markdown: string, locale: SpeechLocale): string[] {
  return speechChunks(speechText(stripCalloutMarkers(markdown), locale));
}

/** Common words that belong to one language only, to tell which one a reply is in. */
const TELLTALE = {
  en: "the and is are of that with you your for this what when which be can have it how means find in add get then we by as if not from here there both times",
  fr: "le les des est une un et dans que qui pour sur avec tu vous cette ce ton égale donc du nous au aux puis ajoute fois pas en ne",
  mfe: "bann enn pou dan ki ena kapav bizin mo finn eski ek nou zot kan lor kouma donn ou ar apre ziska pa azout fer li",
} as const;

/**
 * The language to read a tutor reply in, or null for Kreol. The tutor can
 * answer in any of the three, whatever the student's settings say.
 */
export function replyLocale(markdown: string, fallback: string): SpeechLocale | null {
  const words =
    markdown
      .replace(/```[\s\S]*?```|\$\$[\s\S]*?\$\$|\$[^$\n]*\$/g, " ")
      .toLowerCase()
      .match(/\p{L}+/gu) ?? [];
  let best = fallback;
  let bestCount = 0;
  for (const [locale, list] of Object.entries(TELLTALE)) {
    const telltale = new Set(list.split(" "));
    const count = words.filter((x) => telltale.has(x)).length;
    if (count > bestCount) {
      best = locale;
      bestCount = count;
    }
  }
  return isSpeechLocale(best) ? best : null;
}

type VoiceLike = { lang: string; localService: boolean };

/**
 * The best voice for a language, or null when the device has none. Voices on
 * the device come first: they work offline and send nothing to anyone.
 */
export function pickVoice<V extends VoiceLike>(voices: readonly V[], locale: SpeechLocale): V | null {
  const preferred = locale === "en" ? "en-gb" : "fr-fr";
  const tag = (v: V) => v.lang.toLowerCase().replace("_", "-");
  const score = (v: V) => (v.localService ? 2 : 0) + (tag(v) === preferred ? 1 : 0);
  return (
    voices
      .filter((v) => tag(v).split("-")[0] === locale)
      .sort((a, b) => score(b) - score(a))[0] ?? null
  );
}
