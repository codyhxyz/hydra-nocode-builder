// Program to Hydra code. Lines are kept as segments that remember their block, so the code view
// can point back at the blocks.
import { defOf } from './catalogue.ts'
import { DEFAULT_BPM, DEFAULT_SPEED, isLive, OUTPUTS, SOURCES, tidy, type Block, type Chain, type Program, type SourceId, type SourceInit } from './program.ts'
import { writeValue } from './values.ts'

export interface Segment {
  text: string
  block: string | null
}
export type Line = Segment[]

const INLINE_LIMIT = 44

const seg = (text: string, block: string | null = null): Segment => ({ text, block })
export const lineText = (line: Line): string => line.map((s) => s.text).join('')
const indent = (lines: Line[], by: string): Line[] => lines.map((line) => [seg(by), ...line])

/** A block's numbers. Trailing Hydra defaults are left out, except the first number: it is the one people drag, and it should not vanish from the code on the way past its default. */
function numbers(block: Block): string[] {
  const { params } = defOf(block.fn)
  const written = block.args.map(writeValue)
  while (written.length > 1) {
    const last = written.length - 1
    const arg = block.args[last]
    if (arg?.kind !== 'number' || arg.value !== params[last]?.default) break
    written.pop()
  }
  return written
}

const inlinable = (chain: Chain): boolean => chain.transforms.every((b) => isLive(b) && (!b.input || inlinable(b.input)))

function sourceCall(block: Block): Line {
  const args = block.texture ? [block.texture, ...numbers(block)] : numbers(block)
  return [seg(`${block.fn}(${args.join(', ')})`, block.id)]
}

function inlineChain(chain: Chain): Line {
  return [...sourceCall(chain.source), ...chain.transforms.flatMap(inlineCall)]
}

function inlineCall(block: Block): Line {
  if (block.input === undefined) return [seg(`.${block.fn}(${numbers(block).join(', ')})`, block.id)]
  const inner = block.input ? inlineChain(block.input) : [seg('undefined', block.id)]
  const rest = numbers(block)
  return [seg(`.${block.fn}(`, block.id), ...inner, seg(rest.length ? `, ${rest.join(', ')})` : ')', block.id)]
}

const isComment = (line: Line | undefined): boolean => line !== undefined && lineText(line).trimStart().startsWith('//')

function callLines(block: Block): Line[] {
  if (!isLive(block)) {
    const lines = block.input && !inlinable(block.input) ? spreadCall(block, block.input) : [inlineCall(block)]
    return lines.map((line) => [seg('// ', block.id), ...line])
  }
  if (block.input && (!inlinable(block.input) || lineText(inlineCall(block)).length > INLINE_LIMIT)) return spreadCall(block, block.input)
  return [inlineCall(block)]
}

function spreadCall(block: Block, input: Chain): Line[] {
  const inner = indent(chainLines(input), '  ')
  const rest = numbers(block).join(', ')
  const last = inner.at(-1)
  if (rest) {
    // A comma written after a comment would become part of it, so it moves to the next line.
    if (isComment(last)) inner.push([seg(`  , ${rest}`, block.id)])
    else {
      last?.push(seg(',', block.id))
      inner.push([seg(`  ${rest}`, block.id)])
    }
  }
  return [[seg(`.${block.fn}(`, block.id)], ...inner, [seg(')', block.id)]]
}

function chainLines(chain: Chain): Line[] {
  return [sourceCall(chain.source), ...chain.transforms.flatMap((block) => indent(callLines(block), '  '))]
}

const quote = (text: string): string => JSON.stringify(text)

function writeSource(id: SourceId, init: SourceInit): string {
  switch (init.kind) {
    case 'camera':
      return `${id}.initCam(${init.index === 0 ? '' : init.index})`
    case 'screen':
      return `${id}.initScreen()`
    case 'image':
      return `${id}.initImage(${quote(init.url)})`
    case 'video':
      return `${id}.initVideo(${quote(init.url)})`
  }
}

/** The program as lines of code. */
export function generate(program: Program): Line[] {
  const setup: Line[] = program.notes.map((note) => [seg(`//${note}`)])
  if (program.speed !== DEFAULT_SPEED) setup.push([seg(`speed = ${tidy(program.speed)}`, 'speed')])
  if (program.bpm !== DEFAULT_BPM) setup.push([seg(`bpm = ${tidy(program.bpm)}`, 'bpm')])
  for (const id of SOURCES) {
    const init = program.sources[id]
    if (init) setup.push([seg(writeSource(id, init), id)])
  }
  const parts: Line[][] = setup.length ? [setup] : []
  for (const out of OUTPUTS) {
    const chain = program.outputs[out]
    if (chain) parts.push([...chainLines(chain), [seg(`  .out(${out})`, out)]])
  }
  if (program.shown === 'all') parts.push([[seg('render()', 'all')]])
  else if (program.shown !== 'o0') parts.push([[seg(`render(${program.shown})`, program.shown)]])
  return parts.flatMap((lines, i) => (i === 0 ? lines : [[], ...lines]))
}

export const toCode = (program: Program): string => `${generate(program).map(lineText).join('\n')}\n`

/** One chain on its own, on as few lines as fit. */
export const chainCode = (chain: Chain): string => chainLines(chain).map(lineText).join('\n')
