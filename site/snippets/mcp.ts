// #region stdio
import { Registry, failed, ok } from '@ufo-soft/caelus'
import { mcp, stdio } from '@ufo-soft/caelus-mcp'

const todos: unknown[] = []
const registry = new Registry()

registry.register({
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
    ],
  },
  handler: ({ text, priority, tags = [] }) => {
    if (text === '') return failed('text must not be empty')
    todos.push({ text, priority, tags })
    return ok(todos)
  },
})

await stdio(mcp(registry, { name: 'todo', version: '1.0.0' }))
// #endregion stdio
