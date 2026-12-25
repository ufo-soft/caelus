import { once } from 'node:events'
import { PassThrough, Readable, Writable } from 'node:stream'
import { describe, expect, it } from 'vitest'
import { z } from 'zod/v4'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'

import { Registry, failed, ok } from '@ufo-soft/caelus'
import type { Args, Parameter } from '@ufo-soft/caelus'
import { mcp, resultOf, shapeOf, stdio } from '../src/mcp.js'
import type { Annotate } from '../src/mcp.js'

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

const INFO = { name: 'test-app', version: '1.0.0' }

describe('shapeOf', () => {
  it('string and integer are required; boolean is optional and false by default, as in the CLI', () => {
    const shape = z.object(shapeOf([text, count, verbose]))

    expect(shape.parse({ text: 'milk', count: 2, verbose: true })).toEqual({ text: 'milk', count: 2, verbose: true })
    expect(shape.parse({ text: 'milk', count: 2 })).toEqual({ text: 'milk', count: 2, verbose: false })
    expect(shape.safeParse({ count: 2 }).success).toBe(false)
  })

  it('an integer parameter rejects a non-integer and a string', () => {
    const shape = z.object(shapeOf([count]))

    expect(shape.safeParse({ count: 2.5 }).success).toBe(false)
    expect(shape.safeParse({ count: '2' }).success).toBe(false)
  })

  it('no parameters is an empty shape', () => {
    expect(shapeOf([])).toEqual({})
  })

  it('an optional parameter may be left out, and is then absent', () => {
    const shape = z.object(shapeOf([note]))

    expect(shape.parse({})).toStrictEqual({})
    expect(shape.parse({ note: 'hi' })).toEqual({ note: 'hi' })
  })

  it('a default is the value when the parameter is left out', () => {
    const shape = z.object(shapeOf([color]))

    expect(shape.parse({})).toEqual({ color: 'red' })
    expect(shape.parse({ color: 'green' })).toEqual({ color: 'green' })
  })

  it('an enum limits a string to its values, and is ignored on any other type', () => {
    expect(z.object(shapeOf([color])).safeParse({ color: 'blue' }).success).toBe(false)
    expect(z.object(shapeOf([{ ...count, enum: ['1', '2'] }])).parse({ count: 3 })).toEqual({ count: 3 })
  })

  it('an array parameter is a list of its type', () => {
    const shape = z.object(shapeOf([tags, ids]))

    expect(shape.parse({ tags: ['a', 'b'], ids: [1, 2] })).toEqual({ tags: ['a', 'b'], ids: [1, 2] })
    expect(shape.safeParse({ tags: 'a' }).success).toBe(false)
    expect(shape.safeParse({ ids: [1, 'x'] }).success).toBe(false)
  })

  it('a json parameter takes any JSON value untouched, and is required unless optional', () => {
    const shape = z.object(shapeOf([{ ...meta, optional: false }]))

    for (const value of [{ w: 390, deep: [1, null] }, [1, 'a'], 'text', 3, false, null]) {
      expect(shape.parse({ meta: value })).toEqual({ meta: value })
    }
    expect(shape.safeParse({}).success).toBe(false)
    expect(z.object(shapeOf([meta])).parse({})).toStrictEqual({})
  })

  it('a boolean defaulting to true is true when left out', () => {
    const shape = z.object(shapeOf([wrap]))

    expect(shape.parse({})).toEqual({ wrap: true })
    expect(shape.parse({ wrap: false })).toEqual({ wrap: false })
  })
})

/** A registry with `add` (the three scalar types, all required), `fail`, `boom`, `quiet` and `make` (every
 *  optional shape). `received` captures what add and make got. */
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
    { name: 'fail', command: { description: 'Always fails', parameters: [] }, handler: () => failed('nope') },
    {
      name: 'boom',
      command: { description: 'Throws', parameters: [] },
      handler: () => {
        throw new Error('kaboom')
      },
    },
    { name: 'quiet', command: { description: 'Says nothing', parameters: [] }, handler: () => ok() },
    {
      name: 'make',
      command: { description: 'Make a thing', parameters: [note, color, tags, ids, meta, wrap] },
      handler: (args) => {
        received.push(args)
        return ok()
      },
    },
  ])
  return registry
}

