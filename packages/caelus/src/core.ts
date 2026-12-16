/** How a value travels. `json` is plain data of any shape: any JSON value, and nothing that can't be
 *  copied, such as a function. */
export type ParameterType = 'string' | 'integer' | 'boolean' | 'json'

/** One declared input of a command, as the surfaces read it. Required unless `optional` or `default`
 *  says otherwise; a boolean always has a default, which is false unless one is written. */
export interface Parameter {
  readonly name: string
  readonly type: ParameterType
  readonly description: string
  /** The values a string may take. Ignored on any other type. */
  readonly enum?: readonly string[]
  /** A list of `type` instead of one. Ignored on a boolean. */
  readonly array?: boolean
  /** May be left out, and the handler then receives nothing under this name. Ignored on a boolean,
   *  which always has a default. */
  readonly optional?: boolean
  /** What the handler receives when the arg is left out. Implies `optional`. */
  readonly default?: unknown
}

export interface Command {
  readonly description: string
  readonly parameters: readonly Parameter[]
}

/** Descriptions keyed by name: what an app declares once and every process binds handlers to. */
export type Commands = Readonly<Record<string, Command>>

export type Args = Readonly<Record<string, unknown>>

export const OK = 'ok'
export const FAILED = 'failed'

/** A fallible step's result as a value. Carries no context about what it was the outcome of. */
export type Outcome<T = unknown> =
  { readonly kind: typeof OK; readonly data: T } | { readonly kind: typeof FAILED; readonly reason: string }

export const ok = <T = null>(data: T = null as T): Outcome<T> => ({ kind: OK, data })
export const failed = (reason: string): Outcome<never> => ({ kind: FAILED, reason })

/** Outcome data as text, the one form every surface shows: a string as-is, other data as JSON, no data as nothing. */
export function render(data: unknown): string {
  if (data == null) return ''
  if (typeof data === 'string') return data
  return JSON.stringify(data)
}

/** Args checked against a command's parameters, with defaults filled in, as a copy the handler owns. An
 *  arg left out stays out unless its parameter has a default. A failure names every problem, and args
 *  that are no object at all are one. */
export function validate(parameters: readonly Parameter[], args: Args): Outcome<Args> {
  if (typeof args !== 'object' || args === null || Array.isArray(args)) return failed('args: expected an object')
  // copied before they are checked, so what was checked is what the handler gets
  const copies = parameters.map((p) => copyOf(p, valueOf(p, args)))
  const unmet = parameters.map((p, i) => problemOf(p, copies[i])).filter((problem) => problem !== undefined)
  const problems = [...strangers(parameters, args), ...unmet]
  return problems.length > 0 ? failed(problems.join('; ')) : ok(handlerArgs(parameters, copies))
}

/** Each copy under its parameter's name, leaving out the parameters that have none. Made of copies, so a
 *  handler that changes its args changes nothing a caller passed, a keymap holds or a description declares. */
function handlerArgs(parameters: readonly Parameter[], copies: readonly unknown[]): Args {
  const pairs = parameters.map((p, i) => [p.name, copies[i]] as const)
  return Object.fromEntries(pairs.filter(([, copy]) => copy !== undefined))
}

/** The arg as given, or the parameter's default when it is left out. null is a value, so it takes no
 *  default, and the arg is read from the args' own keys, not from what every object inherits. */
function valueOf(p: Parameter, args: Args): unknown {
  const given = Object.hasOwn(args, p.name) ? args[p.name] : undefined
  return given === undefined ? defaultOf(p) : given
}

/** A boolean always has a default: false unless one is written. */
const defaultOf = (p: Parameter): unknown => (p.type === 'boolean' ? p.default === true : p.default)

/** One problem for each key that no parameter describes. */
const strangers = (parameters: readonly Parameter[], args: Args): string[] =>
  Object.keys(args)
    .filter((name) => !parameters.some((p) => p.name === name))
    .map((name) => `${name}: not a parameter`)

/** What is wrong with one parameter's value, going by its copy, if anything: it is missing, it could not be
 *  copied, or it does not fit. */
function problemOf(p: Parameter, copy: unknown): string | undefined {
  if (copy === undefined) return p.optional ? undefined : `${p.name}: required`
  const check = checkOf(p)
  return copy !== UNCOPYABLE && check.fits(copy) ? undefined : `${p.name}: expected ${check.expected}`
}

/** A test for one value, and the words for what passes it. */
interface Check {
  readonly fits: (value: unknown) => boolean
  readonly expected: string
}

const CHECKS: Record<ParameterType, Check> = {
  string: { fits: (value) => typeof value === 'string', expected: 'a string' },
  integer: { fits: Number.isSafeInteger, expected: 'an integer' },
  boolean: { fits: (value) => typeof value === 'boolean', expected: 'true or false' },
  // nothing left to test: a json value is plain data if it could be copied, and problemOf refuses one that couldn't
  json: { fits: () => true, expected: 'plain data' },
}

const oneOf = (choices: readonly string[]): Check => ({
  fits: (value) => choices.includes(value as string),
  expected: `one of ${choices.join(', ')}`,
})

