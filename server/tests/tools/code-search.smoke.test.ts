import { describe, it, expect } from 'vitest'
import { smokeTestToolByName } from '../../scripts/smoke-harness'

describe('smoke: code.search', () => {
  it('should succeed with minimal valid input', async () => {
    const result = await smokeTestToolByName('code.search')
    expect(result.passed).toBe(true)
  })
})
