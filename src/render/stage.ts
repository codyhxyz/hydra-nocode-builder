// The big picture: hydra-synth drawing the current program.
import Hydra from 'hydra-synth'
import type { HydraPass } from 'hydra-synth'
import type { FormulaEnv } from '../core/formula.ts'
import { OUTPUTS, SOURCES, type Chain, type OutputId, type Program, type TextureId, type Value } from '../core/program.ts'
import { buildChain, liveSlots, shapeOf, slotsOf } from './build.ts'

export const newHydra = (canvas: HTMLCanvasElement): Hydra =>
  new Hydra({ canvas, makeGlobal: false, autoLoop: false, detectAudio: false, enableStreamCapture: false })

const SILENCE = [0, 0, 0, 0]
/** Shaders kept per stage. Enough for every way eight pads usually combine. */
const KEPT = 300

/** A shader for one shape on one output, with the numbers it reads. */
interface Drawing {
  draw: (props: object) => void
  values: { current: Value[] }
}
/** A shader the graphics card is still working on, out of the way of the picture. */
interface Compiling {
  key: string
  program: WebGLProgram
  finish: () => Drawing
}

export class Stage {
  readonly hydra: Hydra
  /** What moving numbers read. The pointer is measured across the picture, as Hydra measures it across its window. */
  readonly env: FormulaEnv
  private readonly shapes: Partial<Record<OutputId, string>> = {}
  private readonly values = Object.fromEntries(OUTPUTS.map((out) => [out, { current: [] as Value[] }])) as Record<OutputId, { current: Value[] }>
  private program: Program | null = null
  private readonly gl: WebGLRenderingContext
  private readonly parallel: { COMPLETION_STATUS_KHR: number } | null
  private readonly drawings = new Map<string, Drawing>()
  private upcoming: Iterator<Program> | null = null
  private next: Program | null = null
  private compiling: Compiling | null = null

  constructor(canvas: HTMLCanvasElement) {
    const hydra = newHydra(canvas)
    this.hydra = hydra
    this.gl = hydra.regl._gl
    this.parallel = this.gl.getExtension('KHR_parallel_shader_compile') as { COMPLETION_STATUS_KHR: number } | null
    this.env = {
      get time() {
        return hydra.synth.time
      },
      get bpm() {
        return hydra.synth.bpm
      },
      get fft() {
        return hydra.synth.a?.fft ?? SILENCE
      },
      width: canvas.width,
      height: canvas.height,
      mouse: { x: canvas.width / 2, y: canvas.height / 2 },
    }
  }

  private texture(id: TextureId) {
    const texture = this.hydra.o[OUTPUTS.indexOf(id as OutputId)] ?? this.hydra.s[SOURCES.indexOf(id as never)]
    if (!texture) throw new Error(`no texture ${id}`)
    return texture
  }

  private output(out: OutputId) {
    const output = this.hydra.o[OUTPUTS.indexOf(out)]
    if (!output) throw new Error(`no output ${out}`)
    return output
  }

  /** A chain as Hydra's own shader text and inputs, reading its numbers from `values`. */
  private passes(chain: Chain | undefined, values: { current: Value[] }): HydraPass[] {
    const { generators } = this.hydra.generator
    const built = chain ? buildChain(chain, generators, (id) => this.texture(id), liveSlots(values, this.env)) : generators.solid?.(0, 0, 0, 0)
    if (!built) throw new Error('hydra-synth has no solid()')
    return built.glsl()
  }

  /** Has Hydra turn passes into its draw call for an output, and leaves the output drawing what it drew. */
  private drawing(out: OutputId, passes: HydraPass[], values: { current: Value[] }): Drawing {
    const output = this.output(out)
    const before = output.draw
    try {
      output.render(passes)
      return { draw: output.draw, values }
    } finally {
      output.draw = before
    }
  }

  private keep(key: string, drawing: Drawing): void {
    this.drawings.set(key, drawing)
    if (this.drawings.size > KEPT) this.drawings.delete(this.drawings.keys().next().value as string)
  }

