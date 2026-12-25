# @ufo-soft/caelus-mcp

A caelus registry as an MCP server. Each command becomes a tool and each parameter a field of its
input schema, all derived from the registry, via the official
[MCP TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk).

```sh
npm install @ufo-soft/caelus @ufo-soft/caelus-mcp @modelcontextprotocol/sdk zod
```

For a server a host spawns, `mcp` builds the server and `stdio` serves it on the process's stdin and
stdout:

```ts
import { mcp, stdio } from '@ufo-soft/caelus-mcp'

await stdio(mcp(registry, { name: 'todo', version: '1.0.0' }))
```

```sh
claude mcp add todo -- node todo.js
```

`stdio` resolves when the host disconnects, after every request already received has been answered.
It also resolves, without waiting, when a write to stdout fails, as it does when the host has stopped
reading. Handlers must not write to stdout: that is the protocol's channel.

For any other transport, `mcp` returns the SDK's `McpServer` with the tools registered, for the app
to connect:

```ts
import { mcp } from '@ufo-soft/caelus-mcp'

await mcp(registry, { name: 'todo', version: '1.0.0' }).connect(transport)
```

- A parameter is a required field unless it is `optional` or has a `default`. A `boolean` is false
  by default, or true with `default: true`.
- An `enum` and an `array` appear in the schema as such. A `json` parameter takes any value, and its
  `schema`, a JSON Schema, tells the host what to send. Nothing checks an arg against it.
- The rules are those of `@ufo-soft/caelus-cli`, with two differences: MCP accepts an empty list,
  and a parameter whose name starts with `no-`.
- An `ok` outcome is one text block: its data as a string or JSON, or `ok` when there is none.
- A `failed` outcome is its reason, then its data in a second text block when it has some, marked
  as an error.
- A tool has MCP annotations, such as `readOnlyHint`, when `mcp` is given a function as its third
  argument that returns them for a command and its name.

The SDK and zod are peer dependencies, so the app's copies are the ones used.
