import { Registry, ok } from '@ufo-soft/caelus'

const store = new Set<string>()
const registry = new Registry()

registry.register({
  name: 'add',
  command: {
    description: 'Add a todo',
    parameters: [{ name: 'text', type: 'string', description: 'The todo text' }],
  },
  handler: ({ text }) => {
    store.add(text as string)
    return ok()
  },
})

await registry.invoke('add', { text: 'write it down' })
