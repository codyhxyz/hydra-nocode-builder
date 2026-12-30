// Keyboard shortcuts that work anywhere outside a text field.
import { CONTROLS } from '../core/board.ts'
import { duplicateBlock, nudgeBlock, removeBlock, saveSketch, toggleBlock, toggleBlocks, toggleCode, togglePerforming } from './actions.ts'
import { readPasted } from './Code.tsx'
import { stopLearning } from './midi.ts'
import { pressPad, releaseAll, releasePad, tap, undoPerformance } from './playing.ts'
import { getState, redo, setState, undo } from './store.ts'
import { surprise } from './surprise.ts'

const typing = (target: EventTarget | null): boolean => target instanceof HTMLElement && target.matches('input, textarea, select')

/** Selects the block above or below, in the order they are on screen. */
function step(by: -1 | 1): void {
  const blocks = [...document.querySelectorAll<HTMLElement>('[data-stacks] [data-block]')]
  const at = blocks.findIndex((el) => el.dataset.block === getState().selected)
  const next = at === -1 ? blocks[by === 1 ? 0 : blocks.length - 1] : blocks[at + by]
  next?.focus()
}

const withSelected = (run: (id: string) => void) => () => {
  const { selected } = getState()
  if (selected) run(selected)
}

function fullScreen(): void {
  void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen())
}

const PLAIN: Record<string, () => void> = {
  ArrowUp: () => step(-1),
  ArrowDown: () => step(1),
  ArrowRight: withSelected((id) => document.querySelector<HTMLElement>(`[data-block="${id}"] [data-number], [data-block="${id}"] [data-mover]`)?.focus()),
  Backspace: withSelected(removeBlock),
  Delete: withSelected(removeBlock),
  '/': () => document.querySelector<HTMLElement>('#search')?.focus(),
  '?': () => setState({ dialog: 'help' }),
  m: withSelected(toggleBlock),
  r: surprise,
  c: toggleCode,
  h: toggleBlocks,
  p: togglePerforming,
  f: fullScreen,
}

/** What the keys do while performing. The digits are the pads, by their place on the keyboard. */
const PERFORMING: Record<string, () => void> = {
  t: tap,
  h: toggleBlocks,
  p: togglePerforming,
  f: fullScreen,
}
const padOf = ({ code }: KeyboardEvent): number | null => {
  const slot = Number(/^(?:Digit|Numpad)(\d)$/.exec(code)?.[1] ?? 0)
  return slot >= 1 && slot <= CONTROLS ? slot : null
}
const KEY = 'key '

function performingKey(event: KeyboardEvent): void {
  if (event.metaKey || event.ctrlKey) {
    const run = { z: undoPerformance, s: () => void saveSketch() }[event.key.toLowerCase()]
    if (!run) return
    event.preventDefault()
    return run()
  }
  if (event.altKey || event.repeat) return
  if (event.key === 'Escape') {
    if (getState().uiHidden) return setState({ uiHidden: false })
    if (getState().learning) return stopLearning()
    return togglePerforming()
  }
  const slot = padOf(event)
  if (slot !== null) return pressPad(slot, KEY + event.code)
  const run = PERFORMING[event.key.toLowerCase()]
  if (!run) return
  event.preventDefault()
  run()
}

const WITH_COMMAND: Record<string, (event: KeyboardEvent) => void> = {
  z: (event) => (event.shiftKey ? redo() : undo()),
  y: redo,
  s: () => void saveSketch(),
  d: withSelected(duplicateBlock),
}

export function listen(): void {
  window.addEventListener('keydown', (event) => {
    if (typing(event.target) || getState().dialog) return
    if (getState().performing) return performingKey(event)
    if (event.metaKey || event.ctrlKey) {
      const run = WITH_COMMAND[event.key.toLowerCase()]
      if (!run) return
      event.preventDefault()
      return run(event)
    }
    if (event.key === 'Escape') {
      const block = event.target instanceof HTMLElement ? event.target.closest<HTMLElement>('[data-block]') : null
      if (getState().uiHidden) setState({ uiHidden: false })
      else if (block && block !== event.target) block.focus()
      else setState({ selected: null })
      return
    }
    if (event.altKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
      event.preventDefault()
      return withSelected((id) => nudgeBlock(id, event.key === 'ArrowUp' ? -1 : 1))()
    }
    if (event.altKey) return
    // Tiles answer to the arrow keys themselves.
    if (event.key.startsWith('Arrow') && event.target instanceof HTMLElement && event.target.closest('[data-palette]')) return
    const run = PLAIN[event.key.length === 1 ? event.key.toLowerCase() : event.key]
    if (!run) return
    event.preventDefault()
    run()
  })
  window.addEventListener('keyup', (event) => {
    const slot = padOf(event)
    if (slot !== null) releasePad(slot, KEY + event.code)
  })
  // A key let go in another window is never heard here.
  window.addEventListener('blur', () => releaseAll((by) => by.startsWith(KEY)))
  window.addEventListener('paste', (event) => {
    if (typing(event.target) || getState().performing) return
    const text = event.clipboardData?.getData('text/plain')
    if (!text?.trim()) return
    // The code field opens with the text in it, and would otherwise take the same paste again.
    event.preventDefault()
    readPasted(text)
  })
}
