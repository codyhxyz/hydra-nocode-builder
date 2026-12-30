// Every block there is, as small live pictures. Transforms are shown working on the stack
// they would go into, so a block is chosen by what it would do.
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { CATALOGUE, type Kind } from '../core/catalogue.ts'
import { copyBlock, type Payload } from '../core/edit.ts'
import { parseFormula } from '../core/formula.ts'
import { CLOCK_RANGE, freshBlock, WORDS } from '../core/looks.ts'
import { makeBlock, makeChain, OUTPUTS, type Block, type Chain, type MoverKind, type OutputId, type SourceInit, type Value } from '../core/program.ts'
import { TEST_CARD } from '../core/testcard.ts'
import { place, show, workingOutput } from './actions.ts'
import { press } from './drag.ts'
import { eachFrame, now } from './engine.ts'
import { NumberField } from './NumberField.tsx'
import { MOVERS } from './Slot.tsx'
import { afterEdit, change, getState, useStore } from './store.ts'
import { SliderTag } from './Tag.tsx'
import { Thumb } from './Thumb.tsx'

type Group = 'output' | Kind | 'number'
/** Bar order of a television test card: grey, yellow, cyan, green, magenta, red, blue. */
const GROUPS: Group[] = ['output', 'source', 'geometry', 'blend', 'color', 'modulate', 'number']

interface Tile {
  key: string
  group: Group
  name: string
  words: string
  payload: () => Payload
  /** What the tile draws: a block at work, a moving number, or a word for things that need permission. */
  face: { block: Block } | { mover: Value } | { word: string }
}

const MOVER_WORDS: Record<MoverKind, string> = {
  steps: 'sequence array list beat rhythm',
  wave: 'sine back and forth breathe oscillate',
  climb: 'time grow keep going forever spin',
  mouse: 'pointer cursor',
  sound: 'audio music microphone bass',
  formula: 'expression math code',
}

/** What each number block draws in the palette, between 0 and 1. */
const SCOPES: Record<MoverKind, Value> = {
  steps: { kind: 'steps', values: [0.1, 0.5, 0.9, 0.3], fast: 4, smooth: 0, ease: null, offset: 0 },
  wave: { kind: 'wave', low: 0.1, high: 0.9, speed: 4 },
  climb: { kind: 'climb', from: 0, speed: 0.8 },
  mouse: { kind: 'mouse', axis: 'x', low: 0, high: 1 },
  sound: { kind: 'sound', band: 0, low: 0, high: 1 },
  formula: { kind: 'formula', code: parseFormula('0.5 + 0.4 * Math.sin(time * 3) * Math.cos(time * 8)') },
}

const DEVICES: { name: string; init: SourceInit; words: string }[] = [
  { name: 'camera', init: { kind: 'camera', index: 0 }, words: 'webcam video face' },
  { name: 'screen', init: { kind: 'screen' }, words: 'window tab share desktop' },
  { name: 'image', init: { kind: 'image', url: TEST_CARD }, words: 'photo picture file' },
]

const blockTile = (block: Block, group: Group, name = block.fn): Tile => ({
  key: name,
  group,
  name,
  words: WORDS[block.fn] ?? '',
  payload: () => (group === 'source' ? { kind: 'chain', chain: makeChain(copyBlock(block)) } : { kind: 'transforms', blocks: [copyBlock(block)] }),
  face: { block },
})

const FIXED: Tile[] = [
  // Hydra's order, except that the function a group is named after comes first.
  ...[...CATALOGUE.values()].filter((def) => !def.takesTexture).sort((a, b) => Number(b.name === b.kind) - Number(a.name === a.kind)).map((def) => blockTile(freshBlock(def.name), def.kind)),
  ...DEVICES.map(({ name, init, words }): Tile => ({
    key: name,
    group: 'source',
    name,
    words,
    payload: () => ({ kind: 'chain', chain: makeChain(makeBlock('src', { texture: 's0' })), init }),
    face: { word: name },
  })),
  ...MOVERS.map((mover): Tile => ({
    key: mover,
    group: 'number',
    name: mover,
    words: MOVER_WORDS[mover],
    payload: () => ({ kind: 'mover', mover, value: null }),
    face: { mover: SCOPES[mover] },
  })),
]

const FEEDBACK = Object.fromEntries(OUTPUTS.map((out) => [out, blockTile(freshBlock('src', out), 'source', `src ${out}`)])) as Record<OutputId, Tile>

