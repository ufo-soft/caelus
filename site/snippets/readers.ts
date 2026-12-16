// #region register
import { Registry, failed, ok } from '@ufo-soft/caelus'

interface Todo {
  text: string
  done: boolean
}

const todos = new Map<number, Todo>([
  [1, { text: 'write the docs', done: false }],
  [2, { text: 'buy milk', done: true }],
])

const existingTodo = (raw: unknown) => {
  const todo = todos.get(raw as number)
  return todo ? ok(todo) : failed('no such todo')
}

const notEmpty = (raw: unknown) => (raw === '' ? failed('must not be empty') : ok(raw))

const rename = (todo: Todo, text: string) => {
  todo.text = text
  return ok(todo)
}

const registry = new Registry()

registry.register({
  name: 'rename',
  command: {
    description: 'Change the text of a todo',
    parameters: [
      { name: 'todo', type: 'integer', description: 'The id of the todo' },
      { name: 'text', type: 'string', description: 'The new text' },
    ],
  },
  readers: { todo: existingTodo, text: notEmpty },
  handler: ({ todo, text }) => rename(todo as Todo, text as string),
})
// #endregion register

// #region invoke
console.log(await registry.invoke('rename', { todo: 1, text: 'review the docs' }))
console.log(await registry.invoke('rename', { todo: 9, text: '' }))
console.log(await registry.invoke('rename', { todo: 1, text: '' }))
console.log(await registry.invoke('rename', { todo: 'one', text: '' }))
// #endregion invoke

// #region compose
import { FAILED } from '@ufo-soft/caelus'

const notDone = (todo: Todo) => (todo.done ? failed('already done') : ok(todo))

const openTodo = (raw: unknown) => {
  const found = existingTodo(raw)
  return found.kind === FAILED ? found : notDone(found.data)
}
// #endregion compose

// #region bind
import { bind } from '@ufo-soft/caelus'
import type { Commands } from '@ufo-soft/caelus'

const commands = {
  finish: {
    description: 'Mark a todo done',
    parameters: [{ name: 'todo', type: 'integer', description: 'The id of the todo' }],
  },
} satisfies Commands

const finish = (todo: Todo) => {
  todo.done = true
  return ok(todo)
}

registry.register(bind(commands, { finish: ({ todo }) => finish(todo as Todo) }, { finish: { todo: openTodo } }))

console.log(await registry.invoke('finish', { todo: 1 }))
console.log(await registry.invoke('finish', { todo: 2 }))
// #endregion bind
