# Known limits

What Caelus does not do, as of this version.

## Commands

- The registry checks the shape of args: that a required one is there, its type, its `enum`, and the
  members of a list. It does not check what a value means. A handler checks that itself, or a
  [reader](../guide/commands.md#readers) checks it first.
- The check runs when a command is invoked, and the types do not record it. A handler's args are
  typed `unknown`, and it casts what it reads. That includes an arg a reader replaced.
- What a reader requires is not described to an MCP host or in the CLI's help. Say it in the
  parameter's `description`.
- Readers stop at the first failure, so a call with two args they refuse reports one.
- `validate` does not run readers.
- `validate` does not check the parameters it is given, as `register` does. It ignores `enum` on a type
  other than `string`, and `array` on a `boolean`.
- A handler whose command has readers starts after they finish. When two commands are invoked without
  awaiting the first, the second can run before it.
- A `json` parameter is any JSON value, and no surface checks its structure. The CLI checks only that
  the text parses. A parameter's [`schema`](../guide/mcp.md#json-schemas) describes the structure to an
  MCP host. It is not shown in the CLI's help, and no arg is checked against it.
- A `json` arg can lose part of what code passes, and nothing reports it. An object loses a key that
  holds `undefined`. A list loses a property set on it. A class instance loses its methods, getters,
  and private fields. [JSON args](../guide/commands.md#json-args) has the full list.
- A `json` arg that is nested too deeply is refused. The limit depends on the JavaScript engine and on
  how much of its stack is in use. It is about 1,700 nested objects in Node 22.
- An outcome is a single value. There is no streaming or progress reporting.

## Keybindings

- No platform modifier (`mod`). Bind the `cmd` and `ctrl` chords separately.
- No chord sequences, such as `cmd+k cmd+s`.
- No focus context by default: the listener fires wherever focus is, text fields included. An app
  can pass a [predicate](../guide/keybindings.md#skipping-presses) that says which presses to skip.
- [`ownedByFocus`](../guide/keybindings.md#presses-that-belong-to-focus) sees what the browser
  defines: a field, a modal dialog, an open popover, and what the keyboard can focus. It does not
  see a dialog or a menu that a component library builds from elements with a `role`, or a field
  inside a web component's shadow root. A `readonly` input and a range slider own Enter and Space
  only.
- A press can match two chords, such as `shift+1` and `!`. When a predicate refuses the first one
  bound, the listener does not try the other: the press runs nothing, though its second chord is bound
  to a command the predicate would accept.
- No Electron menu accelerators.
- `alt` chords are read by physical key position on a US layout.
- The table resolves against the registry when it is built. Commands registered later need a
  `reload()`.
- A binding that cannot run is dropped from the table, and nothing says so: an unregistered command,
  or args that don't fit its parameters. `reload()` returns the table, and what is missing from it
  was dropped.
- Readers do not run when the table is built. A binding whose args a reader refuses stays in the
  table, and fails when its chord is pressed.
- `chordsFor` compares args as the keymap wrote them, with no default filled in. Args that leave a
  parameter out and args that give it its default are different args to `chordsFor`, though a press
  runs the same thing.
- The listener [reports](../guide/keybindings.md#reporting-outcomes) only presses that have an
  outcome. It does not report a chord that is bound to nothing, a press the predicate refused, or a
  handler or reader that throws.

## CLI and MCP

- The CLI has long options only, named after the parameters. There are no positional arguments or
  short flags.
- A list on the CLI is space-separated or written by repeating the option. There is no
  comma-separated form, and no way to pass an empty list: an option given no values is a usage
  error. MCP accepts `[]`.
- On the CLI, a list member that starts with a dash and a letter is read as an option: `--tags a -b`
  is a usage error. Give that member with its own option and an equals sign, `--tags a --tags=-b`.
  A negative number is not affected. MCP takes such a member as it is.
- The CLI opens no files. A value is inline text, or comes from [stdin](../guide/cli.md#values-from-stdin)
  when the option is given as `-`. Only one option in a call can read stdin, and a plain `-` can be
  passed as text only through stdin. A `-` in a call with a mistake, such as an unknown option, waits
  for stdin before the error is printed.
- The CLI cannot pass `null` as a `json` value: `--details null` reaches the handler as an empty
  string. MCP passes `null` as it is.
- A parameter whose name starts with `no-` cannot be a CLI option, whatever its type: the CLI reads
  `--no-name` as turning `name` off. `cli()` rejects with an error that names the parameter. MCP
  takes the same parameter as it is.
- An MCP server cannot advertise a `schema` with a `$ref` that starts with `#`, as zod writes for a
  recursive type, even inside sample data such as `examples`. Nor can it advertise one with a `$ref` or
  an `id` at its top level. `mcp()` throws an error that names the parameter.
- The same `$id` in the schemas of two parameters of one command reaches the host, which may refuse the
  tool. Nothing reports it.
- An MCP server's tools are the commands registered when `mcp()` is called.

## Forwarding

- `forward` defines no transport. The app writes `send`.
- Outcomes cross processes as JSON, so returned data has to be JSON-safe.
