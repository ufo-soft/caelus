import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'

import { Registry, bind, failed, forward, ok, outcomeOf, render, validate } from '../src/core.js'
import type { Args, Command, Commands, Handler, Parameter, Readers, Registration } from '../src/core.js'

/** A registry with "doThingInCoolApp" registered. `received` captures what the
 *  handler actually got, so the happy path is assertable. */
function registryWithCoolThing(received: string[]): Registry {
  const registry = new Registry()

  registry.register({
    name: 'doThingInCoolApp',
    command: {
      description: 'super cool function for library',
      parameters: [
        {
          name: 'message',
          type: 'string',
          description: 'Message to be printed out by function',
        },
      ],
    },
    handler: ({ message }) => {
      received.push(message as string)
      return ok()
    },
  })

  return registry
}

const text: Parameter = { name: 'text', type: 'string', description: 'What to add' }
const count: Parameter = { name: 'count', type: 'integer', description: 'How many' }
const loud: Parameter = { name: 'loud', type: 'boolean', description: 'Say more' }
const wrap: Parameter = { name: 'wrap', type: 'boolean', description: 'Wrap long lines', default: true }
const note: Parameter = { name: 'note', type: 'string', description: 'A remark', optional: true }
const color: Parameter = { name: 'color', type: 'string', description: 'Which', enum: ['red', 'green'], default: 'red' }
const tags: Parameter = { name: 'tags', type: 'string', description: 'Labels', array: true, optional: true }
const ids: Parameter = { name: 'ids', type: 'integer', description: 'Which ones', array: true, optional: true }
const meta: Parameter = { name: 'meta', type: 'json', description: 'Anything else', optional: true }
const colors: Parameter = { name: 'colors', type: 'string', description: 'Some', enum: ['red', 'green'], array: true }
const metas: Parameter = { name: 'metas', type: 'json', description: 'Anything, repeated', array: true }

const trivial = (name: string): Registration => ({
  name,
  command: { description: name, parameters: [] },
  handler: () => ok(),
})

