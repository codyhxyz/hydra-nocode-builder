// Runs the picture. Lives outside React: the interface describes the program, this draws it.
import { OUTPUTS, everyBlock, type OutputId, type Program, type Value } from '../core/program.ts'
import { blockListens, evaluate } from '../core/values.ts'
import { Media } from '../render/media.ts'
import { Stage } from '../render/stage.ts'
import { Thumbs } from '../render/thumbs.ts'
import { getState, setState, subscribe } from './store.ts'

const MAX_PIXELS = 1600 * 900

const canvas = document.querySelector<HTMLCanvasElement>('#picture')
if (!canvas) throw new Error('the page has no #picture canvas')

export const stage = new Stage(canvas)
export const thumbs = new Thumbs(stage.env)
export const media = new Media(stage.hydra, [thumbs.hydra], (states) => setState({ media: states }))

function fit(): void {
  const { innerWidth: width, innerHeight: height } = window
  const scale = Math.min(1, Math.sqrt(MAX_PIXELS / (width * height)))
  stage.resize(Math.round(width * scale), Math.round(height * scale))
}

let followed: Program | null = null
function follow(): void {
  const { program, preview, problem } = getState()
  const next = preview ?? program
  if (next === followed) return
  followed = next
  try {
    stage.show(next)
    if (problem) setState({ problem: null })
  } catch (error) {
    setState({ problem: error instanceof Error ? error.message : String(error) })
  }
  // A preview may hold a camera that was never dropped, so only the real program starts anything.
  media.follow(program, [...everyBlock(program)].some(blockListens))
}

/** Things that redraw with the picture, such as the needles on moving numbers. */
export const eachFrame = new Set<() => void>()
export const now = (value: Value, time = stage.env.time): number => evaluate(value, { ...stage.env, time })

let last: number | null = null
let frame = 0
function loop(at: number): void {
  // The first frame starts the clock. After a pause, such as a hidden tab, time goes on where it was.
  const elapsed = last === null ? 0 : Math.min(at - last, 100)
  last = at
  frame++
  const { uiHidden } = getState()
  const shown = followed?.shown ?? 'o0'
  const hidden: OutputId[] = uiHidden ? [] : OUTPUTS.filter((out) => out !== shown && followed?.outputs[out])
  if (frame % 2 === 0)
    for (const out of hidden) {
      stage.copyHidden(out, thumbs.copyOf(out))
      thumbs.copied(out)
    }
  stage.tick(elapsed)
  if (!uiHidden) {
    if (shown !== 'all') {
      stage.copyShown(thumbs.copyOf(shown))
      thumbs.copied(shown)
    }
    if (frame % 4 === 0) for (const source of thumbs.hydra.s) source.tick(stage.env.time)
    try {
      thumbs.tick()
    } catch (error) {
      setState({ problem: error instanceof Error ? error.message : String(error) })
    }
  }
  // Also while the blocks are hidden: saving takes its picture here.
  for (const draw of eachFrame) draw()
  requestAnimationFrame(loop)
}

export function start(): void {
  fit()
  window.addEventListener('resize', fit)
  window.addEventListener('pointermove', (event) => stage.point(event.clientX / window.innerWidth, event.clientY / window.innerHeight))
  subscribe(follow)
  follow()
  requestAnimationFrame(loop)
}

/** The picture as it is on the next frame, scaled down. */
export function snapshot(width: number): Promise<string> {
  return new Promise((resolve) => {
    const take = () => {
      eachFrame.delete(take)
      const small = document.createElement('canvas')
      small.width = width
      small.height = Math.round((width * stage.hydra.canvas.height) / stage.hydra.canvas.width)
      const context = small.getContext('2d')
      if (!context) throw new Error('this browser has no 2D canvas')
      stage.copyShown(context)
      resolve(small.toDataURL('image/jpeg', 0.8))
    }
    eachFrame.add(take)
  })
}
