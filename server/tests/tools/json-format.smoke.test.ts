import { describe, it, expect } from 'vitest'
import { smokeTestToolByName } from '../../scripts/smoke-harness'

describe('smoke: json.format', () => {
  it('should succeed with minimal valid input', async () => {
    const result = await smokeTestToolByName('json.format')
    expect(result.passed).toBe(true)
  })
})
