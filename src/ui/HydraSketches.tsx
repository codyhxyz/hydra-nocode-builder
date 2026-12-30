// Hydra's own sketches, fetched when the window with the sketches opens and drawn here.
import { useEffect, useState } from 'react'
import { HYDRA_SKETCH_LICENSE, HYDRA_SKETCHES, readHydraSketches, type HydraSketch } from '../core/hydraSketches.ts'
import { drawable, still } from '../render/judge.ts'
import { openFromElsewhere } from './actions.ts'
import { stage, thumbs } from './engine.ts'

/** Why a sketch has no picture, or null when it can have one. A picture of only some of its blocks would not be the artist's. */
const undrawn = ({ program, whole }: HydraSketch): string | null => (!whole || !program ? 'Not all of it has blocks' : drawable(program) ? null : 'Uses a camera, screen or file')

let fetched: Promise<HydraSketch[]> | null = null
const pictures = new Map<string, string>()

async function load(): Promise<HydraSketch[]> {
  const answer = await fetch(HYDRA_SKETCHES)
  if (!answer.ok) throw new Error(`GitHub answered ${answer.status}`)
  return readHydraSketches(await answer.json())
}

export function HydraSketches() {
  const [sketches, setSketches] = useState<HydraSketch[] | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [, setDrawn] = useState(pictures.size)

  const get = () => {
    fetched ??= load()
    fetched.then(setSketches, (error: unknown) => {
      fetched = null
      setProblem(error instanceof Error ? error.message : String(error))
    })
  }
  useEffect(get, [])

  // One picture per frame, so the sketch behind the window keeps moving.
  useEffect(() => {
    const left = (sketches ?? []).filter((s) => !pictures.has(s.id) && undrawn(s) === null)
    let frame = 0
    const next = () => {
      const sketch = left.shift()
      if (!sketch?.program) return
      pictures.set(sketch.id, still(thumbs.hydra, sketch.program, stage.env.time))
      setDrawn(pictures.size)
      frame = requestAnimationFrame(next)
    }
    frame = requestAnimationFrame(next)
    return () => cancelAnimationFrame(frame)
  }, [sketches])

  return (
    <>
      <h3>
        From Hydra{' '}
        <a href={HYDRA_SKETCH_LICENSE} target="_blank" rel="noreferrer">
          CC BY-NC-SA 4.0
        </a>
      </h3>
      {problem && (
        <p className="unloaded">
          Hydra&apos;s sketches did not load: {problem}{' '}
          <button type="button" className="close" onClick={() => (setProblem(null), get())}>
            Try again
          </button>
        </p>
      )}
      {!sketches && !problem && <p className="unloaded">Loading</p>}
      <div className="cards" data-hydra-sketches>
        {sketches?.map((sketch) => {
          const picture = pictures.get(sketch.id)
          return (
            <div className="card" key={sketch.id}>
              <button type="button" className="card-open" onClick={() => openFromElsewhere(sketch.code)}>
                {picture ? <img src={picture} alt="" /> : <span className="undrawn">{undrawn(sketch)}</span>}
                {sketch.credit.map((line, i) => (
                  <span key={i}>{line}</span>
                ))}
              </button>
            </div>
          )
        })}
      </div>
    </>
  )
}
