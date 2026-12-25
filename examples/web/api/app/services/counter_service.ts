import BelowZeroException from '#exceptions/below_zero_exception'
import Counter from '#models/counter'

/** The one counter row. Every handler goes through here. The counter does not go below zero. */
export default class CounterService {
  async current(): Promise<number> {
    return (await this.row()).value
  }

  async adjust(by: number): Promise<number> {
    if (await this.moved(by)) return this.current()
    throw new BelowZeroException('cannot go below zero', { value: await this.current() })
  }

  /** Each amount in turn. The ones before a refused one stay applied, and the exception says how many. */
  async step(amounts: readonly number[], direction: 'up' | 'down' = 'up'): Promise<number> {
    const changes = amounts.map((amount) => (direction === 'down' ? -amount : amount))
    for (const [applied, change] of changes.entries()) {
      if (await this.moved(change)) continue
      const message = `stopped after ${applied} of ${changes.length} steps: the next would go below zero`
      throw new BelowZeroException(message, { value: await this.current(), applied })
    }
    return this.current()
  }

  async reset(): Promise<number> {
    const row = await this.row()
    row.value = 0
    await row.save()
    return row.value
  }

  /** False when a change would take the counter below zero, and then nothing is written. */
  private async moved(by: number): Promise<boolean> {
    await this.row()
    // one statement, so two concurrent changes can't both pass the check on the same read value
    const [changed] = await Counter.query().where('id', 1).where('value', '>=', -by).increment('value', by)
    return changed === 1
  }

  private row(): Promise<Counter> {
    return Counter.firstOrCreate({ id: 1 }, { value: 0 })
  }
}
