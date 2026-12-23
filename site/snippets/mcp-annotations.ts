import { Registry, ok } from '@ufo-soft/caelus'
import { mcp, stdio } from '@ufo-soft/caelus-mcp'
import type { Annotate } from '@ufo-soft/caelus-mcp'

const todos = new Set<string>()
const registry = new Registry()

registry.register([
  {
    name: 'list',
    command: { description: 'List the todos', parameters: [], meta: { readOnly: true } },
    handler: () => ok([...todos]),
  },
  {
    name: 'clear',
    command: { description: 'Remove every todo', parameters: [] },
    handler: () => {
      todos.clear()
      return ok()
    },
  },
])

const annotate: Annotate = ({ meta }) => (meta?.readOnly === true ? { readOnlyHint: true } : undefined)

await stdio(mcp(registry, { name: 'todo', version: '1.0.0' }, annotate))
