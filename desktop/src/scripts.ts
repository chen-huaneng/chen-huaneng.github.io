import { execFile, spawn, type ChildProcess } from 'node:child_process'
import path from 'node:path'
import { promisify } from 'node:util'
import type { ScriptKind, ScriptRequest, ScriptTask, ScriptTasks } from './shared'

const execute = promisify(execFile)

function argumentsFor(request: ScriptRequest) {
  if (request.kind !== 'games' || !Array.isArray(request.ids) || request.ids.some(id => typeof id !== 'string' || !/^\d+$/.test(id))) {
    throw new Error('Steam App ID 只能包含数字。')
  }
  return [...new Set(request.ids)]
}

export async function findPython(root: string) {
  const candidates = process.platform === 'win32' ? [['python'], ['py', '-3'], ['python3']] : [['python3'], ['python']]
  for (const [program, ...prefix] of candidates) {
    try {
      const result = await execute(program, [...prefix, '--version'], { cwd: root, timeout: 5000, windowsHide: true })
      if (/Python 3\./.test(result.stdout || result.stderr)) return { program, prefix }
    } catch {
      // Try the next Python launcher.
    }
  }
  throw new Error('找不到 Python 3。请安装 Python，将它加入 PATH，然后重试。')
}

export class RepositoryScripts {
  readonly tasks: ScriptTasks = {}
  private children = new Map<ScriptKind, ChildProcess>()
  private nextId = 0
  private closing = false

  constructor(private readonly root: string) {}

  start(request: ScriptRequest, pendingWrites: Promise<void>): ScriptTask {
    const args = argumentsFor(request)
    const kind = request.kind
    if (this.tasks[kind]?.phase === 'running') throw new Error('已有同类任务正在运行。')
    const task: ScriptTask = { id: ++this.nextId, phase: 'running', output: '', log: '' }
    this.tasks[kind] = task
    void this.run(kind, task, args, pendingWrites)
    return task
  }

  private async run(kind: ScriptKind, task: ScriptTask, args: string[], pendingWrites: Promise<void>) {
    try {
      await pendingWrites
      const { program, prefix } = await findPython(this.root)
      if (this.closing) return
      const script = path.join(this.root, 'desktop', 'scripts', 'download-steam-images.py')
      const child = spawn(program, [...prefix, '-X', 'utf8', '-u', script, ...args], {
        cwd: this.root, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
      })
      this.children.set(kind, child)
      child.stdout.setEncoding('utf8').on('data', text => { task.output = (task.output + text).slice(-64_000) })
      child.stderr.setEncoding('utf8').on('data', text => { task.log = (task.log + text).slice(-32_000) })
      const code = await new Promise<number | null>((resolve, reject) => {
        child.once('error', reject)
        child.once('close', resolve)
      })
      task.phase = code === 0 ? 'finished' : 'failed'
      if (code !== 0 && !task.log && !task.output) task.log = `脚本退出（${code ?? '进程中断'}）。`
    } catch (error) {
      task.phase = 'failed'
      task.log += error instanceof Error ? error.message : String(error)
    } finally {
      this.children.delete(kind)
    }
  }

  stop() {
    this.closing = true
    for (const child of this.children.values()) child.kill()
  }
}
