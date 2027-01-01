# Examples

The repository's `examples/` directory builds the same app three ways: a counter with `increment`,
`decrement`, `reset`, and `step`. The examples share no code on purpose. What changes between them
is where the registry lives and how surfaces reach it.

The commands take args. `increment` and `decrement` take `by`, an integer that defaults to 1. `step`
takes `amounts`, a list of integers, and `direction`, which is `up` or `down`. Each page's default
keymap binds `alt+shift+up` to `increment` with `{ by: 10 }`, and its user keymap binds `alt+s` to
`step` with a list.

The registry checks args and fills in defaults on every surface, so the handlers read their args as
declared. A button passes no args, so each page's `step` button always fails: `amounts` is required.

Every amount has to be more than zero. [Readers](../guide/commands.md#readers) check that before the
handlers run.

The counter does not go below zero. A `decrement` that would take it there is refused, and a `step`
down stops at the first amount that would. Both are failed outcomes
[with data](../guide/commands.md#a-failure-with-data): the count as it stands, and for `step` how many
amounts it applied. The browser and desktop pages render the count from that data.

Each page logs a success from inside its handlers or forwarders. A failure can come before either
runs, so the surface that invoked the command logs it. A button has the outcome `invoke` returned, and
the key listener [reports](../guide/keybindings.md#reporting-outcomes) its own.

Each page's key listener [skips](../guide/keybindings.md#presses-that-belong-to-focus) a press that
belongs to what has focus, with `ownedByFocus`. A chord typed in the keymap textarea reaches the
textarea, and Enter and Space reach a focused button.

## Browser

[`examples/browser`](https://github.com/ufo-soft/caelus/tree/main/examples/browser): one process.
The counter, the registry, and both surfaces live in the page.

```mermaid
flowchart LR
  buttons["buttons"] --> registry["registry"]
  keys["key chords"] --> registry
  registry --> handlers["handlers"] --> count["count"]
```

The handlers are bound to shared descriptions with `bind`. The buttons are built from
`registry.all()`, and a textarea on the page is the keymap source, so editing it and reloading
changes the chords. A `clearLog` command with a local handler sits beside the counter commands.

## Desktop

[`examples/desktop`](https://github.com/ufo-soft/caelus/tree/main/examples/desktop): an Electron
app whose counter is one row in a SQLite file. Three processes each hold a registry with real
handlers on that file: Electron main, the CLI, and the MCP server. None of them forwards to another.
They share the data, not a registry.

```mermaid
flowchart LR
  subgraph renderer["renderer"]
    page["page registry: forwarders"]
  end
  page -- "IPC" --> main["main registry"]
  main --> db[("SQLite row")]
  cli["CLI registry"] --> db
  mcp["MCP registry"] --> db
```

The renderer's registry holds forwarders whose `send` goes over the preload bridge to Electron main,
which invokes its registry and returns the outcome. The CLI and the MCP server work whether the
window is open or not, and the window sees their changes when it next reads the count.

## Web

[`examples/web`](https://github.com/ufo-soft/caelus/tree/main/examples/web): an AdonisJS API owns
the counter in SQLite behind its own REST routes. The registry sits beside the REST API, not inside
it: its handlers call the same service the REST controller calls.

```mermaid
flowchart LR
  page["page registry: forwarders"] -- "REST client" --> api["REST routes"]
  bin["counter CLI: forwarders"] -- "POST /invoke" --> invoke["invoke route"]
  host["MCP host"] -- "POST /mcp" --> mcpRoute["MCP route"]
  invoke --> registry["API registry"]
  mcpRoute --> registry
  api --> service["counter service"]
  registry --> service
```

- The page forwards into a REST client: each command's `send` makes the matching REST call, with
  the args as the request body. The API validates the body itself, and a refused one comes back as
  a failed outcome. The REST routes do not go through the registry, so the API's validators repeat
  the rule about amounts. The page never uses the invoke route.
- A change the counter refuses is one exception in the service. The REST routes answer it with a
  409, and the registry's handlers turn it into a failed outcome with data. The page receives the 409
  through its REST client, so its failed outcome has a reason and no data.
- The `counter` CLI is a standalone binary. Its forwarders post the name and args to the API's
  invoke route. `counter --mcp` serves the same forwarders as an MCP server over stdio.
- The API also serves its registry as an MCP server over streamable HTTP.

The page, the CLI, and the API share one description file from the API's source, which imports
nothing at runtime. Removing the registry leaves a normal Adonis app.
