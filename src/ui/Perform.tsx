// The picture with only the chosen things on it. Every slider owns a column of the picture from top
// to bottom, so a finger lands on it without looking, and the picture stays uncovered.
import { useEffect, useRef, type PointerEvent } from 'react'
import { CONTROLS, hasBeat, isClock, isLit, livingBlocks } from '../core/board.ts'
import { defOf } from '../core/catalogue.ts'
import { find } from '../core/edit.ts'
import { padName, sliderName } from '../core/looks.ts'
import { nameOf, nextFree, type ControlId } from '../core/midi.ts'
import { glide } from '../core/play.ts'
import { tidy, type Pad, type Program, type Slider } from '../core/program.ts'
import { togglePerforming } from './actions.ts'
import { eachFrame } from './engine.ts'
import { forget, learn, pick, stopLearning } from './midi.ts'
import { moveSlider, positionOf, pressPad, releasePad, stopPerforming, tap } from './playing.ts'
import { getState, useStore } from './store.ts'

const SLOTS = Array.from({ length: CONTROLS }, (_, i) => i + 1)

export function Perform() {
  const program = useStore((s) => s.program)
  const learning = useStore((s) => s.learning !== null)
  const { sliders, pads } = program.board
  const beat = hasBeat(program)
  const empty = sliders.length === 0 && pads.length === 0 && !learning
  return (
    <section className={`perform${learning ? ' learning' : ''}`} aria-label="Performance">
      <PerformBar />
      {empty && (
        <div className="nothing-chosen">
          <p>No sliders or pads yet</p>
          <button type="button" onClick={() => stopPerforming({ choosing: true })}>
            Choose
          </button>
        </div>
      )}
      <div className="faders">
        {(learning ? SLOTS : sliders.map((s) => s.slot)).map((slot) => {
          const slider = sliders.find((s) => s.slot === slot)
          return (
            <div className="column" key={slot}>
              {slider && <Fader slider={slider} program={program} />}
              {learning && <Learn control={`slider ${slot}`} name={slider && sliderName(program, slider)} waiting="Turn a knob" />}
            </div>
          )
        })}
      </div>
      <div className="pads">
        {(learning ? SLOTS : pads.map((p) => p.slot)).map((slot) => {
          const pad = pads.find((p) => p.slot === slot)
          return (
            <div className="pad-place" key={slot}>
              {pad && <PadKey pad={pad} program={program} />}
              {learning && <Learn control={`pad ${slot}`} name={pad && padName(program, pad)} waiting="Hit a pad" />}
            </div>
          )
        })}
        {(beat || learning) && !empty && (
          <div className="pad-place">
            {beat && (
              <button type="button" className="pad-face" data-control="tap" data-kind="output" onPointerDown={tap} onClick={(event) => event.detail === 0 && tap()}>
                <span className="pad-key">T</span>
                <span className="pad-name">Tap {tidy(Math.round(program.bpm * program.speed))}</span>
              </button>
            )}
            {learning && <Learn control="tap" name="Tap" waiting="Hit a pad" />}
          </div>
        )}
      </div>
    </section>
  )
}

function PerformBar() {
  const learning = useStore((s) => s.learning !== null)
  const { status, devices } = useStore((s) => s.midi)
  return (
    <div className="perform-bar">
      {learning && <p className="message">{devices.join(', ') || 'No MIDI device connected'}</p>}
      <div className="keys">
        <button type="button" aria-pressed={learning} disabled={status === 'asking'} onClick={() => (learning ? stopLearning() : void learn())}>
          MIDI
        </button>
        <button type="button" onClick={togglePerforming}>
          Blocks
        </button>
      </div>
    </div>
  )
}

/** The colour of the block a control works on. */
function toneOf(program: Program, block: string | undefined): string {
  const at = block === undefined || isClock(block) ? null : find(program, block)
  return at ? defOf(at.block.fn).kind : 'output'
}