describe('Registry', () => {
  it('invoke with a valid string arg returns Ok and runs the handler', async () => {
    const received: string[] = []
    const registry = registryWithCoolThing(received)

    const outcome = await registry.invoke('doThingInCoolApp', { message: 'this is a message' })

    expect(outcome).toEqual(ok())
    expect(received).toEqual(['this is a message'])
  })

  it('invoke with a wrong arg type returns Failed and skips the handler', async () => {
    const received: string[] = []
    const registry = registryWithCoolThing(received)

    const outcome = await registry.invoke('doThingInCoolApp', { message: 1234 })

    expect(outcome).toEqual(failed('message: expected a string'))
    expect(received).toEqual([])
  })

  it('invoke hands the handler the checked args, defaults filled in', async () => {
    const received: Args[] = []
    const registry = new Registry()
    registry.register({
      name: 'make',
      command: { description: 'Make a thing', parameters: [color, tags, loud] },
      handler: (args) => {
        received.push(args)
        return ok()
      },
    })

    expect(await registry.invoke('make', {})).toEqual(ok())
    expect(await registry.invoke('make', { tags: ['a'], loud: true })).toEqual(ok())
    expect(received).toStrictEqual([
      { color: 'red', loud: false },
      { color: 'red', tags: ['a'], loud: true },
    ])
  })

  it('a default is handed over as a copy: a handler that changes its arg leaves the description as written', async () => {
    const labels: Parameter = { ...tags, default: ['a'] }
    const registry = new Registry()
    registry.register({
      name: 'show',
      command: { description: 'Show labels', parameters: [labels] },
      handler: (args) => {
        const given = args.tags as string[]
        given.push('b')
        return ok(given)
      },
    })

    expect(await registry.invoke('show', {})).toStrictEqual(ok(['a', 'b']))
    expect(await registry.invoke('show', {})).toStrictEqual(ok(['a', 'b']))
    expect(labels.default).toStrictEqual(['a'])
  })

  it('the handler gets its own copy of the args: changing them leaves the caller’s as passed', async () => {
    const registry = new Registry()
    registry.register({
      name: 'show',
      command: { description: 'Show labels', parameters: [tags, meta] },
      handler: (args) => {
        const labels = args.tags as string[]
        labels.push('b')
        Object.assign(args.meta as object, { seen: true })
        return ok()
      },
    })
    const passed = { tags: ['a'], meta: { w: 390 } }

    await registry.invoke('show', passed)

    expect(passed).toStrictEqual({ tags: ['a'], meta: { w: 390 } })
  })

  it('a forwarder checks before it sends, and sends the defaults', async () => {
    const sent: Args[] = []
    const registry = new Registry()
    registry.register(
      forward({ make: { description: 'Make', parameters: [color] } }, async (_name, args) => {
        sent.push(args)
        return ok()
      }),
    )

    expect(await registry.invoke('make', { color: 'blue' })).toEqual(failed('color: expected one of red, green'))
    expect(await registry.invoke('make', {})).toEqual(ok())
    expect(sent).toStrictEqual([{ color: 'red' }])
  })

  it('invoke of an unknown command returns Failed', async () => {
    const outcome = await new Registry().invoke('nope', {})

    expect(outcome).toEqual(failed('no command named nope'))
  })

  it('invoke awaits an async handler', async () => {
    const registry = new Registry()
    registry.register({
      ...trivial('slow'),
      handler: () => Promise.resolve(ok('done')),
    })

    expect(await registry.invoke('slow', {})).toEqual(ok('done'))
  })

  it('register(list) registers every registration', () => {
    const registry = new Registry()
    const names = ['a', 'b', 'c']

    registry.register(names.map(trivial))

    for (const name of names) expect(registry.retrieve(name)?.name).toBe(name)
  })

  it('all() returns every registration', () => {
    const registry = new Registry()
    const names = ['a', 'b', 'c']
    registry.register(names.map(trivial))

    expect(registry.all().map((r) => r.name)).toEqual(names)
  })

  it('bind() pairs each description with the handler under the same key', async () => {
    const registry = new Registry()
    const commands = {
      up: { description: 'Up', parameters: [] },
      down: { description: 'Down', parameters: [] },
    } satisfies Commands

    registry.register(bind(commands, { up: () => ok('went up'), down: () => ok('went down') }))

    expect(registry.all().map((r) => [r.name, r.command.description])).toEqual([
      ['up', 'Up'],
      ['down', 'Down'],
    ])
    expect(await registry.invoke('up', {})).toEqual(ok('went up'))
    expect(await registry.invoke('down', {})).toEqual(ok('went down'))
  })

  it('bind() requires exactly the described keys (checked by tsc, not at runtime)', () => {
    const commands = { up: { description: 'Up', parameters: [] } } satisfies Commands

    // @ts-expect-error a described command with no handler
    bind(commands, {})
    // @ts-expect-error a handler for a command that is not described
    bind(commands, { up: () => ok(), sideways: () => ok() })

    const optional: { up: Command; down?: Command } = commands
    // @ts-expect-error an optional description still needs its handler
    bind(optional, { up: () => ok() })

    const widened: Commands = commands
    // @ts-expect-error descriptions typed as plain Commands can't be checked, so they're refused
    bind(widened, {})
  })

  it('forward() registrations carry the description and send name and args through', async () => {
    const sent: [string, Args][] = []
    const registry = new Registry()
    registry.register(
      forward(
        { add: { description: 'Add', parameters: [{ name: 'text', type: 'string', description: 'What' }] } },
        async (name, args) => {
          sent.push([name, args])
          return ok('from afar')
        },
      ),
    )

    expect(registry.retrieve('add')?.command.description).toBe('Add')
    expect(await registry.invoke('add', { text: 'milk' })).toEqual(ok('from afar'))
    expect(sent).toEqual([['add', { text: 'milk' }]])
  })

  it("a command's meta comes back as the app wrote it, from bind() and from forward()", () => {
    const commands = {
      clear: { description: 'Remove every todo', parameters: [], meta: { title: 'Clear all', group: 'Todos' } },
    } satisfies Commands
    const bound = new Registry()
    bound.register(bind(commands, { clear: () => ok() }))
    const forwarding = new Registry()
    forwarding.register(forward(commands, async () => ok()))

    expect(bound.retrieve('clear')?.command.meta).toBe(commands.clear.meta)
    expect(forwarding.retrieve('clear')?.command.meta).toBe(commands.clear.meta)
  })

  it('failed() carries data when given some, and has no data key when given none', () => {
    expect(failed('1 of 2 failed', { done: ['a'] })).toStrictEqual({
      kind: 'failed',
      reason: '1 of 2 failed',
      data: { done: ['a'] },
    })
    expect(failed('nope')).toStrictEqual({ kind: 'failed', reason: 'nope' })
  })

  it("invoke returns a handler's failure with its data", async () => {
    const registry = new Registry()
    registry.register({
      name: 'run',
      command: { description: 'Run it', parameters: [] },
      handler: () => failed('1 of 2 failed', { done: ['a'] }),
    })

    expect(await registry.invoke('run', {})).toStrictEqual(failed('1 of 2 failed', { done: ['a'] }))
  })

  it("outcomeOf() accepts both kinds, keeps a failure's data, and is undefined for anything else", () => {
    expect(outcomeOf({ kind: 'ok', data: 3 })).toStrictEqual(ok(3))
    expect(outcomeOf({ kind: 'failed', reason: 'nope' })).toStrictEqual(failed('nope'))
    expect(outcomeOf({ kind: 'failed', reason: '1 of 2 failed', data: { done: ['a'] } })).toStrictEqual(
      failed('1 of 2 failed', { done: ['a'] }),
    )

    const others = [null, {}, [], 'ok', { kind: 'failed', reason: 3 }, { kind: 'pending', reason: 'nope' }]
    for (const value of others) expect(outcomeOf(value)).toBeUndefined()
  })

  it('outcomeOf() builds the outcome anew: an ok without data has null, and other keys are left behind', () => {
    expect(outcomeOf({ kind: 'ok' })).toStrictEqual(ok(null))
    expect(outcomeOf({ kind: 'ok', data: 1, trace: 't' })).toStrictEqual(ok(1))
  })

  it('a forwarded reply that is not an outcome is a failure', async () => {
    for (const reply of ['{}', 'null']) {
      const registry = new Registry()
      registry.register(
        forward({ far: { description: 'Runs elsewhere', parameters: [] } }, async () => JSON.parse(reply)),
      )

      expect(await registry.invoke('far', {})).toStrictEqual(failed('the reply was not an outcome'))
    }
  })

  it('a send that rejects makes the invoke reject with the same error', async () => {
    const down = new Error('socket closed')
    const registry = new Registry()
    registry.register(forward({ far: { description: 'Runs elsewhere', parameters: [] } }, () => Promise.reject(down)))

    await expect(registry.invoke('far', {})).rejects.toBe(down)
  })

  it('render() is a string as-is, other data as JSON, no data as nothing', () => {
    expect(render('added milk')).toBe('added milk')
    expect(render({ n: 1 })).toBe('{"n":1}')
    expect(render(3)).toBe('3')
    expect(render(null)).toBe('')
    expect(render(undefined)).toBe('')
  })

  it('retrieve() returns a registration, or undefined when absent', () => {
    const registry = registryWithCoolThing([])

    const found = registry.retrieve('doThingInCoolApp')
    expect(found?.name).toBe('doThingInCoolApp')
    expect(found?.command.description).toBe('super cool function for library')

    expect(registry.retrieve('nope')).toBeUndefined()
  })
})

