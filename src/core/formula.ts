// Number expressions such as `Math.sin(time) * 2`, read as data and evaluated by walking them.
// Shared links carry sketches from strangers, so nothing from a sketch is ever passed to eval.
import { parseExpressionAt, type Expression, type SpreadElement } from 'acorn'

/** The source text of a checked expression. Only `parseFormula` and `formulaFrom` make one. */
export type FormulaCode = string & { readonly checked: unique symbol }

export interface FormulaEnv {
  time: number
  bpm: number
  width: number
  height: number
  mouse: { x: number; y: number }
  fft: readonly number[]
}

export class FormulaError extends Error {}

type Evaluate = (env: FormulaEnv) => number
type Node = Expression | SpreadElement

const NAMES: Record<string, Evaluate> = {
  time: (env) => env.time,
  bpm: (env) => env.bpm,
  width: (env) => env.width,
  height: (env) => env.height,
  innerWidth: (env) => env.width,
  innerHeight: (env) => env.height,
}

const BINARY: Record<string, (a: number, b: number) => number> = {
  '+': (a, b) => a + b,
  '-': (a, b) => a - b,
  '*': (a, b) => a * b,
  '/': (a, b) => a / b,
  '%': (a, b) => a % b,
  '**': (a, b) => a ** b,
  '<': (a, b) => Number(a < b),
  '>': (a, b) => Number(a > b),
  '<=': (a, b) => Number(a <= b),
  '>=': (a, b) => Number(a >= b),
  '==': (a, b) => Number(a === b),
  '===': (a, b) => Number(a === b),
  '&&': (a, b) => a && b,
  '||': (a, b) => a || b,
}

const mathMembers = new Map<string, unknown>(
  Object.getOwnPropertyNames(Math).map((name) => [name, Math[name as keyof Math]]),
)

const isMath = (node: Node): boolean => node.type === 'Identifier' && node.name === 'Math'

/** Turns an expression into a function, or throws a FormulaError naming what it cannot use. */
export function compile(node: Node): Evaluate {
  switch (node.type) {
    case 'Literal': {
      const { value } = node
      if (typeof value !== 'number') throw new FormulaError(`${String(node.raw)} is not a number`)
      return () => value
    }
    case 'ParenthesizedExpression':
      return compile(node.expression)
    case 'UnaryExpression': {
      const argument = compile(node.argument)
      if (node.operator === '-') return (env) => -argument(env)
      if (node.operator === '+') return argument
      throw new FormulaError(`${node.operator} is not supported`)
    }
    case 'BinaryExpression':
    case 'LogicalExpression': {
      const operation = BINARY[node.operator]
      if (!operation || node.left.type === 'PrivateIdentifier') throw new FormulaError(`${node.operator} is not supported`)
      const left = compile(node.left)
      const right = compile(node.right)
      return (env) => operation(left(env), right(env))
    }
    case 'ConditionalExpression': {
      const test = compile(node.test)
      const yes = compile(node.consequent)
      const no = compile(node.alternate)
      return (env) => (test(env) ? yes(env) : no(env))
    }
    case 'Identifier': {
      const read = Object.hasOwn(NAMES, node.name) ? NAMES[node.name] : undefined
      if (!read) throw new FormulaError(`${node.name} is not known here`)
      return read
    }
    case 'MemberExpression':
      return compileMember(node)
    case 'CallExpression': {
      const { callee } = node
      if (callee.type !== 'MemberExpression' || callee.computed || callee.property.type !== 'Identifier' || callee.object.type === 'Super' || !isMath(callee.object))
        throw new FormulaError('only Math functions can be called')
      const fn = mathMembers.get(callee.property.name)
      if (typeof fn !== 'function') throw new FormulaError(`Math.${callee.property.name} does not exist`)
      const args = node.arguments.map(compile)
      return (env) => (fn as (...values: number[]) => number)(...args.map((arg) => arg(env)))
    }
    default:
      throw new FormulaError(`${node.type} is not supported`)
  }
}

