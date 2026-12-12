# MCP

`@ufo-soft/caelus-mcp` serves a registry as an MCP server: one tool per command, one input schema
field per parameter. It is built on the official MCP TypeScript SDK.

```sh
npm install @ufo-soft/caelus @ufo-soft/caelus-mcp @modelcontextprotocol/sdk zod
```

The SDK and zod are peer dependencies, so the server uses the app's copies.

## Over stdio

<<< @/snippets/mcp.ts#stdio

`stdio(registry, info)` serves the registry on the process's stdin and stdout, the way an MCP host
runs a server it starts. `info` is the name and version the server reports to the host. To add it
to Claude Code:

```sh
claude mcp add todo -- node todo.js
```

`stdio` resolves when the host closes stdin, after every request already received has been
answered.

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
| `json` | A field with a description and no type: any JSON value |

The other fields of a parameter change the schema field:

| Field | Effect |
|---|---|
| `optional` | The field is not in `required`, and the handler receives no arg under that name when it is left out. |
| `default` | The field is not in `required` and carries the default, which the handler receives when it is left out. |
| `enum` | The field lists its allowed strings as `enum`. |
| `array` | The field is an `array` whose `items` have the parameter's type. |

A field without `optional` or `default` is required. A `boolean` with `default: true` has that
default in place of `false`.

The SDK validates the arguments against the schema before the handler runs. An argument the schema
does not name is an error result that names it, and the schema says so with
`"additionalProperties": false`. The rules match the [CLI](./cli.md)'s, apart from the two differences
under [known limits](../architecture/limits.md#cli-and-mcp).

## Results

| Outcome | Tool result |
|---|---|
| `ok(data)` | One text block: the data as a string or JSON, or `ok` when there is none. |
| `failed(reason)` | One text block with the reason, marked `isError`. |

Invalid arguments and a handler that throws also come back as results marked `isError`, with the
message as the text. For the `add` command above, a call with
`{ "text": "write the docs", "tags": ["docs"] }` and then one with `{ "text": "" }` return:

```json
{ "content": [{ "type": "text", "text": "[{\"text\":\"write the docs\",\"priority\":\"normal\",\"tags\":[\"docs\"]}]" }] }
{ "content": [{ "type": "text", "text": "text must not be empty" }], "isError": true }
```

## Other transports

`mcp(registry, info)` returns the SDK's `McpServer` with the tools registered, for any transport the
SDK supports. Over streamable HTTP, without sessions:

<<< @/snippets/mcp-http.ts

The tools are the commands registered when `mcp` is called. A command registered later is not a
tool on that server. A stateless HTTP server like this one builds a new server per request, so it
always has the current commands.

See the [API reference](/api/@ufo-soft/caelus-mcp/) for `mcp`, `stdio`, and the `shapeOf` and
`resultOf` helpers.