export function Palette() {
  const [query, setQuery] = useState('')
  const [near, setNear] = useState<Group>('source')
  const strip = useRef<HTMLDivElement>(null)
  const used = useStore((s) => OUTPUTS.filter((out) => s.program.outputs[out]).join())
  const removing = useStore((s) => s.drag !== null && (s.drag.from !== null || (s.drag.payload.kind === 'mover' && s.drag.payload.origin !== undefined)))
  const trash = useStore((s) => s.drag?.trash === true)

  const tiles = useMemo(() => {
    const feedback = used.split(',').map((out) => FEEDBACK[out as OutputId])
    const all = GROUPS.flatMap((group) => [...FIXED.filter((t) => t.group === group && !(t.face as { word?: string }).word), ...(group === 'source' ? feedback : []), ...FIXED.filter((t) => t.group === group && (t.face as { word?: string }).word)])
    const wanted = query.trim().toLowerCase()
    if (!wanted) return all
    // Names that begin with the search come first, then names that contain it, then everyday words.
    const rank = (t: Tile) => (t.name.toLowerCase().startsWith(wanted) ? 0 : t.name.toLowerCase().includes(wanted) ? 1 : t.words.split(' ').some((w) => w.startsWith(wanted)) ? 2 : 3)
    return all.filter((t) => rank(t) < 3).sort((a, b) => rank(a) - rank(b))
  }, [query, used])

  const jump = (group: Group, behavior: ScrollBehavior = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth') => {
    setQuery('')
    requestAnimationFrame(() => {
      const start = strip.current?.querySelector<HTMLElement>(`[data-group="${group}"]`)
      if (start && strip.current) strip.current.scrollTo({ left: start.offsetLeft - 12, behavior })
    })
  }
  const scrolled = () => {
    const box = strip.current
    if (!box || query) return
    const starts = [...box.querySelectorAll<HTMLElement>('[data-group]')]
    const atEnd = box.scrollLeft + box.clientWidth >= box.scrollWidth - 2
    const here = atEnd ? starts.at(-1) : starts.filter((el) => el.offsetLeft - 24 <= box.scrollLeft).at(-1)
    if (here?.dataset.group) setNear(here.dataset.group as Group)
  }
  // The source blocks come first. The outputs sit to their left, one tab away.
  useEffect(() => {
    const box = strip.current
    const start = box?.querySelector<HTMLElement>('[data-group="source"]')
    if (!box || !start) return
    box.scrollLeft = start.offsetLeft - 12
    const wheel = (event: WheelEvent) => {
      if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return
      event.preventDefault()
      box.scrollLeft += event.deltaY
    }
    box.addEventListener('wheel', wheel, { passive: false })
    return () => box.removeEventListener('wheel', wheel)
  }, [])

  const arrows = (event: KeyboardEvent<HTMLDivElement>) => {
    const by = { ArrowRight: 1, ArrowLeft: -1 }[event.key]
    if (!by || !(event.target instanceof HTMLElement) || !event.target.matches('.tile')) return
    const all = [...event.currentTarget.querySelectorAll<HTMLElement>('.tile')]
    all[all.indexOf(event.target) + by]?.focus()
    event.preventDefault()
  }

  return (
    <section className="palette" data-palette aria-label="Block palette">
      <div className="bars">
        <input
          id="search"
          type="search"
          placeholder="Search"
          aria-label="Search blocks"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            event.stopPropagation()
            if (event.key === 'Escape') {
              jump(near, 'auto')
              event.currentTarget.blur()
            } else if (event.key === 'Enter' && query.trim() && tiles[0]) {
              place(tiles[0].payload())
              jump(tiles[0].group, 'auto')
            }
          }}
        />
        {GROUPS.map((group) => (
          <button key={group} type="button" className="bar" data-kind={group} aria-current={!query && near === group} onClick={() => jump(group)}>
            {group}
          </button>
        ))}
      </div>
      <div className="strip" ref={strip} onScroll={scrolled} onKeyDown={arrows}>
        {query ? (
          <div className="group">
            {tiles.map((tile) => (
              <TileView key={tile.key} tile={tile} />
            ))}
            {tiles.length === 0 && <p className="nothing">No block matches {query}</p>}
          </div>
        ) : (
          GROUPS.map((group) => (
            <div className="group" key={group} data-group={group}>
              {group === 'output' && <Monitors />}
              {tiles
                .filter((t) => t.group === group)
                .map((tile) => (
                  <TileView key={tile.key} tile={tile} />
                ))}
            </div>
          ))
        )}
      </div>
      {removing && <div className={`trash${trash ? ' aimed' : ''}`}>Remove</div>}
    </section>
  )
}

