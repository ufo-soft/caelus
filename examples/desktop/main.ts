// The renderer. The counter lives in Electron main; every counter command here is a
// forwarder over the preload bridge. clearLog is the one command that lives in the page.
import { FAILED, OK, Registry, forward, ok } from '@ufo-soft/caelus'
import type { Registration, Send } from '@ufo-soft/caelus'
import { keybindings, ownedByFocus } from '@ufo-soft/caelus/keybindings'
import type { Report } from '@ufo-soft/caelus/keybindings'

import { commands } from './commands.js'
import type { Refused } from './commands.js'

// what preload.cts exposes
declare global {
  interface Window {
    caelus: { send: Send; count(): Promise<number> }
  }
}

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T

const render = (count: unknown) => {
  $('count').textContent = String(count)
}

const log = (line: string) => {
  const el = $('log')
  el.append(Object.assign(document.createElement('div'), { textContent: line }))
  el.scrollTop = el.scrollHeight
}

// --- commands --------------------------------------------------------------------

const registry = new Registry()

registry.register(
  forward(commands, async (name, args) => {
    const outcome = await window.caelus.send(name, args)
    if (outcome.kind === OK) {
      log(name)
      render(outcome.data)
    }
    return outcome
  }),
)

// A UI command: only exists where the UI is.
registry.register({
  name: 'clearLog',
  command: { description: 'Empty the log', parameters: [] },
  handler: () => {
    $('log').replaceChildren()
    return ok()
  },
})

// A failure can come before a forwarder runs, so each surface reports its own. One from a handler says
// where the count stands, and a step that stopped has changed it, so the page shows that count.
const report: Report = (outcome, { command }) => {
  if (outcome.kind !== FAILED) return
  log(`${command}: ${outcome.reason}`)
  const stands = outcome.data as Refused | undefined
  if (stands) render(stands.count)
}

// --- surface 1: buttons, generated from the registry -------------------------

// A button passes no args, so a command that needs some fails.
const press = async ({ name }: Registration) => {
  const outcome = await registry.invoke(name, {})
  report(outcome, { command: name, args: {} })
}

$('buttons').replaceChildren(
  ...registry.all().map((r) =>
    Object.assign(document.createElement('button'), {
      textContent: r.name,
      title: r.command.description,
      onclick: () => press(r),
    }),
  ),
)

// --- surface 2: keybindings, with the textarea as the user's keymap source ---

const defaults = {
  'alt+up': 'increment',
  'alt+down': 'decrement',
  'alt+shift+up': { command: 'increment', args: { by: 10 } },
  'alt+shift+down': { command: 'decrement', args: { by: 10 } },
  'alt+r': 'reset',
  'alt+l': 'clearLog',
}

const keymap = $<HTMLTextAreaElement>('keymap')
keymap.value = `[bindings]
"alt+0" = "reset"
"alt+l" = "unbind"
"alt+s" = { command = "step", args = { amounts = [1, 2, 3], direction = "down" } }
`

const kb = keybindings(registry, defaults, () => keymap.value)
// A press that belongs to what has focus is left to it. A chord pressed in the textarea goes to the textarea:
// on macOS, alt types a character or moves the caret there. Enter and Space go to a focused button.
kb.attach(window, report, (e) => !ownedByFocus(e))

const cell = (textContent: string) => Object.assign(document.createElement('td'), { textContent })

const renderTable = () => {
  $('table').replaceChildren(
    ...[...kb.table].map(([chord, { command, args }]) => {
      const row = document.createElement('tr')
      row.append(cell(chord), cell(command), cell(Object.keys(args).length ? JSON.stringify(args) : ''))
      return row
    }),
  )
}

$('reload').onclick = async () => {
  const outcome = await kb.reload()
  const status = $('status')
  status.textContent = outcome.kind === OK ? 'reloaded' : outcome.reason
  status.className = outcome.kind
  renderTable()
}

renderTable()

// The CLI changes the counter from outside this page, and the registry has no change
// notification by design, so the page polls. Enough for a dev example.
const refresh = () => window.caelus.count().then(render)
refresh()
setInterval(refresh, 500)
