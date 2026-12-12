import { Registry, failed, ok } from '@ufo-soft/caelus'
import { cli } from '@ufo-soft/caelus-cli'

const todos: unknown[] = []
const registry = new Registry()

registry.register([
  {
    name: 'add',
    command: {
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
        { name: 'top', type: 'boolean', description: 'Put it first' },
      ],
    },
    handler: ({ text, priority, tags = [], top }) => {
      const todo = { text, priority, tags }
      if (top) todos.unshift(todo)
      else todos.push(todo)
      return ok(todos)
    },
  },
  {
    name: 'remove',
    command: {
      description: 'Remove a todo by position',
      parameters: [{ name: 'index', type: 'integer', description: 'Its position, from 0' }],
    },
    handler: ({ index }) => {
      const at = index as number
      return at in todos ? ok(todos.splice(at, 1)[0]) : failed(`no todo at ${at}`)
    },
  },
])

process.exitCode = await cli(registry, process.argv.slice(2), 'todo')
