import { Registry, ok } from '@ufo-soft/caelus'
import { keybindings, ownedByFocus } from '@ufo-soft/caelus/keybindings'

const registry = new Registry()
registry.register({
  name: 'closeTodo',
  command: { description: 'Close the open todo', parameters: [] },
  handler: () => ok(),
})

const kb = keybindings(registry, { escape: 'closeTodo' })

// the dialogs and menus of the app's component library, which the browser does not know as such
const inOverlay = (e: KeyboardEvent) =>
  e.target instanceof Element && e.target.closest('[role=dialog], [role=menu]') !== null

kb.attach(window, undefined, (e) => !ownedByFocus(e) && !inOverlay(e))
