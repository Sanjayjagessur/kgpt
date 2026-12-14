import { expect, test } from "@playwright/test";
import { lessonSpeech, pickVoice, replyLocale, replySpeech, speechChunks, speechText } from "../../src/lib/speech";

// Pure logic: no browser or server needed, so run it once.
test.beforeEach(({}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "pure logic runs in one project");
});

test.describe("speechText reads maths as words", () => {
  const cases: [string, string, string][] = [
    // [LaTeX, English, French]
    ["x^2 + 3", "x squared plus 3", "x au carré plus 3"],
    ["2^{-3}", "2 to the power of minus 3", "2 puissance moins 3"],
    ["\\frac{3}{4}", "3 over 4", "3 sur 4"],
    ["\\dfrac{x+1}{2}", "x plus 1, all over 2", "x plus 1, le tout sur 2"],
    ["\\frac{\\sqrt{2}}{\\frac{1}{3}}", "square root of 2, all over 1 over 3", "racine carrée de 2, le tout sur 1 sur 3"],
    ["\\sqrt{196}", "square root of 196", "racine carrée de 196"],
    ["\\sqrt[3]{125}", "cube root of 125", "racine cubique de 125"],
    ["90^\\circ", "90 degrees", "90 degrés"],
    ["5 \\times 4 = 20", "5 times 4 equals 20", "5 fois 4 égale 20"],
    ["-7 - 2", "minus 7 minus 2", "moins 7 moins 2"],
    ["A \\cup B", "A union B", "A union B"],
    ["x \\notin A", "x is not in A", "x n'appartient pas à A"],
    ["\\{1, 2\\}", "the set 1, 2", "l'ensemble 1, 2"],
    ["\\{\\}", "the empty set", "l'ensemble vide"],
    ["n(A)", "n of A", "n de A"],
    ["3(x+2)", "3 open bracket x plus 2 close bracket", "3 ouvrez la parenthèse x plus 2 fermez la parenthèse"],
    ["(2, 3)", "2, 3", "2, 3"],
    ["(-1,4)", "minus 1, 4", "moins 1, 4"],
    ["\\{1,2\\}", "the set 1, 2", "l'ensemble 1, 2"],
    ["Na^+", "Na plus", "Na plus"],
    ["Cu^{2+}", "Cu 2 plus", "Cu 2 plus"],
    ["10 \\text{ km/h}", "10 km/h", "10 km/h"],
    ["\\sin \\theta", "sin theta", "sin theta"],
    ["25\\%", "25%", "25%"],
  ];
  for (const [tex, en, fr] of cases) {
    test(tex, () => {
      expect(speechText(`$${tex}$`, "en")).toBe(en);
      expect(speechText(`$${tex}$`, "fr")).toBe(fr);
    });
  }
});

test.describe("speechText drops what can't be read aloud", () => {
  test("figures and code blocks", () => {
    expect(speechText("Before.\n\n```svg\n<svg></svg>\n```\n\nAfter.", "en")).toBe("Before.\nAfter.");
  });
  test("markdown marks and links", () => {
    expect(speechText("## A **bold** [link](https://x.mu)\n- one\n- two", "en")).toBe("A bold link\none\ntwo");
  });
  test("tables become cells with pauses", () => {
    expect(speechText("| x | y |\n|---|:--:|\n| 1 | 2 |", "en")).toBe("x, y\n1, 2");
  });
  test("display maths over several lines", () => {
    expect(speechText("So:\n$$\nA = 4\n$$\nDone.", "en")).toBe("So:\nA equals 4\nDone.");
  });
  test("escaped dollars are money, not maths", () => {
    expect(speechText("It costs \\$5 or \\$6.", "en")).toBe("It costs $5 or $6.");
  });
  test("broken LaTeX never throws", () => {
    for (const bad of ["$\\frac{1$", "$x^$", "$}{$", "$\\sqrt[3$", "$\\$"]) {
      expect(typeof speechText(bad, "en")).toBe("string");
    }
  });
});

