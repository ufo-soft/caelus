import { parse } from 'smol-toml'

import { FAILED, OK, Registry, Outcome, ok, failed, validate } from './core.js'
import type { Args } from './core.js'
import { isRecord } from './parameters.js'

/** What a chord does: the command to invoke and the args to invoke it with. */
export interface Binding {
  readonly command: string
  readonly args: Args
}

/** What a keymap holds under a chord: a command name, or a binding when the command takes args. */
export type KeymapEntry = string | Binding

/** A config layer: chord to entry. Defaults and the user patch are both one of these. */
export type Keymap = Record<string, KeymapEntry>

/** Canonical chord to binding, after merging the layers and dropping unbinds and bindings that can't run. */
export type Table = ReadonlyMap<string, Binding>

/** The tombstone value: binding a chord to this removes it from the resolved table. */
export const UNBIND = 'unbind'

/** Reads the [bindings] table of a TOML keymap, dropping any value that is not a keymap entry. No table is
 *  an empty patch; a malformed document is a failure. */
export function parseKeymap(text: string): Outcome<Keymap> {
  try {
    const bindings = parse(text).bindings
    return ok(isTable(bindings) ? definedValues(bindings, entryOf) : {})
  } catch (e) {
    return failed(reasonOf(e))
  }
}

/** A value from a config file as a keymap entry: a command name, or a table naming a command. Args left
 *  out are empty; args that are not a table make it no entry at all. */
function entryOf(value: unknown): KeymapEntry | undefined {
  if (typeof value === 'string') return value
  if (!namesCommand(value)) return undefined
  const { command, args } = value
  if (args === undefined) return { command, args: {} }
  // the parser builds its tables with no prototype; a copy gives the handler ordinary objects at every depth
  return isTable(args) ? { command, args: structuredClone(args) } : undefined
}

// a TOML date is an object too, and it is not a table
const isTable = (value: unknown): value is Record<string, unknown> => isRecord(value) && !(value instanceof Date)

/** A table that names a command, whatever it holds as args. */
const namesCommand = (value: unknown): value is { command: string; args?: unknown } =>
  isTable(value) && typeof value.command === 'string'

const MODIFIERS = ['cmd', 'ctrl', 'alt', 'shift'] as const
type Modifier = (typeof MODIFIERS)[number]
const EVENT_FLAG: Record<Modifier, 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey'> = {
  cmd: 'metaKey',
  ctrl: 'ctrlKey',
  alt: 'altKey',
  shift: 'shiftKey',
}
const MODIFIER_ALIASES: Record<string, string> = {
  command: 'cmd',
  meta: 'cmd',
  super: 'cmd',
  control: 'ctrl',
  option: 'alt',
  opt: 'alt',
}

const KEY_ALIASES: Record<string, string> = {
  esc: 'escape',
  return: 'enter',
  del: 'delete',
  ' ': 'space',
  up: 'arrowup',
  down: 'arrowdown',
  left: 'arrowleft',
  right: 'arrowright',
}

// event.code -> unshifted char, for when event.key is unusable (alt, shift+symbol, dead keys)
const CODE_CHARS: Record<string, string> = {
  Minus: '-',
  Equal: '=',
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  Semicolon: ';',
  Quote: "'",
  Comma: ',',
  Period: '.',
  Slash: '/',
  Backquote: '`',
}

/** Config text -> canonical chord string ('cmd+shift+k'), or '' if unparseable. */
export function canonical(input: string): string {
  const tokens = input
    .toLowerCase()
    .split('+')
    .map((t) => t.trim())
    .filter(Boolean)
  if (tokens.length === 0) return ''
  const key = tokens.pop()!
  const mods = tokens.map((t) => MODIFIER_ALIASES[t] ?? t)
  if (isModifier(key) || !mods.every(isModifier)) return ''
  return chord(mods, KEY_ALIASES[key] ?? key)
}

const isModifier = (s: string): s is Modifier => (MODIFIERS as readonly string[]).includes(s)

/** KeyboardEvent -> canonical chord string, or '' when the key is itself a modifier or the event has none.
 *  The first of the chords chordsOf gives. */
export function chordOf(e: KeyboardEvent): string {
  return chordsOf(e)[0] ?? ''
}

/** KeyboardEvent -> the canonical chords of the press, in the order attach looks them up: the unshifted
 *  key, then the symbol shift typed, without shift. Empty when the key is itself a modifier, or is not
 *  a string. */
