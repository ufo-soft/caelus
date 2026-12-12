import { inject } from '@adonisjs/core'
import type { HttpContext } from '@adonisjs/core/http'
import CounterService from '#services/counter_service'
import { adjustmentValidator, stepValidator } from '#validators/counter'

// A singleton resource. Written as an Adonis developer would, with no knowledge of the registry.
@inject()
export default class CountersController {
  constructor(private counter: CounterService) {}

  async show() {
    return { value: await this.counter.current() }
  }

  async increment({ request }: HttpContext) {
    const { by = 1 } = await request.validateUsing(adjustmentValidator)
    return { value: await this.counter.adjust(by) }
  }

  async decrement({ request }: HttpContext) {
    const { by = 1 } = await request.validateUsing(adjustmentValidator)
    return { value: await this.counter.adjust(-by) }
  }

  async step({ request }: HttpContext) {
    const { amounts, direction } = await request.validateUsing(stepValidator)
    return { value: await this.counter.step(amounts, direction) }
  }

  async destroy() {
    return { value: await this.counter.reset() }
  }
}
