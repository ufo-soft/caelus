import { failed, ok } from './outcome.js'
import type { Outcome } from './outcome.js'

/** How a value travels. `json` is plain data of any shape: any JSON value, and nothing that JSON has no
 *  form for, such as a function or a `Date`. */
export type ParameterType = 'string' | 'integer' | 'boolean' | 'json'

/** One declared input of a command, as the surfaces read it. Required unless `optional` or `default`
 *  says otherwise; a boolean always has a default, which is false unless one is written. */
export interface Parameter {
  readonly name: string
  readonly type: ParameterType
  readonly description: string
  /** The values a string may take. A registry refuses it on any other type. */
  readonly enum?: readonly string[]
  /** A list of `type` instead of one. A registry refuses it on a boolean. */
  readonly array?: boolean
  /** May be left out, and the handler then receives nothing under this name. Ignored on a boolean,
   *  which always has a default. */
  readonly optional?: boolean
  /** What the handler receives when the arg is left out. Implies `optional`. A registry refuses one that
   *  does not fit the parameter. */
  readonly default?: unknown
  /** A JSON Schema that tells a surface what a json value looks like, or each member of a list. No arg is
   *  checked against it: a reader does that. A registry refuses it on any other type. */
  readonly schema?: object
}

export type Args = Readonly<Record<string, unknown>>

/** Whether a value is an object of named values: not null and not a list. */
export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** Args checked against a command's parameters, with defaults filled in, as a copy the handler owns. An
 *  arg left out stays out unless its parameter has a default. A failure names every problem, and args
 *  that are no object at all are one. */
export function validate(parameters: readonly Parameter[], args: Args): Outcome<Args> {
  if (!isRecord(args)) return failed('args: expected an object')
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
export const strangers = (parameters: readonly Parameter[], args: Args): string[] =>
  Object.keys(args)
    .filter((name) => !parameters.some((p) => p.name === name))
    .map((name) => `${name}: not a parameter`)

/** What is wrong with one parameter's value, going by its copy, if anything: it is missing, it is not JSON
 *  where it has to be, or it does not fit. */
function problemOf(p: Parameter, copy: unknown): string | undefined {
  if (copy === undefined) return p.optional ? undefined : `${p.name}: required`
  const check = checkOf(p)
  return copy !== NOT_JSON && check.fits(copy) ? undefined : `${p.name}: expected ${check.expected}`
}

/** What is wrong with a parameter as it is declared, if anything: a field that does not apply to its type, a
 *  schema that is not JSON, or a default that its own check refuses. */
export function misfitOf(p: Parameter): string | undefined {
  if (p.enum && p.type !== 'string') return `${p.name}: enum applies only to a string`
  if (p.array && p.type === 'boolean') return `${p.name}: array does not apply to a boolean`
  if (p.schema && p.type !== 'json') return `${p.name}: schema applies only to json`
  if (p.schema && !(isPlain(p.schema) && plainCopy(p.schema) !== NOT_JSON)) {
    return `schema of ${p.name}: expected a JSON Schema as plain data`
  }
  if (p.default === undefined) return undefined
  const problem = problemOf(p, copyOf(p, p.default))
  return problem && `default of ${problem}`
}

/** Not a list or a class instance, such as the schema object of a library. A plain object from another frame or
 *  window has a different Object.prototype, so this asks whether the prototype has one of its own. */
function isPlain(value: object): boolean {
  const prototype: unknown = Object.getPrototypeOf(value)
  return prototype === null || Object.getPrototypeOf(prototype) === null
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
  // nothing left to test: plainCopy has checked a json value, and problemOf refuses one that is not JSON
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

/** What plainCopy returns in place of a copy, for a value that is not JSON, such as a function or a `Date`.
 *  problemOf refuses it. */
const NOT_JSON = Symbol('not JSON')

/** A value copied the way its parameter's type needs, before it is checked. Making the copy of a json value is
 *  its check. A list of any other type is spread: its members can't be changed once they pass, and a hole
 *  becomes undefined, which fits no type. Any other value is handed over unread. */
function copyOf(p: Parameter, value: unknown): unknown {
  // left out, so there is nothing to copy: problemOf says whether that is a problem
  if (value === undefined) return undefined
  if (p.type === 'json') return plainCopy(value)
  return takesList(p) && Array.isArray(value) ? [...value] : value
}

/** A deep copy of a JSON value, or NOT_JSON for anything else. */
function plainCopy(value: unknown): unknown {
  try {
    return jsonCopy(value)
  } catch {
    // no form in JSON, a getter that throws, or nesting that overflows the stack, as in an object that contains itself
    return NOT_JSON
  }
}

/** A deep copy of a JSON value, which throws on anything JSON has no form for. A key that holds undefined is
 *  left out, as an arg is; in a list that would move the members after it, so there it throws. An object is
 *  copied by its own fields, so a class instance becomes a plain object. */
function jsonCopy(value: unknown): unknown {
  if (value === null || typeof value === 'string' || typeof value === 'boolean' || Number.isFinite(value)) return value
  if (Array.isArray(value)) return Array.from(value, jsonCopy)
  // the tag, not the prototype: a plain object from another frame or window has a different Object.prototype
  if (Object.prototype.toString.call(value) !== '[object Object]') throw new TypeError('not JSON')
  const entries = Object.entries(value as object).filter(([, member]) => member !== undefined)
  return Object.fromEntries(entries.map(([key, member]) => [key, jsonCopy(member)]))
}
