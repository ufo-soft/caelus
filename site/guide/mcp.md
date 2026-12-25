# MCP

`@ufo-soft/caelus-mcp` serves a registry as an MCP server: one tool per command, one input schema
field per parameter. It is built on the official MCP TypeScript SDK.

```sh
npm install @ufo-soft/caelus @ufo-soft/caelus-mcp @modelcontextprotocol/sdk zod
```

The SDK and zod are peer dependencies, so the server uses the app's copies.

## Over stdio

<<< @/snippets/mcp.ts#stdio

`mcp(registry, info)` builds the server, and `stdio` serves it on the process's stdin and stdout, the
way an MCP host runs a server it starts. `info` is the name and version the server reports to the
host. To add it to Claude Code:

```sh
claude mcp add todo -- node todo.js
```

`stdio` resolves when the host closes stdin, after every request already received has been
answered. It also resolves, without waiting, when a write to stdout fails, as it does when the host
has stopped reading.

A host can also stop the server with a signal and never close stdin. Claude Code does this when a
session ends: it sends `SIGINT`, then `SIGTERM`. Node ends the process on the signal, so `stdio`
does not resolve and the code after it does not run. An app with work to do before it exits listens
for the signal itself.

::: warning stdout belongs to the protocol
Over stdio, the host reads stdout as protocol messages, so anything else a handler writes there
corrupts the stream. `console.log` writes to stdout. Log to stderr with `console.error`.
:::

## Tools

Each command becomes a tool with the command's name and description. Each parameter becomes a field
of the tool's input schema:

```json
{
  "name": "add",
  "description": "Add a todo",
  "inputSchema": {
    "type": "object",
    "properties": {
      "text": { "type": "string", "description": "The todo text" },
      "priority": {
        "type": "string",
        "enum": ["low", "normal", "high"],
        "default": "normal",
        "description": "How urgent"
      },
      "tags": { "type": "array", "items": { "type": "string" }, "description": "Labels to file it under" }
    },
    "required": ["text"],
    "additionalProperties": false
  }
}
```

