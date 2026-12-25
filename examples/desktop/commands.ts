import type { Commands } from '@ufo-soft/caelus'

/** The counter commands, described once. Electron main binds the real handlers;
 *  the renderer and the CLI bind forwarders to these same descriptions. */
export const commands = {
  increment: {
    description: 'Add to the counter',
    parameters: [{ name: 'by', type: 'integer', default: 1, description: 'How much to add, more than zero' }],
  },
  decrement: {
    description: 'Subtract from the counter',
    parameters: [{ name: 'by', type: 'integer', default: 1, description: 'How much to subtract, more than zero' }],
  },
  reset: { description: 'Back to zero', parameters: [] },
  step: {
    description: 'Take several steps at once',
    parameters: [
      { name: 'amounts', type: 'integer', array: true, description: 'The size of each step, more than zero' },
      { name: 'direction', type: 'string', enum: ['up', 'down'], default: 'up', description: 'Which way to step' },
    ],
  },
} satisfies Commands

/** What a failed command has to show: where the count stands, and how many of its steps a step took. */
export type Refused = { count: number }
export type Stopped = { count: number; applied: number }
