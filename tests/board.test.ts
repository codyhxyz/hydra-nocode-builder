import { describe, expect, test } from 'vitest'
import { afterHits, hit, isLit, livingBlocks, nameControl, padWith, putOnPad, putOnSlider, setEnds, sliderWith, stateOf, takeOffPad, takeOffSlider, valuesOf, withLights, withNumbers } from '../src/core/board.ts'
import { generate, lineText, toCode } from '../src/core/codegen.ts'
import { duplicate, find, keepIds, nudge, program as read, remove, setArg, updateBlock } from '../src/core/edit.ts'
import { parseFormula } from '../src/core/formula.ts'
import { creditOf, readHydraSketches } from '../src/core/hydraSketches.ts'
import { codeInLink, encodeSketch, shareLink } from '../src/core/links.ts'
import { parseCode } from '../src/core/parse.ts'
import { everyBlock, num, type Program } from '../src/core/program.ts'
import { restingValue } from '../src/core/values.ts'
import { fromBlocks, fromCode } from './hydra.ts'

const id = (p: Program, fn: string, nth = 0): string => [...everyBlock(p)].filter((b) => b.fn === fn)[nth]?.id ?? ''
const rest = (p: Program, fn: string, index = 0, nth = 0): number => {
  const value = find(p, id(p, fn, nth))?.block.args[index]
  if (!value) throw new Error(`no ${fn}.${index}`)
  return restingValue(value)
}
/** Everything that can hold a choice: nested, moving, switched off, on another output, and the clock. */
const SKETCH = `speed = 0.5 /* slider 8: 0 to 2 */
bpm = 90 /* slider 7 "pace": 60 to 180 */

osc(6 /* slider 1 "melt": 2 to 20 */, 0.1, 1.1 /* slider 2: 0 to 3 */)
  .modulate(noise(2 /* slider 1 "melt": 1 to 4 */).scale(1.5) /* pad 2 */, 0.35 /* slider 1 "melt": 0.1 to 0.6 */) /* pad 1 "wobble" */
  .rotate(() => Math.sin(time * 0.5) * 0.2 /* slider 3: -1 to 1 */)
  // .kaleid(4 /* slider 4: 2 to 12 */) /* pad 1 "wobble" */
  .out(o0) /* pad 3 */

gradient(0)
  .modulate(
    osc([5, 12] /* slider 5: 2 to 30 */, 0.2)
      .rotate(0.4)
      .kaleid(6)
      .pixelate(20, 12),
    0.2
  ) /* pad 4 */
  .out(o1) /* pad 3 */
`

