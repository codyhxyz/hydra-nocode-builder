// Small live pictures: every palette tile and every step of a stack. One hidden canvas is split
// into cells, a few cells are redrawn per frame, and each is copied to where it is shown.
import type Hydra from 'hydra-synth'
import type { HydraTexture } from 'hydra-synth'
import type { DrawCommand, Texture2D } from 'regl'
import type { FormulaEnv } from '../core/formula.ts'
import { OUTPUTS, SOURCES, type Chain, type OutputId, type TextureId, type Value } from '../core/program.ts'
import { buildChain, liveSlots, shapeOf, slotsOf } from './build.ts'
import { newHydra } from './stage.ts'

export const CELL = { width: 192, height: 108 }
const COLUMNS = 4
const ROWS = 2
const SHAPES_KEPT = 400

interface Thumb {
  context: CanvasRenderingContext2D
  shape: string
  chain: Chain
  slots: Value[]
  output: OutputId
  visible: boolean
}

const HYDRA_ST = 'vec2 st = gl_FragCoord.xy/resolution.xy;'
/** Hydra's shaders assume they fill the canvas. This shifts them into their cell. */
function intoCell(frag: string): string {
  if (frag.split(HYDRA_ST).length !== 2) throw new Error('hydra-synth writes its shaders differently now')
  return frag.replace(HYDRA_ST, 'vec2 st = (gl_FragCoord.xy - cell)/resolution.xy;').replace('uniform float time;', 'uniform float time;\n  uniform vec2 cell;')
}

export class Thumbs {
  readonly hydra: Hydra
  private readonly thumbs = new Map<HTMLCanvasElement, Thumb>()
  /** Null marks a shape the graphics card refused, so it is reported once and not retried every frame. */
  private readonly commands = new Map<string, DrawCommand | null>()
  private readonly copies: Record<OutputId, { context: CanvasRenderingContext2D; texture: Texture2D }>
  private readonly active: { current: Value[]; output: OutputId } = { current: [], output: 'o0' }
  private readonly env: FormulaEnv
  private readonly watcher: IntersectionObserver
  private queue: Thumb[] = []

  constructor(env: FormulaEnv) {
    this.env = env
    const canvas = document.createElement('canvas')
    canvas.width = CELL.width * COLUMNS
    canvas.height = CELL.height * ROWS
    this.hydra = newHydra(canvas)
    const { regl } = this.hydra
    this.copies = Object.fromEntries(
      OUTPUTS.map((out) => {
        const copy = document.createElement('canvas')
        copy.width = CELL.width * 2
        copy.height = CELL.height * 2
        const context = copy.getContext('2d', { alpha: false })
        if (!context) throw new Error('this browser has no 2D canvas')
        return [out, { context, texture: regl.texture({ data: copy, min: 'linear', mag: 'linear' }) }]
      }),
    ) as Record<OutputId, { context: CanvasRenderingContext2D; texture: Texture2D }>
    this.watcher = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const thumb = this.thumbs.get(entry.target as HTMLCanvasElement)
          if (thumb) thumb.visible = entry.isIntersecting
        }
      },
      { rootMargin: '80px' },
    )
  }

  /** Where the big picture leaves small copies of its outputs, for `src(o0)` and the palette. */
  copyOf(out: OutputId): CanvasRenderingContext2D {
    return this.copies[out].context
  }

  copied(out: OutputId): void {
    const { context, texture } = this.copies[out]
    texture.subimage(context.canvas)
  }

  private texture(id: TextureId): HydraTexture {
    if (id in this.copies) {
      const { texture } = this.copies[id as OutputId]
      return { getTexture: () => texture }
    }
    const source = this.hydra.s[SOURCES.indexOf(id as never)]
    if (!source) throw new Error(`no texture ${id}`)
    return source
  }

  /** Keeps `canvas` showing `chain` as it runs. Call again when the chain changes. */
  set(canvas: HTMLCanvasElement, chain: Chain, output: OutputId): void {
    const thumb = this.thumbs.get(canvas)
    if (thumb) {
      if (thumb.chain !== chain) Object.assign(thumb, { chain, shape: shapeOf(chain), slots: slotsOf(chain) })
      thumb.output = output
      return
    }
    canvas.width = CELL.width
    canvas.height = CELL.height
    const context = canvas.getContext('2d', { alpha: false })
    if (!context) throw new Error('this browser has no 2D canvas')
    // Hydra's textures are upside down until they reach the screen.
    context.setTransform(1, 0, 0, -1, 0, CELL.height)
    this.thumbs.set(canvas, { context, chain, shape: shapeOf(chain), slots: slotsOf(chain), output, visible: false })
    this.watcher.observe(canvas)
  }

  forget(canvas: HTMLCanvasElement): void {
    this.watcher.unobserve(canvas)
    this.thumbs.delete(canvas)
  }

  private compile(chain: Chain): DrawCommand {
    const { regl, generator } = this.hydra
    const [pass] = buildChain(chain, generator.generators, (id) => this.texture(id), liveSlots(this.active, this.env)).glsl()
    const [output] = this.hydra.o
    if (!pass || !output) throw new Error('nothing to draw')
    return regl({
      frag: intoCell(pass.frag),
      vert: output.vert,
      attributes: output.attributes,
      uniforms: {
        ...pass.uniforms,
        cell: regl.prop<{ cell: number[] }, 'cell'>('cell'),
        prevBuffer: () => this.copies[this.active.output].texture,
      },
      count: 3,
      depth: { enable: false },
      viewport: regl.prop<{ box: object }, 'box'>('box'),
      scissor: { enable: true, box: regl.prop<{ box: object }, 'box'>('box') },
    } as never)
  }

  /** Redraws the next few thumbs. At most one new shader is compiled per call, so the picture keeps moving. */
  tick(): void {
    if (this.queue.length === 0) this.queue = [...this.thumbs.values()].filter((t) => t.visible)
    const drawn: Thumb[] = []
    let compiled = false
    while (drawn.length < COLUMNS * ROWS) {
      const thumb = this.queue.shift()
      if (!thumb) break
      if (!this.thumbs.has(thumb.context.canvas)) continue
      let command = this.commands.get(thumb.shape)
      if (command === null) continue
      if (!command) {
        if (compiled) {
          this.queue.push(thumb)
          break
        }
        compiled = true
        this.commands.set(thumb.shape, null)
        command = this.compile(thumb.chain)
        this.commands.set(thumb.shape, command)
        if (this.commands.size > SHAPES_KEPT) this.commands.delete(this.commands.keys().next().value as string)
      }
      const { x, y } = cellAt(drawn.length)
      this.active.current = thumb.slots
      this.active.output = thumb.output
      command({ time: this.env.time, bpm: this.env.bpm, resolution: [CELL.width, CELL.height], cell: [x, y], box: { x, y, ...CELL } })
      drawn.push(thumb)
    }
    const { canvas } = this.hydra
    for (const [i, { context }] of drawn.entries()) {
      const { x, y } = cellAt(i)
      // GL counts rows from the bottom, the 2D canvas from the top.
      context.drawImage(canvas, x, canvas.height - y - CELL.height, CELL.width, CELL.height, 0, 0, CELL.width, CELL.height)
    }
  }
}

const cellAt = (i: number) => ({ x: (i % COLUMNS) * CELL.width, y: Math.floor(i / COLUMNS) * CELL.height })
