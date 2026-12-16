import { describe, expect, it } from 'vitest'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'

import { FAILED, Registry, ok } from '@ufo-soft/caelus'
import type { Args, Handler, Parameter } from '@ufo-soft/caelus'
import { cli } from '@ufo-soft/caelus-cli'
import { mcp } from '@ufo-soft/caelus-mcp'

const text: Parameter = { name: 'text', type: 'string', description: 'What to add' }
const count: Parameter = { name: 'count', type: 'integer', description: 'How many' }
const verbose: Parameter = { name: 'verbose', type: 'boolean', description: 'Say more' }
const note: Parameter = { name: 'note', type: 'string', description: 'A remark', optional: true }
const color: Parameter = {
  name: 'color',
  type: 'string',
  description: 'Which color',
  enum: ['red', 'green'],
  default: 'red',
}
const tags: Parameter = { name: 'tags', type: 'string', description: 'Labels', array: true, optional: true }
const ids: Parameter = { name: 'ids', type: 'integer', description: 'Which ones', array: true, optional: true }
const meta: Parameter = { name: 'meta', type: 'json', description: 'Anything else', optional: true }
const wrap: Parameter = { name: 'wrap', type: 'boolean', description: 'Wrap long lines', default: true }
const labels: Parameter = { name: 'labels', type: 'string', description: 'Labels', array: true, default: ['x'] }
const sizes: Parameter = {
  name: 'sizes',
  type: 'string',
  description: 'Which sizes',
  array: true,
  optional: true,
  enum: ['s', 'm', 'l'],
}

/** One description and the same input written for the CLI and for a call. */
interface Case {
  readonly name: string
  readonly parameters: readonly Parameter[]
  readonly argv: readonly string[]
  readonly call: Args
}

/** What one surface's handler received over its runs, and whether each run signalled failure. */
interface Run {
  readonly received: Args[]
  readonly failed: boolean[]
}

/** Changes every list and plain object inside a value, members first. */
function spoil(value: unknown): void {
  if (typeof value !== 'object' || value === null) return
  Object.values(value).forEach(spoil)
  if (Array.isArray(value)) value.push('spoiled')
  else Object.assign(value, { spoiled: true })
}

/** A handler that records a copy of its args, then changes them, as a careless app handler might. */
function careless(): { received: Args[]; handler: Handler } {
  const received: Args[] = []
  const handler: Handler = (args) => {
    received.push(structuredClone(args))
    spoil(args)
    return ok()
  }
  return { received, handler }
}

function registryOf(parameters: readonly Parameter[], handler: Handler): Registry {
  const registry = new Registry()
  registry.register({ name: 'run', command: { description: 'Run it', parameters }, handler })
  return registry
}

const quiet = { out: () => {}, err: () => {} }

/** Each surface runs the case twice on one registry, so a change a handler makes can reach the second run. */
async function viaCore({ parameters, call }: Case): Promise<Run> {
  const { received, handler } = careless()
  const registry = registryOf(parameters, handler)
  const once = async () => (await registry.invoke('run', call)).kind === FAILED
  return { failed: [await once(), await once()], received }
}

async function viaCli({ parameters, argv }: Case): Promise<Run> {
  const { received, handler } = careless()
  const registry = registryOf(parameters, handler)
  const once = async () => (await cli(registry, ['run', ...argv], 'app', quiet)) !== 0
  return { failed: [await once(), await once()], received }
}

async function viaMcp({ parameters, call }: Case): Promise<Run> {
  const { received, handler } = careless()
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
  await mcp(registryOf(parameters, handler), { name: 'app', version: '0' }).connect(serverSide)
  const client = new Client({ name: 'test', version: '0' })
  await client.connect(clientSide)
  const once = async () => (await client.callTool({ name: 'run', arguments: call })).isError === true
  return { failed: [await once(), await once()], received }
}

/** A surface's runs on its own copy of the case, so one that spoils its input can't reach the others,
 *  with the copy's parameters as the runs left them. */
async function alone(via: (c: Case) => Promise<Run>, c: Case) {
  const own = structuredClone(c)
  return { ...(await via(own)), parameters: own.parameters }
}

const everySurface = async (c: Case) => ({
  core: await alone(viaCore, c),
  cli: await alone(viaCli, c),
  mcp: await alone(viaMcp, c),
})

