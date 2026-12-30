import { copyShareLink, openInHydra, saveSketch, toggleBlocks, toggleCode, togglePerforming } from './actions.ts'
import { redo, setState, undo, useStore } from './store.ts'
import { surprise } from './surprise.ts'

export function Bar() {
  const canUndo = useStore((s) => s.past.length > 0)
  const canRedo = useStore((s) => s.future.length > 0)
  const codeShown = useStore((s) => s.codeShown)
  return (
    <nav className="bar-top" aria-label="Sketch">
      <div className="keys">
        <button type="button" onClick={() => setState({ dialog: 'sketches' })}>
          Sketches
        </button>
        <button type="button" onClick={surprise}>
          Surprise me
        </button>
        <button type="button" onClick={undo} disabled={!canUndo}>
          Undo
        </button>
        <button type="button" onClick={redo} disabled={!canRedo}>
          Redo
        </button>
      </div>
      <div className="keys">
        <button type="button" onClick={() => void saveSketch()}>
          Save
        </button>
        <button type="button" onClick={() => void copyShareLink()}>
          Copy link
        </button>
        <button type="button" onClick={openInHydra}>
          Open in Hydra
        </button>
        <button type="button" aria-pressed={codeShown} onClick={toggleCode}>
          Code
        </button>
        <button type="button" onClick={togglePerforming}>
          Perform
        </button>
        <button type="button" onClick={toggleBlocks}>
          Hide
        </button>
        <button type="button" aria-label="Keys and credits" onClick={() => setState({ dialog: 'help' })}>
          ?
        </button>
      </div>
    </nav>
  )
}
