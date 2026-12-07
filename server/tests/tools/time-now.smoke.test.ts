import { describe, it, expect } from 'vitest'
import { smokeTestToolByName } from '../../scripts/smoke-harness'

describe('smoke: time.now', () => {
  it('should succeed with minimal valid input', async () => {
    const result = await smokeTestToolByName('time.now')
    expect(result.passed).toBe(true)
  })
})