describe('choices in the code', () => {
  test('are read, and written back the same', () => {
    const { program, issues } = parseCode(SKETCH)
    expect(issues).toEqual([])
    const p = program as Program
    expect(toCode(p)).toBe(SKETCH)
    expect(p.board.sliders.map((s) => [s.slot, s.name, s.moves.length])).toEqual([[1, 'melt', 3], [2, '', 1], [3, '', 1], [4, '', 1], [5, '', 1], [7, 'pace', 1], [8, '', 1]])
    expect(p.board.pads.map((s) => [s.slot, s.name, s.flips])).toEqual([
      [1, 'wobble', [{ block: id(p, 'modulate') }, { block: id(p, 'kaleid') }]],
      [2, '', [{ block: id(p, 'scale') }]],
      [3, '', [{ show: 'o0' }, { show: 'o1' }]],
      [4, '', [{ block: id(p, 'modulate', 1) }]],
    ])
    expect(sliderWith(p, id(p, 'modulate'), 0)?.moves.at(-1)).toEqual({ block: id(p, 'modulate'), index: 0, low: 0.1, high: 0.6 })
  })
  test('leave the sketch running in Hydra as it did', () => {
    expect(fromCode(SKETCH)).toEqual(fromBlocks(read(SKETCH)))
    const bare = SKETCH.replace(/ \/\*[^/]*\*\//g, '')
    expect(bare).not.toContain('/*')
    expect(fromCode(SKETCH)).toEqual(fromCode(bare))
  })
  test('leave the layout as it was', () => {
    const line = 'osc(6).modulate(osc(5, 0.1).rotate(0.4), 0.2).out(o0)'
    let p = read(line)
    const before = generate(p).length
    p = putOnSlider(p, { block: id(p, 'osc', 1), index: 0, low: 1, high: 10 }, 1)
    p = nameControl(p, 'sliders', 1, 'a name of some length')
    expect(generate(p).length).toBe(before)
    expect(generate(p).map(lineText).join('\n')).toContain('/* slider 1 "a name of some length": 1 to 10 */')
  })
  test('travel in a link', () => {
    expect(codeInLink(shareLink('https://example.org/', SKETCH))).toBe(SKETCH)
  })
  test('write a number that is at its default, so its comment has a place', () => {
    const p = read('osc().out(o0)')
    expect(toCode(putOnSlider(p, { block: id(p, 'osc'), index: 1, low: 0, high: 1 }, 1))).toBe('osc(60, 0.1 /* slider 1: 0 to 1 */)\n  .out(o0)\n')
    expect(toCode(putOnSlider(p, { block: 'bpm', index: 0, low: 60, high: 180 }, 1))).toBe('bpm = 30 /* slider 1: 60 to 180 */\n\nosc(60)\n  .out(o0)\n')
  })
  test('that are damaged or misplaced are named, not dropped in silence', () => {
    const said = (code: string) => parseCode(code).issues.map((i) => [i.message, i.changesPicture])
    expect(said('osc(6 /* slider 1: 2 */).out(o0)')).toEqual([['Comment left out', false]])
    expect(said('osc(6 /* pad 1 */).out(o0)')).toEqual([['Comment left out', false]])
    expect(said('osc(6) /* pad 1 */.out(o0)')).toEqual([['Comment left out', false]])
    expect(said('osc(6).rotate(1) /* slider 1: 0 to 1 */.out(o0)')).toEqual([['Comment left out', false]])
    expect(said('osc(6 /* slider 9: 0 to 1 */).out(o0)')).toEqual([['There are 8 sliders', false]])
  })
  test('stand beside the artist and licence of a sketch from elsewhere', () => {
    const [sketch] = readHydraSketches([{ sketch_id: 'x', code: encodeSketch('// Silk and ink\n// by Someone\n// someone.example\n\nosc(6).rotate(1).out()') }])
    if (!sketch) throw new Error('no sketch')
    const top = sketch.code.slice(0, sketch.code.indexOf('\nosc'))
    expect(top).toContain('licensed with CC BY-NC-SA 4.0')
    let p = read(sketch.code)
    p = putOnSlider(p, { block: id(p, 'osc'), index: 0, low: 1, high: 10 }, 1)
    p = putOnPad(p, { block: id(p, 'rotate') }, 1)
    const written = toCode(p)
    expect(written.trim()).toBe(`${top.trim()}\n\nosc(6 /* slider 1: 1 to 10 */)\n  .rotate(1) /* pad 1 */\n  .out(o0)`)
    const { program, issues } = parseCode(written)
    expect(issues).toEqual([])
    expect(toCode(program as Program)).toBe(written)
    expect(creditOf(written)).toEqual(sketch.credit)
  })
  test('cannot break out of their comment through a name', () => {
    let p = read('osc(6).out(o0)')
    p = putOnSlider(p, { block: id(p, 'osc'), index: 0, low: 1, high: 10 }, 1)
    p = nameControl(p, 'sliders', 1, ' */ "alert"\n(1) // \\ ')
    expect(p.board.sliders[0]?.name).toBe('/ alert (1) //')
    expect(toCode(read(toCode(p)))).toBe(toCode(p))
    expect(read(toCode(p)).board.sliders[0]?.name).toBe('/ alert (1) //')
  })
})

describe('choices when blocks change', () => {
  const p = read(SKETCH)
  const slots = (q: Program) => q.board.sliders.map((s) => `${s.slot}:${s.moves.length}`).join(' ')
  test('a removed block takes its choices along, and the others keep their places', () => {
    const q = remove(p, id(p, 'modulate'))
    expect(slots(q)).toBe('1:1 2:1 3:1 4:1 5:1 7:1 8:1')
    expect(q.board.pads.map((pad) => `${pad.slot}:${pad.flips.length}`).join(' ')).toBe('1:1 3:2 4:1')
  })
  test('a moved block keeps its choices', () => {
    const q = nudge(p, id(p, 'modulate'), 1)
    expect(q.board.sliders).toEqual(p.board.sliders)
    expect(read(toCode(q)).board.sliders.map((s) => s.moves.length)).toEqual(p.board.sliders.map((s) => s.moves.length))
  })
  test('a copy is not on anything', () => {
    const q = duplicate(p, id(p, 'modulate'))?.program as Program
    expect(q.board).toEqual(p.board)
  })
  test('a block switched off keeps its choices, and counts as out of the picture with all it holds', () => {
    const q = updateBlock(p, id(p, 'modulate'), (b) => ({ ...b, on: false }))
    expect(q.board).toEqual(p.board)
    expect(slots(read(toCode(q)))).toBe(slots(p))
    expect(read(toCode(q)).board.pads.map((pad) => pad.flips.length)).toEqual([2, 1, 2, 1])
    expect(livingBlocks(p).has(id(p, 'noise'))).toBe(true)
    expect(livingBlocks(q).has(id(p, 'noise'))).toBe(false)
    expect(livingBlocks(q).has(id(p, 'osc'))).toBe(true)
  })
  test('edited code keeps them on the same blocks', () => {
    const q = keepIds(p, read(SKETCH.replace('rotate(() => Math.sin(time * 0.5) * 0.2', 'rotate(0.3')))
    expect(q.board).toEqual(p.board)
  })
})

describe('choosing', () => {
  const p = read('osc(6).rotate(0.4).out(o0)')
  const osc = { block: id(p, 'osc'), index: 0 }
  const rotate = { block: id(p, 'rotate'), index: 0 }
  test('puts several numbers on one slider, and a number on one slider at a time', () => {
    let q = putOnSlider(putOnSlider(p, { ...rotate, low: 0, high: 1 }, 3), { ...osc, low: 1, high: 9 }, 3)
    expect(q.board.sliders).toEqual([{ slot: 3, name: '', moves: [{ ...osc, low: 1, high: 9 }, { ...rotate, low: 0, high: 1 }] }])
    q = nameControl(q, 'sliders', 3, 'melt')
    q = putOnSlider(q, { ...osc, low: 1, high: 9 }, 1)
    expect(q.board.sliders.map((s) => [s.slot, s.name, s.moves.length])).toEqual([[1, '', 1], [3, 'melt', 1]])
    q = setEnds(q, osc, { high: 30 })
    expect(sliderWith(q, osc.block, 0)?.moves[0]?.high).toBe(30)
    expect(takeOffSlider(takeOffSlider(q, osc), rotate).board.sliders).toEqual([])
  })
  test('puts blocks and outputs on pads', () => {
    let q = putOnPad(putOnPad(p, { show: 'o0' }, 2), { block: rotate.block }, 2)
    expect(padWith(q, { show: 'o0' })?.flips).toEqual([{ block: rotate.block }, { show: 'o0' }])
    q = takeOffPad(q, { show: 'o0' })
    expect(q.board.pads).toEqual([{ slot: 2, name: '', flips: [{ block: rotate.block }] }])
  })
})

describe('playing', () => {
  const p = read(SKETCH)
  test('sets many numbers at once, and leaves every other block as it was', () => {
    const q = withNumbers(p, new Map([[`${id(p, 'osc')}.0`, 12], [`${id(p, 'noise')}.0`, 3], ['bpm.0', 100]]))
    expect([rest(q, 'osc'), rest(q, 'noise'), q.bpm, q.speed]).toEqual([12, 3, 100, 0.5])
    expect(q.outputs.o1).toBe(p.outputs.o1)
    expect(withNumbers(p, new Map([[`${id(p, 'osc')}.0`, 6]]))).toBe(p)
  })
  test('a number that moves by itself keeps moving, around its new place', () => {
    const q = withNumbers(p, new Map([[`${id(p, 'rotate')}.0`, 0.5], [`${id(p, 'osc', 1)}.0`, 10]]))
    expect(find(q, id(p, 'rotate'))?.block.args[0]).toMatchObject({ kind: 'wave', low: 0.3, high: 0.7 })
    expect(rest(q, 'osc', 0, 1)).toBe(10)
    expect(valuesOf(q, [{ block: id(p, 'osc', 1), index: 0 }]).get(`${id(p, 'osc', 1)}.0`)?.kind).toBe('steps')
  })
  test('a pad switches all it holds, and what it held can be put back', () => {
    const [wobble] = p.board.pads
    if (!wobble) throw new Error('no pad')
    const on = (q: Program) => [find(q, id(p, 'modulate'))?.block.on, find(q, id(p, 'kaleid'))?.block.on]
    expect([on(p), isLit(p, wobble)]).toEqual([[true, false], true])
    const q = hit(p, wobble, 'o0')
    expect([on(q), isLit(q, wobble)]).toEqual([[false, true], false])
    expect(toCode(withLights(q, stateOf(p, wobble).lights))).toBe(SKETCH)
  })
  test('a pad with an output shows it, and hit again goes back', () => {
    const q = putOnPad(p, { show: 'o1' }, 6)
    const pad = padWith(q, { show: 'o1' })
    if (!pad) throw new Error('no pad')
    const there = hit(q, pad, 'o0')
    expect([there.shown, isLit(there, pad)]).toEqual(['o1', true])
    expect(hit(there, pad, 'o0').shown).toBe('o0')
    expect(hit(there, pad, 'all').shown).toBe('all')
    expect(hit(there, pad, 'o1').shown).toBe('o0')
  })
  test('the sketches a few hits away come nearest first', () => {
    const switched = (q: Program) => [...everyBlock(q)].filter((b, i) => b.on !== [...everyBlock(p)][i]?.on).map((b) => b.fn).join('+')
    expect([...afterHits(p, 100)].map(switched)).toEqual(['modulate+kaleid', 'scale', 'modulate', 'modulate+kaleid+scale', 'modulate+kaleid+modulate', 'scale+modulate', 'modulate+kaleid+scale+modulate'])
    expect([...afterHits(p, 2)]).toHaveLength(2)
  })
  test('a formula has no number to move', () => {
    const q = setArg(p, id(p, 'osc'), 0, { kind: 'formula', code: parseFormula('time * mouse.x') })
    expect(withNumbers(q, new Map([[`${id(p, 'osc')}.0`, 12]]))).toBe(q)
    expect(setArg(q, id(p, 'osc'), 0, num(3)).board).toEqual(p.board)
  })
})