const listOf = (member: Check): Check => ({
  fits: (value) => Array.isArray(value) && value.every((one) => member.fits(one)),
  expected: `a list, each ${member.expected}`,
})

/** What a parameter accepts. An enum applies only to a string, and a list to anything but a boolean. */
function checkOf(p: Parameter): Check {
  const one = p.type === 'string' && p.enum ? oneOf(p.enum) : CHECKS[p.type]
  return takesList(p) ? listOf(one) : one
}

/** Whether a parameter takes a list. `array` is ignored on a boolean. */
const takesList = (p: Parameter): boolean => Boolean(p.array) && p.type !== 'boolean'

/** What plainCopy returns in place of a copy, for a value that can't be copied, such as a function.
 *  problemOf refuses it. */
const UNCOPYABLE = Symbol('uncopyable')

/** A value copied the way its parameter's type needs, before it is checked. A json value is cloned, and the
 *  clone is its check. A list of any other type is spread: its members can't be changed once they pass, and
 *  a hole becomes undefined, which fits no type. Any other value is handed over unread. */
function copyOf(p: Parameter, value: unknown): unknown {
  if (p.type === 'json') return plainCopy(value)
  return takesList(p) && Array.isArray(value) ? [...value] : value
}

/** A deep copy of plain data, or UNCOPYABLE for what can't be copied, such as a function. */
function plainCopy(value: unknown): unknown {
  try {
    return structuredClone(value)
  } catch {
    return UNCOPYABLE
  }
}

export type Handler = (args: Args) => Outcome | Promise<Outcome>

/** An app's check of what one arg means: the value the handler receives in its place, or why it is wrong. */
export type Reader = (raw: unknown) => Outcome | Promise<Outcome>

/** Readers by the name of the parameter each one reads. */
export type Readers = Readonly<Record<string, Reader>>

export interface Registration {
  readonly name: string
  readonly command: Command
  readonly handler: Handler
  readonly readers?: Readers
}

/** The args, with each one that has a reader replaced by what its reader returned. An arg left out is not
 *  read. Stops at the first failure. */
async function readArgs(readers: Readers, args: Args): Promise<Outcome<Args>> {
  let read = args
  for (const [name, reader] of Object.entries(readers)) {
    if (!Object.hasOwn(args, name)) continue
    const outcome = await reader(args[name])
    if (outcome.kind === FAILED) return failed(`${name}: ${outcome.reason}`)
    read = { ...read, [name]: outcome.data }
  }
  return ok(read)
}

/** One handler per described key, none optional. Descriptions typed as a plain Commands (`string` keys)
 *  can't be checked, so they're rejected outright: declare them with `satisfies Commands` instead. */
export type Handlers<C extends Commands> = string extends keyof C ? never : { [K in keyof C]-?: Handler }

/** Registrations from shared descriptions, one handler per key, and readers for the commands that have
 *  them. A described command without a handler fails to compile; a handler or readers written inline for
 *  an undescribed command do too. */
export function bind<C extends Commands>(
  commands: C,
  handlers: Handlers<C>,
  readers: { readonly [K in keyof C]?: Readers } = {},
): Registration[] {
  return Object.entries(commands).map(([name, command]) => ({
    name,
    command,
    handler: handlers[name],
    readers: Object.hasOwn(readers, name) ? readers[name] : undefined,
  }))
}

/** Carries an invoke to a registry in another process. The app supplies it: fetch, a socket, IPC. */
export type Send = (name: string, args: Args) => Promise<Outcome>

/** Registrations for commands whose work happens in another process: every handler sends its name and args
 *  through `send` and returns whatever comes back. */
export function forward(commands: Commands, send: Send): Registration[] {
  return Object.entries(commands).map(([name, command]) => ({ name, command, handler: (args) => send(name, args) }))
}

export class Registry {
  readonly #registrations = new Map<string, Registration>()

  register(registrations: Registration | readonly Registration[]): void {
    const all = [registrations].flat()
    for (const r of all) {
      const [stranger] = strangers(r.command.parameters, r.readers ?? {})
      if (stranger) throw new Error(`readers of ${r.name}: ${stranger}`)
    }
    for (const r of all) this.#registrations.set(r.name, r)
  }

  retrieve(name: string): Registration | undefined {
    return this.#registrations.get(name)
  }

  all(): Registration[] {
    return [...this.#registrations.values()]
  }

  /** Always a promise, so a handler and a remote registry look the same to the caller. The args are
   *  checked with validate, then read by the registration's readers: a failure in either is the outcome
   *  and the handler doesn't run. With no readers, the handler runs synchronously up to its first await. */
  async invoke(name: string, args: Args): Promise<Outcome> {
    const registration = this.#registrations.get(name)
    if (!registration) return failed(`no command named ${name}`)
    const checked = validate(registration.command.parameters, args)
    if (checked.kind === FAILED) return checked
    if (!registration.readers) return registration.handler(checked.data)
    const read = await readArgs(registration.readers, checked.data)
    return read.kind === FAILED ? read : registration.handler(read.data)
  }
}
