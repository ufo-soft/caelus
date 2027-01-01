// One process: the counter, the registry, and both surfaces all live in the page.
import { FAILED, OK, Registry, bind, failed, ok } from '@ufo-soft/caelus'
import type { Registration } from '@ufo-soft/caelus'
import { keybindings, ownedByFocus } from '@ufo-soft/caelus/keybindings'
import type { Report } from '@ufo-soft/caelus/keybindings'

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

// What a failed command has to show: where the count stands, and how many of its steps a step took.
type Refused = { count: number }
type Stopped = { count: number; applied: number }

// The counter does not go below zero. False when a change would take it there, and then nothing changes.
const moved = (by: number) => {
  if (count + by < 0) return false
  count += by
  return true
}

// invoke checks args against the descriptions and fills in their defaults before a handler runs,
// whichever surface they came from. So a handler reads its args as the description declares them.
const adjust = (by: number) => (moved(by) ? ok(count) : failed('cannot go below zero', { count } satisfies Refused))

const stopped = (applied: number, of: number) =>
  failed(`stopped after ${applied} of ${of} steps: the next would go below zero`, { count, applied } satisfies Stopped)

// Each amount in turn. The ones before a refused one stay applied.
const step = (amounts: readonly number[], direction: string) => {
  const changes = amounts.map((amount) => (direction === 'down' ? -amount : amount))
  for (const [applied, change] of changes.entries()) {
    if (!moved(change)) return stopped(applied, changes.length)
  }
  return ok(count)
}

// What an amount has to be beyond its type. The registry runs these before a handler.
const positive = (raw: unknown) => ((raw as number) > 0 ? ok(raw) : failed('expected more than zero'))
const allPositive = (raw: unknown) =>
  (raw as number[]).every((amount) => amount > 0) ? ok(raw) : failed('expected each to be more than zero')

// The page shows a success inside the handler, so every surface that invokes it is covered.
const reacting = (registration: Registration): Registration => ({
  ...registration,
  handler: async (args) => {
    const outcome = await registration.handler(args)
    if (outcome.kind === OK) {
      log(registration.name)
      render(outcome.data)
    }
    return outcome
  },
})

// A failure can come before any handler runs, so each surface reports its own. One from a handler says
// where the count stands, and a step that stopped has changed it, so the page shows that count.
const report: Report = (outcome, { command }) => {
  if (outcome.kind !== FAILED) return
  log(`${command}: ${outcome.reason}`)
  const stands = outcome.data as Refused | undefined
  if (stands) render(stands.count)
}

const registry = new Registry()

registry.register(
  bind(
    commands,
    {
      increment: ({ by }) => adjust(by as number),
      decrement: ({ by }) => adjust(-(by as number)),
      reset: () => ok((count = 0)),
      step: ({ amounts, direction }) => step(amounts as number[], direction as string),
    },
    { increment: { by: positive }, decrement: { by: positive }, step: { amounts: allPositive } },
  ).map(reacting),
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
render(count)