test.describe("speechChunks", () => {
  test("keeps chunks short (browsers cut long speech off) and loses no words", () => {
    const text = `${"A short sentence here. ".repeat(40)}\n${"word ".repeat(120)}`;
    const chunks = speechChunks(text);
    expect(Math.max(...chunks.map((c) => c.length))).toBeLessThanOrEqual(200);
    expect(chunks.join(" ").split(/\s+/)).toEqual(text.trim().split(/\s+/));
  });
  test("never joins two lines, so headings get a pause", () => {
    expect(speechChunks("Heading\nBody text.")).toEqual(["Heading", "Body text."]);
  });
  test("doesn't split decimals", () => {
    expect(speechChunks("It is 3.5 cm long.")).toEqual(["It is 3.5 cm long."]);
  });
});

test.describe("lessonSpeech", () => {
  const content = {
    hook: "Think of a market.",
    sections: [{ heading: "Sets", body: "A set $A$." }],
    workedExamples: [{ title: "Example", problem: "p", steps: ["secret step"], answer: "secret answer" }],
    checks: [],
    keyPoints: ["Use $\\cap$."],
    keyTerms: [{ term: "Set", definition: "a collection" }],
  };
  test("reads the hook, sections, key points and key terms, not the worked solutions", () => {
    expect(lessonSpeech(content, "en", { keyPoints: "Key points", keyTerms: "Key terms" })).toEqual([
      "Think of a market.",
      "Sets",
      "A set A.",
      "Key points",
      "Use intersection.",
      "Key terms",
      "Set: a collection",
    ]);
  });
  test("Kreol has no voice, so there is nothing to read", () => {
    expect(lessonSpeech(content, "mfe", { keyPoints: "", keyTerms: "" })).toEqual([]);
  });
});

test.describe("pickVoice", () => {
  const v = (name: string, lang: string, localService = true) => ({ name, lang, localService });
  test("prefers a voice on the device, then the British or French accent", () => {
    const voices = [v("us", "en-US"), v("online", "en-GB", false), v("gb", "en-GB"), v("fr", "fr_FR")];
    expect(pickVoice(voices, "en")?.name).toBe("gb");
    expect(pickVoice(voices, "fr")?.name).toBe("fr");
    expect(pickVoice([v("online", "en-GB", false), v("us", "en-US")], "en")?.name).toBe("us");
  });
  test("never uses another language's voice", () => {
    expect(pickVoice([v("us", "en-US")], "fr")).toBeNull();
  });
});

test.describe("replyLocale (which voice a tutor reply needs)", () => {
  const cases: [string, "en" | "fr" | null][] = [
    ["Find two numbers that multiply to 6 and add to 5.", "en"],
    ["Pour résoudre cette équation, tu dois d'abord isoler l'inconnue.", "fr"],
    ["L'énergie est égale à la force multipliée par la distance.", "fr"],
    ["Pou rezoud sa lekasion-la, ou bizin trouv de nimero ki donn 6.", null],
    ["Bonzour! Ki ou anvi aprann zordi? Mo kapav explik ou bann fraksion.", null],
    ["Add 5 to 6 to get 11, then go back to step 2.", "en"],
    ["Multiplie 3 par 4, puis ajoute 2 au résultat.", "fr"],
    ["Miltipliye 3 par 4, apre azout 2 ar rezilta-la.", null],
    ["The French word *pomme* means apple, and you use *une* with it.", "en"],
  ];
  for (const [text, expected] of cases) {
    test(text.slice(0, 40), () => expect(replyLocale(text, "en")).toBe(expected));
  }
  test("a reply with no words to go by uses the app's language", () => {
    expect(replyLocale("$x = 4$", "fr")).toBe("fr");
    expect(replyLocale("$x = 4$", "mfe")).toBeNull();
  });
});

test.describe("replySpeech", () => {
  test("reads callouts without their markers", () => {
    expect(replySpeech("So:\n\n> [!KEY]\n> $F = ma$ is the rule.\n>\n> - Learn it.\n\n> [!CHECK] What is the mass?", "en")).toEqual([
      "So:",
      "F equals ma is the rule.",
      "Learn it.",
      "What is the mass?",
    ]);
  });
});
