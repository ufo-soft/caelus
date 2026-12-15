import { describe, expect, it } from 'vitest'

import { Registry, bind, failed, forward, ok, render, validate } from '../src/core.js'
import type { Args, Command, Commands, Parameter, Registration } from '../src/core.js'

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

  it('a list with a hole in it does not fit, unless its members are json', () => {
    const holed = <T>(member: T): T[] => Object.assign([], { 0: member, 2: member })

    expect(validate([ids], { ids: holed(1) })).toEqual(failed('ids: expected a list, each an integer'))
    expect(validate([tags], { tags: holed('a') })).toEqual(failed('tags: expected a list, each a string'))
    expect(validate([colors], { colors: holed('red') })).toEqual(
      failed('colors: expected a list, each one of red, green'),
    )
    expect(validate([metas], { metas: holed(1) })).toStrictEqual(ok({ metas: holed(1) }))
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
    const misfits = [run, Symbol('s'), { run }, [run], Object.assign([{ a: 1 }], { run })]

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
    for (const value of [{ w: 390 }, [1, null], 'text', 0, false, null]) {
      expect(validate([meta], { meta: value })).toStrictEqual(ok({ meta: value }))
    }
  })

  it('a json value that cannot be copied, such as one holding a function, is a problem', () => {
    expect(validate([meta], { meta: () => 1 })).toEqual(failed('meta: expected plain data'))
    expect(validate([meta], { meta: { on: { click: () => 1 } } })).toEqual(failed('meta: expected plain data'))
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
