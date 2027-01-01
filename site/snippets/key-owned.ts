import { Registry, ok } from '@ufo-soft/caelus'
import { keybindings } from '@ufo-soft/caelus/keybindings'

const registry = new Registry()
registry.register({
  name: 'closeTodo',
  command: { description: 'Close the open todo', parameters: [] },
  handler: () => ok(),
})

const kb = keybindings(registry, { escape: 'closeTodo' }, () =>
  fetch('/keymap.toml').then((response) => response.text()),
)

// #region predicate
// What the user can type in: the browser's own test, and a select.
const FIELDS = ':read-write, select'
// This app's dialogs and menus. A component library marks its own with a role.
const OVERLAYS = 'dialog, [role=dialog], [role=menu]'

function ownedByFocus(e: KeyboardEvent): boolean {
  const target = e.target
  if (!(target instanceof HTMLElement)) return false
  if (target.matches(FIELDS) || target.closest(OVERLAYS) !== null) return true
  // Enter and Space press a button, follow a link and tick a checkbox: anything Tab reaches.
  return (e.key === 'Enter' || e.key === ' ') && target.tabIndex >= 0
}

kb.attach(window, undefined, (e) => !ownedByFocus(e))
// #endregion predicate
