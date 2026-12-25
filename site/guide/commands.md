# Commands

A command is a description and a list of parameters, registered under a name. A handler runs it and
returns an outcome. The registry holds the registrations and dispatches to them by name.

<<< @/snippets/commands.ts#register

## Parameters

Each parameter has a `name`, a `type`, and a `description`. Five more fields are optional:

<<< @/snippets/parameters.ts

| Field | Says |
|---|---|
| `type` | `'string'`, `'integer'`, `'boolean'`, or `'json'`. A `json` arg is any JSON value. |
| `optional` | The arg may be left out. |
| `default` | The value the handler receives when the arg is left out. A parameter with a default is optional. |
| `enum` | The values a `string` arg may take. |
| `array` | The arg is a list of `type`. |
| `schema` | What a `json` arg looks like, as a JSON Schema for an [MCP host](./mcp.md#json-schemas). Nothing checks the arg against it. |

A parameter is required unless it is optional or has a default. A `boolean` always has a default:
`false`, unless `default` says `true`.

`enum` applies to a `string`, `schema` to a `json`, and `array` to every type but `boolean`.
`register` throws when one is on a type it does not apply to, when a `default` does not fit its
parameter, or when a `schema` is not plain data, such as a zod schema that was not turned into a JSON
Schema. It registers nothing from that call.

## Checking

`invoke` checks args against the parameters before the handler runs. Args that don't fit are a failed
outcome, and the handler does not run. For the `add` command under [Parameters](#parameters):

| Args | Reason |
|---|---|
| `{}` | `text: required` |
| `{ text: 'a', due: 'soon' }` | `due: expected an integer` |
| `{ text: 'a', priority: 'urgent' }` | `priority: expected one of low, normal, high` |
| `{ text: 'a', tags: ['docs', 3] }` | `tags: expected a list, each a string` |
| `{ text: 'a', colour: 'red' }` | `colour: not a parameter` |

Args with several problems name each one, separated by `; `.

An arg that is left out takes its parameter's default. With `{ text: 'a' }`, the handler receives
`{ text: 'a', priority: 'normal', top: false }`.

`null` is a value, not a left-out arg. It takes no default, and only a `json` parameter accepts it.

The handler receives a copy of the args. A handler that changes one changes nothing the caller
passed, a keymap holds, or a description declares.

The args are typed as `Readonly<Record<string, unknown>>`. The types do not
record the check, so a handler casts what it reads.

The check does not know what a value means: that a string is not empty, that an id exists. A handler
checks that itself, or a [reader](#readers) checks it first.

Every surface dispatches through `invoke`, so the check covers a [key chord](./keybindings.md), a
button, and a [forwarder](./forwarding.md). The [CLI](./cli.md) and [MCP](./mcp.md) surfaces also
check before they invoke, with their own messages.

`validate(parameters, args)` is the same check as a function. It returns the checked args as an
outcome and invokes nothing.

### JSON args

A `json` arg is made of plain objects, lists, strings, finite numbers, booleans, and `null`. Code in
the app's own process, such as a button, can pass other values, alone or nested inside one of these.

These fail. For a `json` parameter named `details`, the reason is `details: expected plain data`:

- A function, a symbol, a `BigInt`, `NaN`, or an infinity.
- A built-in object: a `Date`, `Map`, `Set`, `RegExp`, `Error`, `File`, `Blob`, or typed array, among
  others. An object or class instance that sets `Symbol.toStringTag` counts as one.
- `undefined` in a list, or a list with a hole.
- An object that contains itself, or a value nested [too deeply](../architecture/limits.md#commands).
- An object with a getter that throws.

These are accepted with something left out, and nothing reports it:

| `details` holds | The handler receives |
|---|---|
| An object key that holds `undefined` | The object without the key |
| An object key that is a symbol or not enumerable | The object without the key |
| A property set on a list, such as `rows.total` | The list without the property |
| A class instance | A plain object of its own public fields |

The CLI parses JSON text and an MCP host sends JSON, so little of this can come from them. A number
too large for JavaScript can: `1e999` is read as `Infinity`, and fails.

A dropped key can hide a mistake. With `{ width: options.width }`, a `width` that was never set
reaches the handler as an object with no `width`. The check does not know which keys a `json` arg
needs, so a handler or a [reader](#readers) that needs `width` checks for it.

A class instance leaves behind what is not stored in its own public fields: methods, getters, and
private fields. This command returns the arg its handler received:

<<< @/snippets/json-args.ts#register

`count` is a getter, so the first call loses it. The second passes a plain object that holds its
value:

<<< @/snippets/json-args.ts#invoke

```txt
{ kind: 'ok', data: { todos: [ 'write the docs', 'buy milk' ] } }
{
  kind: 'ok',
  data: { todos: [ 'write the docs', 'buy milk' ], count: 2 }
}
```

A method written as a field, such as `save = () => {}`, is a function the instance holds, so the arg
fails.

A class's `toJSON` method is not called, where `JSON.stringify` would call it. To send what it
returns, call it and pass the result.

To pass a date, pass a string and give the parameter a reader that returns a `Date`. The same
command then takes a date from the CLI and from an MCP host. To pass a file from a page, read it first
and pass its text.

A `default` is held to the same rules, except that `register` throws where an arg would fail. Write it
as plain data. The CLI's help and an MCP host show what its `toJSON` returns, and the handler does not
receive that.

## Outcomes

A handler returns an outcome, or a promise of one. Build it with `ok(data)` or `failed(reason)`.

| Outcome | `kind` | Carries |
|---|---|---|
| `ok(data)` | `'ok'` | `data`. `ok()` with no argument carries `null`. |
| `failed(reason, data)` | `'failed'` | `reason`, a string. `data` when the second argument is given. |

`OK` and `FAILED` are exported constants for the two kinds.

Return `failed` for anything the caller should see as a failure: bad args, a missing record, a
refused operation. An exception thrown by a handler is not caught. It rejects the promise `invoke`
returns.

### A failure with data

A command that fails in part has results to show and a failure to report. Pass the results as the
second argument of `failed`:

<<< @/snippets/failed-data.ts

```txt
{
  kind: 'failed',
  reason: '1 of 2 not found',
  data: { removed: [ 'write the docs' ] }
}
```

The [CLI](./cli.md#output) and the [MCP server](./mcp.md#results) show a failure's data the way they
show the data of an `ok` outcome, and show the reason as well. A failure built without a second
argument has no `data` key.

The data of a failure is typed `unknown`. Code that reads it checks `kind` first and casts what it
reads.

## Readers

A reader checks what one arg means. It takes the arg and returns an outcome: `ok` with the value the
handler receives in its place, or `failed` with what is wrong. A registration holds its readers by
parameter name:

<<< @/snippets/readers.ts#register

The caller passes an id, and the handler receives the todo. An arg without a reader reaches the
handler unchanged.

<<< @/snippets/readers.ts#invoke

```txt
{ kind: 'ok', data: { text: 'review the docs', done: false } }
{ kind: 'failed', reason: 'todo: no such todo' }
{ kind: 'failed', reason: 'text: must not be empty' }
{ kind: 'failed', reason: 'todo: expected an integer' }
```

Readers run in the order they are listed, and the first failure stops. The second call has two bad
args and reports one. The handler does not run after a failure.

A reader's failure reaches the caller with the arg's name before its reason. Data on that failure
stays on it.

The last call fails the [check](#checking), which comes first. An arg of the wrong type never reaches
a reader.

A reader may return a promise. One that throws rejects the promise `invoke` returns, as a handler
does.

A list reaches its reader whole. An arg that is left out is read as its parameter's default. With no
default it is not read, and the handler receives nothing for it.

`register` throws when a reader's name is not one of the command's parameters, and registers nothing
from that call.

A registration rebuilt from its `name`, `command`, and `handler` has no readers. Spread it to keep
them.

### Composing readers

A parameter has one reader. To check several things about an arg, write a reader that calls another:

<<< @/snippets/readers.ts#compose

`notDone` runs only on a todo that exists.

### Readers with `bind`

`bind` pairs [shared descriptions](#shared-descriptions) with handlers. It takes readers as its third
argument, by command and then by parameter:

<<< @/snippets/readers.ts#bind

```txt
{ kind: 'ok', data: { text: 'review the docs', done: true } }
{ kind: 'failed', reason: 'todo: already done' }
```

Readers belong to the process that runs the handler. A [forwarder](./forwarding.md) has none, so it
sends the arg as it was given.

## Invoking

<<< @/snippets/commands.ts#invoke

```txt
{ kind: 'ok', data: 1 }
{ kind: 'failed', reason: 'text must not be empty' }
{ kind: 'failed', reason: 'text: required' }
{ kind: 'failed', reason: 'no command named remove' }
```

`invoke(name, args)` always returns a promise, whether the handler is synchronous or not. The first
failure is the handler's own, the second is the check's, and the third is an unknown name. None is an
exception.

## Rendering data

<<< @/snippets/render.ts

```txt
saved
{"count":3}
""
```

Surfaces that show an outcome as text use `render`. A string is shown as it is, anything else as JSON, and `null` or `undefined` as nothing. The CLI
prints this text. The MCP server returns it as the tool result, or `ok` when it is empty.

## The registry

| Method | Does |
|---|---|
| `register(registrations)` | Adds one registration or an array of them. A name registered twice keeps the last one. |
| `retrieve(name)` | Returns the registration for a name, or `undefined`. |
| `all()` | Returns every registration, in the order they were first registered. |
| `invoke(name, args)` | Runs the handler for a name and returns a promise of its outcome. |

## Meta

A command's `meta` is an optional object for whatever else the app wants to say about the command,
such as a title or a group:

<<< @/snippets/meta.ts

```txt
clear Clear all
```

Caelus reads none of it. `register` does not check it, and the CLI and MCP surfaces do not show it.
An MCP host sees only what the app's [annotations](./mcp.md#annotations) function returns from it.

`bind` and `forward` keep it, so every process that shares the descriptions reads the same `meta`.

Read from a registration, its values are typed as `unknown`, so the app checks or casts what it reads.
Read from descriptions declared with `satisfies Commands`, they keep the types they were written with:
the `title` above is a `string`.

## Shared descriptions

When more than one process registers the same commands, describe them once and bind handlers to the
descriptions. Declare the descriptions with `satisfies Commands`:

<<< @/snippets/bind.ts#descriptions

Then pair them with handlers using `bind`:

<<< @/snippets/bind.ts#bind

`bind` returns one registration per description. A description without a handler fails to compile,
and so do a handler or readers written inline for a name that has no description. Readers built
elsewhere for such a name are ignored.

The check needs the exact keys. An object annotated as `Commands` has plain `string` keys, and `bind`
rejects it. `satisfies Commands` checks the shape and keeps the keys.

A description file holds data only, so a process that needs the commands but not their handlers can
import it without pulling in the code behind them. That process registers
[forwarders](./forwarding.md) to the same descriptions.

See the [API reference](/api/) for every type and signature.
