import { Readable } from 'node:stream'
import { describe, expect, it, vi } from 'vitest'
import { InvalidArgumentError } from 'commander'

import { Registry, failed, forward, ok } from '@ufo-soft/caelus'
import type { Args, Parameter } from '@ufo-soft/caelus'
import { argsOf, cli, optionOf } from '../src/cli.js'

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

/** A registry with `add` (the three scalar types, all required), `make` (every optional shape), `show`
 *  (a boolean that is on by default) and a few one-liners. `received` captures what those three got. */
function registryOf(received: Args[] = []): Registry {
  const registry = new Registry()
  registry.register([
    {
      name: 'add',
      command: { description: 'Add a thing', parameters: [text, count, verbose] },
      handler: (args) => {
        received.push(args)
        return ok(`added ${args.text}`)
      },
    },
    {
      name: 'make',
      command: { description: 'Make a thing', parameters: [note, color, tags, ids, meta] },
      handler: (args) => {
        received.push(args)
        return ok()
      },
    },
    {
      name: 'show',
      command: { description: 'Show a thing', parameters: [wrap] },
      handler: (args) => {
        received.push(args)
        return ok()
      },
    },
    { name: 'fail', command: { description: 'Always fails', parameters: [] }, handler: () => failed('nope') },
    {
      name: 'partial',
      command: { description: 'Fails with data', parameters: [] },
      handler: () => failed('1 of 2 failed', { done: ['a'] }),
    },
    { name: 'quiet', command: { description: 'Says nothing', parameters: [] }, handler: () => ok() },
    { name: 'data', command: { description: 'Returns an object', parameters: [] }, handler: () => ok({ n: 1 }) },
  ])
  return registry
}

/** Captures what the CLI writes. */
function io() {
  const out: string[] = []
  const err: string[] = []
  return {
    out: (s: string) => void out.push(s),
    err: (s: string) => void err.push(s),
    written: () => out.join(''),
    errors: () => err.join(''),
  }
}

describe('optionOf', () => {
  it('a string parameter is a mandatory option taking a value', () => {
    const option = optionOf(text)

    expect(option.flags).toBe('--text <value>')
    expect(option.description).toBe('What to add')
    expect(option.mandatory).toBe(true)
    expect(option.parseArg!('milk', undefined)).toBe('milk')
  })

  it('an integer parameter is mandatory and parses its value', () => {
    const option = optionOf(count)

    expect(option.flags).toBe('--count <value>')
    expect(option.mandatory).toBe(true)
    expect(option.parseArg!('42', undefined)).toBe(42)
    expect(option.parseArg!('-7', undefined)).toBe(-7)
  })

  it('an integer parameter rejects anything but a safe integer as a usage error', () => {
    const parse = optionOf(count).parseArg!

    for (const raw of ['abc', '4.2', '', '1e3', '99999999999999999999']) {
      expect(() => parse(raw, undefined)).toThrow(InvalidArgumentError)
    }
  })

  it('a boolean parameter is a flag defaulting to false', () => {
    const option = optionOf(verbose)

    expect(option.flags).toBe('--verbose')
    expect(option.mandatory).toBe(false)
    expect(option.defaultValue).toBe(false)
  })

  it('a boolean written as defaulting to false is the same flag as one that says nothing', () => {
    expect(optionOf({ ...verbose, default: false }).flags).toBe(optionOf(verbose).flags)
  })

  it('a boolean defaulting to true is a flag that turns it off', () => {
    const option = optionOf(wrap)

    expect(option.flags).toBe('--no-wrap')
    expect(option.mandatory).toBe(false)
  })

  it('an optional parameter is not mandatory and has no default', () => {
    const option = optionOf(note)

    expect(option.flags).toBe('--note <value>')
    expect(option.mandatory).toBe(false)
    expect(option.defaultValue).toBeUndefined()
  })

  it('a default is the value when the option is left out, and makes it not mandatory', () => {
    const option = optionOf(color)

    expect(option.mandatory).toBe(false)
    expect(option.defaultValue).toBe('red')
  })

  it('an enum limits a string to its values', () => {
    const option = optionOf(color)

    expect(option.argChoices).toEqual(['red', 'green'])
    expect(option.parseArg!('green', undefined)).toBe('green')
    expect(() => option.parseArg!('blue', undefined)).toThrow(InvalidArgumentError)
  })

  it('a name starting with no- is refused, whatever the type: commander would read it as turning a flag off', () => {
    expect(() => optionOf({ ...verbose, name: 'no-cache' })).toThrow('no-cache')
    expect(() => optionOf({ ...note, name: 'no-reply' })).toThrow('no-reply')
    expect(() => optionOf({ ...wrap, name: 'no-wrap' })).toThrow('no-wrap')
  })

  it('a name that only begins with the letters no is an ordinary option', () => {
    expect(optionOf({ ...note, name: 'notes' }).flags).toBe('--notes <value>')
  })

  it('an enum on anything but a string is ignored', () => {
    const option = optionOf({ ...count, enum: ['1', '2'] })

    expect(option.argChoices).toBeUndefined()
    expect(option.parseArg!('3', undefined)).toBe(3)
  })

  it('an array parameter takes several values', () => {
    const option = optionOf(tags)

    expect(option.flags).toBe('--tags <value...>')
    expect(option.variadic).toBe(true)
  })

  it('an array of integers parses each value and collects them in order', () => {
    const parse = optionOf(ids).parseArg!

    expect(parse('1', undefined)).toEqual([1])
    expect(parse('2', [1])).toEqual([1, 2])
    expect(() => parse('x', [1])).toThrow(InvalidArgumentError)
  })

  it('a given list replaces a default list instead of adding to it', () => {
    const fallback = [9]
    const parse = optionOf({ ...ids, default: fallback }).parseArg!

    expect(parse('1', fallback)).toEqual([1])
  })

  it('a json parameter parses its value as JSON, and anything else is a usage error', () => {
    const parse = optionOf(meta).parseArg!

    expect(parse('{"w":390,"deep":[1,null]}', undefined)).toEqual({ w: 390, deep: [1, null] })
    expect(parse('"text"', undefined)).toBe('text')
    expect(() => parse('{w:390}', undefined)).toThrow(InvalidArgumentError)
  })
})

