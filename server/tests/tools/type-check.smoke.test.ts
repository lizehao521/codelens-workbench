import { describe, it, expect } from 'vitest'
import { smokeTestToolByName } from '../../scripts/smoke-harness'

describe('smoke: type.check', () => {
  it('should succeed with minimal valid input', async () => {
    const result = await smokeTestToolByName('type.check')
    expect(result.passed).toBe(true)
  })
})
