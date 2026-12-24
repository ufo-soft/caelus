import { FAILED, failed, outcomeOf } from './outcome.js'
import type { Outcome } from './outcome.js'
import { misfitOf, strangers, validate } from './parameters.js'
import type { Args, Parameter } from './parameters.js'
import { readArgs } from './readers.js'
import type { Readers } from './readers.js'

// listed by name, so what these files export only for each other stays out of the package's API
export { FAILED, OK, failed, ok, outcomeOf, render } from './outcome.js'
export type { Outcome } from './outcome.js'
export { validate } from './parameters.js'
export type { Args, Parameter, ParameterType } from './parameters.js'
export type { Reader, Readers } from './readers.js'

export interface Command {
  readonly description: string
  readonly parameters: readonly Parameter[]
  /** Whatever else the app wants to say about the command, such as a title or a group. Caelus reads none
   *  of it. */
  readonly meta?: Readonly<Record<string, unknown>>
}

/** Descriptions keyed by name: what an app declares once and every process binds handlers to. */
export type Commands = Readonly<Record<string, Command>>

export type Handler = (args: Args) => Outcome | Promise<Outcome>

export interface Registration {
  readonly name: string
  readonly command: Command
  readonly handler: Handler
  readonly readers?: Readers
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
 *  through `send` and returns the outcome that comes back. A reply that is not an outcome is a failure. */
export function forward(commands: Commands, send: Send): Registration[] {
  return Object.entries(commands).map(([name, command]) => ({
    name,
    command,
    handler: async (args) => outcomeOf(await send(name, args)) ?? failed('the reply was not an outcome'),
  }))
}

export class Registry {
  readonly #registrations = new Map<string, Registration>()

  register(registrations: Registration | readonly Registration[]): void {
    const all = [registrations].flat()
    for (const r of all) {
      const misfit = r.command.parameters.map(misfitOf).find(Boolean)
      if (misfit) throw new Error(`parameters of ${r.name}: ${misfit}`)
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
