import { describe, it, expect } from 'vitest'
import { smokeTestToolByName } from '../../scripts/smoke-harness'

describe('smoke: web.search', () => {
  it('should succeed with minimal valid input', async () => {
    const result = await smokeTestToolByName('web.search')
    expect(result.passed).toBe(true)
  })
})