| Parameter type | Schema field |
|---|---|
| `string` | `string` |
| `integer` | `integer` |
| `boolean` | `boolean`, with a default of `false` |
| `json` | A field with a description and no type, unless the parameter has a [`schema`](#json-schemas) |

The other fields of a parameter change the schema field:

| Field | Effect |
|---|---|
| `optional` | The field is not in `required`, and the handler receives no arg under that name when it is left out. |
| `default` | The field is not in `required` and carries the default, which the handler receives when it is left out. |
| `enum` | The field lists its allowed strings as `enum`. |
| `array` | The field is an `array` whose `items` have the parameter's type. |
| `schema` | The field is that [JSON Schema](#json-schemas), which the SDK does not check. |

A field without `optional` or `default` is required. A `boolean` with `default: true` has that
default in place of `false`.

The SDK validates the arguments against the input schema before the handler runs, apart from what a
parameter's own [`schema`](#json-schemas) says. An argument the input schema
does not name is an error result that names it, and the schema says so with
`"additionalProperties": false`. The rules match the [CLI](./cli.md)'s, apart from the two differences
under [known limits](../architecture/limits.md#cli-and-mcp).

## JSON schemas

A `json` parameter tells the host nothing about its structure. Its `schema` does. It is a JSON Schema
written as plain data, by hand or by a library such as zod:

<<< @/snippets/json-schema.ts#register

The tool's input schema carries it as the parameter's field:

```json
"reminder": {
  "$schema": "http://json-schema.org/draft-07/schema#",
  "type": "object",
  "properties": {
    "every": { "type": "string", "enum": ["day", "week"] },
    "hour": { "type": "integer", "minimum": 0, "maximum": 23 }
  },
  "required": ["every", "hour"],
  "description": "When to remind"
}
```

The SDK labels a tool's input schema as JSON Schema draft-07, so write `schema` in that draft. zod
writes a later one unless `target` says `'draft-7'`, and a host that reads it as draft-07 can refuse
args that the reader accepts. `io: 'input'` describes what the reader takes, so a field with a zod
default is not required.

`schema` only tells the host what to send. Caelus does not check an arg against it, on any surface, so
an arg that does not match still reaches the handler. A [reader](./commands.md#readers) is the check.
The one above uses the zod schema that `schema` was made from:

<<< @/snippets/json-schema.ts#invoke

```txt
{ kind: 'ok', data: { every: 'day', hour: 9 } }
{
  kind: 'failed',
  reason: 'reminder: every: Invalid option: expected one of "day"|"week"'
}
```

The parameter's `description` replaces the schema's own. On a parameter with `array`, `schema` describes
each member of the list: the list has the parameter's `description`, and each member keeps the schema's.

Caelus shows a `default` inside the schema to the host and never fills it in. For the whole arg, use the
parameter's `default`. For a field inside it, the reader can fill it in, as a zod schema does.

`mcp` throws on three kinds of schema, with an error that names the parameter:

- One with a `$ref` that starts with `#`. The schema is nested in the tool's own, so the host would look
  for the target in the wrong place. zod writes such a `$ref` for a recursive type, and for a type
  given an `id` with `.meta()`. One inside sample data, such as `examples`, is refused too.
- One with a `$ref` at its top level, which can break the server's whole tool list. A `$ref` to another
  document works deeper in the schema.
- One with an `id` at its top level. Two fields of a tool with the same `id` break the server's whole
  tool list.

A recursive schema can name itself with `$id` and refer to that name. Use it on one parameter of a
command only: a host may refuse a tool whose input schema has the same `$id` twice.

## Results

| Outcome | Tool result |
|---|---|
| `ok(data)` | One text block: the data as a string or JSON, or `ok` when there is none. |
| `failed(reason)` | One text block with the reason, marked `isError`. |
| `failed(reason, data)` | A text block with the reason, then one with the data as a string or JSON. Marked `isError`. |

Invalid arguments and a handler that throws also come back as results marked `isError`, with the
message as the text. For the `add` command above, a call with
`{ "text": "write the docs", "tags": ["docs"] }` and then one with `{ "text": "" }` return:

```json
{ "content": [{ "type": "text", "text": "[{\"text\":\"write the docs\",\"priority\":\"normal\",\"tags\":[\"docs\"]}]" }] }
{ "content": [{ "type": "text", "text": "text must not be empty" }], "isError": true }
```

## Annotations

MCP lets a server say more about a tool than its schema: that it only reads, that it may destroy
something, a title. A host may use the hints to decide when to ask the user before a call. `mcp`
takes a function that returns them for a command:

<<< @/snippets/mcp-annotations.ts

`mcp` calls `annotate` once for each command when it builds the server, with the command and its
name. Here it reads the command's [`meta`](./commands.md#meta). The host is told this about the two
tools, beside their input schemas:

```json
{ "name": "list", "description": "List the todos", "annotations": { "readOnlyHint": true } }
{ "name": "clear", "description": "Remove every todo" }
```

A tool has no annotations when the function returns `undefined` for its command, or when `mcp` is
given no function. MCP's defaults then apply: the tool is taken to change things, and possibly to
destroy them.

The function returns the SDK's `ToolAnnotations`: `title`, `readOnlyHint`, `destructiveHint`,
`idempotentHint`, and `openWorldHint`.

`mcp` throws when the function returns a key that is none of these, or a value of the wrong type,
with an error that names the tool and the annotation. The type does not catch this: a `meta` returned
whole compiles, because every annotation is optional.

## Other transports

`mcp(registry, info)` returns the SDK's `McpServer` with the tools registered, for any transport the
SDK supports. Over streamable HTTP, without sessions:

<<< @/snippets/mcp-http.ts

The tools are the commands registered when `mcp` is called. A command registered later is not a
tool on that server. A stateless HTTP server like this one builds a new server per request, so it
always has the current commands.

See the [API reference](/api/@ufo-soft/caelus-mcp/) for `mcp`, `stdio`, and the `shapeOf` and
`resultOf` helpers.
