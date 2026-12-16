// #region register
import { Registry, ok } from '@ufo-soft/caelus'

class TodoList {
  todos = ['write the docs', 'buy milk']

  get count() {
    return this.todos.length
  }
}

const registry = new Registry()

registry.register({
  name: 'save',
  command: {
    description: 'Save a list of todos',
    parameters: [{ name: 'list', type: 'json', description: 'The list' }],
  },
  handler: ({ list }) => ok(list),
})
// #endregion register

// #region invoke
const list = new TodoList()

console.log(await registry.invoke('save', { list }))
console.log(await registry.invoke('save', { list: { todos: list.todos, count: list.count } }))
// #endregion invoke
