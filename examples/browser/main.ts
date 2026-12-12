// One process: the counter, the registry, and both surfaces all live in the page.
import { OK, Registry, bind, failed, ok } from '@ufo-soft/caelus'
import type { Registration } from '@ufo-soft/caelus'
import { keybindings } from '@ufo-soft/caelus/keybindings'

import { commands } from './commands.js'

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

let count = 0

const isWhole = (value: unknown): value is number => Number.isInteger(value)

// Nothing checks args on the way to a handler or fills in a parameter's default: a button passes
// none, and a key binding passes whatever the keymap wrote. So the handlers check for themselves.
const adjust = (sign: 1 | -1, by: unknown = 1) =>
  isWhole(by) ? ok((count += sign * by)) : failed('by must be a whole number')

const step = (amounts: unknown, direction: unknown = 'up') => {
  if (!Array.isArray(amounts) || !amounts.every(isWhole)) return failed('amounts must be a list of whole numbers')
  if (direction !== 'up' && direction !== 'down') return failed('direction must be up or down')
  const total = amounts.reduce((sum, amount) => sum + amount, 0)
  return ok((count += direction === 'down' ? -total : total))
}

// The page reacts inside the handler, so every surface that invokes it is covered.
const reacting = (registration: Registration): Registration => ({
  ...registration,
  handler: async (args) => {
    const outcome = await registration.handler(args)
    log(outcome.kind === OK ? registration.name : `${registration.name}: ${outcome.reason}`)
    if (outcome.kind === OK) render(outcome.data)
    return outcome
  },
})

const registry = new Registry()

registry.register(
  bind(commands, {
    increment: ({ by }) => adjust(1, by),
    decrement: ({ by }) => adjust(-1, by),
    reset: () => ok((count = 0)),
    step: ({ amounts, direction }) => step(amounts, direction),
  }).map(reacting),
)

registry.register({
  name: 'clearLog',
  command: { description: 'Empty the log', parameters: [] },
  handler: () => {
    $('log').replaceChildren()
    return ok()
  },
})

// --- surface 1: buttons, generated from the registry -------------------------

$('buttons').replaceChildren(
  ...registry.all().map((r) =>
    Object.assign(document.createElement('button'), {
      textContent: r.name,
      title: r.command.description,
      onclick: () => registry.invoke(r.name, {}),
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
kb.attach()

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
render(count)
