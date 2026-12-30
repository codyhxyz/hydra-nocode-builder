// A number that is dragged. Up and right raise it, down and left lower it. A click types instead.
import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import type { Range } from '../core/looks.ts'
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

/** Pixels of dragging that cover a number's whole range. */
const TRAVEL = 260

const decimals = (step: number): number => (step >= 1 ? 0 : Math.ceil(-Math.log10(step) - 1e-9))
const snap = (value: number, step: number): number => tidy(Number((Math.round(value / step) * step).toFixed(decimals(step))))

export function NumberField({ label, value, range, onChange, bare = false, onOpen, onClose, onRemove }: Props) {
  /** `fresh` text replaces the number, otherwise the number is there to be edited and starts selected. */
  const [typing, setTyping] = useState<{ text: string; fresh: boolean } | null>(null)
  const drag = useRef<{ x: number; y: number; raw: number; moved: boolean } | null>(null)
  const span = range.max - range.min

  const down = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || typing !== null) return
    event.stopPropagation()
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { x: event.clientX, y: event.clientY, raw: value, moved: false }
  }
  const move = (event: PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (!d) return
    const by = event.clientX - d.x - (event.clientY - d.y)
    if (!d.moved) {
      if (Math.abs(by) < 3) return
      d.moved = true
      newGesture()
    }
    const pace = event.altKey ? 0.1 : event.shiftKey ? 4 : 1
    d.x = event.clientX
    d.y = event.clientY
    d.raw += (by / TRAVEL) * span * pace
    const next = snap(d.raw, event.altKey ? range.step / 10 : range.step)
    if (next !== value) onChange(next)
  }
  const up = () => {
    const d = drag.current
    drag.current = null
    if (d && !d.moved) open(String(tidy(value)))
  }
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

  const fill = Math.min(1, Math.max(0, (value - range.min) / span))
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
      onPointerCancel={() => (drag.current = null)}
      onKeyDown={keys}
      onFocus={newGesture}
      ref={(element) => {
        if (!element) return
        // Sideways two-finger scrolling over a number turns it. React's own wheel events cannot stop the page.
        let raw = 0
        const wheel = (event: WheelEvent) => {
          if (Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return
          event.preventDefault()
          event.stopPropagation()
          raw += (event.deltaX / TRAVEL) * span * 0.5
          const next = snap(value + raw, range.step)
          if (next === value) return
          raw = 0
          onChange(next)
        }
        element.addEventListener('wheel', wheel, { passive: false })
        return () => element.removeEventListener('wheel', wheel)
      }}
    >
      {!bare && <span className="number-label">{label}</span>}
      {typing === null ? (
        <span className="number-value">{tidy(value)}</span>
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