const agree: Case[] = [
  { name: 'a string', parameters: [text], argv: ['--text', 'milk'], call: { text: 'milk' } },
  { name: 'an integer', parameters: [count], argv: ['--count', '2'], call: { count: 2 } },
  { name: 'a boolean flag given', parameters: [verbose], argv: ['--verbose'], call: { verbose: true } },
  { name: 'an enum', parameters: [color], argv: ['--color', 'green'], call: { color: 'green' } },
  { name: 'a list of strings', parameters: [tags], argv: ['--tags', 'a', 'b'], call: { tags: ['a', 'b'] } },
  { name: 'a list of integers', parameters: [ids], argv: ['--ids', '1', '2'], call: { ids: [1, 2] } },
  {
    name: 'a json value',
    parameters: [meta],
    argv: ['--meta', '{"w":390,"deep":[1,null,{"k":"v"}]}'],
    call: { meta: { w: 390, deep: [1, null, { k: 'v' }] } },
  },
  {
    name: 'a json value that does not fit its schema, which no surface checks',
    parameters: [{ ...meta, schema: { type: 'object', required: ['width'] } }],
    argv: ['--meta', '["tall"]'],
    call: { meta: ['tall'] },
  },
  { name: 'a default left out', parameters: [labels], argv: [], call: {} },
  {
    name: 'a parameter named like something every object inherits, left out',
    parameters: [{ ...note, name: 'toString' }],
    argv: [],
    call: {},
  },
  {
    name: 'a parameter named like something every object inherits, given',
    parameters: [{ ...note, name: 'toString' }],
    argv: ['--toString', 'short'],
    call: { toString: 'short' },
  },
  {
    name: 'a list of integers with a default, given a value',
    parameters: [{ ...ids, default: [9] }],
    argv: ['--ids', '1', '2'],
    call: { ids: [1, 2] },
  },
  { name: 'an optional left out', parameters: [note], argv: [], call: {} },
  { name: 'a boolean left out', parameters: [verbose], argv: [], call: {} },
  { name: 'a boolean on by default, turned off', parameters: [wrap], argv: ['--no-wrap'], call: { wrap: false } },
  { name: 'an enum on a list', parameters: [sizes], argv: ['--sizes', 's', 'l'], call: { sizes: ['s', 'l'] } },
  {
    name: 'several parameters together',
    parameters: [text, count, verbose, color, tags, meta, wrap],
    argv: ['--text', 'milk', '--count', '2', '--verbose', '--tags', 'a', 'b', '--meta', '{"w":1}'],
    call: { text: 'milk', count: 2, verbose: true, tags: ['a', 'b'], meta: { w: 1 } },
  },
]

const refused: Case[] = [
  { name: 'a value outside an enum', parameters: [color], argv: ['--color', 'blue'], call: { color: 'blue' } },
  { name: 'a wrong type', parameters: [count], argv: ['--count', 'two'], call: { count: 'two' } },
  { name: 'a required arg left out', parameters: [text], argv: [], call: {} },
  { name: 'an arg no parameter describes', parameters: [note], argv: ['--colour', 'red'], call: { colour: 'red' } },
]

describe('every surface hands a handler the same args', () => {
  it.each(agree)('$name', async (c) => {
    const runs = await everySurface(c)

    for (const [surface, run] of Object.entries(runs)) {
      expect(run.failed, surface).toEqual([false, false])
      expect(run.received, surface).toHaveLength(2)
      expect(run.received[1], surface).toStrictEqual(run.received[0])
      expect(run.parameters, surface).toStrictEqual(c.parameters)
    }
    expect(runs.cli.received).toStrictEqual(runs.core.received)
    expect(runs.mcp.received).toStrictEqual(runs.core.received)
  })
})

// Every surface ends in registry.invoke, so these pass whichever layer refuses. They show that no adapter
// turns bad input into good input; an adapter's own refusal is tested in its package.
describe('every surface refuses the same args', () => {
  it.each(refused)('$name', async (c) => {
    for (const [surface, run] of Object.entries(await everySurface(c))) {
      expect(run.received, surface).toEqual([])
      expect(run.failed, surface).toEqual([true, true])
    }
  })
})

describe('known differences between the surfaces', () => {
  const empty: Case = { name: 'an empty list', parameters: [tags], argv: ['--tags'], call: { tags: [] } }
  const nullJson: Case = {
    name: 'null for a json parameter',
    parameters: [{ ...meta, name: 'details', optional: false }],
    argv: ['--details', 'null'],
    call: { details: null },
  }
  const negated: Case = {
    name: 'a parameter whose name starts with no-',
    parameters: [{ ...verbose, name: 'no-cache' }],
    argv: ['--no-cache'],
    call: { 'no-cache': true },
  }

  // a known difference: an option given no values is a usage error, so the CLI can't pass an empty list
  it(`${empty.name}: the core and MCP hand it over, the CLI can't pass one`, async () => {
    const runs = await everySurface(empty)

    expect(runs.core.received).toStrictEqual([{ tags: [] }, { tags: [] }])
    expect(runs.mcp.received).toStrictEqual(runs.core.received)
    expect(runs.cli.received).toEqual([])
    expect(runs.cli.failed).toEqual([true, true])
  })

  // a known difference: commander turns a null parse result into an empty string
  it(`${nullJson.name}: the core and MCP hand over null, the CLI an empty string`, async () => {
    const runs = await everySurface(nullJson)

    expect(runs.core.received).toStrictEqual([{ details: null }, { details: null }])
    expect(runs.mcp.received).toStrictEqual(runs.core.received)
    expect(runs.cli.received).toStrictEqual([{ details: '' }, { details: '' }])
  })

  // a known difference: commander reads any --no-x as turning x off, so the CLI refuses the name outright
  it(`${negated.name}: the core and MCP take it as it is, the CLI rejects it`, async () => {
    const core = await alone(viaCore, negated)

    expect(core.received).toStrictEqual([{ 'no-cache': true }, { 'no-cache': true }])
    expect((await alone(viaMcp, negated)).received).toStrictEqual(core.received)
    await expect(alone(viaCli, negated)).rejects.toThrow('no-cache')
  })
})