function Fader({ slider, program }: { slider: Slider; program: Program }) {
  const root = useRef<HTMLDivElement>(null)
  const finger = useRef<{ id: number; at: number } | null>(null)
  const { slot, moves } = slider
  useEffect(() => {
    let drawn: number | null = null
    // Read again every frame, because a controller moves it without React hearing of it.
    const draw = () => {
      const now = getState().program.board.sliders.find((s) => s.slot === slot)
      const position = now ? positionOf(now) : null
      if (position === drawn || !root.current) return
      drawn = position
      root.current.style.setProperty('--at', String(position ?? 0))
      root.current.setAttribute('aria-valuenow', (position ?? 0).toFixed(3))
    }
    draw()
    eachFrame.add(draw)
    return () => void eachFrame.delete(draw)
  }, [slot])

  /** 0 at the bottom of the track, 1 at the top. */
  const heightOf = (event: PointerEvent): number => {
    const track = root.current?.querySelector('.track')?.getBoundingClientRect()
    if (!track) throw new Error('a slider has no track')
    return Math.min(1, Math.max(0, (track.bottom - event.clientY) / track.height))
  }
  const by = (from: number, to: number) => {
    const now = getState().program.board.sliders.find((s) => s.slot === slot)
    const position = now ? positionOf(now) : null
    if (now && position !== null) moveSlider(now, glide(position, from, to))
  }
  const living = livingBlocks(program)
  const formulas = positionOf(slider) === null
  const off = !moves.some((m) => living.has(m.block))
  return (
    <div
      ref={root}
      className={`fader${formulas || off ? ' idle' : ''}`}
      role="slider"
      tabIndex={0}
      aria-label={sliderName(program, slider)}
      aria-orientation="vertical"
      aria-valuemin={0}
      aria-valuemax={1}
      aria-valuenow={0}
      data-control={`slider ${slot}`}
      data-kind={toneOf(program, moves[0]?.block)}
      onPointerDown={(event) => {
        if (finger.current || event.button !== 0) return
        event.currentTarget.setPointerCapture(event.pointerId)
        finger.current = { id: event.pointerId, at: heightOf(event) }
      }}
      onPointerMove={(event) => {
        if (finger.current?.id !== event.pointerId) return
        const at = heightOf(event)
        by(finger.current.at, at)
        finger.current.at = at
      }}
      onPointerUp={(event) => finger.current?.id === event.pointerId && (finger.current = null)}
      onPointerCancel={(event) => finger.current?.id === event.pointerId && (finger.current = null)}
      onKeyDown={(event) => {
        const step = { ArrowUp: 0.02, ArrowRight: 0.02, ArrowDown: -0.02, ArrowLeft: -0.02, PageUp: 0.1, PageDown: -0.1, Home: -1, End: 1 }[event.key]
        if (!step) return
        event.preventDefault()
        event.stopPropagation()
        const now = positionOf(slider)
        if (now !== null) moveSlider(slider, now + step)
      }}
    >
      <span className="track">
        <span className="level">
          <span className="fader-name">
            {sliderName(program, slider)}
            {(formulas || off) && <small>{formulas ? 'formula' : 'off'}</small>}
          </span>
        </span>
      </span>
    </div>
  )
}

function PadKey({ pad, program }: { pad: Pad; program: Program }) {
  const { slot } = pad
  const [first] = pad.flips
  const lit = isLit(program, pad)
  return (
    <button
      type="button"
      className="pad-face"
      aria-pressed={lit}
      data-control={`pad ${slot}`}
      data-kind={toneOf(program, first && 'block' in first ? first.block : undefined)}
      onPointerDown={(event) => {
        if (event.button !== 0) return
        event.currentTarget.setPointerCapture(event.pointerId)
        pressPad(slot, `pointer ${event.pointerId}`)
      }}
      onPointerUp={(event) => releasePad(slot, `pointer ${event.pointerId}`)}
      onPointerCancel={(event) => releasePad(slot, `pointer ${event.pointerId}`)}
      onKeyDown={(event) => {
        if (event.repeat || (event.key !== 'Enter' && event.key !== ' ')) return
        event.stopPropagation()
        pressPad(slot, 'key on it')
      }}
      onKeyUp={() => releasePad(slot, 'key on it')}
      onBlur={() => releasePad(slot, 'key on it')}
    >
      <span className="pad-key">{slot}</span>
      <span className="pad-name">{padName(program, pad)}</span>
    </button>
  )
}

/** Laid over a control while setting up a controller: which knob it has, or that it takes the next one. */
function Learn({ control, name, waiting }: { control: ControlId; name: string | undefined; waiting: string }) {
  const desk = useStore((s) => s.desk)
  const picked = useStore((s) => s.learning?.picked ?? null)
  const devices = useStore((s) => s.midi.devices)
  const knobs = desk.filter((b) => b.control === control)
  const [kind = '', slot] = control.split(' ')
  // Without a pick the first free slider and the first free pad take whatever is moved next.
  const next = picked ? picked === control : control !== 'tap' && devices.length > 0 && devices.some((d) => nextFree(desk, d, kind as 'slider' | 'pad') === control)
  return (
    <div className={`learn${next ? ' waiting' : ''}`}>
      <button type="button" aria-pressed={picked === control} aria-label={`Learn ${control}`} onClick={() => pick(control)}>
        <span className="learn-slot">{slot ?? 'T'}</span>
        <span className="learn-name">{name}</span>
        <span className="learn-knob">{next ? waiting : knobs.map(nameOf).join(', ')}</span>
      </button>
      {knobs.length > 0 && (
        <button type="button" className="forget" aria-label={`Forget ${control}`} onClick={() => forget(control)}>
          ×
        </button>
      )}
    </div>
  )
}
