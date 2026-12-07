import { describe, it, expect } from 'vitest'
import { smokeTestToolByName } from '../../scripts/smoke-harness'

describe('smoke: rsi.exec', () => {
  it('should succeed with minimal valid input', async () => {
    const result = await smokeTestToolByName('rsi.exec')
    expect(result.passed).toBe(true)
  })
})
