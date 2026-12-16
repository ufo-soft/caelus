import type { Commands } from '@ufo-soft/caelus'

/** How this app identifies itself to a host, the same on every surface of this app. */
export const info = { name: 'caelus-web', version: '0.1.0' }

/** The counter commands, described once. The registry provider binds them to CounterService.
 *  Other processes compile this file into themselves, so it must import nothing at runtime. */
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
