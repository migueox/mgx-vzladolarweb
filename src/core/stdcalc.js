/**
 * VzlaDolar — Motor puro de la Calculadora completa (sin eval).
 * Soporta +, −, ×, ÷, paréntesis ( ), porcentajes %, números negativos y decimales.
 */

function tokenize(rawExpr) {
  const normalized = String(rawExpr || '')
    .trim()
    .replace(/,/g, '.')
    .replace(/[×xX]/g, '*')
    .replace(/÷/g, '/')
    .replace(/−/g, '-')
    .replace(/\s+/g, '');

  if (!normalized) return [];

  const tokens = [];
  let i = 0;
  while (i < normalized.length) {
    const ch = normalized[i];

    if (/[0-9.]/.test(ch)) {
      let num = '';
      let dots = 0;
      while (i < normalized.length && /[0-9.]/.test(normalized[i])) {
        if (normalized[i] === '.') {
          dots += 1;
          if (dots > 1) return null;
        }
        num += normalized[i];
        i += 1;
      }
      if (num === '.') return null;
      const val = Number.parseFloat(num);
      if (!Number.isFinite(val)) return null;
      tokens.push({ type: 'num', value: val });
      continue;
    }

    if ('+-*/()%'.includes(ch)) {
      tokens.push({ type: ch, value: ch });
      i += 1;
      continue;
    }

    return null;
  }

  // Insertar multiplicación implícita: ej. "2(3+4)", "(2+3)(4+1)", "50%2", ")2"
  const expanded = [];
  for (let j = 0; j < tokens.length; j += 1) {
    const curr = tokens[j];
    const prev = expanded[expanded.length - 1];
    if (
      prev &&
      ((prev.type === 'num' && curr.type === '(') ||
        (prev.type === ')' && (curr.type === 'num' || curr.type === '(')) ||
        (prev.type === '%' && (curr.type === 'num' || curr.type === '(')))
    ) {
      expanded.push({ type: '*', value: '*' });
    }
    expanded.push(curr);
  }

  return expanded;
}

/**
 * Evalúa una expresión matemática completa de forma segura.
 * Retorna `{ ok: true, value: number }` o `{ ok: false, error: string }`.
 */
export function evaluateCalculatorExpression(rawExpr) {
  let expr = String(rawExpr || '').trim();
  if (!expr) return { ok: false, error: 'Expresión vacía' };

  // Cerrar paréntesis abiertos faltantes al final para comodidad móvil
  const opens = (expr.match(/\(/g) || []).length;
  const closes = (expr.match(/\)/g) || []).length;
  if (opens > closes) {
    expr += ')'.repeat(opens - closes);
  }

  const tokens = tokenize(expr);
  if (!tokens || tokens.length === 0) {
    return { ok: false, error: 'Expresión inválida' };
  }

  let pos = 0;
  let divByZero = false;

  const peek = () => tokens[pos] || null;
  const consume = () => tokens[pos++];

  function parseExpression() {
    let left = parseTerm();
    if (left === null) return null;

    while (peek() && (peek().type === '+' || peek().type === '-')) {
      const op = consume().type;
      const rightStart = pos;
      const right = parseTerm();
      if (right === null) return null;

      // Porcentaje contextual en suma/resta: ej. 200 + 10% => 200 + (200 * 0.10)
      const isSimplePercentTerm =
        pos > rightStart &&
        tokens[pos - 1]?.type === '%' &&
        !tokens.slice(rightStart, pos - 1).some((t) => t.type === '*' || t.type === '/');

      const effectiveRight = isSimplePercentTerm ? left * right : right;
      left = op === '+' ? left + effectiveRight : left - effectiveRight;
    }

    return left;
  }

  function parseTerm() {
    let left = parseUnary();
    if (left === null) return null;

    while (peek() && (peek().type === '*' || peek().type === '/')) {
      const op = consume().type;
      const right = parseUnary();
      if (right === null) return null;

      if (op === '*') {
        left *= right;
      } else {
        if (Math.abs(right) < 1e-12) {
          divByZero = true;
          return null;
        }
        left /= right;
      }
    }

    return left;
  }

  function parseUnary() {
    if (peek() && (peek().type === '+' || peek().type === '-')) {
      const op = consume().type;
      const operand = parseUnary();
      if (operand === null) return null;
      return op === '-' ? -operand : operand;
    }
    return parsePostfix();
  }

  function parsePostfix() {
    let val = parsePrimary();
    if (val === null) return null;

    while (peek() && peek().type === '%') {
      consume();
      val /= 100;
    }

    return val;
  }

  function parsePrimary() {
    const tok = peek();
    if (!tok) return null;

    if (tok.type === 'num') {
      consume();
      return tok.value;
    }

    if (tok.type === '(') {
      consume();
      const inner = parseExpression();
      if (inner === null) return null;
      if (!peek() || peek().type !== ')') return null;
      consume();
      return inner;
    }

    return null;
  }

  const value = parseExpression();
  if (divByZero) {
    return { ok: false, error: 'División entre cero' };
  }
  if (value === null || pos !== tokens.length || !Number.isFinite(value)) {
    return { ok: false, error: 'Expresión inválida' };
  }

  // Limpiar imprecisiones binarias tipo 0.1 + 0.2 = 0.30000000000000004
  const cleaned = Math.abs(value) < 1e-12 ? 0 : Number(value.toPrecision(12));
  return { ok: true, value: cleaned };
}

/**
 * Formatea un resultado numérico para la pantalla de la calculadora (coma decimal, sin ceros sobrantes).
 */
export function formatCalcNumber(value) {
  if (!Number.isFinite(value)) return '0';
  const cleaned = Math.abs(value) < 1e-12 ? 0 : Number(value.toPrecision(12));
  const str = String(cleaned);
  if (str.includes('e') || str.includes('E')) {
    return str.replace('.', ',');
  }
  const [intPart, decPart] = str.split('.');
  const negative = intPart.startsWith('-');
  const absInt = negative ? intPart.slice(1) : intPart;
  const withThousands = absInt.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const signedInt = negative ? `-${withThousands}` : withThousands;
  return decPart ? `${signedInt},${decPart}` : signedInt;
}

/**
 * Formatea el resultado final de la calculadora para insertarlo en el campo del Conversor
 * con separadores de miles (.) y coma decimal (,).
 */
export function formatResultForConverter(value) {
  if (!Number.isFinite(value) || value < 0) return '0';
  const rounded = Math.round(value * 100) / 100;
  if (Number.isInteger(rounded)) {
    return String(rounded).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  }
  const [intPart, decPart] = rounded.toFixed(2).split('.');
  const withThousands = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${withThousands},${decPart}`;
}
