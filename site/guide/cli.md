# CLI

`@ufo-soft/caelus-cli` turns a registry into a command-line interface: one subcommand per command,
one option per parameter. It is built on commander.

```sh
npm install @ufo-soft/caelus @ufo-soft/caelus-cli
```

<<< @/snippets/cli.ts

`cli(registry, argv, name)` builds the interface from the registry, parses `argv`, and invokes the
matching command. It resolves to the exit code and does not exit the process. `argv` is the
arguments only, without the Node and script paths.

Each run below is a separate process:

```txt
$ todo add --text 'write the docs'
[{"text":"write the docs","priority":"normal","tags":[]}]

$ todo add --text 'ship it' --priority high --tags docs site
[{"text":"ship it","priority":"high","tags":["docs","site"]}]

$ todo add --text 'ship it' --priority urgent
error: option '--priority <value>' argument 'urgent' is invalid. Allowed choices are low, normal, high.

$ todo remove --index 3
no todo at 3

$ todo remove --index two
error: option '--index <value>' argument 'two' is invalid. expected an integer

$ todo add
error: required option '--text <value>' not specified
```

## Options

Each parameter becomes an option named after it, as written: a parameter `dryRun` is `--dryRun`.

| Parameter type | Option | Value |
|---|---|---|
| `string` | `--name <value>` | The text as given. |
| `integer` | `--name <value>` | A whole number, checked before the handler runs. |
| `json` | `--name <value>` | Any JSON, parsed before the handler runs. |
| `boolean` | `--name` | `true` when present, `false` when absent. |

The other fields of a parameter change the option:

| Field | Effect |
|---|---|
| `optional` | The option may be left out, and the handler receives no arg under that name. |
| `default` | The option may be left out, and the handler receives the default. |
| `enum` | The value has to be one of the listed strings. |
| `array` | The option is `--name <value...>` and takes several values. |

An option without `optional` or `default` is required.

A list is written as several values after the option, or by repeating the option. Both give the
same list:

```txt
$ todo add --text 'ship it' --tags docs site
[{"text":"ship it","priority":"normal","tags":["docs","site"]}]

$ todo add --text 'ship it' --tags docs --tags site
[{"text":"ship it","priority":"normal","tags":["docs","site"]}]
```

A `boolean` with `default: true` becomes `--no-name`. The arg is `true` when the option is absent and
`false` when it is present.

The CLI reads every `--no-name` option that way, so a parameter whose own name starts with `no-`
cannot be an option, whatever its type. `cli()` rejects with an error that names the parameter.

## Values from stdin

An option given as `-` takes its value from stdin:

```txt
$ echo 'write the docs' | todo add --text -
[{"text":"write the docs","priority":"normal","tags":[]}]

$ todo add --text - < todo.txt
[{"text":"ship it","priority":"normal","tags":[]}]
```

Use it for a value that is long or hard to quote, such as a `json` one. The shell opens the file, so
the CLI reads only the text.

`-` works for every option that takes a value, and for one member of a list. The text is read as UTF-8
and checked like a value written inline. One newline at its end is removed, because `echo` and most
editors add one.

Only one option in a call can be `-`. Empty stdin is an error, because that is what a command that
failed and printed nothing leaves in a pipe:

```txt
$ cat missing.txt | todo add --text -
cat: missing.txt: No such file or directory
error: stdin is empty
```

To pass empty text, write `--text ''`. To pass a plain dash, send it through stdin:
`printf -- - | todo add --text -`.

stdin is read before the options are checked. With nothing piped in, the CLI waits for typed input
until `ctrl+d` (`ctrl+z` and enter on Windows), even when the call has a mistake such as `--txt -`. The
error comes after that.

## Output

An `ok` outcome prints its data, rendered as text: a string as it is, anything else as JSON. An
outcome with no data prints nothing. The exit code is 0.

A `failed` outcome prints its reason to stderr, and the exit code is 1. A missing or invalid option
does the same, with commander's message.

A `failed` outcome [with data](./commands.md#a-failure-with-data) prints the data to stdout first, as
an `ok` outcome does, and then its reason to stderr. In a pipe, the next command receives that data.
Check the exit code, or set `pipefail` in the shell.

A handler that throws is not caught: the promise `cli` returns rejects.

## Help

`--help` lists the subcommands with their descriptions, and `<command> --help` lists a command's
options with the parameter descriptions:

```txt
$ todo add --help
Usage: todo add [options]

Add a todo

Options:
  --text <value>      The todo text
  --priority <value>  How urgent (choices: "low", "normal", "high", default:
                      "normal")
  --tags <value...>   Labels to file it under
  --top               Put it first (default: false)
  -h, --help          display help for command
```

## Streams

Output goes to `process.stdout` and `process.stderr`, and `-` reads `process.stdin`. To replace them,
in a test or an embedded terminal, pass an `Io` with `out` and `err` functions as the fourth argument.

Its `in` function is optional, and returns a promise of all the text that `-` stands for. If that
promise rejects, so does the one `cli` returns. Without `in`, the CLI reads no stdin, and a `-` is a
value like any other.

See the [API reference](/api/@ufo-soft/caelus-cli/) for `cli`, `Io`, and the `optionOf` and `argsOf`
helpers.
