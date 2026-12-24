import type { ApplicationService } from '@adonisjs/core/types'
import { Registry, bind, failed, ok } from '@ufo-soft/caelus'

import BelowZeroException from '#exceptions/below_zero_exception'
import CounterService from '#services/counter_service'
import { commands } from '../registry/descriptions.js'

// What an amount has to be beyond its type. The registry runs these before a handler.
const positive = (raw: unknown) => ((raw as number) > 0 ? ok(raw) : failed('expected more than zero'))
const allPositive = (raw: unknown) =>
  (raw as number[]).every((amount) => amount > 0) ? ok(raw) : failed('expected each to be more than zero')

// A change the service refused is a failed outcome that says where the count stands.
const refusable = async (work: Promise<number>) => {
  try {
    return ok(await work)
  } catch (error) {
    if (!(error instanceof BelowZeroException)) throw error
    const { value, applied } = error.stands
    return failed(error.message, applied === undefined ? { count: value } : { count: value, applied })
  }
}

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
      // invoke checks args against the descriptions and fills in their defaults before a handler runs,
      // whichever surface they came from. So a handler reads its args as the description declares them.
      const registry = new Registry()
      registry.register(
        bind(
          commands,
          {
            increment: ({ by }) => refusable(counter.adjust(by as number)),
            decrement: ({ by }) => refusable(counter.adjust(-(by as number))),
            reset: async () => ok(await counter.reset()),
            step: ({ amounts, direction }) => refusable(counter.step(amounts as number[], direction as 'up' | 'down')),
          },
          { increment: { by: positive }, decrement: { by: positive }, step: { amounts: allPositive } },
        ),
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
