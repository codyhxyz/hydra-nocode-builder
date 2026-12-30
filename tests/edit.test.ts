import { describe, expect, test } from 'vitest'
import { toCode } from '../src/core/codegen.ts'
import { chainFrom, drop, duplicate, find, nudge, program as read, remove, type Payload, type Target } from '../src/core/edit.ts'
import { freshBlock } from '../src/core/looks.ts'
import { blocksOf, type Block, type Program } from '../src/core/program.ts'

const noMover = () => {
  throw new Error('no mover expected')
}
const sketch = () => read('osc(10).rotate(1).mult(noise(3).invert(1), 0.5).thresh(0.4).out(o0)')
const top = (p: Program): Block[] => blocksOf(p.outputs.o0 as NonNullable<Program['outputs']['o0']>)
const at = (p: Program, i: number): Block => top(p)[i] as Block
const flat = (p: Program) => toCode(p).replace(/\s+/g, '')
const put = (p: Program, payload: Payload, target: Target, from: string | null = null) => drop(p, payload, target, from, noMover)
const move = (p: Program, block: Block, chain: string, after: string) => put(p, { kind: 'transforms', blocks: [block] }, { kind: 'gap', chain, after }, block.id)

describe('dropping transforms', () => {
  test('into the outer stack and into a mouth', () => {
    const p = sketch()
    const outer = p.outputs.o0?.id ?? ''
    const inner = at(p, 2).input
    const kaleid = freshBlock('kaleid')
    expect(flat(put(p, { kind: 'transforms', blocks: [kaleid] }, { kind: 'gap', chain: outer, after: at(p, 0).id }))).toBe('osc(10).kaleid(4).rotate(1).mult(noise(3).invert(1),0.5).thresh(0.4).out(o0)')
    expect(flat(put(p, { kind: 'transforms', blocks: [kaleid] }, { kind: 'gap', chain: inner?.id ?? '', after: inner?.source.id ?? '' }))).toContain('.mult(noise(3).kaleid(4).invert(1),0.5)')
  })
  test('moving keeps every block once', () => {
    const p = sketch()
    const chain = p.outputs.o0?.id ?? ''
    const [, rotate, mult, thresh] = top(p) as [Block, Block, Block, Block]
    expect(flat(move(p, rotate, chain, thresh.id))).toBe('osc(10).mult(noise(3).invert(1),0.5).thresh(0.4).rotate(1).out(o0)')
    expect(flat(move(p, thresh, chain, at(p, 0).id))).toBe('osc(10).thresh(0.4).rotate(1).mult(noise(3).invert(1),0.5).out(o0)')
    expect(flat(move(p, rotate, mult.input?.id ?? '', mult.input?.source.id ?? ''))).toBe('osc(10).mult(noise(3).rotate(1).invert(1),0.5).thresh(0.4).out(o0)')
    // Behind itself, or where it already is, changes nothing.
    expect(flat(move(p, rotate, chain, rotate.id))).toBe(flat(p))
    expect(flat(move(p, rotate, chain, at(p, 0).id))).toBe(flat(p))
  })
  test('a run of blocks keeps its order', () => {
    const p = sketch()
    const [source, , mult, thresh] = top(p) as [Block, Block, Block, Block]
    const moved = put(p, { kind: 'transforms', blocks: [mult, thresh] }, { kind: 'gap', chain: p.outputs.o0?.id ?? '', after: source.id }, mult.id)
    expect(flat(moved)).toBe('osc(10).mult(noise(3).invert(1),0.5).thresh(0.4).rotate(1).out(o0)')
  })
})

describe('dropping stacks', () => {
  test('on a source: the arriving stack goes on top', () => {
    const p = sketch()
    const chain = chainFrom('voronoi(5).hue(0.1)')
    expect(flat(put(p, { kind: 'chain', chain }, { kind: 'source', chain: p.outputs.o0?.id ?? '' }))).toBe('voronoi(5).hue(0.1).rotate(1).mult(noise(3).invert(1),0.5).thresh(0.4).out(o0)')
  })
  test('a stack pulled from a mouth to a new output', () => {
    const p = sketch()
    const inner = at(p, 2).input as NonNullable<Block['input']>
    expect(flat(put(p, { kind: 'chain', chain: inner }, { kind: 'output', output: 'o1' }, inner.source.id))).toBe('osc(10).rotate(1)//.mult(undefined,0.5).thresh(0.4).out(o0)noise(3).invert(1).out(o1)')
  })
  test('external sources take the first free slot and leave with their last block', () => {
    const p = sketch()
    const chain = chainFrom('src(s0)')
    const withCamera = put(p, { kind: 'chain', chain, init: { kind: 'camera', index: 0 } }, { kind: 'source', chain: p.outputs.o0?.id ?? '' })
    expect(flat(withCamera)).toMatch(/^s0\.initCam\(\)src\(s0\)\.rotate/)
    expect(flat(remove(withCamera, chain.source.id))).toBe('osc(10).out(o0)')
  })
})

describe('the picture always has a stack', () => {
  test('removing the last one leaves a plain one', () => {
    const p = sketch()
    expect(flat(remove(p, at(p, 0).id))).toBe('osc(10).out(o0)')
  })
  test('removing the one on screen shows another', () => {
    const p = read('osc(10).out(o0); noise(3).out(o2)')
    expect(remove(p, at(p, 0).id).shown).toBe('o2')
  })
})

test('duplicate and nudge', () => {
  const p = sketch()
  const copy = duplicate(p, at(p, 2).id)
  expect(copy && flat(copy.program)).toContain('.mult(noise(3).invert(1),0.5).mult(noise(3).invert(1),0.5)')
  const ids = copy ? [...JSON.stringify(copy.program).matchAll(/"id":"(\w+)"/g)].map((m) => m[1]) : []
  expect(new Set(ids).size).toBe(ids.length)
  expect(flat(nudge(p, at(p, 1).id, 1))).toBe('osc(10).mult(noise(3).invert(1),0.5).rotate(1).thresh(0.4).out(o0)')
  expect(nudge(p, at(p, 1).id, -1)).toBe(p)
  expect(find(p, at(p, 2).input?.source.id ?? '')?.holder).toEqual({ block: at(p, 2) })
})
