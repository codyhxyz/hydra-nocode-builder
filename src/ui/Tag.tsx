// The mark on a number, light or output that says which slider or pad it is on, and where that is changed.
// A thing that is on none shows an empty mark while it is pointed at or its block is selected.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { CONTROLS, freeSlot, isClock, nameControl, padWith, putOnPad, putOnSlider, setEnds, sliderWith, takeOffPad, takeOffSlider, withNumbers } from '../core/board.ts'
import { find } from '../core/edit.ts'
import { lookAt, padName, sliderName } from '../core/looks.ts'
import { slidable } from '../core/play.ts'
import type { Flip, Move, OutputId, Program } from '../core/program.ts'
import { restingValue } from '../core/values.ts'
import { NumberField } from './NumberField.tsx'
import { afterEdit, change, getState, newGesture, setState, useStore } from './store.ts'

const edit = (program: Program, merge?: string): void => change(program, { patch: afterEdit(), ...(merge ? { merge } : {}) })

function valueNow(program: Program, block: string, index: number): number {
  if (isClock(block)) return program[block]
  const value = find(program, block)?.block.args[index]
  if (!value) throw new Error(`no number at ${block}.${index}`)
  return restingValue(value)
}

export function SliderTag({ block, index, formula = false }: { block: string; index: number; formula?: boolean }) {
  const slider = useStore((s) => sliderWith(s.program, block, index))
  const name = useStore((s) => (slider ? sliderName(s.program, slider) : ''))
  const move = slider?.moves.find((m) => m.block === block && m.index === index)
  // A formula has no number of its own that a slider could move.
  if (formula && !slider) return null
  const put = (slot: number) => {
    const { program } = getState()
    newGesture()
    edit(putOnSlider(program, move ?? { block, index, ...slidable(valueNow(program, block, index), lookAt(program, { block, index }).range) }, slot))
  }
  return (
    <Tag kind="slider" slot={slider?.slot ?? null} label={slider ? `Slider ${slider.slot} ${name}` : 'Put on a slider'} stuck={formula} onPut={() => put(freeSlot(getState().program.board.sliders) ?? 0)}>
      <Slots kind="slider" slot={slider?.slot ?? null} onPick={put} />
      {slider && move && (
        <>
          <Name kind="sliders" slot={slider.slot} name={slider.name} otherwise={name} />
          <Ends move={move} />
          {formula && <p className="tag-note">A formula has no number to move</p>}
          <button type="button" className="take-off" onClick={() => (newGesture(), edit(takeOffSlider(getState().program, { block, index })))}>
            Take off
          </button>
        </>
      )}
    </Tag>
  )
}

export function PadTag(on: { block: string } | { show: OutputId }) {
  const flip: Flip = 'show' in on ? { show: on.show } : { block: on.block }
  const pad = useStore((s) => padWith(s.program, flip))
  const name = useStore((s) => (pad ? padName(s.program, pad) : ''))
  const put = (slot: number) => {
    newGesture()
    edit(putOnPad(getState().program, flip, slot))
  }
  return (
    <Tag kind="pad" slot={pad?.slot ?? null} label={pad ? `Pad ${pad.slot} ${name}` : 'Put on a pad'} onPut={() => put(freeSlot(getState().program.board.pads) ?? 0)}>
      <Slots kind="pad" slot={pad?.slot ?? null} onPick={put} />
      {pad && (
        <>
          <Name kind="pads" slot={pad.slot} name={pad.name} otherwise={name} />
          <button type="button" className="take-off" onClick={() => (newGesture(), edit(takeOffPad(getState().program, flip)))}>
            Take off
          </button>
        </>
      )}
    </Tag>
  )
}

interface TagProps {
  kind: 'slider' | 'pad'
  slot: number | null
  label: string
  stuck?: boolean
  onPut: () => void
  children: ReactNode
}

function Tag({ kind, slot, label, stuck = false, onPut, children }: TagProps) {
  const [open, setOpen] = useState(false)
  const full = useStore((s) => (kind === 'slider' ? s.program.board.sliders : s.program.board.pads).length === CONTROLS)
  return (
    // The mark sits on things that are dragged and selected, and is not part of them.
    <span className="tag-place" onPointerDown={(event) => event.stopPropagation()}>
      <button
        type="button"
        className={`tag ${kind}${slot === null ? '' : ' on'}${stuck ? ' stuck' : ''}`}
        aria-label={label}
        title={label}
        aria-expanded={open}
        onClick={() => {
          // One click is enough. With every control in use, the menu asks which one to share.
          if (slot === null && !full) onPut()
          setOpen(!open)
        }}
      >
        {slot ?? <Icon kind={kind} />}
      </button>
      {open && (
        <Menu label={label} onClose={() => setOpen(false)}>
          {children}
        </Menu>
      )}
    </span>
  )
}