function TileView({ tile }: { tile: Tile }) {
  const output = useStore(workingOutput)
  const { face } = tile
  const block = 'block' in face ? face.block : null
  const chain = useMemo<Chain | null>(() => {
    if (!block) return null
    return tile.group === 'source' ? makeChain(block) : makeChain(makeBlock('src', { texture: output }), [block])
  }, [block, output, tile.group])

  const down = (event: PointerEvent<HTMLButtonElement>) => press(event, () => ({ payload: tile.payload(), from: null, offset: { x: 36, y: 16 } }), () => place(tile.payload()))
  return (
    <button
      type="button"
      className="tile"
      data-kind={tile.group}
      data-tile={tile.key}
      onPointerDown={down}
      // Presses are handled above. This is for the keyboard, which clicks without a pointer.
      onClick={(event) => event.detail === 0 && place(tile.payload())}
    >
      {chain && <Thumb chain={chain} output={output} />}
      {'mover' in face && <Scope value={face.mover} />}
      {'word' in face && <Glyph word={face.word} />}
      <span className={`tile-name${tile.name.length > 13 ? ' long' : ''}`}>{tile.name}</span>
    </button>
  )
}

/** A moving number drawn over time, like a signal on an oscilloscope. */
function Scope({ value }: { value: Value }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const context = canvas.current?.getContext('2d')
    if (!context) return
    const { width, height } = context.canvas
    // Its own clock, so it runs even when the sketch's is stopped.
    const at = (seconds: number) => {
      const level = now(value, seconds)
      return value.kind === 'climb' ? level - Math.floor(level) : level
    }
    const start = performance.now() / 1000
    const trail = Array.from({ length: width / 2 }, (_, i) => at(start + (i - width / 2) / 60))
    const draw = () => {
      trail.push(at(performance.now() / 1000))
      trail.shift()
      context.clearRect(0, 0, width, height)
      context.beginPath()
      trail.forEach((v, i) => {
        const y = height - 10 - Math.min(1.1, Math.max(-0.1, v)) * (height - 20)
        const jumped = i > 0 && value.kind === 'climb' && v < (trail[i - 1] ?? 0)
        if (i === 0 || jumped) context.moveTo(i * 2, y)
        else context.lineTo(i * 2, y)
      })
      context.stroke()
    }
    context.strokeStyle = '#fff'
    context.lineWidth = 5
    context.lineJoin = 'round'
    eachFrame.add(draw)
    return () => void eachFrame.delete(draw)
  }, [value])
  return <canvas className="scope" ref={canvas} width={192} height={108} aria-hidden="true" />
}

const GLYPHS: Record<string, string> = {
  camera: 'M10 18h28a3 3 0 0 1 3 3v18a3 3 0 0 1-3 3H10a3 3 0 0 1-3-3V21a3 3 0 0 1 3-3zM41 27l12-7v20l-12-7z',
  screen: 'M8 12h44v28H8zM22 48h16M30 40v8',
  image: 'M8 12h44v36H8zM8 40l13-13 11 11 7-7 13 13M41 22a3 3 0 1 0 .01 0z',
}
function Glyph({ word }: { word: string }) {
  return (
    <svg className="glyph" viewBox="-22 0 104 60" aria-hidden="true">
      <path d={GLYPHS[word]} />
    </svg>
  )
}

const COPIES = Object.fromEntries(OUTPUTS.map((out) => [out, makeChain(makeBlock('src', { texture: out }))])) as Record<OutputId, Chain>

/** The four outputs as on a vision mixer, and the sketch's clock. */
function Monitors() {
  const shown = useStore((s) => s.program.shown)
  const outputs = useStore((s) => s.program.outputs)
  const speed = useStore((s) => s.program.speed)
  const bpm = useStore((s) => s.program.bpm)
  const choosing = useStore((s) => s.choosing)
  const set = (name: 'speed' | 'bpm', value: number) => change({ ...getState().program, [name]: Math.max(0, value) }, { merge: name, patch: afterEdit() })
  return (
    <>
      {OUTPUTS.map((out) => (
        <button key={out} type="button" className="tile monitor" data-kind="output" aria-pressed={shown === out} aria-label={outputs[out] ? `Show ${out}` : `Add ${out}`} onClick={() => show(out)}>
          {outputs[out] ? <Thumb chain={COPIES[out]} output={out} /> : <span className="unused">+</span>}
          <span className="tile-name">{out}</span>
        </button>
      ))}
      <button type="button" className="tile monitor" data-kind="output" aria-pressed={shown === 'all'} aria-label="Show all four" onClick={() => show('all')}>
        <span className="quad">
          {OUTPUTS.map((out) => (outputs[out] ? <Thumb key={out} chain={COPIES[out]} output={out} /> : <span key={out} />))}
        </span>
        <span className="tile-name">all</span>
      </button>
      <div className={`clock${choosing ? ' choosing' : ''}`}>
        <div className="slot">
          <NumberField label="speed" value={speed} range={CLOCK_RANGE.speed} onChange={(v) => set('speed', v)} />
          <SliderTag block="speed" index={0} />
        </div>
        <div className="slot">
          <NumberField label="bpm" value={bpm} range={CLOCK_RANGE.bpm} onChange={(v) => set('bpm', v)} />
          <SliderTag block="bpm" index={0} />
        </div>
      </div>
    </>
  )
}
