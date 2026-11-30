import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import tar from 'tar-stream'
import { describe, expect, it, vi } from 'vitest'
import { columnStats, correlations, histogram, parseCsv, trainingFromOutput } from '../../src/lib/csv.ts'
import { planDomain, sandboxEnvironment } from '../../src/lib/plan-domains.ts'
import { readRunArtifacts } from '../../server/run-artifacts.ts'
import type { LessonKind, Plan } from '../../src/domain.ts'

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'thinkling-ml-'))
vi.stubEnv('THINKLING_DATA', dataDir)
const { lessonTask, planTask } = await import('../../server/prompts.ts')
const SB = await import('../../server/sandbox.ts')

const profile = { description: 'Python developer', minutesPerDay: 30, style: 'code' as const }
const plan = (extra: Partial<Plan> = {}, kind: LessonKind = 'code'): Plan => ({
  title: 'Plan', summary: '', goal: 'Goal', level: 'Mid', levelSummary: '', language: 'python',
  durationWeeks: 4, weakSpots: [], createdAt: 0,
  modules: [{ id: 'm0', title: 'Models', week: 1, description: '', lessons: [{ id: 'l0', title: 'Lesson', kind, focus: 'Focus', status: 'current', blocks: [] }] }],
  ...extra,
})

describe('plan domains', () => {
  it('treats plans without a domain as programming and gives ML plans the ML image', () => {
    expect(planDomain(plan())).toBe('programming')
    expect(sandboxEnvironment(plan())).toBe('python')
    expect(sandboxEnvironment(plan({ domain: 'machine-learning' }))).toBe('python-ml')
    expect(sandboxEnvironment(plan({ language: 'Go' }))).toBe('go')
  })

  it('lets the planner choose the domain', () => {
    const task = planTask(profile)
    expect(task.schema.properties.domain).toEqual({ type: 'string', enum: ['programming', 'machine-learning'] })
    expect(task.schema.required).toContain('domain')
    expect(task.prompt).toContain('"domain": "machine-learning"')
  })

  it('uses the ML sandbox rules only for machine learning plans in Docker', () => {
    const ml = lessonTask({ profile, plan: plan({ domain: 'machine-learning' }), moduleIndex: 0, lessonIndex: 0, runtime: 'docker' })
    expect(ml.prompt).toContain('scikit-learn 1.5')
    expect(ml.prompt).toContain('thinkling.log(epoch=e, loss=l, val_loss=v)')
    expect(ml.prompt).toContain('Lesson: Lesson (code, python)')
    const python = lessonTask({ profile, plan: plan(), moduleIndex: 0, lessonIndex: 0, runtime: 'docker' })
    expect(python.prompt).toContain('Use only the language standard library')
    expect(python.prompt).not.toContain('scikit-learn')
  })

  it('defines an ML sandbox image that ships the thinkling helper', () => {
    const env = SB.envFor('python-ml')
    expect(env.dockerfile).toContain('scikit-learn==1.5.2')
    expect(env.dockerfile).toContain('MPLBACKEND=module://thinkling_backend')
    expect(Object.keys(env.context)).toEqual(['thinkling/thinkling.py', 'thinkling/thinkling_backend.py'])
    expect(env.context['thinkling/thinkling.py']).toContain('def log_model(model)')
  })
})

describe('run artifacts', () => {
  it('collects bounded regular files from the requested run directory', async () => {
    const archive = tar.pack()
    archive.entry({ name: 'run/figures/01.png' }, Buffer.from([137, 80, 78, 71]))
    archive.entry({ name: 'run/training.jsonl' }, '{"epoch":1,"loss":0.9}\n{"epoch":2,"loss":0.5,"note":"x"}\n{"epo')
    archive.entry({ name: 'run/metrics.jsonl' }, '{"r2":0.8}\n{"r2":0.86,"mae":3}\n')
    archive.entry({ name: 'run/tables/01-średnia_cena.csv' }, 'a,b\n1,2\n')
    archive.entry({ name: 'run/tables/02-too-large.csv' }, Buffer.alloc(200_001, 'a'))
    archive.entry({ name: 'run/figures/02.png', type: 'symlink', linkname: '01.png' })
    archive.entry({ name: 'another-run/figures/03.png' }, Buffer.from([137, 80, 78, 71]))
    archive.finalize()

    const artifacts = await readRunArtifacts(Readable.from(archive), 'run')
    expect(artifacts.figures).toEqual([{ name: '01', src: 'data:image/png;base64,iVBORw==' }])
    expect(artifacts.training).toEqual([{ epoch: 1, loss: 0.9 }, { epoch: 2, loss: 0.5 }])
    expect(artifacts.metrics).toEqual({ r2: 0.86, mae: 3 })
    expect(artifacts.tables).toEqual([{ name: 'średnia cena', csv: 'a,b\n1,2\n' }])
  })

  it('keeps terminal artifacts out of the workspace file tree', () => {
    SB.seedWorkspace('ml-artifacts', [{ path: 'train.py', content: 'print(1)\n' }], { lang: 'python-ml', reset: true })
    fs.mkdirSync(path.join(dataDir, 'workspaces', 'ml-artifacts', '.thinkling'))
    expect(SB.listFiles('ml-artifacts').map((entry) => entry.path)).toEqual(['train.py'])
  })
})

describe('CSV helpers for the Data tab', () => {
  const table = parseCsv('area,rooms,district,price\n50,2,"Old, town",300\n70,3,North,420\n90,,North,520\n')

  it('parses quoted fields and pads short rows', () => {
    expect(table.columns).toEqual(['area', 'rooms', 'district', 'price'])
    expect(table.rows[0]).toEqual(['50', '2', 'Old, town', '300'])
    expect(parseCsv('a,b\r\n"say ""hi""",1').rows).toEqual([['say "hi"', '1']])
  })

  it('computes column statistics, correlation and a histogram', () => {
    const stats = columnStats(table)
    expect(stats.map((s) => s.numeric)).toEqual([true, true, false, true])
    expect(stats[0]).toMatchObject({ mean: 70, median: 70, min: 50, max: 90, missing: 0, std: 20 })
    expect(stats[1].missing).toBe(1)
    const corr = correlations(table, stats)
    expect(corr.columns).toEqual(['area', 'rooms', 'price'])
    expect(corr.matrix[0][2]).toBeCloseTo(0.9986, 3)
    expect(histogram([1, 2, 2, 3], 2).map((bin) => bin.count)).toEqual([1, 3])
  })

  it('reads the training curve from scikit-learn verbose output', () => {
    expect(trainingFromOutput('Iteration 1, loss = 0.52\nValidation score: 0.4\nIteration 2, loss = 0.31\n'))
      .toEqual([{ epoch: 1, loss: 0.52 }, { epoch: 2, loss: 0.31 }])
  })

  it('bounds the preview and the correlation matrix, marking truncated data', () => {
    const header = Array.from({ length: 130 }, (_, index) => `x${index}`).join(',')
    const data = [1, 2, 3].map((value) => Array(130).fill(value).join(',')).join('\n')
    const wide = parseCsv(`${header}\n${data}`, 2)
    expect(wide).toMatchObject({ columnCount: 130, hasMoreRows: true })
    expect(wide.columns).toHaveLength(128)
    const result = correlations(wide)
    expect(result.columns).toHaveLength(32)
    expect(result.hasMoreColumns).toBe(true)
    expect(result.matrix[0][31]).toBeCloseTo(1)
    expect(result.matrix[31][0]).toBe(result.matrix[0][31])
  })
})
