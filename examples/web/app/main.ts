// The page. The counter lives on the server; every counter command here is a forwarder
// whose send() is a dispatch into the REST client. clearLog is the one command that lives
// in the page. Same descriptions as the server binds, compiled in from the API's source.
import { FAILED, OK, Registry, failed, forward, ok } from '@ufo-soft/caelus'
import type { Args, Registration, Send } from '@ufo-soft/caelus'
import { keybindings, ownedByFocus } from '@ufo-soft/caelus/keybindings'
import type { Report } from '@ufo-soft/caelus/keybindings'

import { commands } from '../api/registry/descriptions.js'
import { counter } from './api.js'

// The REST client is the whole REST-to-command mapping: a command's args are its call's body.
// Checked here, not in the client, so the client stays the ordinary one it was: a described
// command with no call fails to compile.
counter satisfies Record<keyof typeof commands, (body: Args) => Promise<number>>

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T

const render = (count: unknown) => {
  $('count').textContent = String(count)
}

const log = (line: string) => {
  const el = $('log')
  el.append(Object.assign(document.createElement('div'), { textContent: line }))
  el.scrollTop = el.scrollHeight
}

const reason = (error: unknown) => (error instanceof Error ? error.message : String(error))

// --- commands --------------------------------------------------------------------

// A name and its args go in, the matching REST call goes out. A failed request is a failed Outcome,
// and that includes a body the API refused.
const send: Send = async (name, args) => {
  try {
    const call: (body: Args) => Promise<number> = counter[name as keyof typeof commands]
    return ok(await call(args))
  } catch (error) {
    return failed(reason(error))
  }
}

const refresh = () => counter.current().then(render, (error) => log(`current: ${reason(error)}`))

// Requests overlap under key repeat, and the server applies and answers them in its own order, so no
// single answer is reliably the count. When none is outstanding, the page asks for the count itself.
let pending = 0

const registry = new Registry()

registry.register(
  forward(commands, async (name, args) => {
    pending++
    const outcome = await send(name, args)
    pending--
    if (outcome.kind === OK) log(name)
    if (pending === 0) void refresh()
    return outcome
  }),
)

registry.register({
  name: 'clearLog',
  command: { description: 'Empty the log', parameters: [] },
  handler: () => {
    $('log').replaceChildren()
    return ok()
  },
})

// A failure can come before a forwarder runs, so each surface reports its own.
const report: Report = (outcome, { command }) => {
  if (outcome.kind === FAILED) log(`${command}: ${outcome.reason}`)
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
void refresh()
