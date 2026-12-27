// Small scalar grammar shared by the plot and WGSL generator. No JavaScript evaluation.
type Node = { wgsl: string; at: (x: number, k: number) => number };
const clip = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
const operators: Record<string, (...args: number[]) => number> = {
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  exp: Math.exp,
  log: Math.log,
  sqrt: Math.sqrt,
  abs: Math.abs,
  floor: Math.floor,
  ceil: Math.ceil,
  fract: (x) => x - Math.floor(x),
  pow: Math.pow,
  min: (a, b) => Math.min(a, b),
  max: (a, b) => Math.max(a, b),
  step: (a, b) => +(b >= a),
  clamp: clip,
  mix: (a, b, t) => a + (b - a) * t,
  smoothstep: (a, b, x) => {
    const u = clip((x - a) / (b - a), 0, 1);
    return u * u * (3 - 2 * u);
  },
};
export function expression(source: string): Node {
  if (source.length > 220) throw Error('表达式上限 220 字符');
  const tokens = source.match(/(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?|[a-zA-Z_]\w*|\S/g) ?? [];
  let i = 0;
  const expect = (s: string) => {
    if (tokens[i++] !== s) throw Error('缺少 ' + s);
  };
  function atom(): Node {
    const t = tokens[i++];
    if (!t) throw Error('表达式不完整');
    if (t === '(') {
      const n = parse();
      expect(')');
      return n;
    }
    if (t === '-' || t === '+') {
      const n = atom();
      return t === '+' ? n : { wgsl: '(-' + n.wgsl + ')', at: (x, k) => -n.at(x, k) };
    }
    if (t === 'x' || t === 'k') return { wgsl: t, at: (x, k) => (t === 'x' ? x : k) };
    if (Number.isFinite(+t)) return { wgsl: /[.eE]/.test(t) ? t : t + '.0', at: () => +t };
    if (!Object.hasOwn(operators, t)) throw Error('不支持 ' + t);
    const f = operators[t]!;
    expect('(');
    const args = [parse()];
    while (tokens[i] === ',') {
      i++;
      args.push(parse());
    }
    expect(')');
    if (args.length !== f.length) throw Error(t + ' 需要 ' + f.length + ' 个参数');
    return { wgsl: t + '(' + args.map((a) => a.wgsl).join(',') + ')', at: (x, k) => f(...args.map((a) => a.at(x, k))) };
  }
  function parse(level = 0): Node {
    if (level === 2) return atom();
    let a = parse(level + 1);
    while (tokens[i] && (level ? '*/' : '+-').includes(tokens[i]!)) {
      const op = tokens[i++]!,
        left = a,
        b = parse(level + 1);
      a = {
        wgsl: '(' + left.wgsl + ' ' + op + ' ' + b.wgsl + ')',
        at: (x, k) => {
          const u = left.at(x, k),
            v = b.at(x, k);
          return op === '+' ? u + v : op === '-' ? u - v : op === '*' ? u * v : u / v;
        },
      };
    }
    return a;
  }
  const result = parse();
  if (i !== tokens.length) throw Error('请检查 ' + tokens[i]);
  return result;
}
export function slope(f: Node['at'], x: number, k: number) {
  const a = Math.max(0, x - 0.0005),
    b = Math.min(1, x + 0.0005);
  return (f(b, k) - f(a, k)) / (b - a);
}