export function chordsOf(e: KeyboardEvent): string[] {
  // any script can dispatch a keydown that is not a KeyboardEvent, so the type is no guarantee
  if (typeof e.key !== 'string') return []
  if (['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) return []
  const mods = MODIFIERS.filter((m) => e[EVENT_FLAG[m]])
  const byKey = chord(mods, keyOf(e))
  const typed = typedOf(e)
  if (typed === undefined) return [byKey]
  const withoutShift = mods.filter((m) => m !== 'shift')
  return [byKey, chord(withoutShift, typed)]
}

/** The symbol shift typed, when it typed one. Shift only changes the case of a letter, and does not
 *  produce a space or a numpad key. With alt or cmd held, event.key is not what shift typed: '¿' for
 *  alt+shift+/, '7' for cmd+shift+7 where shift+7 types '/'. */
function typedOf(e: KeyboardEvent): string | undefined {
  if (!e.shiftKey || e.altKey || e.metaKey) return undefined
  // one character can be two UTF-16 units ('𝄞'), so count code points
  const isSymbol = [...e.key].length === 1 && !/[\p{L}\s]/u.test(e.key) && !/^Numpad/.test(e.code)
  // canonical lowercases a keymap entry, and a symbol can have a case ('Ⓐ')
  return isSymbol ? e.key.toLowerCase() : undefined
}

function keyOf(e: KeyboardEvent): string {
  const key = e.key.toLowerCase()
  const isDead = key === 'dead'
  if (key.length > 1 && !isDead) return KEY_ALIASES[key] ?? key
  // alt and shift change event.key ('å', '!'); this chord names the unshifted key, so read event.code.
  const cooked = e.altKey || isDead || (e.shiftKey && !/\p{L}/u.test(key))
  return (cooked ? fromCode(e.code) : undefined) ?? KEY_ALIASES[key] ?? key
}

function fromCode(code: string): string | undefined {
  const m = /^(?:Key|Digit|Numpad)(.)$/.exec(code)
  return m ? m[1].toLowerCase() : CODE_CHARS[code]
}

/** Join in fixed modifier order so spelling order never matters; duplicates fall out for free. */
function chord(mods: readonly string[], key: string): string {
  return [...MODIFIERS.filter((m) => mods.includes(m)), key].join('+')
}

/** Merge patch over defaults per canonical chord: a patched chord replaces the default whole, args
 *  included. UNBIND, a value that is neither a name nor a binding, and a binding its command would
 *  refuse (unknown, or args that don't fit) remove the chord. */
export function resolve(defaults: Keymap, patch: Keymap, registry: Registry): Table {
  const merged = { ...canonicalized(defaults), ...canonicalized(patch) }
  const bindings = Object.entries(definedValues(merged, bindingOf))
  return new Map(bindings.filter(([, binding]) => invocable(binding, registry)))
}

/** Whether the registry would accept a binding as it stands: the command is registered and the args fit
 *  its parameters. Readers don't run here, so one can still refuse the args at the press. */
function invocable({ command, args }: Binding, registry: Registry): boolean {
  const registration = command === UNBIND ? undefined : registry.retrieve(command)
  return registration !== undefined && validate(registration.command.parameters, args).kind === OK
}

/** Re-key a layer by canonical chord, dropping entries that don't parse. */
function canonicalized(layer: Keymap): Keymap {
  const pairs = Object.entries(layer).map(([chord, entry]) => [canonical(chord), entry])
  return Object.fromEntries(pairs.filter(([key]) => key))
}

/** A keymap entry as a binding: a bare name is that command with no args. A layer's type is a promise
 *  the file behind it may not keep, so anything that is neither a name nor a binding is undefined. */
function bindingOf(value: unknown): Binding | undefined {
  if (typeof value === 'string') return { command: value, args: {} }
  return isBinding(value) ? value : undefined
}

const isBinding = (value: unknown): value is Binding => namesCommand(value) && isTable(value.args)

/** What attach() adds its keydown listener to: anything with add/removeEventListener. */
export type KeyTarget = Pick<EventTarget, 'addEventListener' | 'removeEventListener'>

/** Tells the app how a key press turned out. The app supplies it: a log, a toast, a status line. */
export type Report = (outcome: Outcome, binding: Binding) => void

/** Says whether a press runs its binding. The app supplies it: not in a text field, not under a dialog. */
export type Accept = (e: KeyboardEvent, binding: Binding) => boolean

/** One keydown listener; reads the table through a thunk so a reload is just a swap. A press invokes the
 *  first of its chords that is bound, unless `accept` refuses it, and the outcome is reported. A refused
 *  press is left alone. Returns the detach. */
export function attach(
  table: () => Table,
  registry: Registry,
  target: KeyTarget = window,
  report: Report = () => {},
  accept: Accept = () => true,
) {
  const listener = (e: Event) => {
    const binding = boundTo(e as KeyboardEvent, table())
    if (!binding || !accept(e as KeyboardEvent, binding)) return
    e.preventDefault()
    return registry.invoke(binding.command, binding.args).then((outcome) => report(outcome, binding))
  }
  target.addEventListener('keydown', listener)
  return () => target.removeEventListener('keydown', listener)
}

/** The binding a press is bound to: that of the first of its chords the table holds. */
export function boundTo(e: KeyboardEvent, table: Table): Binding | undefined {
  return chordsOf(e)
    .map((name) => table.get(name))
    .find((found) => found !== undefined)
}

// the browser's own tests: what the user can type in, and what it shows over the page
const TYPED_IN = ':read-write, select'
const OVER_THE_PAGE = ':modal, :popover-open'

/** Whether a press belongs to what has focus, for an `Accept` that leaves such a press alone. Every key
 *  belongs to a field the user can type in, to a `<select>`, and to anything inside a modal dialog or an open
 *  popover. Enter and Space belong to anything the keyboard can focus, such as a button or a link. A press an
 *  earlier listener prevented belongs to that listener. Each test is the browser's own, so a dialog or menu
 *  that a component library builds from a `role` is not seen: the app tests for its own. */
export function ownedByFocus(e: KeyboardEvent): boolean {
  const target = e.target as HTMLElement | null
  if (typeof target?.matches !== 'function') return false
  if (e.defaultPrevented || target.matches(TYPED_IN) || target.closest(OVER_THE_PAGE) !== null) return true
  return (e.key === 'Enter' || e.key === ' ') && target.tabIndex >= 0
}

/** The chords bound to a keymap entry: each chord the table binds to that command with those args, in the
 *  table's order. A bare name is the command with no args, so a chord bound with args is not one of its chords. */
export function chordsFor(entry: KeymapEntry, table: Table): string[] {
  const wanted = bindingOf(entry)
  if (!wanted) return []
  return [...table]
    .filter(([, { command, args }]) => command === wanted.command && same(args, wanted.args))
    .map(([chord]) => chord)
}

/** Whether two values are the same JSON data: the same keys in any order, the same items in the same order.
 *  A key that holds undefined is one left out, as an arg is. */
function same(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((item, i) => same(item, b[i]))
  if (!isRecord(a) || !isRecord(b)) return false
  const keys = definedKeys(a)
  return keys.length === definedKeys(b).length && keys.every((k) => Object.hasOwn(b, k) && same(a[k], b[k]))
}

const definedKeys = (record: Record<string, unknown>): string[] =>
  Object.keys(record).filter((key) => record[key] !== undefined)

/** Produces the user's keymap text from wherever the app keeps it: a file, storage, an API. */
export type Source = () => string | Promise<string>

export interface Keybindings {
  /** The current resolved table. Replaced wholesale on a successful reload, never mutated. */
  readonly table: Table
  /** Adds the keydown listener, which reports each press of a bound chord to `report`, and leaves alone a
   *  press `accept` refuses; returns the detach. */
  attach(target?: KeyTarget, report?: Report, accept?: Accept): () => void
  /** Re-reads the source and swaps the table. On failure the previous table stays and the reason is returned. */
  reload(): Promise<Outcome<Table>>
}

/** Wires defaults, an optional user source, and the registry into one reloadable handle.
 *  Starts on defaults alone; call reload() to apply the source and learn whether it parsed. */
export function keybindings(registry: Registry, defaults: Keymap, source?: Source): Keybindings {
  let table = resolve(defaults, {}, registry)
  let latest = 0

  const reload = async (): Promise<Outcome<Table>> => {
    const request = ++latest
    const patch = await read(source)
    if (patch.kind === FAILED) return patch
    // a newer reload has already started; let its result win even if ours resolved later
    if (request !== latest) return ok(table)
    table = resolve(defaults, patch.data, registry)
    return ok(table)
  }

  return {
    get table() {
      return table
    },
    attach: (target, report, accept) => attach(() => table, registry, target, report, accept),
    reload,
  }
}

/** A throwing source (unreadable file, failed fetch) is a failure like a parse error, not an exception. */
async function read(source?: Source): Promise<Outcome<Keymap>> {
  if (!source) return ok({})
  try {
    return parseKeymap(await source())
  } catch (e) {
    return failed(reasonOf(e))
  }
}

/** A thrown value as an outcome's reason. */
const reasonOf = (e: unknown): string => (e instanceof Error ? e.message : String(e))

/** A record with each value passed through `f`, leaving out the ones `f` returns undefined for. */
function definedValues<A, B>(record: Record<string, A>, f: (value: A) => B | undefined): Record<string, B> {
  const pairs = Object.entries(record).map(([key, value]) => [key, f(value)] as const)
  return Object.fromEntries(pairs.filter((pair): pair is [string, B] => pair[1] !== undefined))
}