/** A client talking to mcp(registry) over the SDK's in-memory transport pair: the real protocol, no process. */
async function connected(registry: Registry, annotate?: Annotate): Promise<Client> {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
  await mcp(registry, INFO, annotate).connect(serverSide)
  const client = new Client({ name: 'test', version: '0' })
  await client.connect(clientSide)
  return client
}

describe('mcp', () => {
  it('lists one tool per command with its description and the parameters as its input schema', async () => {
    const { tools } = await (await connected(registryOf())).listTools()

    expect(tools.map((t) => t.name)).toEqual(['add', 'fail', 'boom', 'quiet', 'make'])
    expect(tools[0].description).toBe('Add a thing')
    expect(tools[0].inputSchema).toMatchObject({
      type: 'object',
      properties: {
        text: { type: 'string', description: 'What to add' },
        count: { type: 'integer', description: 'How many' },
        verbose: { type: 'boolean', description: 'Say more', default: false },
      },
      required: ['text', 'count'],
    })
    expect(tools[1].inputSchema).toMatchObject({ type: 'object', properties: {} })
  })

  it('advertises a choice, a list, a default, and any value for json, with nothing required when all are optional', async () => {
    const { tools } = await (await connected(registryOf())).listTools()
    const schema = tools[4].inputSchema

    expect(schema.properties).toMatchObject({
      note: { type: 'string' },
      color: { type: 'string', enum: ['red', 'green'], default: 'red' },
      tags: { type: 'array', items: { type: 'string' } },
      ids: { type: 'array', items: { type: 'integer' } },
      wrap: { type: 'boolean', default: true },
    })
    expect(schema.properties!.meta).toEqual({ description: 'Anything else' })
    expect(schema.required ?? []).toEqual([])
  })

  describe('a json parameter with a schema', () => {
    const size = {
      type: 'object',
      properties: { id: { type: 'string' }, width: { type: 'integer' } },
      required: ['width'],
    }
    const either = { oneOf: [{ type: 'string' }, size] }

    function drawing(...parameters: Parameter[]): Registry {
      const registry = new Registry()
      registry.register({ name: 'draw', command: { description: 'Draw', parameters }, handler: () => ok() })
      return registry
    }

    /** What a host is told about one command's parameters. */
    async function advertised(...parameters: Parameter[]) {
      const { tools } = await (await connected(drawing(...parameters))).listTools()
      return tools[0].inputSchema
    }

    const building = (schema: object) => () => mcp(drawing({ ...meta, schema }), INFO)

    it('is advertised as that schema, under the description of the parameter', async () => {
      const { properties, required } = await advertised(
        { ...meta, optional: false, schema: size },
        { ...meta, name: 'shape', schema: { ...either, description: 'replaced' } },
      )

      expect(properties!.meta).toEqual({ ...size, description: 'Anything else' })
      expect(properties!.shape).toEqual({ ...either, description: 'Anything else' })
      expect(required).toEqual(['meta'])
    })

    it('is advertised with its default, and a list advertises the schema for each member', async () => {
      const { properties } = await advertised(
        { ...meta, schema: size, default: { width: 1 } },
        { ...meta, name: 'sizes', schema: size, array: true },
      )

      expect(properties!.meta).toEqual({ ...size, default: { width: 1 }, description: 'Anything else' })
      expect(properties!.sizes).toEqual({ type: 'array', items: size, description: 'Anything else' })
    })

    it('takes a schema that zod wrote', async () => {
      const action = z.toJSONSchema(z.object({ type: z.enum(['click', 'type']), selector: z.string() }))

      expect((await advertised({ ...meta, schema: action })).properties!.meta).toMatchObject({
        type: 'object',
        properties: { type: { enum: ['click', 'type'] }, selector: { type: 'string' } },
        required: ['type', 'selector'],
      })
    })

    it('fails the server when it is built if the schema points into itself, since the host would look elsewhere', () => {
      const node = { type: 'object', properties: { next: { $ref: '#/$defs/node' } } }
      const reason = 'parameter "meta": MCP can\'t advertise a schema with a $ref inside it: '

      expect(building({ type: 'array', items: { $ref: '#' } })).toThrow(reason + '#')
      expect(building({ $defs: { node }, anyOf: [node] })).toThrow(reason + '#/$defs/node')
      expect(building({ anyOf: [{ type: 'null' }, { $ref: '#/$defs/node' }] })).toThrow(reason + '#/$defs/node')
    })

    it('is refused when it is the zod schema itself, not the JSON Schema that zod writes from it', () => {
      const reason = 'parameters of draw: schema of meta: expected a JSON Schema as plain data'

      expect(building(z.object({ width: z.int() }))).toThrow(reason)
      expect(building(z.union([z.string(), z.int()]))).toThrow(reason)
    })

    it('fails the server when it is built if the schema is a $ref itself, which can break the tool list', () => {
      const schema = { $ref: 'https://example.com/size.json', allOf: [{ required: ['width'] }] }

      expect(building(schema)).toThrow(
        'parameter "meta": MCP can\'t advertise a schema that is a $ref itself: https://example.com/size.json',
      )
    })

    it('fails the server when it is built if the schema has an id, since two alike would break the tool list', () => {
      expect(building({ ...size, id: 'Size' })).toThrow(
        'parameter "meta": MCP can\'t advertise a schema with an id: Size',
      )
    })

    it('is left as the app wrote it, however often the tools are listed, and may be frozen', async () => {
      // zod merges nested anyOfs like these in place
      const nullable = () => ({ anyOf: [{ anyOf: [{ type: 'string' }, { type: 'null' }] }, { type: 'number' }] })
      const schema = nullable()
      const frozen = nullable()
      Object.freeze(frozen.anyOf[0])
      const client = await connected(drawing({ ...meta, schema }, { ...meta, name: 'frozen', schema: frozen }))

      expect(await client.listTools()).toEqual(await client.listTools())
      expect(schema).toEqual(nullable())
    })

    it('may be a proxy, as a reactive object is', async () => {
      const { properties } = await advertised({ ...meta, schema: new Proxy(size, {}) })

      expect(properties!.meta).toEqual({ ...size, description: 'Anything else' })
    })

    it('may be typed by an interface, as JSON Schema libraries do', () => {
      interface JsonSchema {
        type: string
      }
      const schema: JsonSchema = { type: 'object' }

      expect(building(schema)).not.toThrow()
    })

    it('may point to another document, and may describe a property named id or $ref', async () => {
      const there = { $ref: 'https://example.com/shapes.json#/$defs/size' }
      const elsewhere = { type: 'object', properties: { size: there } }
      const named = { type: 'object', properties: { id: { type: 'string' }, $ref: { type: 'string' } } }
      const { properties } = await advertised({ ...meta, schema: elsewhere }, { ...meta, name: 'named', schema: named })

      expect(properties!.meta).toEqual({ ...elsewhere, description: 'Anything else' })
      expect(properties!.named).toEqual({ ...named, description: 'Anything else' })
    })
  })

  it('a call with nothing given delivers only the defaults', async () => {
    const received: Args[] = []
    const client = await connected(registryOf(received))

    await client.callTool({ name: 'make', arguments: {} })

    expect(received).toStrictEqual([{ color: 'red', wrap: true }])
  })

  it('a call delivers a choice, lists, and a JSON value as they were sent', async () => {
    const received: Args[] = []
    const client = await connected(registryOf(received))
    const sent = { note: 'hi', color: 'green', tags: ['a', 'b'], ids: [1, 2], meta: { w: 390 }, wrap: false }

    await client.callTool({ name: 'make', arguments: sent })

    expect(received).toStrictEqual([sent])
  })

  it('a value outside the enum never reaches the handler', async () => {
    const received: Args[] = []
    const client = await connected(registryOf(received))

    const result = await client.callTool({ name: 'make', arguments: { color: 'blue' } })

    expect(result.isError).toBe(true)
    expect(received).toEqual([])
  })

  it('a tool call invokes the command with the validated arguments and returns its outcome', async () => {
    const received: Args[] = []
    const client = await connected(registryOf(received))

    const result = await client.callTool({ name: 'add', arguments: { text: 'milk', count: 2 } })

    expect(result).toMatchObject({ content: [{ type: 'text', text: 'added milk' }] })
    expect(received).toEqual([{ text: 'milk', count: 2, verbose: false }])
  })

  it('a failed outcome, and a handler that throws, are error results, not thrown errors', async () => {
    const client = await connected(registryOf())

    expect(await client.callTool({ name: 'fail', arguments: {} })).toMatchObject({
      content: [{ type: 'text', text: 'nope' }],
      isError: true,
    })
    expect(await client.callTool({ name: 'boom', arguments: {} })).toMatchObject({ isError: true })
    expect(await client.callTool({ name: 'quiet', arguments: {} })).toMatchObject({
      content: [{ type: 'text', text: 'ok' }],
    })
  })

  it('invalid arguments never reach the handler', async () => {
    const received: Args[] = []
    const client = await connected(registryOf(received))

    const result = await client.callTool({ name: 'add', arguments: { text: 'milk', count: 'two' } })

    expect(result.isError).toBe(true)
    expect(received).toEqual([])
  })

  it('an argument no parameter describes is an error naming it, advertised as such, and never reaches the handler', async () => {
    const received: Args[] = []
    const client = await connected(registryOf(received))

    const result = await client.callTool({ name: 'add', arguments: { text: 'milk', count: 2, colour: 'red' } })
    const { tools } = await client.listTools()

    expect(result.isError).toBe(true)
    expect(JSON.stringify(result.content)).toContain('colour')
    expect(received).toEqual([])
    expect(tools[0].inputSchema).toMatchObject({ additionalProperties: false })
  })

  it('a parameter named like something every object inherits is read from the arguments themselves', async () => {
    const received: Args[] = []
    const registry = new Registry()
    registry.register({
      name: 'run',
      command: {
        description: 'Run it',
        parameters: [
          { ...note, name: 'toString' },
          { ...count, name: 'valueOf' },
          { ...verbose, name: 'constructor' },
          { ...color, name: 'hasOwnProperty' },
          { ...meta, name: 'isPrototypeOf' },
          { ...tags, name: 'toLocaleString' },
        ],
      },
      handler: (args) => {
        received.push(args)
        return ok()
      },
    })
    const client = await connected(registry)
    const call = (args?: Args) => client.callTool({ name: 'run', ...(args && { arguments: args }) })
    const refusal = async (args?: Args) => {
      const result = await call(args)
      return result.isError ? JSON.stringify(result.content) : 'not refused'
    }
    const everyOne: Args = {
      toString: 'short',
      valueOf: 2,
      constructor: true,
      hasOwnProperty: 'green',
      isPrototypeOf: { k: 1 },
      toLocaleString: ['a'],
    }

    expect((await call({ valueOf: 2 })).isError).toBeFalsy()
    expect((await call(everyOne)).isError).toBeFalsy()
    const handed: Args[] = [{ valueOf: 2, constructor: false, hasOwnProperty: 'red' }, everyOne]
    expect(received).toEqual(handed)

    // valueOf is the one required parameter, so it alone is missing when nothing is given
    const nothingGiven = await refusal({})
    expect(nothingGiven).toContain('valueOf')
    expect(nothingGiven).not.toContain('toString')
    expect(await refusal()).toBe(nothingGiven) // a call may leave the arguments field out altogether
    const wrongType = await refusal({ valueOf: 2, toString: 5 })
    expect(wrongType).toContain('toString')
    expect(wrongType).not.toContain('constructor')
  })

  it('such a parameter is listed exactly like one with an ordinary name', async () => {
    const registry = new Registry()
    registry.register(
      ['toString', 'remark'].map((name) => ({
        name: `with-${name}`,
        command: { description: 'Same', parameters: [{ ...note, name }] },
        handler: () => ok(),
      })),
    )

    const { tools } = await (await connected(registry)).listTools()
    const [inherited, ordinary] = tools.map((t) => JSON.stringify(t.inputSchema))

    expect(inherited).toBe(ordinary.replace('"remark"', '"toString"'))
  })

  // mcp() wraps this method to do the above. The SDK's types mark it private, and mcp() carries on without the
  // wrapping when it is missing, so this is where an SDK release that renames it is named
  it('the SDK still validates a tool call through McpServer.validateToolInput', () => {
    expect(typeof (McpServer.prototype as unknown as Record<string, unknown>).validateToolInput).toBe('function')
  })

  it('an empty registry still answers tools/list', async () => {
    expect((await (await connected(new Registry())).listTools()).tools).toEqual([])
  })

  it('carries the app name to the host', async () => {
    expect((await connected(registryOf())).getServerVersion()).toMatchObject(INFO)
  })

  describe('annotations', () => {
    /** `list` says in its meta that it only reads, and `clear` says nothing. */
    function todos(): Registry {
      const registry = new Registry()
      registry.register([
        {
          name: 'list',
          command: { description: 'List the todos', parameters: [], meta: { readOnly: true, title: 'All todos' } },
          handler: () => ok(),
        },
        { name: 'clear', command: { description: 'Remove every todo', parameters: [] }, handler: () => ok() },
      ])
      return registry
    }
    const readOnly: Annotate = (command) => (command.meta?.readOnly === true ? { readOnlyHint: true } : undefined)

    it('a tool lists what the app returned for its command, and nothing when the app returned nothing', async () => {
      const { tools } = await (await connected(todos(), readOnly)).listTools()

      expect(tools.find((tool) => tool.name === 'list')?.annotations).toEqual({ readOnlyHint: true })
      expect(tools.find((tool) => tool.name === 'clear')?.annotations).toBeUndefined()
    })

    it('the app is asked once for each command, with the command and its name', () => {
      const asked: [string, string][] = []

      mcp(todos(), INFO, (command, name) => {
        asked.push([name, command.description])
        return undefined
      })

      expect(asked).toEqual([
        ['list', 'List the todos'],
        ['clear', 'Remove every todo'],
      ])
    })

    it('fails the server when it is built if the app returned a whole meta, which the type allows', () => {
      expect(() => mcp(todos(), INFO, (command) => command.meta)).toThrow(
        'annotations of list: Unrecognized key: "readOnly"',
      )
    })

    it('fails the server when it is built if a hint is not a boolean, naming each one that is not', () => {
      const hints = { readOnlyHint: 'yes', destructiveHint: 1 } as unknown as ReturnType<Annotate>

      expect(() => mcp(todos(), INFO, () => hints)).toThrow(
        'annotations of list: readOnlyHint: Invalid input: expected boolean, received string; ' +
          'destructiveHint: Invalid input: expected boolean, received number',
      )
    })

    it('a tool lists what the app returned when the server was built, whatever the app changes after', async () => {
      const hints = { readOnlyHint: true }
      const client = await connected(todos(), (_, name) => (name === 'list' ? hints : undefined))
      hints.readOnlyHint = false

      const { tools } = await client.listTools()

      expect(tools.find((tool) => tool.name === 'list')?.annotations).toEqual({ readOnlyHint: true })
    })

    it('without the function no tool has annotations, and a host sees nothing of a meta', async () => {
      const { tools } = await (await connected(todos())).listTools()

      for (const tool of tools) expect(tool.annotations).toBeUndefined()
      expect(JSON.stringify(tools)).not.toContain('All todos')
    })
  })
})