function compileMember(node: Extract<Expression, { type: 'MemberExpression' }>): Evaluate {
  const { object, property } = node
  if (object.type === 'Super') throw new FormulaError('super is not supported')
  if (!node.computed && property.type === 'Identifier') {
    if (isMath(object)) {
      const constant = mathMembers.get(property.name)
      if (typeof constant !== 'number') throw new FormulaError(`Math.${property.name} is not a number`)
      return () => constant
    }
    if (object.type === 'Identifier' && object.name === 'mouse') {
      if (property.name === 'x') return (env) => env.mouse.x
      if (property.name === 'y') return (env) => env.mouse.y
      throw new FormulaError(`mouse.${property.name} is not supported`)
    }
  }
  const band = soundBand(node)
  if (band !== null) return (env) => readBand(env, band)
  throw new FormulaError('only mouse, Math and a.fft can be read')
}

export function readBand(env: FormulaEnv, band: number): number {
  const level = env.fft[band]
  if (level === undefined) throw new Error(`Hydra has no audio band ${band}`)
  return level
}

/** The band number in `a.fft[0]`, or null when the node is something else. */
export function soundBand(node: Node): number | null {
  if (node.type !== 'MemberExpression' || !node.computed) return null
  const { object, property } = node
  if (object.type !== 'MemberExpression' || object.computed) return null
  if (object.object.type !== 'Identifier' || object.object.name !== 'a') return null
  if (object.property.type !== 'Identifier' || object.property.name !== 'fft') return null
  if (property.type !== 'Literal' || typeof property.value !== 'number') return null
  const band = property.value
  if (!Number.isInteger(band) || band < 0 || band > 3) throw new FormulaError(`there is no audio band ${band}`)
  return band
}

/** The value of an expression that only uses numbers and Math, or null when it depends on anything live. */
export function constantOf(node: Node): number | null {
  if (!isConstant(node)) return null
  const value = compile(node)({ time: 0, bpm: 0, width: 0, height: 0, mouse: { x: 0, y: 0 }, fft: [] })
  if (!Number.isFinite(value)) throw new FormulaError('the result is not a finite number')
  return value
}

function isConstant(node: Node): boolean {
  switch (node.type) {
    case 'Literal':
      return typeof node.value === 'number'
    case 'ParenthesizedExpression':
      return isConstant(node.expression)
    case 'UnaryExpression':
      return (node.operator === '-' || node.operator === '+') && isConstant(node.argument)
    case 'BinaryExpression':
      return node.left.type !== 'PrivateIdentifier' && isConstant(node.left) && isConstant(node.right)
    case 'MemberExpression':
      return node.object.type !== 'Super' && isMath(node.object)
    case 'CallExpression':
      return (
        node.callee.type === 'MemberExpression' &&
        node.callee.object.type !== 'Super' &&
        isMath(node.callee.object) &&
        node.callee.property.type === 'Identifier' &&
        node.callee.property.name !== 'random' &&
        node.arguments.every(isConstant)
      )
    default:
      return false
  }
}

/** Checks an already parsed expression and keeps its source text. */
export function formulaFrom(node: Expression, source: string): FormulaCode {
  compile(node)
  return source.slice(node.start, node.end).replace(/\s+/g, ' ') as FormulaCode
}

/** Reads what a person typed into a formula field. Throws FormulaError with the reason when it cannot be used. */
export function parseFormula(text: string): FormulaCode {
  return formulaFrom(parseText(text), text)
}

function parseText(text: string): Expression {
  let node: Expression
  try {
    node = parseExpressionAt(text, 0, { ecmaVersion: 'latest' })
  } catch (error) {
    if (error instanceof SyntaxError) throw new FormulaError('not a complete formula')
    throw error
  }
  if (text.slice(node.end).trim() !== '') throw new FormulaError(`unexpected ${text.slice(node.end).trim()}`)
  return node
}

const compiled = new Map<FormulaCode, Evaluate>()

export function evaluateFormula(code: FormulaCode, env: FormulaEnv): number {
  let run = compiled.get(code)
  if (!run) {
    run = compile(parseText(code))
    compiled.set(code, run)
  }
  return run(env)
}

/** Whether a formula reads the microphone. */
export const usesSound = (code: FormulaCode): boolean => /\ba\s*\.\s*fft\b/.test(code)
export const usesBeat = (code: FormulaCode): boolean => /\bbpm\b/.test(code)
