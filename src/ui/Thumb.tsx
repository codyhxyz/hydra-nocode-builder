import { useEffect, useRef } from 'react'
import type { Chain, OutputId } from '../core/program.ts'
import { thumbs } from './engine.ts'

/** A small live picture of a chain. */
export function Thumb({ chain, output }: { chain: Chain; output: OutputId }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    if (canvas.current) thumbs.set(canvas.current, chain, output)
  }, [chain, output])
  useEffect(() => {
    const element = canvas.current
    return () => {
      if (element) thumbs.forget(element)
    }
  }, [])
  return <canvas className="thumb" ref={canvas} aria-hidden="true" />
}
