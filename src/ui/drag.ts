// Picking blocks up and putting them down with the pointer. The page's layout says where things
// fit: elements carry data attributes, and the nearest one that takes the payload wins.
import type { PointerEvent as ReactPointerEvent } from 'react'
import { fits, remove, type Payload, type Target } from '../core/edit.ts'
import type { OutputId, Program } from '../core/program.ts'
import { commitDrop, dropped, removeBlock, removeBlocks, shownChain, takeMoverOut } from './actions.ts'
import { getState, setState, type Drag } from './store.ts'

const THRESHOLD = 5
/** How far from a gap a block still snaps in. */
const REACH = 72

/** Where the carried block is drawn. Read by the ghost each move, without going through React. */
export const carried = { x: 0, y: 0, moved: null as (() => void) | null }

interface Pickup {
  payload: Payload
  from: string | null
  /** Pointer position inside the block when it was picked up. */
  offset: { x: number; y: number }
}

/**
 * Starts watching a press. It becomes a drag after a few pixels, and `onClick` runs when it does not.
 * `make` is called once, when the drag starts.
 */
export function press(event: ReactPointerEvent, make: () => Pickup, onClick?: () => void): void {
  if (event.button !== 0) return
  const { clientX: startX, clientY: startY, pointerId } = event
  let pickup: Pickup | null = null

  const move = (e: PointerEvent) => {
    if (e.pointerId !== pointerId) return
    if (!pickup) {
      if (Math.hypot(e.clientX - startX, e.clientY - startY) < THRESHOLD) return
      pickup = make()
      document.body.classList.add('carrying')
    }
    carried.x = e.clientX - pickup.offset.x
    carried.y = e.clientY - pickup.offset.y
    carried.moved?.()
    aim(pickup, e.clientX, e.clientY)
  }
  const end = () => {
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
    window.removeEventListener('pointercancel', cancel)
    window.removeEventListener('keydown', escape, true)
    document.body.classList.remove('carrying')
  }
  const cancel = () => {
    end()
    if (pickup) setState({ drag: null, preview: null })
  }
  const escape = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return
    e.stopPropagation()
    cancel()
  }
  const up = (e: PointerEvent) => {
    if (e.pointerId !== pointerId) return
    end()
    if (!pickup) return onClick?.()
    const { drag } = getState()
    const { payload, from } = pickup
    if (drag?.trash && (from || (payload.kind === 'mover' && payload.origin))) {
      setState({ drag: null, preview: null })
      if (payload.kind === 'transforms' && payload.blocks.length > 1) removeBlocks(payload.blocks.map((b) => b.id))
      else if (from) removeBlock(from)
      else if (payload.kind === 'mover' && payload.origin) takeMoverOut(payload.origin.block, payload.origin.index)
    } else if (drag?.target) commitDrop(pickup.payload, drag.target, pickup.from)
    else setState({ drag: null, preview: null })
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
  window.addEventListener('pointercancel', cancel)
  window.addEventListener('keydown', escape, true)
}

const same = (a: Target | null, b: Target | null): boolean => JSON.stringify(a) === JSON.stringify(b)

function aim(pickup: Pickup, x: number, y: number): void {
  const { program, drag } = getState()
  const trash = document.elementsFromPoint(x, y).some((el) => el.closest('[data-palette]'))
  const target = trash ? null : findTarget(pickup, x, y)
  if (drag && drag.trash === trash && same(drag.target, target)) return
  const next: Drag = { payload: pickup.payload, from: pickup.from, target, trash }
  // The picture already shows what letting go would do.
  const preview = target ? dropped(program, pickup.payload, target, pickup.from) : trash ? withoutCarried(program, pickup) : null
  setState({ drag: next, preview })
}

function withoutCarried(program: Program, { payload, from }: Pickup): Program | null {
  if (!from) return null
  return payload.kind === 'transforms' ? payload.blocks.reduce((left, block) => remove(left, block.id), program) : remove(program, from)
}

/** What is being carried, where it still lies in the stacks. A source carries its whole stack. */
function origin(from: string | null): HTMLElement | null {
  const block = from ? document.querySelector<HTMLElement>(`[data-stacks] [data-block="${from}"]`) : null
  return block?.matches('.source') ? block.closest<HTMLElement>('[data-stack]') : block
}

const inStacks = (selector: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(`[data-stacks] ${selector}`)]

const inside = (rect: DOMRect, x: number, y: number): boolean => x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom
const outside = (value: number, low: number, high: number): number => Math.max(low - value, 0, value - high)

function findTarget({ payload, from }: Pickup, x: number, y: number): Target | null {
  const { program } = getState()
  const accept = (target: Target): Target | null => (fits(program, payload, target) ? target : null)
  const overWorkspace = document.elementsFromPoint(x, y).some((el) => el.closest('[data-stacks]'))

  if (payload.kind === 'mover') return nearestSlot(x, y)

  if (payload.kind === 'transforms') {
    let best: Target | null = null
    let distance = REACH
    const carriedBlock = origin(from)
    for (const el of inStacks('[data-block]')) {
      const { block, chain } = el.dataset
      if (!block || !chain) continue
      // The carried block itself still marks its own place, so it can be put back.
      if (el !== carriedBlock && carriedBlock?.contains(el)) continue
      const rect = el.getBoundingClientRect()
      const away = Math.hypot(outside(x, rect.left, rect.right), carried.y - rect.bottom) + Math.abs(carried.x - rect.left) * 0.35
      if (away < distance) [best, distance] = [{ kind: 'gap', chain, after: block }, away]
    }
    if (best) return accept(best)
    // An effect let go over the picture goes to the end of the stack that is on screen.
    if (from || overWorkspace) return null
    const shown = shownChain(program)
    return accept({ kind: 'gap', chain: shown.id, after: (shown.transforms.at(-1) ?? shown.source).id })
  }

  const carriedStack = origin(from)
  if (carriedStack && inside(carriedStack.getBoundingClientRect(), x, y)) return null
  for (const el of inStacks('[data-mouth]')) if (el.dataset.mouth && inside(el.getBoundingClientRect(), x, y)) return accept({ kind: 'mouth', block: el.dataset.mouth })
  const output = inStacks('[data-new-stack]').find((el) => inside(el.getBoundingClientRect(), x, y))
  if (output) return accept({ kind: 'output', output: output.dataset.newStack as OutputId })
  // The innermost stack under the pointer gets the new source.
  const stack = inStacks('[data-stack]').filter((el) => inside(el.getBoundingClientRect(), x, y)).at(-1)
  if (stack?.dataset.stack) return accept({ kind: 'source', chain: stack.dataset.stack })
  if (from || overWorkspace) return null
  return accept({ kind: 'source', chain: shownChain(program).id })
}

function nearestSlot(x: number, y: number): Target | null {
  let best: Target | null = null
  let distance = 40
  for (const el of inStacks('[data-slot]')) {
    const rect = el.getBoundingClientRect()
    const away = Math.hypot(outside(x, rect.left, rect.right), outside(y, rect.top, rect.bottom))
    const [block, index] = el.dataset.slot?.split(':') ?? []
    if (block && away < distance) [best, distance] = [{ kind: 'slot', block, index: Number(index) }, away]
  }
  return best
}