describe('argsOf', () => {
  it('keys parsed option values by parameter name', () => {
    const options = [text, count, verbose].map(optionOf)

    expect(argsOf(options, { text: 'milk', count: 2, verbose: false })).toEqual({
      text: 'milk',
      count: 2,
      verbose: false,
    })
  })

  it('reads the camelCased attribute commander produces for a dashed name', () => {
    const options = [optionOf({ name: 'dry-run', type: 'boolean', description: '' })]

    expect(argsOf(options, { dryRun: true })).toEqual({ 'dry-run': true })
  })

  it('keys a flag that turns a boolean off by the parameter name, not the flag', () => {
    const dashed: Parameter = { name: 'soft-wrap', type: 'boolean', description: '', default: true }

    expect(argsOf([optionOf(wrap)], { wrap: false })).toEqual({ wrap: false })
    expect(argsOf([optionOf(dashed)], { softWrap: false })).toEqual({ 'soft-wrap': false })
  })

  it('leaves out a parameter that has no value, instead of carrying it as undefined', () => {
    const options = [text, note].map(optionOf)

    expect(argsOf(options, { text: 'milk', note: undefined })).toStrictEqual({ text: 'milk' })
  })

  it('reads a value from the parsed values themselves, not from what every object inherits', () => {
    const inherited: Parameter = { name: 'constructor', type: 'string', description: 'A format', optional: true }

    expect(argsOf([optionOf(inherited)], {})).toStrictEqual({})
  })
})