const Icon = ({ kind }: { kind: 'slider' | 'pad' }) => (
  <svg viewBox="0 0 12 12" aria-hidden="true">
    {kind === 'slider' ? (
      <>
        <path d="M0 6h12" />
        <circle cx="8" cy="6" r="2" />
      </>
    ) : (
      <path d="M2 2h8v8H2z" />
    )}
  </svg>
)

const MENU_WIDTH = 236

/** Opens beside the mark it stands after. */
function Menu({ label, onClose, children }: { label: string; onClose: () => void; children: ReactNode }) {
  const menu = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const element = menu.current
    const mark = element?.previousElementSibling
    if (!element || !mark) return
    element.showPopover()
    const at = mark.getBoundingClientRect()
    const { height } = element.getBoundingClientRect()
    // Beside the whole stack, so the other marks stay in sight.
    const edge = Math.max(at.right, mark.closest('.output-stack')?.getBoundingClientRect().right ?? 0)
    element.style.left = `${Math.min(edge + 8, window.innerWidth - MENU_WIDTH - 8)}px`
    element.style.top = `${Math.max(8, Math.min(at.top - 8, window.innerHeight - height - 8))}px`
  }, [])
  return (
    <div ref={menu} popover="auto" className="tag-menu" role="dialog" aria-label={label} style={{ width: MENU_WIDTH }} onToggle={(event) => event.newState === 'closed' && onClose()} onKeyDown={(event) => event.stopPropagation()}>
      {children}
    </div>
  )
}

/** All eight places. Those in use say whose they are, and share. */
function Slots({ kind, slot, onPick }: { kind: 'slider' | 'pad'; slot: number | null; onPick: (slot: number) => void }) {
  const program = useStore((s) => s.program)
  const names = new Map<number, string>(kind === 'slider' ? program.board.sliders.map((s) => [s.slot, sliderName(program, s)]) : program.board.pads.map((p) => [p.slot, padName(program, p)]))
  return (
    <div className="tag-slots" role="group" aria-label={kind === 'slider' ? 'Slider' : 'Pad'}>
      {Array.from({ length: CONTROLS }, (_, i) => i + 1).map((n) => (
        <button key={n} type="button" aria-pressed={n === slot} className={names.has(n) ? 'used' : ''} title={names.get(n)} onClick={() => n !== slot && onPick(n)}>
          {n}
        </button>
      ))}
    </div>
  )
}

function Name({ kind, slot, name, otherwise }: { kind: 'sliders' | 'pads'; slot: number; name: string; otherwise: string }) {
  return (
    <input
      key={slot}
      className="tag-name"
      aria-label="Name"
      placeholder={otherwise}
      defaultValue={name}
      maxLength={24}
      spellCheck={false}
      onFocus={newGesture}
      onChange={(event) => edit(nameControl(getState().program, kind, slot, event.target.value), 'name')}
      onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.closest<HTMLElement>('[popover]')?.hidePopover()}
    />
  )
}

/** The slider's two ends for this number. The picture shows the end that is being set. */
function Ends({ move }: { move: Move }) {
  const program = useStore((s) => s.program)
  const [shown, setShown] = useState<'low' | 'high' | null>(null)
  const { block, index } = move
  useEffect(() => {
    if (!shown) return
    const slider = sliderWith(program, block, index)
    if (!slider) return
    setState({ preview: withNumbers(program, new Map(slider.moves.map((m) => [`${m.block}.${m.index}`, m[shown]]))) })
    return () => setState({ preview: null })
  }, [shown, program, block, index])
  const { range } = lookAt(program, move)
  return (
    <div className="tag-ends">
      {(['low', 'high'] as const).map((end) => (
        <div key={end} onFocus={() => setShown(end)} onBlur={() => setShown(null)}>
          <NumberField label={end} value={move[end]} range={range} onChange={(value) => edit(setEnds(getState().program, { block, index }, { [end]: value }), `end.${block}.${index}.${end}`)} />
        </div>
      ))}
    </div>
  )
}
