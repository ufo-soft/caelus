import type { ApplicationService } from '@adonisjs/core/types'
import { Registry, bind, failed, ok } from '@ufo-soft/caelus'

import CounterService from '#services/counter_service'
import { commands } from '../registry/descriptions.js'

const isWhole = (value: unknown): value is number => Number.isInteger(value)

/**
 * Stands up the command registry: one per process, shared by every request. Handlers call
 * the same CounterService the REST controller calls; neither side knows about the other.
 * The invoke and MCP routes are registered here too, so the app's own routes file stays untouched.
 */
export default class RegistryProvider {
  constructor(protected app: ApplicationService) {}

  register() {
    this.app.container.singleton(Registry, async (resolver) => {
      const counter = await resolver.make(CounterService)
      // The CLI and MCP check args and fill in a default before a handler runs. The invoke route
      // does neither: it passes on whatever a page or a bin sent. So the handlers check.
      const adjust = async (sign: 1 | -1, by: unknown = 1) =>
        isWhole(by) ? ok(await counter.adjust(sign * by)) : failed('by must be a whole number')

      const step = async (amounts: unknown, direction: unknown = 'up') => {
        if (!Array.isArray(amounts) || !amounts.every(isWhole)) return failed('amounts must be a list of whole numbers')
        if (direction !== 'up' && direction !== 'down') return failed('direction must be up or down')
        return ok(await counter.step(amounts, direction))
      }

      const registry = new Registry()
      registry.register(
        bind(commands, {
          increment: ({ by }) => adjust(1, by),
          decrement: ({ by }) => adjust(-1, by),
          reset: async () => ok(await counter.reset()),
          step: ({ amounts, direction }) => step(amounts, direction),
        }),
      )
      return registry
    })
  }

  async start() {
    const router = await this.app.container.make('router')
    router.post('/api/v1/invoke', [() => import('#controllers/invoke_controller')])
    router.post('/api/v1/mcp', [() => import('#controllers/mcp_controller')])
    // stateless, so no stream to open and no session to delete: a 405 is what SDK clients expect to stay quiet
    router.route('/api/v1/mcp', ['GET', 'DELETE'], ({ response }) => response.status(405).header('allow', 'POST').send(''))
  }
}
