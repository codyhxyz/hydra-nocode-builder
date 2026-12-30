// Everything about what sits in a number slot: how it moves, how it is written, how it is recognised.
import type { Expression } from 'acorn'
import arrays from '../../node_modules/hydra-synth/src/lib/array-utils.js'
import easing from '../../node_modules/hydra-synth/src/lib/easing-functions.js'
import { constantOf, evaluateFormula, formulaFrom, parseFormula, readBand, soundBand, usesSound, type FormulaEnv } from './formula.ts'
import { tidy, type Block, type MoverKind, type Value } from './program.ts'

// Hydra adds fast, smooth, ease and offset to Array.prototype itself, when it starts.
arrays.init()

type Steps = Extract<Value, { kind: 'steps' }>
type HydraSteps = number[] & {
  fast(speed: number): HydraSteps
  smooth(amount: number): HydraSteps
  ease(name: string): HydraSteps
  offset(amount: number): HydraSteps
}

export const EASINGS = Object.keys(easing)

/** The array exactly as the written sketch would hand it to Hydra. */
export function hydraSteps(value: Steps): number[] {
  const array = [...value.values] as HydraSteps
  if (value.fast !== 1) array.fast(value.fast)
  if (value.ease !== null) array.ease(value.ease)
  if (value.smooth !== (value.ease === null ? 0 : 1)) array.smooth(value.smooth)
  if (value.offset !== 0) array.offset(value.offset)
  return array
}

const stepReaders = new WeakMap<Steps, (at: { time: number; bpm: number }) => number>()

export function evaluate(value: Value, env: FormulaEnv): number {
  switch (value.kind) {
    case 'number':
      return value.value
    case 'steps': {
      let read = stepReaders.get(value)
      if (!read) {
        read = arrays.getValue(hydraSteps(value))
        stepReaders.set(value, read)
      }
      return read(env)
    }
    case 'wave': {
      const { middle, reach } = swing(value)
      return Math.sin(env.time * value.speed) * reach + middle
    }
    case 'climb':
      return env.time * value.speed + value.from
    case 'mouse':
      return (value.axis === 'x' ? env.mouse.x / env.width : env.mouse.y / env.height) * (value.high - value.low) + value.low
    case 'sound':
      return readBand(env, value.band) * (value.high - value.low) + value.low
    case 'formula':
      return evaluateFormula(value.code, env)
  }
}

const swing = ({ low, high }: { low: number; high: number }) => ({ middle: tidy((low + high) / 2), reach: tidy((high - low) / 2) })

/** `base * scale + offset`, leaving out the parts that change nothing. */
function linear(base: string, scale: number, offset: number): string {
  const scaled = tidy(scale) === 1 ? base : `${base} * ${tidy(scale)}`
  const shift = tidy(offset)
  if (shift === 0) return scaled
  return shift < 0 ? `${scaled} - ${-shift}` : `${scaled} + ${shift}`
}

/** The value as Hydra code. */
export function writeValue(value: Value): string {
  switch (value.kind) {
    case 'number':
      return String(tidy(value.value))
    case 'steps': {
      let code = `[${value.values.map((v) => tidy(v)).join(', ')}]`
      if (value.fast !== 1) code += `.fast(${tidy(value.fast)})`
      if (value.ease !== null) code += `.ease('${value.ease}')`
      if (value.smooth !== (value.ease === null ? 0 : 1)) code += value.smooth === 1 ? '.smooth()' : `.smooth(${tidy(value.smooth)})`
      if (value.offset !== 0) code += `.offset(${tidy(value.offset)})`
      return code
    }
    case 'wave': {
      const { middle, reach } = swing(value)
      return `() => ${linear(`Math.sin(${linear('time', value.speed, 0)})`, reach, middle)}`
    }
    case 'climb':
      return `() => ${linear('time', value.speed, value.from)}`
    case 'mouse':
      return `() => ${linear(value.axis === 'x' ? 'mouse.x / width' : 'mouse.y / height', value.high - value.low, value.low)}`
    case 'sound':
      return `() => ${linear(`a.fft[${value.band}]`, value.high - value.low, value.low)}`
    case 'formula':
      return `() => ${value.code}`
  }
}

/** Finds `scale` and `offset` so that `node` equals `base * scale + offset`, for a single moving `base`. */
function solve(node: Expression): { base: Expression | null; scale: number; offset: number } | null {
  const constant = constantOf(node)
  if (constant !== null) return { base: null, scale: 0, offset: constant }
  if (node.type === 'UnaryExpression' && node.operator === '-') {
    const inner = solve(node.argument)
    return inner && { base: inner.base, scale: -inner.scale, offset: -inner.offset }
  }
  if (node.type === 'BinaryExpression' && node.left.type !== 'PrivateIdentifier' && !isMouseShare(node)) {
    const left = solve(node.left)
    const right = solve(node.right)
    if (!left || !right || (left.base && right.base)) return null
    const base = left.base ?? right.base
    switch (node.operator) {
      case '+':
        return { base, scale: left.scale + right.scale, offset: left.offset + right.offset }
      case '-':
        return { base, scale: left.scale - right.scale, offset: left.offset - right.offset }
      case '*':
        return left.base
          ? { base, scale: left.scale * right.offset, offset: left.offset * right.offset }
          : { base, scale: left.offset * right.scale, offset: left.offset * right.offset }
      case '/':
        return right.base ? null : { base, scale: left.scale / right.offset, offset: left.offset / right.offset }
      default:
        return null
    }
  }
  return { base: node, scale: 1, offset: 0 }
}

