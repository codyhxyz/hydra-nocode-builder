import { useEffect, useRef, type ReactNode } from 'react'
import { STARTERS } from '../core/starters.ts'
import { open, saveSketch } from './actions.ts'
import { HydraSketches } from './HydraSketches.tsx'
import { setState, unsave, useStore } from './store.ts'

export function Dialogs() {
  const dialog = useStore((s) => s.dialog)
  if (dialog === 'sketches') return <Sketches />
  if (dialog === 'help') return <Help />
  return null
}

function Dialog({ title, children }: { title: string; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => dialog.current?.showModal(), [])
  const close = () => setState({ dialog: null })
  return (
    <dialog ref={dialog} aria-label={title} onClose={close} onKeyDown={(event) => event.stopPropagation()} onPointerDown={(event) => event.target === event.currentTarget && close()}>
      <div className="dialog-body">
        <header>
          <h2>{title}</h2>
          <button type="button" className="close" onClick={close}>
            Close
          </button>
        </header>
        {children}
      </div>
    </dialog>
  )
}

function Sketches() {
  const saved = useStore((s) => s.saved)
  return (
    <Dialog title="Sketches">
      <h3>Yours</h3>
      <div className="cards">
        {saved.map((sketch) => (
          <div className="card" key={sketch.id}>
            <button type="button" className="card-open" onClick={() => open(sketch.code)}>
              <img src={sketch.picture} alt="" />
              <span>{sketch.name}</span>
            </button>
            <button type="button" className="card-delete" aria-label={`Delete ${sketch.name}`} onClick={() => unsave(sketch.id)}>
              ×
            </button>
          </div>
        ))}
        <button type="button" className="card card-save" onClick={() => void saveSketch()}>
          Save this one
        </button>
      </div>
      <h3>Starters</h3>
      <div className="cards" data-starters>
        {STARTERS.map((starter) => (
          <div className="card" key={starter.id}>
            <button type="button" className="card-open" onClick={() => open(starter.code)}>
              <img src={`./starters/${starter.id}.jpg`} alt="" />
              <span>{starter.name}</span>
            </button>
          </div>
        ))}
      </div>
      <HydraSketches />
    </Dialog>
  )
}

const KEYS: [string, string][] = [
  ['↑ ↓', 'Select a block'],
  ['⌥ ↑ ↓', 'Move the block'],
  ['→', 'Go to its first number'],
  ['Tab', 'Next number'],
  ['Arrows on a number', 'Change it. ⇧ ×10, ⌥ ÷10'],
  ['Enter on a number', 'Type it'],
  ['M', 'Block on or off'],
  ['⌫', 'Remove the block'],
  ['⌘D', 'Duplicate the block'],
  ['/', 'Search blocks'],
  ['⌘Z  ⇧⌘Z', 'Undo, redo'],
  ['⌘S', 'Save'],
  ['⌘V', 'Paste a Hydra sketch or link'],
  ['R', 'Surprise me'],
  ['C', 'Code'],
  ['P', 'Perform'],
  ['H', 'Hide everything but the picture'],
  ['F', 'Full screen'],
]
const POINTER: [string, string][] = [
  ['Drag a number', 'Up or right raises it. ⇧ faster, ⌥ finer'],
  ['Swipe sideways on a number', 'Changes it'],
  ['⇧ drag a block', 'Takes everything beneath along'],
  ['⌥ drag a block', 'Copies it'],
  ['Drag a block onto the bars', 'Removes it'],
]

const PERFORMING: [string, string][] = [
  ['1 to 8', 'Pads. Tap to switch, hold for a moment'],
  ['T', 'Tap the tempo'],
  ['⌘Z', 'Take back the performance'],
  ['P', 'Back to the blocks'],
]

/** Written in index.html, where search engines read it. */
const about = document.querySelector('#about')
if (!about) throw new Error('the page has no #about')
const ABOUT = about.innerHTML.replace(/<h1>.*?<\/h1>/, '').replaceAll('h2>', 'h3>')

function Help() {
  return (
    <Dialog title="Hydra blocks">
      <div className="about" dangerouslySetInnerHTML={{ __html: ABOUT }} />
      <h3>Keys</h3>
      <div className="help">
        <Table rows={KEYS} />
        <div>
          <Table rows={POINTER} />
          <h3>Performing</h3>
          <Table rows={PERFORMING} />
        </div>
      </div>
      <p className="credits">
        The picture is made by <a href="https://hydra.ojack.xyz" target="_blank" rel="noreferrer">Hydra</a>, the video synth by Olivia Jack and contributors. The sketches from Hydra are by the artists named on them. This app and hydra-synth are free software under the{' '}
        <a href="https://www.gnu.org/licenses/agpl-3.0.html" target="_blank" rel="noreferrer">GNU AGPL 3.0</a>. This app's code is on{' '}
        <a href="https://github.com/codyhxyz/hydra-nocode-builder" target="_blank" rel="noreferrer">GitHub</a>.
      </p>
    </Dialog>
  )
}

const Table = ({ rows }: { rows: [string, string][] }) => (
  <table>
    <tbody>
      {rows.map(([keys, does]) => (
        <tr key={keys}>
          <th scope="row">{keys}</th>
          <td>{does}</td>
        </tr>
      ))}
    </tbody>
  </table>
)
