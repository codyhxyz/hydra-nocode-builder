// A number that is dragged or swiped sideways. Its box is the axis: from the left edge to the right
// is from the lowest to the highest, so the bar moves exactly as far as the hand. A click types instead.
import { useEffect, useEffectEvent, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { WheelGestures, type WheelEventState } from 'wheel-gestures'
import type { Range } from '../core/looks.ts'
import { clamp } from '../core/play.ts'
import { tidy } from '../core/program.ts'
import { newGesture } from './store.ts'

interface Props {
  label: string
  value: number
  range: Range
  onChange: (value: number) => void
  /** Hides the label on screen where the surroundings already say it. */
  bare?: boolean
  /** Called on a plain click, before typing starts. */
  onOpen?: () => void
  /** Called when typing ends. */
  onClose?: () => void
  /** Backspace on the closed field. */
  onRemove?: () => void
}

/** Pixels before a press is a drag, or a swipe goes one way. */
const SLACK = 3

/** From where to where a number can be moved: its useful span, and out to where it stands if that is further. */
const axisOf = ({ min, max }: Range, value: number) => ({ min: Math.min(min, value), max: Math.max(max, value) })

const decimals = (step: number): number => (step >= 1 ? 0 : Math.ceil(-Math.log10(step) - 1e-9))
const snap = (value: number, step: number): number => tidy(Number((Math.round(value / step) * step).toFixed(decimals(step))))

/** Characters of the longest number on an axis. */
const longest = ({ min, max, step }: Range): number => Math.max(...[min, max].map((n) => n.toFixed(decimals(step)).length))

/** One drag or swipe, from its start to its end. */
interface Hand {
  min: number
  max: number
  /** The width of the axis on screen, in pixels. */
  width: number
  /** Where the hand is on the axis. */
  at: number
  value: number
}

export function NumberField({ label, value, range, onChange, bare = false, onOpen, onClose, onRemove }: Props) {
  /** `fresh` text replaces the number, otherwise the number is there to be edited and starts selected. */
  const [typing, setTyping] = useState<{ text: string; fresh: boolean } | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const press = useRef<{ x: number; y: number; moved: 'no' | 'across' | 'down' } | null>(null)
  const hand = useRef<Hand | null>(null)
  /** Held while a hand moves the number. Otherwise a number far out would shrink the axis as it comes back. */
  const [held, setHeld] = useState<{ min: number; max: number; room: number } | null>(null)

  const take = () => {
    // A number inside a mover has no bar of its own. The mover's box is its axis.
    const width = (bare ? box.current?.closest('[data-mover]') : box.current)?.getBoundingClientRect().width
    if (!width) throw new Error(`${label} has no width`)
    const axis = axisOf(range, value)
    newGesture()
    hand.current = { ...axis, width, at: value, value }
    setHeld({ ...axis, room: String(tidy(value)).length })
  }
  /** `past` keeps count of a hand that goes past an end, so that the number waits for it to come back. */
  const moveBy = (pixels: number, step: number, past: boolean) => {
    const h = hand.current
    if (!h) return
    h.at += (pixels / h.width) * (h.max - h.min)
    if (!past) h.at = clamp(h.at, h.min, h.max)
    const next = tidy(clamp(snap(h.at, step), h.min, h.max))
    if (next === h.value) return
    h.value = next
    onChange(next)
  }
  const letGo = () => {
    hand.current = null
    setHeld(null)
  }

  const down = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || typing !== null) return
    event.stopPropagation()
    event.currentTarget.setPointerCapture(event.pointerId)
    press.current = { x: event.clientX, y: event.clientY, moved: 'no' }
  }
  const move = (event: PointerEvent<HTMLDivElement>) => {
    const p = press.current
    if (!p || p.moved === 'down') return
    const by = event.clientX - p.x
    if (p.moved === 'no') {
      const most = Math.max(Math.abs(by), Math.abs(event.clientY - p.y))
      if (most < SLACK) return
      p.moved = Math.abs(by) === most ? 'across' : 'down'
      if (p.moved === 'down') return
      take()
    }
    p.x = event.clientX
    moveBy(by * (event.altKey ? 0.1 : event.shiftKey ? 4 : 1), event.altKey ? range.step / 10 : range.step, true)
  }
  const up = () => {
    const moved = press.current?.moved
    press.current = null
    letGo()
    if (moved === 'no') open(String(tidy(value)))
  }

  /** Whether the swipe that is under way goes across. Null until it has gone far enough to tell. */
  const across = useRef<boolean | null>(null)
  const swipe = useEffectEvent(({ isStart, isEnding, isMomentum, axisMovement: [x, y], axisDelta: [by] }: WheelEventState) => {
    if (isStart) across.current = null
    // A trackpad goes on sending movement after the fingers are gone. That is nobody's hand.
    if (isEnding || isMomentum) {
      if (hand.current && !press.current) letGo()
      return
    }
    if (across.current !== null) {
      if (across.current) moveBy(by, range.step, false)
      return
    }
    if (Math.max(Math.abs(x), Math.abs(y)) < SLACK) return
    across.current = Math.abs(x) > Math.abs(y) && typing === null && press.current === null
    if (!across.current) return
    take()
    moveBy(x, range.step, false)
  })
  useEffect(() => {
    if (!box.current) throw new Error('a number has no box')
    // Fingers that go right raise the number, the way the bar goes.
    const swipes = WheelGestures({ preventWheelAction: 'x', reverseSign: [true, true, false] })
    const quiet = swipes.on('wheel', (state) => swipe(state))
    const blind = swipes.observe(box.current)
    return () => {
      quiet()
      blind()
    }
  }, [])

  const open = (text: string, fresh = false) => {
    onOpen?.()
    setTyping({ text, fresh })
  }
  const close = (text: string | null) => {
    setTyping(null)
    onClose?.()
    if (text === null || text.trim() === '') return
    const typed = Number(text.replace(',', '.'))
    if (Number.isFinite(typed) && typed !== value) {
      newGesture()
      onChange(tidy(typed))
    }
  }

  const keys = (event: KeyboardEvent<HTMLDivElement>) => {
    if (typing !== null) return
    const by = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[event.key]
    if (by) {
      const step = range.step * (event.shiftKey ? 10 : event.altKey ? 0.1 : 1)
      onChange(snap(value + by * step, Math.min(step, range.step)))
    } else if (event.key === 'Enter') open(String(tidy(value)))
    else if (/^[\d.-]$/.test(event.key) && !event.metaKey && !event.ctrlKey) open(event.key, true)
    else if (event.key === 'Backspace' && onRemove) onRemove()
    else return
    event.preventDefault()
    event.stopPropagation()
  }

  const axis = held ?? axisOf(range, value)
  // The box keeps its width whatever number is in it. An axis must not change under the hand.
  const room = Math.max(longest(range), held?.room ?? 0)
  const fill = clamp((value - axis.min) / (axis.max - axis.min))
  return (
    <div
      className={`number${bare ? ' bare' : ''}${typing === null ? '' : ' typing'}`}
      role="spinbutton"
      aria-label={label}
      aria-valuenow={value}
      aria-valuetext={String(tidy(value))}
      tabIndex={0}
      data-number
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={() => ((press.current = null), letGo())}
      onKeyDown={keys}
      onFocus={newGesture}
      ref={box}
    >
      {!bare && <span className="number-label">{label}</span>}
      {typing === null ? (
        <span className="number-value" style={bare ? undefined : { minWidth: `${room}ch` }}>
          {tidy(value)}
        </span>
      ) : (
        <input
          className="number-input"
          autoFocus
          inputMode="decimal"
          aria-label={label}
          defaultValue={typing.text}
          onFocus={(event) => !typing.fresh && event.currentTarget.select()}
          onPointerDown={(event) => event.stopPropagation()}
          onBlur={(event) => close(event.currentTarget.value)}
          onKeyDown={(event) => {
            event.stopPropagation()
            const field = event.currentTarget.closest<HTMLElement>('[data-number]')
            if (event.key === 'Enter') event.currentTarget.blur()
            else if (event.key === 'Escape') {
              event.currentTarget.value = ''
              event.currentTarget.blur()
            } else return
            field?.focus()
          }}
        />
      )}
      <span className="number-fill" style={{ transform: `scaleX(${fill})` }} />
    </div>
  )
}
