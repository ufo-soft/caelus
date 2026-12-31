import { Registry, ok } from '@ufo-soft/caelus'
import { keybindings } from '@ufo-soft/caelus/keybindings'

const registry = new Registry()
registry.register([
  { name: 'search', command: { description: 'Focus the search field', parameters: [] }, handler: () => ok() },
  { name: 'save', command: { description: 'Save the open todo', parameters: [] }, handler: () => ok() },
])

const kb = keybindings(registry, { '/': 'search', 'cmd+s': 'save' })

const typing = (e: KeyboardEvent) =>
  e.target instanceof HTMLElement && (e.target.isContentEditable || e.target.matches('input, textarea'))

kb.attach(window, undefined, (e, { command }) => command === 'save' || !typing(e))
