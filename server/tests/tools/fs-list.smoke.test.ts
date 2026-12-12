import { describe, it, expect } from 'vitest'
import { smokeTestToolByName } from '../../scripts/smoke-harness'

describe('smoke: fs.list', () => {
  it('should succeed with minimal valid input', async () => {
    const result = await smokeTestToolByName('fs.list')
    expect(result.passed).toBe(true)
  })
})