  /** Shows a program. Throws when the graphics card refuses its shader, and keeps the picture it had. */
  show(program: Program): void {
    if (program === this.program) return
    for (const out of OUTPUTS) {
      const chain = program.outputs[out]
      const shape = chain ? shapeOf(chain) : undefined
      const slots = chain ? slotsOf(chain) : []
      if (shape === this.shapes[out]) {
        this.values[out].current = slots
        continue
      }
      const key = keyOf(out, shape)
      let drawing = this.drawings.get(key)
      if (!drawing) {
        const values = { current: slots }
        drawing = this.drawing(out, this.passes(chain, values), values)
        this.keep(key, drawing)
      }
      drawing.values.current = slots
      this.output(out).draw = drawing.draw
      this.values[out] = drawing.values
      this.shapes[out] = shape
    }
    const { synth } = this.hydra
    synth.speed = program.speed
    synth.bpm = program.bpm
    synth.render(program.shown === 'all' ? undefined : this.hydra.o[OUTPUTS.indexOf(program.shown)])
    this.program = program
  }

  /**
   * Programs that may be shown next, most likely first. `warm` gets their shaders ready, so that
   * showing one does not stop the picture: compiling a shader can take a tenth of a second.
   */
  expect(programs: Iterable<Program>): void {
    this.upcoming = programs[Symbol.iterator]()
    this.next = null
  }

  /** Does a little of the work for `expect`. Called once a frame, and never waits for the graphics card. */
  warm(): void {
    const { gl } = this
    if (this.compiling) {
      const { key, program, finish } = this.compiling
      // Without the extension there is no asking, and the next line waits for the shader instead.
      if (this.parallel && !gl.getProgramParameter(program, this.parallel.COMPLETION_STATUS_KHR)) return
      this.compiling = null
      if (!this.drawings.has(key)) this.keep(key, finish())
      gl.deleteProgram(program)
      return
    }
    for (;;) {
      this.next ??= (this.upcoming?.next().value as Program | undefined) ?? null
      if (!this.next || this.begin(this.next)) return
      this.next = null
    }
  }

  /** Starts compiling the first shader of a program that is not there yet. False when it has them all. */
  private begin(program: Program): boolean {
    for (const out of OUTPUTS) {
      const chain = program.outputs[out]
      if (!chain) continue
      const key = keyOf(out, shapeOf(chain))
      if (this.drawings.has(key)) continue
      const values = { current: slotsOf(chain) }
      const passes = this.passes(chain, values)
      const [pass] = passes
      if (!pass) throw new Error(`${out} has nothing to draw`)
      // The browser keeps what it compiled by its text, so when regl asks for the same text it is there.
      this.compiling = { key, program: compile(this.gl, this.output(out).vert, pass.frag), finish: () => this.drawing(out, passes, values) }
      return true
    }
    return false
  }

  /** Draws an output that is not on screen into `into`. The next `tick` paints over the canvas again. */
  copyHidden(out: OutputId, into: CanvasRenderingContext2D): void {
    const output = this.hydra.o[OUTPUTS.indexOf(out)]
    if (!output) throw new Error(`no output ${out}`)
    this.hydra.renderFbo({ tex0: output.getCurrent(), resolution: [this.hydra.canvas.width, this.hydra.canvas.height] })
    this.copyShown(into)
  }

  copyShown(into: CanvasRenderingContext2D): void {
    into.drawImage(this.hydra.canvas, 0, 0, into.canvas.width, into.canvas.height)
  }

  /** Moves the clock, to put a beat where a person taps it. */
  shift(seconds: number): void {
    this.hydra.synth.time += seconds
  }

  tick(milliseconds: number): void {
    this.hydra.tick(milliseconds)
  }

  resize(width: number, height: number): void {
    if (this.hydra.canvas.width === width && this.hydra.canvas.height === height) return
    this.hydra.setResolution(width, height)
    this.env.width = width
    this.env.height = height
  }

  /** The pointer's place as a share of the picture. */
  point(x: number, y: number): void {
    this.env.mouse.x = x * this.env.width
    this.env.mouse.y = y * this.env.height
  }
}

const keyOf = (out: OutputId, shape: string | undefined): string => `${out} ${shape ?? ''}`

/** Starts compiling and returns at once. */
function compile(gl: WebGLRenderingContext, vert: string, frag: string): WebGLProgram {
  const program = gl.createProgram()
  for (const [type, text] of [
    [gl.VERTEX_SHADER, vert],
    [gl.FRAGMENT_SHADER, frag],
  ] as const) {
    const shader = gl.createShader(type)
    if (!shader) throw new Error('the graphics card is gone')
    gl.shaderSource(shader, text)
    gl.compileShader(shader)
    gl.attachShader(program, shader)
    gl.deleteShader(shader)
  }
  gl.linkProgram(program)
  return program
}
