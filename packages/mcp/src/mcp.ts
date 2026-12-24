import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import {
  CancelledNotificationSchema,
  ToolAnnotationsSchema,
  isJSONRPCErrorResponse,
  isJSONRPCRequest,
  isJSONRPCResultResponse,
} from '@modelcontextprotocol/sdk/types.js'
import type {
  CallToolResult,
  Implementation,
  JSONRPCMessage,
  RequestId,
  ToolAnnotations,
} from '@modelcontextprotocol/sdk/types.js'
import type { Readable, Writable } from 'node:stream'
import { z } from 'zod/v4'

import { OK, render } from '@ufo-soft/caelus'
import type { Args, Command, Outcome, Parameter, ParameterType, Registry } from '@ufo-soft/caelus'

/** What the app tells a host about a tool beyond its schema: MCP's hints and title. Returns nothing for a
 *  tool that has none. mcp() throws on anything in it that MCP has no annotation for. */
export type Annotate = (command: Command, name: string) => ToolAnnotations | undefined

/** Exposes the registry as an MCP server named for the app: one tool per command, all derived. Returns
 *  the SDK's server so the app can connect whatever transport it has; for the spawned-process case, hand
 *  it to stdio(). */
export function mcp(registry: Registry, info: Implementation, annotate?: Annotate): McpServer {
  // declared up front so an empty registry still answers tools/list instead of "method not found"
  const server = new McpServer(info, { capabilities: { tools: {} } })
  // zod reads a field off whatever the arguments inherit, so a parameter named like a member of every object,
  // such as `toString`, is never absent. The SDK validates a copy that inherits nothing instead. The method is
  // private in the SDK's types: an SDK without it still serves, and a test names it.
  const internals = server as unknown as {
    validateToolInput?: (tool: unknown, args: unknown, toolName: string) => Promise<unknown>
  }
  const validate = internals.validateToolInput?.bind(server)
  if (validate) {
    internals.validateToolInput = (tool, args, toolName) =>
      validate(tool, Object.assign(Object.create(null), args), toolName)
  }
  for (const { name, command } of registry.all()) {
    server.registerTool(
      name,
      {
        description: command.description,
        // strict: an argument no parameter describes is an error, as it is on every other surface
        inputSchema: z.strictObject(shapeOf(command.parameters)),
        annotations: annotate ? annotationsOf(name, annotate(command, name)) : undefined,
      },
      async (args: Args) => resultOf(await registry.invoke(name, args)),
    )
  }
  return server
}

// strict: a key MCP has no annotation for is refused
const ANNOTATIONS = ToolAnnotationsSchema.strict()

/** A checked copy of what the app's function returned, so nothing the app changes later reaches a host.
 *  Throws on anything MCP has no annotation for. The type allows that: every annotation is optional, so a
 *  whole `meta` fits it. */
function annotationsOf(name: string, annotations: ToolAnnotations | undefined): ToolAnnotations | undefined {
  if (annotations === undefined) return undefined
  const checked = ANNOTATIONS.safeParse(annotations)
  if (checked.success) return checked.data
  const problems = checked.error.issues.map((issue) => [...issue.path, issue.message].join(': '))
  throw new Error(`annotations of ${name}: ${problems.join('; ')}`)
}

/** Serves a server from mcp() on this process's stdin and stdout, the way a host launches one. Resolves when the
 *  host disconnects: once every request already received is answered, or at once if stdout fails. A handler
 *  that never settles keeps the process alive. Handlers must not write to stdout: it is the protocol's channel. */
export async function stdio(
  server: McpServer,
  stdin: Readable = process.stdin,
  stdout: Writable = process.stdout,
): Promise<void> {
  const transport = new StdioServerTransport(stdin, stdout)
  // on the transport, which only this function holds: the server's onclose stays the app's to set
  const closed = new Promise<void>((resolve) => (transport.onclose = resolve))

  // The SDK transport reads stdin but never notices it ending, so a host closing it would hang us.
  // Closing the moment it ends would abort any request still being answered, after its handler
  // had taken effect. So the requests are tracked where the transport sees them: pending from the
  // instant one is parsed (this onmessage runs first, inside the data event) until its response
  // has been handed to the stream. The close waits for none pending, then for the stream to take
  // what it was handed, since a pipe write returns before the bytes leave the process.
  const pending = new Set<RequestId>()
  // Only a server still on this transport is closed: the app may have closed it and connected it elsewhere.
  const close = () => {
    if (server.server.transport === transport) void server.close()
  }
  // closed: a stdin that fails or is destroyed never ends. Not destroyed: a failing stdin is destroyed before
  // it emits its error, and closing the server in between takes the SDK's listener off stdin first.
  const closeIfDone = () => {
    // Nothing once the server has left this transport: stdout may have failed, and nobody listens to it now.
    if (server.server.transport !== transport) return
    if ((stdin.readableEnded || stdin.closed) && pending.size === 0) stdout.write('', close)
  }
  transport.onmessage = (message) => {
    if (isJSONRPCRequest(message)) pending.add(message.id)
    // the SDK sends no response for a request the client cancelled, so stop waiting for one
    const cancelled = cancelledId(message)
    if (cancelled !== undefined) {
      pending.delete(cancelled)
      closeIfDone()
    }
  }
  const send = transport.send.bind(transport)
  transport.send = async (message: JSONRPCMessage) => {
    try {
      await send(message)
    } finally {
      if ((isJSONRPCResultResponse(message) || isJSONRPCErrorResponse(message)) && message.id != null) {
        pending.delete(message.id)
        closeIfDone()
      }
    }
  }

  await server.connect(transport)
  // After the connect, so a call the connect refuses leaves no listener behind. Then once by hand, for
  // a stdin that had ended before this call or ended meanwhile.
  stdin.once('end', closeIfDone)
  stdin.once('close', closeIfDone)
  // A stdout that fails is a host that stopped reading. No response can reach it, so nothing is waited for.
  // The listener comes off with the close: a later failure of stdout is the app's again.
  stdout.on('error', close)
  void closed.then(() => stdout.off('error', close))
  closeIfDone()
  return closed
}