describe('cli', () => {
  it('a subcommand with options invokes the command with typed args, prints the data, exits 0', async () => {
    const received: Args[] = []
    const t = io()

    const code = await cli(registryOf(received), ['add', '--text', 'milk', '--count', '2', '--verbose'], 'app', t)

    expect(code).toBe(0)
    expect(received).toEqual([{ text: 'milk', count: 2, verbose: true }])
    expect(t.written()).toBe('added milk\n')
    expect(t.errors()).toBe('')
  })

  it('a flag left out is false', async () => {
    const received: Args[] = []

    await cli(registryOf(received), ['add', '--text', 'milk', '--count', '2'], 'app', io())

    expect(received).toEqual([{ text: 'milk', count: 2, verbose: false }])
  })

  it('a boolean defaulting to true is true when left out and false when turned off', async () => {
    const received: Args[] = []

    await cli(registryOf(received), ['show'], 'app', io())
    await cli(registryOf(received), ['show', '--no-wrap'], 'app', io())

    expect(received).toStrictEqual([{ wrap: true }, { wrap: false }])
  })

  it('nothing given: only the default arrives', async () => {
    const received: Args[] = []

    expect(await cli(registryOf(received), ['make'], 'app', io())).toBe(0)
    expect(received).toStrictEqual([{ color: 'red' }])
  })

  it('every optional shape arrives typed: a choice, lists, and a JSON value', async () => {
    const received: Args[] = []
    const lists = ['--tags', 'a', 'b', '--ids', '1', '2']
    const argv = ['make', '--note', 'hi', '--color', 'green', ...lists, '--meta', '{"w":390}']

    expect(await cli(registryOf(received), argv, 'app', io())).toBe(0)
    expect(received).toStrictEqual([{ note: 'hi', color: 'green', tags: ['a', 'b'], ids: [1, 2], meta: { w: 390 } }])
  })

  it('a list written by repeating the flag is the same list as one written with spaces', async () => {
    const received: Args[] = []

    await cli(registryOf(received), ['make', '--tags', 'a', 'b', '--ids', '1', '2'], 'app', io())
    await cli(registryOf(received), ['make', '--tags', 'a', '--ids', '1', '--tags', 'b', '--ids', '2'], 'app', io())

    expect(received[1]).toStrictEqual(received[0])
    expect(received[0]).toStrictEqual({ color: 'red', tags: ['a', 'b'], ids: [1, 2] })
  })

  it('a list with a default: the default when left out, and a given list replaces it', async () => {
    const received: Args[] = []
    const registry = new Registry()
    registry.register({
      name: 'pick',
      command: {
        description: 'Pick things',
        parameters: [
          { ...ids, default: [9] },
          { ...tags, default: ['x'] },
        ],
      },
      handler: (args) => {
        received.push(args)
        return ok()
      },
    })

    await cli(registry, ['pick'], 'app', io())
    await cli(registry, ['pick', '--ids', '1', '2', '--tags', 'a', 'b'], 'app', io())
    await cli(registry, ['pick', '--ids', '1', '--tags', 'a', '--ids', '2', '--tags', 'b'], 'app', io())

    expect(received).toStrictEqual([
      { ids: [9], tags: ['x'] },
      { ids: [1, 2], tags: ['a', 'b'] },
      { ids: [1, 2], tags: ['a', 'b'] },
    ])
  })

  it('every run gets the default as written, even after a handler changed the one it got', async () => {
    const labels: Parameter = { ...tags, default: ['x'] }
    const received: string[][] = []
    const registry = new Registry()
    registry.register({
      name: 'pick',
      command: { description: 'Pick things', parameters: [labels] },
      handler: (args) => {
        const given = args.tags as string[]
        received.push([...given])
        given.push('y')
        return ok()
      },
    })

    await cli(registry, ['pick'], 'app', io())
    await cli(registry, ['pick'], 'app', io())

    expect(received).toEqual([['x'], ['x']])
    expect(labels.default).toEqual(['x'])
  })

  it('a value outside the enum is a usage error naming the choices: exit 1, nothing invoked', async () => {
    const received: Args[] = []
    const t = io()

    expect(await cli(registryOf(received), ['make', '--color', 'blue'], 'app', t)).toBe(1)
    expect(received).toEqual([])
    expect(t.errors()).toContain('red, green')
  })

  it('malformed JSON is a usage error carrying the parser message', async () => {
    const t = io()

    expect(await cli(registryOf(), ['make', '--meta', '{w:390}'], 'app', t)).toBe(1)
    expect(t.errors()).toContain('expected JSON')
  })

  it('a failed outcome prints the reason to stderr and exits 1', async () => {
    const t = io()

    expect(await cli(registryOf(), ['fail'], 'app', t)).toBe(1)
    expect(t.errors()).toContain('nope')
    expect(t.written()).toBe('')
  })

  it('a failed outcome with data prints the data to stdout, the reason to stderr, and exits 1', async () => {
    const t = io()

    expect(await cli(registryOf(), ['partial'], 'app', t)).toBe(1)
    expect(t.written()).toBe('{"done":["a"]}\n')
    expect(t.errors()).toContain('1 of 2 failed')
  })

  it('a forwarded reply that is not an outcome exits 1 with nothing on stdout', async () => {
    const t = io()
    const registry = new Registry()
    registry.register(forward({ far: { description: 'Runs elsewhere', parameters: [] } }, async () => JSON.parse('{}')))

    expect(await cli(registry, ['far'], 'app', t)).toBe(1)
    expect(t.written()).toBe('')
    expect(t.errors()).toContain('the reply was not an outcome')
  })

  it('null data prints nothing; other data prints as JSON', async () => {
    const quiet = io()
    const data = io()

    await cli(registryOf(), ['quiet'], 'app', quiet)
    await cli(registryOf(), ['data'], 'app', data)

    expect(quiet.written()).toBe('')
    expect(data.written()).toBe('{"n":1}\n')
  })

  it('a missing mandatory option is a usage error: exit 1, nothing invoked', async () => {
    const received: Args[] = []
    const t = io()

    expect(await cli(registryOf(received), ['add', '--count', '2'], 'app', t)).toBe(1)
    expect(received).toEqual([])
    expect(t.errors()).toContain('--text')
  })

  it('a non-integer value is a usage error carrying the parser message', async () => {
    const t = io()

    expect(await cli(registryOf(), ['add', '--text', 'x', '--count', 'two'], 'app', t)).toBe(1)
    expect(t.errors()).toContain('expected an integer')
  })

  it('--help lists every command with its description under the given name, exits 0', async () => {
    const t = io()

    expect(await cli(registryOf(), ['--help'], 'myapp', t)).toBe(0)
    expect(t.written()).toContain('Usage: myapp')
    expect(t.written()).toContain('add')
    expect(t.written()).toContain('Add a thing')
    expect(t.written()).toContain('fail')
  })

  it('an unknown command is a usage error', async () => {
    const t = io()

    expect(await cli(registryOf(), ['nope'], 'app', t)).toBe(1)
    expect(t.errors()).toContain('nope')
  })

  it('a parameter the CLI cannot express fails the whole CLI, before any command runs', async () => {
    const received: Args[] = []
    const registry = registryOf(received)
    registry.register({
      name: 'fetch',
      command: { description: 'Fetch a thing', parameters: [{ ...verbose, name: 'no-cache' }] },
      handler: () => ok(),
    })

    await expect(cli(registry, ['add', '--text', 'milk', '--count', '2'], 'app', io())).rejects.toThrow('no-cache')
    expect(received).toEqual([])
  })

  describe('an option given as -', () => {
    /** Runs `make` with the options, and this text on stdin. */
    async function piped(stdin: string, ...options: string[]) {
      const received: Args[] = []
      const read = vi.fn(() => Promise.resolve(stdin))
      const t = { ...io(), in: read }
      const code = await cli(registryOf(received), ['make', ...options], 'app', t)
      return { code, received, errors: t.errors(), reads: read.mock.calls.length }
    }

    it('takes its value from stdin: text as it is, and JSON parsed', async () => {
      expect((await piped('a long remark', '--note', '-')).received).toEqual([{ color: 'red', note: 'a long remark' }])
      expect((await piped('a long remark', '--note=-')).received).toEqual([{ color: 'red', note: 'a long remark' }])
      expect((await piped('{"w":390}\n', '--meta', '-')).received).toEqual([{ color: 'red', meta: { w: 390 } }])
    })

    it('loses one final newline, which echo and editors add, and keeps every other', async () => {
      expect((await piped('milk\n', '--note', '-')).received).toMatchObject([{ note: 'milk' }])
      expect((await piped('milk\r\n', '--note', '-')).received).toMatchObject([{ note: 'milk' }])
      expect((await piped('\ntwo\nlines\n\n', '--note', '-')).received).toMatchObject([{ note: '\ntwo\nlines\n' }])
    })

    it('may be an integer, a choice, or one member of a list', async () => {
      expect((await piped('green\n', '--color', '-')).received).toEqual([{ color: 'green' }])
      expect((await piped('2\n', '--ids', '1', '-', '3')).received).toEqual([{ color: 'red', ids: [1, 2, 3] }])
    })

    it('never reads the text as options', async () => {
      expect((await piped('--color=green', '--tags', 'a', '-')).received).toEqual([
        { color: 'red', tags: ['a', '--color=green'] },
      ])
    })

    it('is a usage error when the text does not fit, and the error does not repeat the text', async () => {
      const { code, received, errors, reads } = await piped('secret', '--meta', '-')

      expect(code).toBe(1)
      expect(received).toEqual([])
      expect(reads).toBe(1)
      expect(errors).toContain('expected JSON')
      expect(errors).not.toContain('secret')
    })

    it('is a usage error when there are two, since there is one stdin', async () => {
      const { code, received, errors, reads } = await piped('x', '--note', '-', '--meta=-')

      expect(code).toBe(1)
      expect(received).toEqual([])
      expect(errors).toBe('error: only one option can read stdin\n')
      expect(reads).toBe(0)
    })

    it('is a usage error when stdin is empty, as after a command that failed, but not when it is an empty line', async () => {
      const { code, received, errors } = await piped('', '--note', '-')

      expect(code).toBe(1)
      expect(received).toEqual([])
      expect(errors).toBe('error: stdin is empty\n')
      expect((await piped('\n', '--note', '-')).received).toEqual([{ color: 'red', note: '' }])
    })

    it('is what makes the CLI read stdin: otherwise it is left alone', async () => {
      const { received, reads } = await piped('x', '--note=a=-', '--tags', 'a - b', '--meta', '"-"')

      expect(received).toEqual([{ color: 'red', note: 'a=-', tags: ['a - b'], meta: '-' }])
      expect(reads).toBe(0)
    })

    it('may be a plain dash, when that is the text on stdin', async () => {
      expect((await piped('-', '--note', '-')).received).toEqual([{ color: 'red', note: '-' }])
    })

    it('does not hide a parameter the CLI cannot express, and stdin is not read for it', async () => {
      const read = vi.fn(() => Promise.resolve('x'))
      const registry = registryOf()
      registry.register({
        name: 'fetch',
        command: { description: 'Fetch a thing', parameters: [{ ...verbose, name: 'no-cache' }] },
        handler: () => ok(),
      })
      const running = (...argv: string[]) => cli(registry, ['make', ...argv], 'app', { ...io(), in: read })

      await expect(running('--note', '-')).rejects.toThrow('no-cache')
      await expect(running('--note', '-', '--meta', '-')).rejects.toThrow('no-cache')
      expect(read).not.toHaveBeenCalled()
    })

    it('rejects when stdin cannot be read', async () => {
      const t = { ...io(), in: () => Promise.reject(new Error('stdin broke')) }

      await expect(cli(registryOf(), ['make', '--note', '-'], 'app', t)).rejects.toThrow('stdin broke')
    })

    it('is a plain value when the Io has no stdin to read', async () => {
      const received: Args[] = []
      const t = io()

      expect(await cli(registryOf(received), ['make', '--note', '-'], 'app', t)).toBe(0)
      expect(received).toEqual([{ color: 'red', note: '-' }])
      expect(await cli(registryOf(), ['make', '--meta', '-'], 'app', t)).toBe(1)
      expect(t.errors()).toContain('expected JSON')
    })

    it('reads all of the process stdin by default, however many parts it arrives in', async () => {
      const received: Args[] = []
      const stdin = Readable.from([Buffer.from('two '), Buffer.from('parts\n')])
      const spy = vi.spyOn(process, 'stdin', 'get').mockReturnValue(stdin as typeof process.stdin)

      const code = await cli(registryOf(received), ['make', '--note', '-'], 'app').finally(() => spy.mockRestore())

      expect(code).toBe(0)
      expect(received).toEqual([{ color: 'red', note: 'two parts' }])
    })
  })
})
