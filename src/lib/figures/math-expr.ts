/**
 * A tiny, safe maths expression compiler for function graphs ("x^2 - 3x + 1",
 * "2sin(x)", "sqrt(x+4)"). No eval: input is tokenised and parsed into closures.
 * Supports + - * / ^, parentheses, implicit multiplication (2x, 3(x+1), x sin x),
 * the variable x, constants pi and e, and common functions.
 */

type Fn = (x: number) => number;

const FUNCTIONS: Record<string, (v: number) => number> = {
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  asin: Math.asin,
  acos: Math.acos,
  atan: Math.atan,
  arcsin: Math.asin,
  arccos: Math.acos,
  arctan: Math.atan,
  sinh: Math.sinh,
  cosh: Math.cosh,
  tanh: Math.tanh,
  sqrt: Math.sqrt,
  cbrt: Math.cbrt,
  abs: Math.abs,
  ln: Math.log,
  log: Math.log10,
  exp: Math.exp,
  floor: Math.floor,
  ceil: Math.ceil,
};
const CONSTANTS: Record<string, number> = { pi: Math.PI, e: Math.E };
/** Longest names first, so "sinh" wins over "sin" and "exp" over "e". */
const NAMES = [...Object.keys(FUNCTIONS), ...Object.keys(CONSTANTS), "x"].sort((a, b) => b.length - a.length);

type Token = { t: "num"; v: number } | { t: "fn"; v: string } | { t: "const"; v: number } | { t: "x" } | { t: "op"; v: string };

function tokenize(src: string): Token[] {
  const s = src
    .toLowerCase()
    .replace(/^\s*(?:y|f\s*\(\s*x\s*\))\s*=/, "")
    .replace(/[−–]/g, "-")
    .replace(/[×·]/g, "*")
    .replace(/÷/g, "/")
    .replace(/π/g, "pi")
    .replace(/²/g, "^2")
    .replace(/³/g, "^3")
    .replace(/\*\*/g, "^");
  const tokens: Token[] = [];
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    const num = /^(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/.exec(s.slice(i));
    if (num && !(num[0].includes("e") && /[a-z]/.test(s[i + num[0].length] ?? ""))) {
      tokens.push({ t: "num", v: parseFloat(num[0]) });
      i += num[0].length;
      continue;
    }
    if (/[a-z]/.test(c)) {
      const name = NAMES.find((n) => s.startsWith(n, i));
      if (!name) throw new Error(`Unknown name at "${s.slice(i)}"`);
      if (name === "x") tokens.push({ t: "x" });
      else if (name in CONSTANTS) tokens.push({ t: "const", v: CONSTANTS[name] });
      else tokens.push({ t: "fn", v: name });
      i += name.length;
      continue;
    }
    if ("+-*/^(),".includes(c)) {
      tokens.push({ t: "op", v: c === "," ? "*" : c });
      i++;
      continue;
    }
    if ("[{".includes(c)) {
      tokens.push({ t: "op", v: "(" });
      i++;
      continue;
    }
    if ("]}".includes(c)) {
      tokens.push({ t: "op", v: ")" });
      i++;
      continue;
    }
    throw new Error(`Unexpected "${c}"`);
  }
  if (tokens.length > 300) throw new Error("Expression too long");
  return tokens;
}

/** Compiles an expression in x. Throws on syntax errors. */
export function compileExpression(src: string): Fn {
  const tokens = tokenize(src);
  let pos = 0;
  const peek = () => tokens[pos];
  const isOp = (v: string) => {
    const tok = tokens[pos];
    return tok?.t === "op" && tok.v === v;
  };
  const startsAtom = () => {
    const tok = peek();
    return !!tok && (tok.t !== "op" || tok.v === "(");
  };

  function expr(): Fn {
    let left = term();
    while (isOp("+") || isOp("-")) {
      const op = (tokens[pos++] as { v: string }).v;
      const a = left;
      const b = term();
      left = op === "+" ? (x) => a(x) + b(x) : (x) => a(x) - b(x);
    }
    return left;
  }

  function term(): Fn {
    let left = unary();
    for (;;) {
      if (isOp("*") || isOp("/")) {
        const op = (tokens[pos++] as { v: string }).v;
        const a = left;
        const b = unary();
        left = op === "*" ? (x) => a(x) * b(x) : (x) => a(x) / b(x);
      } else if (startsAtom()) {
        const a = left;
        const b = power();
        left = (x) => a(x) * b(x);
      } else return left;
    }
  }

  function unary(): Fn {
    if (isOp("-")) {
      pos++;
      const a = unary();
      return (x) => -a(x);
    }
    if (isOp("+")) {
      pos++;
      return unary();
    }
    return power();
  }

  function power(): Fn {
    const base = atom();
    if (isOp("^")) {
      pos++;
      const exp = unary();
      return (x) => Math.pow(base(x), exp(x));
    }
    return base;
  }

  function atom(): Fn {
    const tok = tokens[pos++];
    if (!tok) throw new Error("Unexpected end");
    if (tok.t === "num" || tok.t === "const") {
      const v = tok.v;
      return () => v;
    }
    if (tok.t === "x") return (x) => x;
    if (tok.t === "fn") {
      const f = FUNCTIONS[tok.v];
      // sin^2(x) means (sin x)^2.
      let exponent: Fn | null = null;
      if (isOp("^")) {
        pos++;
        exponent = unary();
      }
      const arg = isOp("(") ? atom() : power();
      return exponent ? (x) => Math.pow(f(arg(x)), exponent(x)) : (x) => f(arg(x));
    }
    if (tok.v === "(") {
      const inner = expr();
      if (!isOp(")")) throw new Error("Missing )");
      pos++;
      return inner;
    }
    throw new Error(`Unexpected "${tok.v}"`);
  }

  const fn = expr();
  if (pos !== tokens.length) throw new Error("Unexpected input after expression");
  return fn;
}
