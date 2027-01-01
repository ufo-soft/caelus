import { Registry, ok } from '@ufo-soft/caelus'
import { keybindings, ownedByFocus } from '@ufo-soft/caelus/keybindings'

const registry = new Registry()
registry.register([
  { name: 'search', command: { description: 'Focus the search field', parameters: [] }, handler: () => ok() },
  { name: 'save', command: { description: 'Save the open todo', parameters: [] }, handler: () => ok() },
])

const kb = keybindings(registry, { '/': 'search', 'cmd+s': 'save' })

kb.attach(window, undefined, (e, { command }) => command === 'save' || !ownedByFocus(e))
