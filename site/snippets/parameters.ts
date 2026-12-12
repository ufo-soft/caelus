import type { Commands } from '@ufo-soft/caelus'

export const commands = {
  add: {
    description: 'Add a todo',
    parameters: [
      { name: 'text', type: 'string', description: 'The todo text' },
      {
        name: 'priority',
        type: 'string',
        enum: ['low', 'normal', 'high'],
        default: 'normal',
        description: 'How urgent',
      },
      { name: 'tags', type: 'string', array: true, optional: true, description: 'Labels to file it under' },
      { name: 'due', type: 'integer', optional: true, description: 'Days from today' },
      { name: 'details', type: 'json', optional: true, description: 'Anything else to keep with it' },
      { name: 'top', type: 'boolean', description: 'Put it first' },
    ],
  },
} satisfies Commands
