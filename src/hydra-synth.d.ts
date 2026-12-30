// hydra-synth ships no types. These cover the parts this app calls, read from its 1.4.0 source.

declare module 'hydra-synth/src/glsl/glsl-functions.js' {
  export interface HydraInput {
    type: string
    name: string
    default: unknown
  }
  export interface HydraFunction {
    name: string
    type: string
    inputs: HydraInput[]
    glsl: string
  }
  export default function functions(): HydraFunction[]
}

declare module '*/hydra-synth/src/generator-factory.js' {
  import type { HydraGenerators, HydraOutput } from 'hydra-synth'
  export default class GeneratorFactory {
    constructor(options: { defaultOutput: Pick<HydraOutput, 'precision' | 'render'>; defaultUniforms: object })
    generators: HydraGenerators
  }
}

declare module '*/hydra-synth/src/lib/array-utils.js' {
  const arrays: {
    init(): void
    getValue(array: number[]): (at: { time: number; bpm: number }) => number
  }
  export default arrays
}

declare module '*/hydra-synth/src/lib/easing-functions.js' {
  const easing: Record<string, (t: number) => number>
  export default easing
}

declare module 'hydra-synth' {
  import type { Framebuffer2D, Regl } from 'regl'

  export interface HydraTexture {
    getTexture(): unknown
  }
  export type HydraArg = number | number[] | ((props: { time: number; bpm: number }) => number) | HydraChain | HydraTexture
  export interface HydraPass {
    frag: string
    uniforms: Record<string, unknown>
  }
  export interface HydraChain {
    glsl(): HydraPass[]
    [method: string]: (...args: HydraArg[]) => HydraChain
  }
  export type HydraGenerators = Record<string, (...args: HydraArg[]) => HydraChain>
  export interface HydraOutput extends HydraTexture {
    precision: string
    vert: string
    attributes: Record<string, unknown>
    fbos: Framebuffer2D[]
    render(passes: HydraPass[]): void
    /** Set by `render`, called by `tick`. */
    draw(props: object): void
    resize(width: number, height: number): void
    tick(props: object): void
    getCurrent(): Framebuffer2D
  }
  export interface HydraSource extends HydraTexture {
    tick(time: number): void
    init(options: { src: TexImageSource; dynamic?: boolean }): void
    clear(): void
  }
  export default class Hydra {
    constructor(options: {
      canvas: HTMLCanvasElement
      width?: number
      height?: number
      makeGlobal?: boolean
      autoLoop?: boolean
      detectAudio?: boolean
      enableStreamCapture?: boolean
      precision?: 'lowp' | 'mediump' | 'highp'
    })
    canvas: HTMLCanvasElement
    regl: Regl
    o: HydraOutput[]
    s: HydraSource[]
    generator: { generators: HydraGenerators }
    detectAudio: boolean
    synth: {
      time: number
      speed: number
      bpm: number
      render(output?: HydraOutput): void
      a?: { fft: number[]; hide(): void }
    }
    renderFbo(props: { tex0: Framebuffer2D; resolution: [number, number] }): void
    setResolution(width: number, height: number): void
    tick(dt: number): void
    _initAudio(): void
  }
}
