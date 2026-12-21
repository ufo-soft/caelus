import { Registry, ok } from '@ufo-soft/caelus'

const todos = new Set<string>()
const registry = new Registry()

registry.register({
  name: 'clear',
  command: {
    description: 'Remove every todo',
    parameters: [],
    meta: { title: 'Clear all', group: 'Todos' },
  },
  handler: () => {
    todos.clear()
    return ok()
  },
})

for (const { name, command } of registry.all()) {
  console.log(name, command.meta?.title)
}