describe('stdio', () => {
  const line = (message: object) => JSON.stringify(message) + '\n'
  const initialize = line({
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'test', version: '0' } },
  })
  const initialized = line({ jsonrpc: '2.0', method: 'notifications/initialized' })
  const callSlow = line({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'slow', arguments: {} } })

  /** A registry whose one command takes 60ms, so a request can still be running when stdin ends. */
  function slowRegistry(): Registry {
    const registry = new Registry()
    registry.register({
      name: 'slow',
      command: { description: 'Takes a while', parameters: [] },
      handler: () => new Promise((resolve) => setTimeout(() => resolve(ok('eventually')), 60)),
    })
    return registry
  }

  /** Runs stdio() on the given stdin and collects everything it writes. */
  function serve(registry: Registry, stdin: Readable) {
    const stdout = new PassThrough()
    const out: string[] = []
    stdout.on('data', (chunk) => out.push(String(chunk)))
    return { done: stdio(mcp(registry, INFO), stdin, stdout), written: () => out.join('') }
  }

  it('speaks the protocol on the given streams and resolves when stdin ends', async () => {
    const stdin = new PassThrough()
    const { done, written } = serve(registryOf(), stdin)
    stdin.write(initialize)
    await new Promise((resolve) => setTimeout(resolve, 50))
    stdin.end()

    await expect(done).resolves.toBeUndefined()
    expect(written()).toContain('"serverInfo":{"name":"test-app","version":"1.0.0"}')
  })

  it("leaves the server's onclose to the app, and still resolves", async () => {
    const server = mcp(registryOf(), INFO)
    const calls: string[] = []
    server.server.onclose = () => calls.push('closed')

    await expect(stdio(server, Readable.from([]), new PassThrough())).resolves.toBeUndefined()
    expect(calls).toEqual(['closed'])
  })

  it('refused for a server already connected, it leaves that connection to answer and close', async () => {
    const stdin = new PassThrough()
    const stdout = new PassThrough()
    const out: string[] = []
    stdout.on('data', (chunk) => out.push(String(chunk)))
    const server = mcp(slowRegistry(), INFO)
    const done = stdio(server, stdin, stdout)

    await expect(stdio(server, stdin, new PassThrough())).rejects.toThrow('Already connected')
    stdin.write(initialize + initialized + callSlow)
    await new Promise((resolve) => setTimeout(resolve, 10))
    stdin.end()

    await expect(done).resolves.toBeUndefined()
    expect(out.join('')).toContain('"text":"eventually"')
  })

  it('resolves for a stdin that had already ended', async () => {
    const stdin = new PassThrough()
    stdin.end().resume()
    await once(stdin, 'end')

    await expect(stdio(mcp(registryOf(), INFO), stdin, new PassThrough())).resolves.toBeUndefined()
  })

  it('leaves a connection the app made after closing this one, when the old stdin ends', async () => {
    const stdin = new PassThrough()
    const server = mcp(slowRegistry(), INFO)
    const done = stdio(server, stdin, new PassThrough())
    await server.close()
    await done
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
    await server.connect(serverSide)
    const client = new Client({ name: 'test', version: '0' })
    await client.connect(clientSide)

    const call = client.callTool({ name: 'slow', arguments: {} })
    stdin.end().resume()

    expect(await call).toMatchObject({ content: [{ type: 'text', text: 'eventually' }] })
  })

  it('leaves a connection the app made while the final write was still pending', async () => {
    const stdin = new PassThrough()
    const stdout = new Writable({ write: (chunk, encoding, callback) => void setTimeout(callback, 20) })
    const server = mcp(registryOf(), INFO)
    const done = stdio(server, stdin, stdout)
    stdin.end().resume()
    await once(stdin, 'end')
    await server.close()
    await done
    const [, serverSide] = InMemoryTransport.createLinkedPair()
    await server.connect(serverSide)
    await new Promise((resolve) => setTimeout(resolve, 40))

    expect(server.server.transport).toBe(serverSide)
  })

  it('a call still running when stdin ends still answers before the server closes', async () => {
    const stdin = new PassThrough()
    const { done, written } = serve(slowRegistry(), stdin)
    stdin.write(initialize + initialized + callSlow)
    await new Promise((resolve) => setTimeout(resolve, 10))
    stdin.end()

    await expect(done).resolves.toBeUndefined()
    expect(written()).toContain('"text":"eventually"')
  })

  it('a stdin destroyed without ending still answers a call that is running, then resolves', async () => {
    const stdin = new PassThrough()
    const { done, written } = serve(slowRegistry(), stdin)
    stdin.write(initialize + initialized + callSlow)
    await new Promise((resolve) => setTimeout(resolve, 10))
    stdin.destroy()

    await expect(done).resolves.toBeUndefined()
    expect(written()).toContain('"text":"eventually"')
  })

  it('resolves when an idle stdin is destroyed after the connect', async () => {
    const stdin = new PassThrough()
    const { done } = serve(registryOf(), stdin)
    await new Promise((resolve) => setImmediate(resolve))
    stdin.destroy()

    await expect(done).resolves.toBeUndefined()
  })

  it('resolves for a stdin that fails slowly, without an uncaught error', async () => {
    const stdin = new PassThrough({ destroy: (error, callback) => setTimeout(callback, 5, error) })
    stdin.destroy(new Error('read EIO'))

    await stdio(mcp(registryOf(), INFO), stdin, new PassThrough())
    expect(stdin.closed).toBe(true)
  })

  it('resolves when stdout fails, as it does when the host stops reading, and leaves no listener on it', async () => {
    // a call that never settles, so stdio resolves only if the close does not wait for it
    const registry = new Registry()
    registry.register({
      name: 'never',
      command: { description: 'Never answers', parameters: [] },
      handler: () => new Promise<never>(() => {}),
    })
    const callNever = line({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'never', arguments: {} } })
    // fails on its first write, the response to initialize, with stdin still open
    const stdout = new Writable({ write: (chunk, encoding, callback) => callback(new Error('write EPIPE')) })
    const stdin = new PassThrough()
    const done = stdio(mcp(registry, INFO), stdin, stdout)
    stdin.write(initialize + initialized + callNever)

    await expect(done).resolves.toBeUndefined()
    expect(stdout.listenerCount('error')).toBe(0)
  })

  it('writes nothing to stdout once it has resolved, whatever stdin does after', async () => {
    let writes = 0
    const stdout = new Writable({
      write: (chunk, encoding, callback) => {
        writes++
        callback()
      },
    })
    // autoDestroy off, so the close of stdin comes after stdio has resolved on its end, as on a real pipe
    const stdin = new PassThrough({ autoDestroy: false })
    const done = stdio(mcp(registryOf(), INFO), stdin, stdout)
    stdin.end()
    await done
    const before = writes
    stdin.destroy()
    await once(stdin, 'close')

    expect(writes).toBe(before)
  })

  it('a call parsed from the final chunk, with EOF right behind it, still answers', async () => {
    // one chunk and then the end, delivered in the same turn: the request must be pending before
    // the end is observed, or the close aborts it after the handler has already run
    const stdin = Readable.from([Buffer.from(initialize + initialized + callSlow)])
    const { done, written } = serve(slowRegistry(), stdin)

    await expect(done).resolves.toBeUndefined()
    expect(written()).toContain('"text":"eventually"')
  })

  it('a request the client cancelled is not waited for', async () => {
    const stdin = new PassThrough()
    const { done } = serve(slowRegistry(), stdin)
    const cancel = line({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 2 } })
    stdin.write(initialize + initialized + callSlow + cancel)
    await new Promise((resolve) => setTimeout(resolve, 10))
    stdin.end()

    // well inside the 60ms the handler would have taken, so this proves the server did not wait for it
    await expect(done).resolves.toBeUndefined()
  }, 40)

  it('a request for an unknown method in the final chunk is answered with an error, then the server closes', async () => {
    const unknown = line({ jsonrpc: '2.0', id: 3, method: 'nope/method' })
    const stdin = Readable.from([Buffer.from(initialize + initialized + unknown)])
    const { done, written } = serve(registryOf(), stdin)

    await expect(done).resolves.toBeUndefined()
    expect(written()).toContain('"id":3')
    expect(written()).toContain('"error"')
  })
})

describe('resultOf', () => {
  it('ok with string data is that text', () => {
    expect(resultOf(ok('added milk'))).toEqual({ content: [{ type: 'text', text: 'added milk' }] })
  })

  it('ok with other data is JSON; ok with no data is "ok"', () => {
    expect(resultOf(ok({ n: 1 }))).toEqual({ content: [{ type: 'text', text: '{"n":1}' }] })
    expect(resultOf(ok())).toEqual({ content: [{ type: 'text', text: 'ok' }] })
  })

  it('failed is the reason, marked as an error', () => {
    expect(resultOf(failed('nope'))).toEqual({ content: [{ type: 'text', text: 'nope' }], isError: true })
  })

  it('failed with data is the reason, then the data, marked as an error', () => {
    expect(resultOf(failed('1 of 2 failed', { done: ['a'] }))).toEqual({
      content: [
        { type: 'text', text: '1 of 2 failed' },
        { type: 'text', text: '{"done":["a"]}' },
      ],
      isError: true,
    })
  })
})
