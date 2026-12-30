// Starter sketches, written as the Hydra code they are.
export interface Starter {
  id: string
  name: string
  code: string
}

export const STARTERS: Starter[] = [
  {
    id: 'silk',
    name: 'Silk',
    code: `osc(6, 0.08, 1.1)
  .modulate(noise(2, 0.12), 0.35)
  .modulateRotate(osc(2, 0.05), 0.6)
  .saturate(1.4)
  .out(o0)`,
  },
]
