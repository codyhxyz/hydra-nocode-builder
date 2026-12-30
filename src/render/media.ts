// Cameras, screens, pictures, videos and the microphone. Hydra's own loaders only log a failure to
// the console, so loading happens here, and Hydra is given the finished element.
import type Hydra from 'hydra-synth'
import { SOURCES, type Program, type SourceId, type SourceInit } from '../core/program.ts'

export type MediaState = { status: 'off' } | { status: 'starting' } | { status: 'on' } | { status: 'failed'; reason: string }
export type MediaId = SourceId | 'sound'

const OFF: MediaState = { status: 'off' }

/** Cameras and screens ask for permission, so they start on a click, not when a sketch opens. */
export const asksFirst = (init: SourceInit): boolean => init.kind === 'camera' || init.kind === 'screen'

const REASONS: Record<string, string> = {
  NotAllowedError: 'Not allowed',
  NotFoundError: 'None found',
  NotReadableError: 'In use by another app',
  OverconstrainedError: 'None found',
}
const reasonOf = (error: unknown): string => (error instanceof Error ? (REASONS[error.name] ?? error.message) : String(error))

export class Media {
  private readonly hydras: Hydra[]
  private readonly stage: Hydra
  private readonly changed: (states: Record<MediaId, MediaState>) => void
  private states: Record<MediaId, MediaState> = { s0: OFF, s1: OFF, s2: OFF, s3: OFF, sound: OFF }
  private readonly inits: Partial<Record<SourceId, SourceInit>> = {}
  private readonly streams: Partial<Record<SourceId, MediaStream>> = {}

  constructor(stage: Hydra, others: Hydra[], changed: (states: Record<MediaId, MediaState>) => void) {
    this.stage = stage
    this.hydras = [stage, ...others]
    this.changed = changed
  }

  private setState(id: MediaId, state: MediaState): void {
    this.states = { ...this.states, [id]: state }
    this.changed(this.states)
  }

  /** Follows the program: starts what needs no permission, and lets go of what is no longer there. */
  follow(program: Program, listens: boolean): void {
    for (const id of SOURCES) {
      const init = program.sources[id]
      if (JSON.stringify(init) === JSON.stringify(this.inits[id])) continue
      this.release(id)
      if (init) this.inits[id] = init
      else this.inits[id] = undefined
      if (init && !asksFirst(init)) void this.start(id)
    }
    if (!listens && this.states.sound.status !== 'off') this.stopSound()
  }

  private release(id: SourceId): void {
    for (const track of this.streams[id]?.getTracks() ?? []) track.stop()
    this.streams[id] = undefined
    for (const hydra of this.hydras) hydra.s[SOURCES.indexOf(id)]?.clear()
    if (this.states[id].status !== 'off') this.setState(id, OFF)
  }

  async start(id: SourceId): Promise<void> {
    const init = this.inits[id]
    if (!init) throw new Error(`${id} has nothing to start`)
    this.setState(id, { status: 'starting' })
    try {
      const { element, stream } = await load(init)
      if (this.inits[id] !== init) {
        for (const track of stream?.getTracks() ?? []) track.stop()
        return
      }
      this.streams[id] = stream
      for (const track of stream?.getVideoTracks() ?? []) track.addEventListener('ended', () => this.release(id))
      for (const hydra of this.hydras) hydra.s[SOURCES.indexOf(id)]?.init({ src: element, dynamic: init.kind !== 'image' })
      this.setState(id, { status: 'on' })
    } catch (error) {
      if (this.inits[id] === init) this.setState(id, { status: 'failed', reason: reasonOf(error) })
    }
  }

  async startSound(): Promise<void> {
    this.setState('sound', { status: 'starting' })
    try {
      // Hydra opens the microphone itself. Asking first is what makes a refusal visible here.
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      for (const track of stream.getTracks()) track.stop()
      this.stage._initAudio()
      this.stage.synth.a?.hide()
      this.stage.detectAudio = true
      this.setState('sound', { status: 'on' })
    } catch (error) {
      this.setState('sound', { status: 'failed', reason: reasonOf(error) })
    }
  }

  private stopSound(): void {
    const audio = this.stage.synth.a as { stream?: MediaStream; context?: AudioContext } | undefined
    for (const track of audio?.stream?.getTracks() ?? []) track.stop()
    void audio?.context?.close()
    this.stage.detectAudio = false
    this.stage.synth.a = undefined
    this.setState('sound', OFF)
  }
}

async function load(init: SourceInit): Promise<{ element: HTMLImageElement | HTMLVideoElement; stream?: MediaStream }> {
  switch (init.kind) {
    case 'image': {
      const element = new Image()
      element.crossOrigin = 'anonymous'
      element.src = init.url
      await element.decode().catch(() => {
        throw new Error('This picture cannot be loaded')
      })
      return { element }
    }
    case 'video': {
      const element = document.createElement('video')
      element.crossOrigin = 'anonymous'
      element.loop = true
      element.src = init.url
      await playing(element, 'This video cannot be loaded')
      return { element }
    }
    case 'camera': {
      // The same camera Hydra picks for this number.
      const cameras = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput')
      const chosen = cameras[init.index]?.deviceId
      const stream = await navigator.mediaDevices.getUserMedia({ video: chosen ? { deviceId: { exact: chosen } } : true })
      return { element: await showStream(stream), stream }
    }
    case 'screen': {
      const stream = await navigator.mediaDevices.getDisplayMedia()
      return { element: await showStream(stream), stream }
    }
  }
}

async function showStream(stream: MediaStream): Promise<HTMLVideoElement> {
  const element = document.createElement('video')
  element.srcObject = stream
  await playing(element, 'The camera sends no picture')
  return element
}

function playing(element: HTMLVideoElement, problem: string): Promise<void> {
  element.muted = true
  element.playsInline = true
  return new Promise((resolve, reject) => {
    element.addEventListener('loadeddata', () => element.play().then(resolve, reject), { once: true })
    element.addEventListener('error', () => reject(new Error(problem)), { once: true })
  })
}
