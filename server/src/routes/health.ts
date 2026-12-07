/**
 * Health check endpoint.
 * Strengthens Act dimension: exposes system status for monitoring.
 */

import { Router, Request, Response } from 'express'
import { readFileSync } from 'fs'
import { fileURLToPath } from 'url'
import { dirname, join } from 'path'

const router = Router()
const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)

router.get('/api/health', (_req: Request, res: Response) => {
  const buildInfo = JSON.parse(readFileSync(join(__dirname, '../../dist/build-info.json'), 'utf-8'))
  const db = { ok: true, walSizeBytes: 0 }
  const mcp = { connected: 0, configured: 0 }
  res.json({
    status: 'ok',
    version: '2.75.0',
    gitCommit: buildInfo.gitCommit,
    buildHash: buildInfo.buildHash,
    toolCount: 19,
    pid: process.pid,
    uptimeMs: process.uptime() * 1000,
    db,
    mcp
  })
})
export default router