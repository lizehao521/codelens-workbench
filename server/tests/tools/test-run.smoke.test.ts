import { describe, it, expect } from 'vitest'
import { smokeTestToolByName } from '../../scripts/smoke-harness'

describe('smoke: test.run', () => {
  it('should succeed with minimal valid input', async () => {
    const result = await smokeTestToolByName('test.run')
    expect(result.passed).toBe(true)
  })
})
