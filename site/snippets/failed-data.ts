import { Registry, failed, ok } from '@ufo-soft/caelus'

const todos = new Set(['write the docs', 'review the docs'])
const registry = new Registry()

registry.register({
  name: 'remove',
  command: {
    description: 'Remove todos',
    parameters: [{ name: 'texts', type: 'string', array: true, description: 'The todos to remove' }],
  },
  handler: ({ texts }) => {
    const asked = texts as string[]
    const removed = asked.filter((text) => todos.delete(text))
    const missing = asked.length - removed.length
    return missing ? failed(`${missing} of ${asked.length} not found`, { removed }) : ok({ removed })
  },
})

console.log(await registry.invoke('remove', { texts: ['write the docs', 'ship it'] }))