/** `mouse.x / width` or `mouse.y / height`: the pointer as a share of the picture. */
function isMouseShare(node: Expression): 'x' | 'y' | null {
  if (node.type !== 'BinaryExpression' || node.operator !== '/') return null
  const { left, right } = node
  if (left.type !== 'MemberExpression' || left.computed || right.type !== 'Identifier') return null
  if (left.object.type !== 'Identifier' || left.object.name !== 'mouse' || left.property.type !== 'Identifier') return null
  if (left.property.name === 'x' && (right.name === 'width' || right.name === 'innerWidth')) return 'x'
  if (left.property.name === 'y' && (right.name === 'height' || right.name === 'innerHeight')) return 'y'
  return null
}

/** Reads the body of a Hydra arrow function. Anything that is not one of the ready-made movers stays a formula. */
export function moverFrom(body: Expression, source: string): Value {
  const formula: Value = { kind: 'formula', code: formulaFrom(body, source) }
  const solved = solve(body)
  if (!solved) return formula
  const { base, scale, offset } = solved
  if (!base) return { kind: 'number', value: tidy(offset) }
  // The dials keep six decimals. A formula that needs more, such as time * 1e-7, stays a formula.
  const fits = (...numbers: number[]) => numbers.every((n) => Number.isFinite(n) && Math.abs(n) <= 1e9 && (n === 0 || Math.abs(n) >= 1e-4))
  if (!fits(scale, offset)) return formula
  const range = { low: tidy(offset), high: tidy(offset + scale) }

  if (base.type === 'Identifier' && base.name === 'time') return { kind: 'climb', from: tidy(offset), speed: tidy(scale) }
  const axis = isMouseShare(base)
  if (axis) return { kind: 'mouse', axis, ...range }
  const band = soundBand(base)
  if (band !== null) return { kind: 'sound', band, ...range }
  const sine = sineSpeed(base)
  if (sine !== null && fits(sine)) return { kind: 'wave', low: tidy(offset - scale), high: tidy(offset + scale), speed: tidy(sine) }
  return formula
}

/** The speed in `Math.sin(time * speed)`, or null. */
function sineSpeed(node: Expression): number | null {
  if (node.type !== 'CallExpression' || node.callee.type !== 'MemberExpression' || node.arguments.length !== 1) return null
  const { object, property } = node.callee
  if (object.type !== 'Identifier' || object.name !== 'Math' || property.type !== 'Identifier' || property.name !== 'sin') return null
  const [argument] = node.arguments
  if (!argument || argument.type === 'SpreadElement') return null
  const inner = solve(argument)
  if (!inner?.base || inner.base.type !== 'Identifier' || inner.base.name !== 'time' || inner.offset !== 0) return null
  return inner.scale
}

interface Span {
  min: number
  max: number
  step: number
}

/**
 * Two numbers either side of a value, close enough to keep the picture it makes: half the value
 * itself, but enough to see and never more than `share` of the slot's range.
 */
export function nearby(value: number, range: Span, share = 0.15): { low: number; high: number; reach: number } {
  const most = (range.max - range.min) * share
  const reach = Math.min(most, Math.max(value === 0 ? most : Math.abs(value) / 2, range.step * 5))
  return { low: rounded(Math.max(range.min, value - reach), range), high: rounded(Math.min(range.max, value + reach), range), reach: rounded(reach, range) }
}
const rounded = (n: number, range: Span): number => tidy(Number(n.toFixed(range.step < 0.01 ? 3 : 2)))

/** A mover that starts out around the number it replaces, so the picture stays recognisable. */
export function moverAround(kind: MoverKind, value: number, range: Span): Value {
  const { low, high, reach } = nearby(value, range)
  switch (kind) {
    case 'steps':
      return { kind, values: [low, tidy(value), high], fast: 1, smooth: 0, ease: null, offset: 0 }
    case 'wave':
      return { kind, low, high, speed: 1 }
    case 'climb':
      return { kind, from: tidy(value), speed: rounded((range.max - range.min) * 0.02, range) }
    case 'mouse':
      return { kind, axis: 'x', low, high }
    case 'sound':
      return { kind, band: 0, low: tidy(value), high }
    case 'formula':
      return { kind, code: parseFormula(`${tidy(value)} + ${reach} * Math.sin(time) * Math.cos(time * 0.7)`) }
  }
}

/** The number a slot goes back to when its mover is taken out. */
export function restingValue(value: Value): number {
  switch (value.kind) {
    case 'number':
      return value.value
    case 'steps':
      return value.values[0] ?? 0
    case 'climb':
      return value.from
    case 'wave':
    case 'mouse':
      return swing(value).middle
    case 'sound':
      return value.low
    case 'formula':
      return tidy(evaluateFormula(value.code, { time: 0, bpm: 30, width: 1, height: 1, mouse: { x: 0, y: 0 }, fft: [0, 0, 0, 0] }))
  }
}

/** The same movement around another number: `rest` is what its resting value becomes. Null for a formula, which has no number to carry. */
export function movedTo(value: Value, rest: number): Value | null {
  const by = rest - restingValue(value)
  const shifted = <T extends { low: number; high: number }>(v: T): T => ({ ...v, low: tidy(v.low + by), high: tidy(v.high + by) })
  switch (value.kind) {
    case 'number':
      return { kind: 'number', value: tidy(rest) }
    case 'steps':
      return { ...value, values: value.values.map((v) => tidy(v + by)) }
    case 'climb':
      return { ...value, from: tidy(rest) }
    case 'wave':
    case 'mouse':
    case 'sound':
      return shifted(value)
    case 'formula':
      return null
  }
}

export const listensToSound = (value: Value): boolean => value.kind === 'sound' || (value.kind === 'formula' && usesSound(value.code))
export const blockListens = (block: Block): boolean => block.args.some(listensToSound)
