// A setting of a block: a number, or a round block that moves the number.
import { useEffect, useRef, useState } from 'react'
import { defOf } from '../core/catalogue.ts'
import { FormulaError, parseFormula, usesSound } from '../core/formula.ts'
import { labelOf, rangeOf, type Range } from '../core/looks.ts'
import { num, tidy, type Block, type MoverKind, type Value } from '../core/program.ts'
import { EASINGS } from '../core/values.ts'
import { putMoverIn, setValue, takeMoverOut } from './actions.ts'
import { press } from './drag.ts'
import { eachFrame, media, now } from './engine.ts'
import { NumberField } from './NumberField.tsx'
import { newGesture, useStore } from './store.ts'
import { SliderTag } from './Tag.tsx'

export const MOVERS: MoverKind[] = ['steps', 'wave', 'climb', 'mouse', 'sound', 'formula']
const BANDS = ['bass', 'low', 'high', 'treble']
const PACE: Range = { min: 0, max: 4, step: 0.01 }

export function Slot({ block, index, still = false }: { block: Block; index: number; still?: boolean }) {
  const param = defOf(block.fn).params[index]
  const value = block.args[index]
  if (!param || !value) throw new Error(`${block.fn} has no slot ${index}`)
  const label = labelOf(block.fn, param.name)
  const range = rangeOf(block.fn, param.name)
  const aimed = useStore((s) => s.drag?.target?.kind === 'slot' && s.drag.target.block === block.id && s.drag.target.index === index)
  const waiting = useStore((s) => s.drag?.payload.kind === 'mover')
  const [choosing, setChoosing] = useState(false)
  const set = (next: Value) => setValue(block.id, index, next)

  const className = `slot${value.kind === 'number' ? '' : ' moving'}${aimed ? ' aimed' : ''}${waiting && !still ? ' waiting' : ''}`
  if (value.kind !== 'number')
    return (
      <div className={className} data-slot={still ? undefined : `${block.id}:${index}`}>
        <span className="slot-label">{label}</span>
        <MoverView value={value} range={range} label={label} onChange={set} origin={still ? null : { block: block.id, index }} />
        {!still && <SliderTag block={block.id} index={index} formula={value.kind === 'formula'} />}
      </div>
    )
  return (
    <div className={className} data-slot={still ? undefined : `${block.id}:${index}`}>
      <NumberField label={label} value={value.value} range={range} onChange={(n) => set(num(n))} onOpen={() => setChoosing(true)} onClose={() => setChoosing(false)} />
      {!still && <SliderTag block={block.id} index={index} />}
      {choosing && (
        <div className="mover-menu" role="menu" aria-label={`Move ${label}`}>
          {MOVERS.map((kind) => (
            // Pointer down, because the field's blur would close the menu before a click arrives.
            <button key={kind} type="button" role="menuitem" onPointerDown={(event) => (event.preventDefault(), event.stopPropagation(), setChoosing(false), putMoverIn(kind, block.id, index))}>
              {kind}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

interface MoverProps<K extends MoverKind = MoverKind> {
  value: Extract<Value, { kind: K }>
  range: Range
  label: string
  onChange: (value: Value) => void
}

/** The span a mover covers, for the needle beneath it. */
function spanOf(value: Value, range: Range): [number, number] {
  switch (value.kind) {
    case 'steps':
      return [Math.min(...value.values), Math.max(...value.values)]
    case 'wave':
    case 'mouse':
    case 'sound':
      return [value.low, value.high]
    default:
      return [range.min, range.max]
  }
}

export function MoverView({ value, range, label, onChange, origin }: MoverProps & { origin: { block: string; index: number } | null }) {
  const needle = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const [low, high] = spanOf(value, range)
    const draw = () => {
      const share = high === low ? 0.5 : (now(value) - low) / (high - low)
      if (needle.current) needle.current.style.left = `${Math.min(1, Math.max(0, share)) * 100}%`
    }
    eachFrame.add(draw)
    return () => void eachFrame.delete(draw)
  }, [value, range])

  const lift = origin
    ? (event: React.PointerEvent<HTMLDivElement>) => {
        event.stopPropagation()
        const box = event.currentTarget.getBoundingClientRect()
        const offset = { x: event.clientX - box.left, y: event.clientY - box.top }
        press(event, () => ({ payload: { kind: 'mover', mover: value.kind as MoverKind, value, origin }, from: null, offset }))
      }
    : undefined

  const common = { range, label, onChange }
  return (
    <div
      className="mover"
      role="group"
      aria-label={`${label} ${value.kind}`}
      tabIndex={origin ? 0 : -1}
      data-mover
      onPointerDown={lift}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget || !origin || (event.key !== 'Backspace' && event.key !== 'Delete')) return
        event.stopPropagation()
        takeMoverOut(origin.block, origin.index)
      }}
    >
      <span className="mover-name">{value.kind}</span>
      {value.kind === 'steps' && <Steps value={value} {...common} />}
      {value.kind === 'wave' && <Wave value={value} {...common} />}
      {value.kind === 'climb' && <Climb value={value} {...common} />}
      {value.kind === 'mouse' && <Mouse value={value} {...common} />}
      {value.kind === 'sound' && <Sound value={value} {...common} />}
      {value.kind === 'formula' && <Formula value={value} {...common} />}
      <span className="needle-track">
        <span className="needle" ref={needle} />
      </span>
    </div>
  )
}

/** A number inside a mover, with its word in front. */
function Dial({ word, name, value, range, onChange, onRemove }: { word?: string; name: string; value: number; range: Range; onChange: (value: number) => void; onRemove?: () => void }) {
  return (
    <span className="dial">
      {word && <span className="dial-word">{word}</span>}
      <NumberField bare label={name} value={value} range={range} onChange={onChange} {...(onRemove ? { onRemove } : {})} />
    </span>
  )
}

function Steps({ value, range, label, onChange }: MoverProps<'steps'>) {
  const { values } = value
  const at = (i: number, n: number) => onChange({ ...value, values: values.map((v, j) => (j === i ? n : v)) })
  const without = (i: number) => {
    newGesture()
    onChange({ ...value, values: values.filter((_, j) => j !== i) })
  }
  return (
    <>
      <span className="steps">
        {values.map((v, i) => (
          <Dial key={i} name={`${label} step ${i + 1}`} value={v} range={range} onChange={(n) => at(i, n)} {...(values.length > 1 ? { onRemove: () => without(i) } : {})} />
        ))}
        <button type="button" className="tiny" aria-label="Remove last step" disabled={values.length < 2} onPointerDown={(e) => e.stopPropagation()} onClick={() => without(values.length - 1)}>
          −
        </button>
        <button
          type="button"
          className="tiny"
          aria-label="Add a step"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => {
            newGesture()
            onChange({ ...value, values: [...values, tidy(values[0] ?? 0)] })
          }}
        >
          +
        </button>
      </span>
      <Dial word="fast" name="fast" value={value.fast} range={{ min: 0.1, max: 8, step: 0.1 }} onChange={(fast) => onChange({ ...value, fast: Math.max(0.01, fast) })} />
      <Dial word="smooth" name="smooth" value={value.smooth} range={{ min: 0, max: 1, step: 0.01 }} onChange={(smooth) => onChange({ ...value, smooth: Math.max(0, smooth) })} />
      {value.offset !== 0 && <Dial word="offset" name="offset" value={value.offset} range={{ min: 0, max: 1, step: 0.01 }} onChange={(offset) => onChange({ ...value, offset: tidy(offset % 1) })} />}
      {value.ease !== null && (
        <select className="pick" aria-label="ease" value={value.ease} onPointerDown={(e) => e.stopPropagation()} onChange={(e) => (newGesture(), onChange({ ...value, ease: e.target.value }))}>
          {EASINGS.map((name) => (
            <option key={name}>{name}</option>
          ))}
        </select>
      )}
    </>
  )
}

function LowHigh({ value, range, onChange }: { value: Extract<Value, { kind: 'wave' | 'mouse' | 'sound' }>; range: Range; onChange: (value: Value) => void }) {
  return (
    <>
      <Dial word="from" name="from" value={value.low} range={range} onChange={(low) => onChange({ ...value, low })} />
      <Dial word="to" name="to" value={value.high} range={range} onChange={(high) => onChange({ ...value, high })} />
    </>
  )
}

function Wave({ value, range, onChange }: MoverProps<'wave'>) {
  return (
    <>
      <LowHigh value={value} range={range} onChange={onChange} />
      <Dial word="speed" name="speed" value={value.speed} range={PACE} onChange={(speed) => onChange({ ...value, speed })} />
    </>
  )
}

function Climb({ value, range, onChange }: MoverProps<'climb'>) {
  const reach = (range.max - range.min) / 4
  return (
    <>
      <Dial word="from" name="from" value={value.from} range={range} onChange={(from) => onChange({ ...value, from })} />
      <Dial word="speed" name="speed" value={value.speed} range={{ min: -reach, max: reach, step: range.step }} onChange={(speed) => onChange({ ...value, speed })} />
    </>
  )
}

function Mouse({ value, range, onChange }: MoverProps<'mouse'>) {
  return (
    <>
      <select className="pick" aria-label="direction" value={value.axis} onPointerDown={(e) => e.stopPropagation()} onChange={(e) => (newGesture(), onChange({ ...value, axis: e.target.value as 'x' | 'y' }))}>
        <option value="x">across</option>
        <option value="y">down</option>
      </select>
      <LowHigh value={value} range={range} onChange={onChange} />
    </>
  )
}

function Sound({ value, range, onChange }: MoverProps<'sound'>) {
  return (
    <>
      <select className="pick" aria-label="pitch" value={value.band} onPointerDown={(e) => e.stopPropagation()} onChange={(e) => (newGesture(), onChange({ ...value, band: Number(e.target.value) }))}>
        {BANDS.map((name, i) => (
          <option key={name} value={i}>
            {name}
          </option>
        ))}
      </select>
      <LowHigh value={value} range={range} onChange={onChange} />
      <SoundState />
    </>
  )
}

/** The microphone's state, shown only while it is not running. */
function SoundState() {
  const sound = useStore((s) => s.media.sound)
  if (sound.status === 'on') return null
  return (
    <>
      <button type="button" className="start" disabled={sound.status === 'starting'} onPointerDown={(e) => e.stopPropagation()} onClick={() => void media.startSound()}>
        {sound.status === 'starting' ? 'Starting' : 'Start microphone'}
      </button>
      {sound.status === 'failed' && <span className="problem">{sound.reason}</span>}
    </>
  )
}

function Formula({ value, onChange }: MoverProps<'formula'>) {
  const [problem, setProblem] = useState<string | null>(null)
  return (
    <span className="formula">
      <input
        key={value.code}
        aria-label="formula"
        aria-invalid={problem !== null}
        spellCheck={false}
        defaultValue={value.code}
        onPointerDown={(e) => e.stopPropagation()}
        onFocus={newGesture}
        onKeyDown={(e) => {
          e.stopPropagation()
          if (e.key === 'Enter') e.currentTarget.blur()
        }}
        onChange={(e) => setProblem(check(e.target.value))}
        onBlur={(e) => {
          if (check(e.target.value) === null) onChange({ kind: 'formula', code: parseFormula(e.target.value) })
        }}
      />
      {problem && <span className="problem">{problem}</span>}
      {usesSound(value.code) && <SoundState />}
    </span>
  )
}

function check(text: string): string | null {
  try {
    parseFormula(text)
    return null
  } catch (error) {
    if (error instanceof FormulaError) return error.message
    throw error
  }
}