describe('register refuses a command whose parameters are declared wrong', () => {
  const taking = (...parameters: Parameter[]): Registration => ({
    ...trivial('make'),
    command: { description: 'Make it', parameters },
  })
  const registering =
    (...parameters: Parameter[]) =>
    () =>
      new Registry().register(taking(...parameters))

  it('a default of the wrong type', () => {
    expect(registering({ ...text, default: 5 })).toThrow('parameters of make: default of text: expected a string')
    expect(registering({ ...count, default: '5' })).toThrow('parameters of make: default of count: expected an integer')
    expect(registering({ ...loud, default: 'yes' })).toThrow(
      'parameters of make: default of loud: expected true or false',
    )
  })

  it('a default of null, unless the parameter is json', () => {
    expect(registering({ ...note, default: null })).toThrow('parameters of make: default of note: expected a string')
    expect(registering({ ...loud, default: null })).toThrow(
      'parameters of make: default of loud: expected true or false',
    )
    expect(registering({ ...meta, default: null })).not.toThrow()
  })

  it('a default outside the enum', () => {
    expect(registering({ ...color, default: 'blue' })).toThrow(
      'parameters of make: default of color: expected one of red, green',
    )
  })

  it('a default that is no list, or has a member that does not fit, on a parameter that takes a list', () => {
    const reason = 'parameters of make: default of ids: expected a list, each an integer'

    expect(registering({ ...ids, default: 1 })).toThrow(reason)
    expect(registering({ ...ids, default: [1, '2'] })).toThrow(reason)
  })

  it('a json default that is not JSON, such as a function or a BigInt', () => {
    const reason = 'parameters of make: default of meta: expected plain data'

    expect(registering({ ...meta, default: () => 1 })).toThrow(reason)
    expect(registering({ ...meta, default: { n: 1n } })).toThrow(reason)
  })

  it('an enum on anything but a string', () => {
    expect(registering({ ...count, enum: ['1', '2'] })).toThrow(
      'parameters of make: count: enum applies only to a string',
    )
    expect(registering({ ...loud, enum: ['yes'] })).toThrow('parameters of make: loud: enum applies only to a string')
    expect(registering({ ...meta, enum: ['a'] })).toThrow('parameters of make: meta: enum applies only to a string')
  })

  it('an array on a boolean', () => {
    expect(registering({ ...loud, array: true })).toThrow('parameters of make: loud: array does not apply to a boolean')
  })

  it('a schema on anything but json', () => {
    const schema = { type: 'object' }

    expect(registering({ ...text, schema })).toThrow('parameters of make: text: schema applies only to json')
    expect(registering({ ...ids, schema })).toThrow('parameters of make: ids: schema applies only to json')
  })

  it('a schema that is not JSON, such as one holding a BigInt or a function', () => {
    const reason = 'parameters of make: schema of meta: expected a JSON Schema as plain data'

    expect(registering({ ...meta, schema: { type: 'integer', maximum: 1n } })).toThrow(reason)
    expect(registering({ ...meta, schema: { properties: { at: { check: () => true } } } })).toThrow(reason)
  })

  it('a schema that is not a plain object, such as a list or the object of a schema library', () => {
    class Schema {
      readonly type = 'object'
    }
    const reason = 'parameters of make: schema of meta: expected a JSON Schema as plain data'

    expect(registering({ ...meta, schema: new Schema() })).toThrow(reason)
    expect(registering({ ...meta, schema: [{ type: 'string' }] })).toThrow(reason)
  })

  it('wherever it is among the parameters, and the first one is the one named', () => {
    expect(registering(text, { ...count, default: '5' }, { ...loud, array: true })).toThrow(
      'parameters of make: default of count: expected an integer',
    )
  })

  it('along with every other command in the same list', () => {
    const registry = new Registry()

    expect(() => registry.register([trivial('first'), taking({ ...count, default: '5' })])).toThrow(
      'parameters of make: default of count: expected an integer',
    )
    expect(registry.all()).toEqual([])
  })

  it('and keeps the command already registered under that name', () => {
    const registry = new Registry()
    const first = taking(count)
    registry.register(first)

    expect(() => registry.register(taking({ ...count, default: '5' }))).toThrow()
    expect(registry.retrieve('make')).toBe(first)
  })

  it('but not one whose fields fit, or say nothing', () => {
    const fitting = [text, count, loud, wrap, note, color, tags, ids, meta, colors, metas]

    expect(registering(...fitting)).not.toThrow()
    expect(registering({ ...ids, default: [1, 2] }, { ...colors, default: [] })).not.toThrow()
    expect(registering({ ...loud, array: false, optional: true }, { ...count, enum: undefined })).not.toThrow()
    expect(registering({ ...meta, schema: { type: 'object' } }, { ...metas, schema: {} })).not.toThrow()
    expect(registering({ ...meta, schema: runInNewContext('({ type: "object" })') as object })).not.toThrow()
  })
})

