import { text as textOf } from 'node:stream/consumers'

import { Command, CommanderError, InvalidArgumentError, Option } from 'commander'

import { FAILED, render } from '@ufo-soft/caelus'
import type { Args, Parameter, ParameterType, Registration, Registry } from '@ufo-soft/caelus'

/** Where the CLI writes and reads. Defaults to the process streams; tests hand in their own. */
export interface Io {
  out(text: string): void
  err(text: string): void
  /** All of stdin, read when there is a `-` among the arguments. Without it, a `-` is a value like any other. */
  in?(): Promise<string>
}

const stdio: Io = {
  out: (text) => process.stdout.write(text),
  err: (text) => process.stderr.write(text),
  // as a stream: readFileSync(0) can fail with EAGAIN on a pipe that is slow or large
  in: () => textOf(process.stdin),
}

/** What commander hands an action: values keyed by camelCased option name, not by parameter name. */
export type OptionValues = Record<string, unknown>

/** Exposes the registry as a CLI named `name`: one subcommand per command, one option per parameter,
 *  all derived. Resolves to the exit code; the caller decides whether to exit the process. */
export async function cli(registry: Registry, argv: readonly string[], name: string, io: Io = stdio): Promise<number> {
  const root = new Command(name).exitOverride().configureOutput({ writeOut: io.out, writeErr: io.err })
  for (const registration of registry.all()) subcommand(root, registration, registry, io)
  try {
    const piped = await pipedInto(root, argv, io)
    if (piped !== undefined) root.commands.flatMap((sub) => sub.options).forEach((option) => readStdin(option, piped))
    await root.parseAsync(argv, { from: 'user' })
    return 0
  } catch (e) {
    if (e instanceof CommanderError) return e.exitCode
    throw e
  }
}

/** The text of stdin when argv has a `-`, without the final newline that echo and editors add. Read before the
 *  parse, because commander does not wait for an option's parser, so a `-` that no option takes is read for too.
 *  Empty is refused: it is what a command that failed without data leaves in a pipe. */
async function pipedInto(root: Command, argv: readonly string[], io: Io): Promise<string | undefined> {
  const dashes = argv.filter((arg) => /^(--[^=]+=)?-$/.test(arg))
  if (!io.in || dashes.length === 0) return undefined
  if (dashes.length > 1) return root.error('error: only one option can read stdin')
  const text = await io.in()
  return text === '' ? root.error('error: stdin is empty') : text.replace(/\r?\n$/, '')
}

/** Makes `-` stand for the piped text. A flag takes no value, so it has no parser to change. */
function readStdin(option: Option, piped: string): void {
  const parse = option.parseArg
  if (parse) option.argParser((raw, previous) => parse(raw === '-' ? piped : raw, previous))
}

// root.command() rather than addCommand(): only the former copies exitOverride and output config to the child
function subcommand(
  root: Command,
  { name, command: { description, parameters } }: Registration,
  registry: Registry,
  io: Io,
): void {
  const options = parameters.map(optionOf)
  const sub = root.command(name).description(description)
  for (const option of options) sub.addOption(option)
  sub.action(async (opts: OptionValues) => {
    const outcome = await registry.invoke(name, argsOf(options, opts))
    const text = render(outcome.data)
    if (text) io.out(text + '\n')
    if (outcome.kind === FAILED) sub.error(outcome.reason)
  })
}

/** One commander option per parameter. A boolean is a flag: `--name` turns it on, or `--no-name` turns it
 *  off when it defaults to true. Anything else takes a value, or several for an array, written after one
 *  flag or by repeating it; it is mandatory unless optional or defaulted. Throws on a name the CLI can't carry. */
export function optionOf(parameter: Parameter): Option {
  const { name, type, description } = parameter
  // commander reads any --no-x as "turn x off", whatever the type, and stores it under x with the wrong value
  if (name.startsWith('no-')) throw new Error(`parameter "${name}": a CLI option can't have a name starting with "no-"`)
  if (type === 'boolean' && parameter.default === true) return new Option(`--no-${name}`, description)
  if (type === 'boolean') return new Option(`--${name}`, description).default(false)
  const option = new Option(`--${name} <value${parameter.array ? '...' : ''}>`, description)
  if (type === 'string' && parameter.enum) option.choices(parameter.enum)
  else option.argParser(parserOf(parameter))
  if (parameter.default !== undefined) return option.default(parameter.default)
  return parameter.optional ? option : option.makeOptionMandatory()
}

/** Parsed values back under their parameter names, leaving out any that has none. An option's
 *  attributeName() is the camelCased key commander stores the value under. A value is read from the
 *  parsed values' own keys, so an option named like something every object inherits can be absent. */
export function argsOf(options: readonly Option[], opts: OptionValues): Args {
  const given = (key: string): unknown => (Object.hasOwn(opts, key) ? opts[key] : undefined)
  const entries = options.map((option) => [parameterName(option), given(option.attributeName())])
  return Object.fromEntries(entries.filter(([, value]) => value !== undefined))
}

// an option's name() is the parameter name, except that a flag turning a boolean off carries a `no-` in front
const parameterName = (option: Option): string => (option.negate ? option.name().slice('no-'.length) : option.name())

type Parse = (raw: string, previous: unknown) => unknown

const PARSE: Partial<Record<ParameterType, (raw: string) => unknown>> = { integer, json }

/** What turns one raw token into the parameter's value. Text is already its value. */
function parserOf({ type, array, default: fallback }: Parameter): Parse {
  const one = PARSE[type] ?? ((raw: string) => raw)
  return array ? (raw, previous) => [...collected(previous, fallback), one(raw)] : one
}

/** The values a list option has taken so far. A custom parser replaces commander's own collecting, and
 *  the first `previous` it hands over is the default, which a given list replaces. */
const collected = (previous: unknown, fallback: unknown): unknown[] =>
  Array.isArray(previous) && previous !== fallback ? previous : []

function integer(raw: string): number {
  if (!/^-?\d+$/.test(raw) || !Number.isSafeInteger(Number(raw))) throw new InvalidArgumentError('expected an integer')
  return Number(raw)
}

function json(raw: string): unknown {
  try {
    return JSON.parse(raw)
  } catch {
    throw new InvalidArgumentError('expected JSON')
  }
}
