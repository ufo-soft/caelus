# Forwarding

`forward(commands, send)` registers commands whose handlers run in another process. Each forwarder
sends the command's name and args through `send` and returns the outcome that comes back. The app
supplies `send`: a fetch, an IPC call, a socket message.

The two processes share the commands' descriptions, in a file that holds data only:

<<< @/snippets/descriptions.ts

## The sending process

<<< @/snippets/forward-client.ts#send

`send` has the type `Send`: `(name, args) => Promise<Outcome>`. A transport failure should come back
as a `failed` outcome, as above. A `send` that throws rejects the promise `invoke` returns.

The forwarder checks what `send` resolves. A reply that is not an outcome becomes a failed outcome
with the reason `the reply was not an outcome`, so `send` can return a parsed reply as it arrived, as
above.

A `send` that reads the reply before returning it checks it first with `outcomeOf`. It returns the
outcome a value is, or `undefined` when the value is not one.

Any surface works on a registry of forwarders. As a CLI:

<<< @/snippets/forward-client.ts#cli

```txt
$ counter increment
1
$ counter increment
2
$ counter decrement
1
```

With the server down, the forwarder's `failed` outcome becomes the CLI's error:

```txt
$ counter increment
fetch failed
```

## The receiving process

The other process binds handlers to the same descriptions and invokes its own registry with what
arrives:

<<< @/snippets/forward-server.ts

The receiving end is a trust boundary. Check that a name arrived before invoking, as above; the
snippet passes `{}` when no args arrived. The registry checks the rest: that the name exists, that
the args are an object, and that they fit the command's parameters. What the args mean is for the
handlers to check, or their [readers](./commands.md#readers).

A forwarder is invoked like any registration, so the sending registry checks the args and fills in
defaults before it calls `send`. The receiving registry checks them again.

Both processes hold the same descriptions. A sender whose descriptions are ahead of the receiver's
is refused: the receiver rejects an arg it has no parameter for, and that includes a default the
sender filled in.

An outcome is plain data, so it crosses the boundary as JSON. Data a handler returns has to survive
that trip: no functions, class instances, or `Date` objects that the other side expects back as
they were. That holds for the data of a failure too.

The forwarder builds its outcome from the reply's `kind`, `reason`, and `data`. Any other key on the
reply is left behind.

## Mixing local and forwarded commands

One registry can hold both. A page can forward its data commands to a server and register a
command that only touches the page, such as clearing a log, with a local handler. Every surface sees
one list of commands either way.

See [the examples](../architecture/examples.md) for forwarding over Electron IPC and over a REST
client.