describe('readers', () => {
  const at: Parameter = { name: 'at', type: 'string', description: 'A position, as line:col' }

  const location = (raw: unknown) => {
    const [, line, col] = /^(\d+):(\d+)$/.exec(raw as string) ?? []
    return line && col ? ok({ line: Number(line), col: Number(col) }) : failed('expected line:col')
  }

  const echo: Handler = (args) => ok(args)

  /** A reader that hands every value over as it is, and the values it was given. */
  function recorder() {
    const raws: unknown[] = []
    const reader = (raw: unknown) => {
      raws.push(raw)
      return ok(raw)
    }
    return { raws, reader }
  }

  /** A registry whose one command, "run", takes these parameters through these readers. */
  function registryOf(parameters: readonly Parameter[], readers: Readers, handler: Handler = echo): Registry {
    const registry = new Registry()
    registry.register({ name: 'run', command: { description: 'Run it', parameters }, handler, readers })
    return registry
  }

  it('the handler receives what a reader returned, and every other arg as it was', async () => {
    const registry = registryOf([at, text], { at: location })

    const outcome = await registry.invoke('run', { at: '10:4', text: 'milk' })

    expect(outcome).toStrictEqual(ok({ at: { line: 10, col: 4 }, text: 'milk' }))
  })

  it('a failed reader is a failed outcome naming the arg, and the handler does not run', async () => {
    const received: Args[] = []
    const registry = registryOf([at], { at: location }, (args) => {
      received.push(args)
      return ok()
    })

    expect(await registry.invoke('run', { at: 'here' })).toEqual(failed('at: expected line:col'))
    expect(received).toEqual([])
  })

  it("a failed reader's data stays on the outcome", async () => {
    const known = (raw: unknown) => (raw === 'milk' ? ok(raw) : failed('no such todo', { known: ['milk'] }))
    const registry = registryOf([text], { text: known })

    expect(await registry.invoke('run', { text: 'eggs' })).toStrictEqual(
      failed('text: no such todo', { known: ['milk'] }),
    )
  })

  it('the first failure stops: the readers after it do not run', async () => {
    const { raws, reader } = recorder()
    const registry = registryOf([at, text], { at: location, text: reader })

    expect(await registry.invoke('run', { at: 'here', text: 'milk' })).toEqual(failed('at: expected line:col'))
    expect(raws).toEqual([])
  })

  it('a reader may be async, beside one that is not', async () => {
    const idOf = async (raw: unknown) => (raw === 'milk' ? ok(7) : failed('no such todo'))
    const registry = registryOf([at, text], { at: location, text: idOf })

    expect(await registry.invoke('run', { at: '10:4', text: 'milk' })).toStrictEqual(
      ok({ at: { line: 10, col: 4 }, text: 7 }),
    )
    expect(await registry.invoke('run', { at: '10:4', text: 'eggs' })).toEqual(failed('text: no such todo'))
  })

  it('a reader that throws rejects the invoke, as a handler that throws does', async () => {
    const broken = () => {
      throw new Error('kaboom')
    }

    await expect(registryOf([at], { at: broken }).invoke('run', { at: '10:4' })).rejects.toThrow('kaboom')
  })

  it('a list reaches its reader whole, and may become something else', async () => {
    const sum = (raw: unknown) => ok((raw as number[]).reduce((total, n) => total + n, 0))

    expect(await registryOf([ids], { ids: sum }).invoke('run', { ids: [1, 2, 3] })).toStrictEqual(ok({ ids: 6 }))
  })

  it('an arg left out is read as its default, and not at all when it has none', async () => {
    const { raws, reader } = recorder()
    const registry = registryOf([color, note], { color: reader, note: reader })

    expect(await registry.invoke('run', {})).toStrictEqual(ok({ color: 'red' }))
    expect(raws).toEqual(['red'])
  })

  it('an arg left out is not read when every object inherits its name', async () => {
    const { raws, reader } = recorder()
    const registry = registryOf([{ ...note, name: 'toString' }], { toString: reader })

    expect((await registry.invoke('run', {})).kind).toBe('ok')
    expect(raws).toEqual([])
  })

  it('args that do not fit their parameters never reach a reader', async () => {
    const { raws, reader } = recorder()

    expect(await registryOf([at], { at: reader }).invoke('run', { at: 5 })).toEqual(failed('at: expected a string'))
    expect(raws).toEqual([])
  })

  it('a reader for a name that is no parameter is refused when the command is registered', () => {
    expect(() => registryOf([at], { ta: location })).toThrow('readers of run: ta: not a parameter')
  })

  it('a list with a refused registration in it registers none of them', () => {
    const registry = new Registry()
    const refused: Registration = { ...trivial('second'), readers: { ta: location } }

    expect(() => registry.register([trivial('first'), refused])).toThrow('readers of second: ta: not a parameter')
    expect(registry.all()).toEqual([])
  })

  it('bind() gives no readers to a command named like something every object inherits', () => {
    const commands = { toString: { description: 'Show it', parameters: [] } } satisfies Commands

    const [registration] = bind(commands, { toString: echo })

    expect(registration.readers).toBeUndefined()
  })

  it('bind() gives each command its own readers, and refuses an undescribed command (checked by tsc)', async () => {
    const commands = {
      go: { description: 'Go there', parameters: [at] },
      show: { description: 'Show it', parameters: [at] },
    } satisfies Commands
    const registry = new Registry()
    registry.register(bind(commands, { go: echo, show: echo }, { go: { at: location } }))

    expect(await registry.invoke('go', { at: '10:4' })).toStrictEqual(ok({ at: { line: 10, col: 4 } }))
    expect(await registry.invoke('show', { at: '10:4' })).toStrictEqual(ok({ at: '10:4' }))

    // @ts-expect-error readers for a command that is not described
    bind(commands, { go: echo, show: echo }, { sideways: { at: location } })
  })

  it('a forwarder sends the arg as given, and the owning registry reads it once', async () => {
    const { raws, reader } = recorder()
    const commands = { run: { description: 'Run it', parameters: [at] } } satisfies Commands
    const owner = registryOf([at], { at: reader })
    const sent: Args[] = []
    const page = new Registry()
    page.register(
      forward(commands, (name, args) => {
        sent.push(args)
        return owner.invoke(name, args)
      }),
    )

    expect(await page.invoke('run', { at: '10:4' })).toStrictEqual(ok({ at: '10:4' }))
    expect(sent).toStrictEqual([{ at: '10:4' }])
    expect(raws).toEqual(['10:4'])
  })

  it('a handler with no readers still starts before invoke returns', async () => {
    const started: string[] = []
    const registry = new Registry()
    registry.register({
      ...trivial('now'),
      handler: () => {
        started.push('now')
        return ok()
      },
    })

    const outcome = registry.invoke('now', {})

    expect(started).toEqual(['now'])
    expect(await outcome).toEqual(ok())
  })
})

