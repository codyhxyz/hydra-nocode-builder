// The outline of a block. Its edges say what fits: a source has a round top because nothing goes
// above it, transforms have a notch above and a tab below, blend and modulate blocks have a mouth.
import { useEffect, useRef, type RefObject } from 'react'

export type Form = 'source' | 'transform' | 'holder' | 'base'

const CORNER = 4
const ROUND = 15
const TAB = { x: 20, width: 20, depth: 5, slope: 2 }
/** Distance from a block's left edge to its mouth. The stylesheet indents by the same amount. */
const SPINE = 14

const tabRight = `l${TAB.slope} ${TAB.depth}h${TAB.width - 2 * TAB.slope}l${TAB.slope} ${-TAB.depth}`
const tabLeft = `l${-TAB.slope} ${TAB.depth}h${-(TAB.width - 2 * TAB.slope)}l${-TAB.slope} ${-TAB.depth}`

function path(form: Form, width: number, height: number, mouth: { top: number; bottom: number } | null): string {
  const [left, top, right, bottom] = [1, 1, width - 1, height - 1]
  const r = CORNER
  const upper = form === 'source' ? Math.min(ROUND, height / 2) : r
  const lower = form === 'base' ? Math.min(ROUND, height / 2) : r
  let d = `M${left} ${top + upper}a${upper} ${upper} 0 0 1 ${upper} ${-upper}`
  if (form !== 'source') d += `H${TAB.x}${tabRight}`
  d += `H${right - upper}a${upper} ${upper} 0 0 1 ${upper} ${upper}`
  if (mouth) {
    d += `V${mouth.top - r}a${r} ${r} 0 0 1 ${-r} ${r}H${SPINE + ROUND}a${ROUND} ${ROUND} 0 0 0 ${-ROUND} ${ROUND}`
    d += `V${mouth.bottom - r}a${r} ${r} 0 0 0 ${r} ${r}H${SPINE - 1 + TAB.x}${tabRight}H${right - r}a${r} ${r} 0 0 1 ${r} ${r}`
  }
  d += `V${bottom - lower}a${lower} ${lower} 0 0 1 ${-lower} ${lower}`
  if (form !== 'base') d += `H${TAB.x + TAB.width}${tabLeft}`
  return `${d}H${left + lower}a${lower} ${lower} 0 0 1 ${-lower} ${-lower}Z`
}

export function Outline({ form, mouth }: { form: Form; mouth?: RefObject<HTMLElement | null> }) {
  const svg = useRef<SVGSVGElement>(null)
  useEffect(() => {
    const block = svg.current?.parentElement
    if (!block) return
    const measure = () => {
      const hole = mouth?.current
      const d = path(form, block.offsetWidth, block.offsetHeight, hole ? { top: hole.offsetTop + 1, bottom: hole.offsetTop + hole.offsetHeight - 1 } : null)
      // Written straight to the paths: observers report before the frame is painted, and going
      // through React state would draw one frame with the old outline.
      for (const outline of svg.current?.children ?? []) outline.setAttribute('d', d)
    }
    const observer = new ResizeObserver(measure)
    observer.observe(block)
    if (mouth?.current) observer.observe(mouth.current)
    return () => observer.disconnect()
  }, [form, mouth])
  return (
    <svg className="outline" ref={svg} aria-hidden="true">
      <path className="halo" />
      <path className="shape" />
    </svg>
  )
}