// the SDK's own schema for the notification, and its own rule of ignoring a falsy id
function cancelledId(message: JSONRPCMessage): RequestId | undefined {
  const parsed = CancelledNotificationSchema.safeParse(message)
  return parsed.success && parsed.data.params.requestId ? parsed.data.params.requestId : undefined
}

/** One zod field per parameter: the tool's inputSchema, and the validation that runs before a handler
 *  sees the arguments. The CLI's rules: required unless optional or defaulted, and a boolean is false
 *  by default unless its default says true. */
export function shapeOf(parameters: readonly Parameter[]): Record<string, z.ZodType> {
  return Object.fromEntries(parameters.map((p) => [p.name, fieldOf(p).describe(p.description)]))
}

// json is any value: spelling out the JSON types would advertise a recursive definition per parameter
const ONE: Record<ParameterType, z.ZodType> = {
  string: z.string(),
  integer: z.number().int(),
  boolean: z.boolean(),
  json: z.unknown(),
}

function fieldOf(parameter: Parameter): z.ZodType {
  if (parameter.type === 'boolean') return z.boolean().default(parameter.default === true)
  const member = memberOf(parameter)
  const field = parameter.array ? z.array(member) : member
  if (parameter.default !== undefined) return field.default(parameter.default)
  return parameter.optional ? field.optional() : field
}

/** One member of the parameter's list, or its value when it takes no list. A schema is advertised and checks
 *  nothing. */
function memberOf({ name, type, enum: choices, schema }: Parameter): z.ZodType {
  if (type === 'string' && choices) return z.enum(choices)
  if (type === 'json' && schema) return z.unknown().meta(advertisable(name, schema))
  return ONE[type]
}

/** A copy of the schema, because zod edits a schema in place when the tools are listed. Throws on one that would
 *  mislead a host or break the tool list once it is nested in the tool's own: a ref into itself resolves from the
 *  top of the tool's, zod can fail on a schema that is a ref, and zod refuses two fields with one id. */
function advertisable(name: string, schema: object): Record<string, unknown> {
  const refusal = (what: string) => new Error(`parameter "${name}": MCP can't advertise a schema ${what}`)
  // through JSON, because structuredClone refuses a proxy
  const copy = JSON.parse(JSON.stringify(schema)) as Record<string, unknown>
  const [ref] = localRefs(copy)
  if (ref) throw refusal(`with a $ref inside it: ${ref}`)
  if (copy.$ref !== undefined) throw refusal(`that is a $ref itself: ${copy.$ref}`)
  if (copy.id !== undefined) throw refusal(`with an id: ${copy.id}`)
  return copy
}

/** Every `$ref` in a schema that points into the schema itself. A property may be named `$ref`, and then holds
 *  a schema instead of a string. */
function localRefs(value: unknown): string[] {
  if (typeof value !== 'object' || value === null) return []
  const { $ref } = value as { $ref?: unknown }
  const own = typeof $ref === 'string' && $ref.startsWith('#') ? [$ref] : []
  return [...own, ...Object.values(value).flatMap(localRefs)]
}

/** An Outcome as a tool result: ok is one text block, failed is the reason marked as an error, then its data
 *  as a second block when it carries any. A tool result needs some text, so ok with no data says "ok" where
 *  the CLI prints nothing. */
export function resultOf(outcome: Outcome): CallToolResult {
  const data = render(outcome.data)
  if (outcome.kind === OK) return { content: [{ type: 'text', text: data || 'ok' }] }
  const texts = data ? [outcome.reason, data] : [outcome.reason]
  return { content: texts.map((text) => ({ type: 'text', text })), isError: true }
}