describe('validate', () => {
  it('args that fit come back as given', () => {
    const args = { text: 'milk', count: 2, loud: true }

    expect(validate([text, count, loud], args)).toStrictEqual(ok(args))
  })

  it('a required arg left out is a problem naming it', () => {
    expect(validate([text, count], { text: 'milk' })).toEqual(failed('count: required'))
    expect(validate([text], { text: undefined })).toEqual(failed('text: required'))
  })

  it('an optional arg left out stays out', () => {
    expect(validate([note, tags, meta], {})).toStrictEqual(ok({}))
  })

  it('a default is filled in when the arg is left out, and a given value replaces it', () => {
    expect(validate([color], {})).toStrictEqual(ok({ color: 'red' }))
    expect(validate([color], { color: 'green' })).toStrictEqual(ok({ color: 'green' }))
  })

  it('a boolean is false when left out, or true when its default says so', () => {
    expect(validate([loud, wrap], {})).toStrictEqual(ok({ loud: false, wrap: true }))
    expect(validate([loud, wrap], { loud: true, wrap: false })).toStrictEqual(ok({ loud: true, wrap: false }))
  })

  it('a value of the wrong type is a problem saying what was expected', () => {
    expect(validate([text], { text: 3 })).toEqual(failed('text: expected a string'))
    expect(validate([count], { count: '2' })).toEqual(failed('count: expected an integer'))
    expect(validate([count], { count: 2.5 })).toEqual(failed('count: expected an integer'))
    expect(validate([loud], { loud: 'yes' })).toEqual(failed('loud: expected true or false'))
  })

  it('a string outside its enum is a problem naming the choices', () => {
    expect(validate([color], { color: 'blue' })).toEqual(failed('color: expected one of red, green'))
  })

  it('a list is checked member by member, and an empty one fits', () => {
    expect(validate([tags, ids], { tags: ['a', 'b'], ids: [] })).toStrictEqual(ok({ tags: ['a', 'b'], ids: [] }))
    expect(validate([tags], { tags: 'a' })).toEqual(failed('tags: expected a list, each a string'))
    expect(validate([ids], { ids: [1, 'x'] })).toEqual(failed('ids: expected a list, each an integer'))
  })

  it('a list with a hole in it does not fit, whatever its members are', () => {
    const holed = <T>(member: T): T[] => Object.assign([], { 0: member, 2: member })

    expect(validate([ids], { ids: holed(1) })).toEqual(failed('ids: expected a list, each an integer'))
    expect(validate([tags], { tags: holed('a') })).toEqual(failed('tags: expected a list, each a string'))
    expect(validate([colors], { colors: holed('red') })).toEqual(
      failed('colors: expected a list, each one of red, green'),
    )
    expect(validate([metas], { metas: holed(1) })).toEqual(failed('metas: expected a list, each plain data'))
  })

  it('a value that fits no parameter is refused by each of them, and never thrown', () => {
    const parameters: [Parameter, string][] = [
      [text, 'a string'],
      [count, 'an integer'],
      [loud, 'true or false'],
      [color, 'one of red, green'],
      [meta, 'plain data'],
      [tags, 'a list, each a string'],
      [ids, 'a list, each an integer'],
      [colors, 'a list, each one of red, green'],
      [metas, 'a list, each plain data'],
    ]
    const run = () => 1
    const misfits = [run, Symbol('s'), { run }, [run]]

    for (const [p, expected] of parameters) {
      for (const value of misfits) {
        expect(validate([p], { [p.name]: value })).toEqual(failed(`${p.name}: expected ${expected}`))
      }
    }
  })

  it('a parameter whose array is truthy takes a list, as it does in the CLI and MCP', () => {
    const loose = { ...ids, array: 1 } as unknown as Parameter

    expect(validate([loose], { ids: [1, 2] })).toStrictEqual(ok({ ids: [1, 2] }))
    expect(validate([loose], { ids: 1 })).toEqual(failed('ids: expected a list, each an integer'))
  })

  it('json takes any value, null included', () => {
    const nested = { ratio: -1.5, large: 1e300, gone: null, off: false, blank: '', rows: [], more: {} }

    for (const value of [{ w: 390 }, [1, null], 'text', 0, false, null, nested, [nested]]) {
      expect(validate([meta], { meta: value })).toStrictEqual(ok({ meta: value }))
    }
  })

  it('a json value that JSON has no form for is a problem, at any depth', () => {
    class Tagged {
      a = 1
      get [Symbol.toStringTag]() {
        return 'Tagged'
      }
    }
    const circular: Record<string, unknown> = {}
    circular.self = circular
    const unreadable = {
      get a(): never {
        throw new Error('read')
      },
    }
    const primitives = [() => 1, Symbol('s'), 1n, NaN, Infinity, -Infinity]
    const builtIns = [new Date(0), new Map([['a', 1]]), new Set([1]), /a/, new Error('e'), new Uint8Array(1)]
    const files = [new Blob(['a']), new File(['a'], 'a.txt')]
    const objects = [new Number(1), new Tagged(), { a: 1, [Symbol.toStringTag]: 'Tagged' }, circular, unreadable]

    for (const value of [...primitives, ...builtIns, ...files, ...objects]) {
      for (const holder of [value, { at: value }, [value], { rows: [{ at: value }] }]) {
        expect(validate([meta], { meta: holder })).toEqual(failed('meta: expected plain data'))
      }
    }
  })

  it('undefined in a json object is left out, as an undefined arg is, and in a json list it is a problem', () => {
    const size = { width: undefined, height: 10, at: { x: undefined } }

    expect(validate([meta], { meta: size })).toStrictEqual(ok({ meta: { height: 10, at: {} } }))
    expect(validate([meta], { meta: [1, undefined] })).toEqual(failed('meta: expected plain data'))
    expect(validate([meta], { meta: { rows: [undefined] } })).toEqual(failed('meta: expected plain data'))
  })

  it('a json value behind a Proxy, such as the reactive state of a page, is copied as plain data', () => {
    const state = new Proxy({ rows: new Proxy([1, 2], {}) }, {})

    expect(validate([meta], { meta: state })).toStrictEqual(ok({ meta: { rows: [1, 2] } }))
  })

  it('a class instance is copied as a plain object of its own fields, without its getters, methods or toJSON', () => {
    class Money {
      units = 5
      unset = undefined
      get total() {
        return 5
      }
      toJSON() {
        return '5.00'
      }
    }

    expect(validate([meta], { meta: new Money() })).toStrictEqual(ok({ meta: { units: 5 } }))
  })

  it('a key of a json object that is a symbol or not enumerable is left out', () => {
    const marked = Object.defineProperty({ a: 1, [Symbol('s')]: 2 }, 'hidden', { value: 3 })
    const checked = validate([meta], { meta: marked })

    expect(checked.kind === 'ok' && Reflect.ownKeys(checked.data.meta as object)).toEqual(['a'])
  })

  it('a json object from another window, or with no prototype, is plain data, and a Date from one is not', () => {
    const elsewhere = runInNewContext('({ plain: { a: [1] }, date: new Date(0) })')
    const bare = Object.assign(Object.create(null), { a: [1] })

    expect(validate([meta], { meta: elsewhere.plain })).toStrictEqual(ok({ meta: { a: [1] } }))
    expect(validate([meta], { meta: bare })).toStrictEqual(ok({ meta: { a: [1] } }))
    expect(validate([meta], { meta: elsewhere.date })).toEqual(failed('meta: expected plain data'))
  })

  it('a __proto__ key in a json object is kept as data, and sets no prototype', () => {
    const checked = validate([meta], { meta: JSON.parse('{"__proto__":{"admin":true}}') })
    const copy = (checked.kind === 'ok' && checked.data.meta) as object

    expect(JSON.stringify(copy)).toBe('{"__proto__":{"admin":true}}')
    expect(Object.getPrototypeOf(copy)).toBe(Object.prototype)
  })

  it('an arg is read once: one that changes between reads is handed over as it was checked', () => {
    let reads = 0
    const args = {
      get text() {
        return reads++ === 0 ? 'a' : 42
      },
    }

    expect(validate([text], args)).toStrictEqual(ok({ text: 'a' }))
    expect(reads).toBe(1)
  })

  it('a json value is copied once', () => {
    let reads = 0
    const value = {
      get w() {
        reads++
        return 390
      },
    }

    expect(validate([meta], { meta: value })).toStrictEqual(ok({ meta: { w: 390 } }))
    expect(reads).toBe(1)
  })

  it('a list that carries more than its members fits, and comes back as its members alone', () => {
    const labels = Object.assign(['a'], { extra: () => 1 })

    expect(validate([tags], { tags: labels })).toStrictEqual(ok({ tags: ['a'] }))
    expect(validate([metas], { metas: labels })).toStrictEqual(ok({ metas: ['a'] }))
    expect(validate([meta], { meta: labels })).toStrictEqual(ok({ meta: ['a'] }))
  })

  it('a list given where one value is expected is refused without being read', () => {
    const unreadable = Object.assign(['a'], {
      [Symbol.iterator]: (): never => {
        throw new Error('read')
      },
    })

    expect(validate([text], { text: unreadable })).toEqual(failed('text: expected a string'))
    expect(validate([count], { count: unreadable })).toEqual(failed('count: expected an integer'))
    expect(validate([loud], { loud: unreadable })).toEqual(failed('loud: expected true or false'))
    expect(validate([{ ...loud, array: true }], { loud: unreadable })).toEqual(failed('loud: expected true or false'))
  })

  it('null is a value, not absence: it fills no default and fits no other type', () => {
    expect(validate([color], { color: null })).toEqual(failed('color: expected one of red, green'))
    expect(validate([note], { note: null })).toEqual(failed('note: expected a string'))
  })

  it('an arg no parameter describes is a problem', () => {
    expect(validate([color], { colour: 'green' })).toEqual(failed('colour: not a parameter'))
  })

  it('every problem is reported', () => {
    const outcome = validate([text, count, color], { count: 'two', color: 'blue', extra: 1 })

    expect(outcome).toEqual(
      failed('extra: not a parameter; text: required; count: expected an integer; color: expected one of red, green'),
    )
  })

  it('a default is checked like a given value', () => {
    expect(validate([{ ...color, default: 'blue' }], {})).toEqual(failed('color: expected one of red, green'))
  })

  it('an enum on anything but a string, and an array on a boolean, are ignored', () => {
    expect(validate([{ ...count, enum: ['1', '2'] }], { count: 3 })).toStrictEqual(ok({ count: 3 }))
    expect(validate([{ ...loud, array: true }], { loud: true })).toStrictEqual(ok({ loud: true }))
  })

  it('a parameter is read from the args themselves, not from what every object inherits', () => {
    const inherited: Parameter = { name: 'toString', type: 'string', description: 'A format', optional: true }

    expect(validate([inherited], {})).toStrictEqual(ok({}))
  })

  it('args that are no object are a failed outcome, not a throw', () => {
    for (const args of [null, undefined, 5, 'abc', ['a']]) {
      expect(validate([note], args as unknown as Args)).toEqual(failed('args: expected an object'))
    }
  })
})
