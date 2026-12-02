import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import tar from 'tar-stream'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { columnStats, correlations, histogram, parseCsv, trainingFromOutput } from '../../src/lib/csv.ts'
import { planDomain, sandboxEnvironment } from '../../src/lib/plan-domains.ts'
import { getSandboxStarter } from '../../src/lib/sandbox-starters.ts'
import { readRunArtifacts } from '../../server/run-artifacts.ts'
import type { LessonKind, Plan } from '../../src/domain.ts'

const { docker, container } = vi.hoisted(() => {
  const container = { inspect: vi.fn(), exec: vi.fn(), getArchive: vi.fn() }
  const docker = {
    getImage: vi.fn(), getContainer: vi.fn(),
    modem: { demuxStream: (stream: Readable, stdout: NodeJS.WritableStream) => stream.pipe(stdout) },
  }
  return { docker, container }
})
vi.mock('../../server/docker-connect.ts', () => ({ initialDocker: () => ({ docker, endpoint: null }) }))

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
    expect(task.prompt).toContain('loads and inspects a bundled CSV')
    const lesson = task.schema.properties.modules.items.properties.lessons.items
    expect(lesson.properties.activity.enum).toEqual(['standard', 'interactive', 'dataset'])
  })

  it('uses the ML sandbox rules only for machine learning plans in Docker', () => {
    const ml = lessonTask({ profile, plan: plan({ domain: 'machine-learning' }), moduleIndex: 0, lessonIndex: 0, runtime: 'docker' })
    expect(ml.prompt).toContain('scikit-learn 1.5')
    expect(ml.prompt).toContain('thinkling.log(epoch=e, loss=l, val_loss=v)')
    expect(ml.prompt).toContain('use the attached CSV or include one in "files"')
    expect(ml.prompt).toContain('Lesson: Lesson (code, python)')
    const python = lessonTask({ profile, plan: plan(), moduleIndex: 0, lessonIndex: 0, runtime: 'docker' })
    expect(python.prompt).toContain('Use only the language standard library')
    expect(python.prompt).not.toContain('scikit-learn')
  })

  it('ships the same CSV that the ML starter reads, with the training script selected', () => {
    const starter = getSandboxStarter(sandboxEnvironment({ domain: 'machine-learning' }))
    expect(starter.mainFile).toBe('train.py')
    const csv = starter.files.find(({ path }) => path === 'housing.csv')!
    expect(parseCsv(csv.content)).toMatchObject({ columns: ['area', 'rooms', 'year', 'price'], hasMoreRows: false })
    expect(parseCsv(csv.content).rows).toHaveLength(36)
    expect(starter.files.find(({ path }) => path === starter.mainFile)?.content).toContain('pd.read_csv("housing.csv")')
  })

  it.each([
    { runtime: 'docker', language: 'python', extension: 'py', source: 'pd.read_csv("dataset.csv")' },
    { runtime: 'review', language: 'python', extension: 'py', source: 'pd.read_csv("dataset.csv")' },
    { runtime: 'docker', language: 'php', extension: 'php', source: '<?php fgetcsv(fopen("dataset.csv", "r"));' },
  ] as const)('attaches the planned dataset by declaration in $language ($runtime)', ({ runtime, language, extension, source }) => {
    const authoredPlan = plan(language === 'python' ? { domain: 'machine-learning' } : { language })
    authoredPlan.modules[0].lessons[0].activity = 'dataset'
    const task = lessonTask({ profile, plan: authoredPlan, moduleIndex: 0, lessonIndex: 0, runtime })
    const datasetCsv = 'area,price\n50,300\n70,420\n'
    const fileName = `main.${extension}`
    const code = {
      type: 'code', stage: 'practice', usesDataset: true, fileName, solution: source,
      ...(runtime === 'docker' && {
        files: [{ path: fileName, content: '# TODO' }],
        solutionFiles: [{ path: fileName, content: source }],
        testFiles: [{ path: `tests/check.${extension}`, content: 'check dataset' }],
        testCommand: `${language} tests/check.${extension}`,
      }),
    }
    expect(task.schema.required).toContain('datasetCsv')
    const unrelated = { ...code, stage: 'check', usesDataset: false }
    const lesson = task.decode({ datasetCsv, exercises: [code, unrelated] })
    expect(lesson).not.toHaveProperty('datasetCsv')
    expect(lesson.exercises[0]).toMatchObject({
      datasetFile: 'dataset.csv', files: expect.arrayContaining([{ path: 'dataset.csv', content: datasetCsv }]),
    })
    expect(lesson.exercises[0]).not.toHaveProperty('usesDataset')
    expect(lesson.exercises[1]).not.toHaveProperty('datasetFile')
    expect(() => task.decode({ datasetCsv, exercises: [{ ...code, usesDataset: false }] })).toThrow()
    expect(() => task.decode({ datasetCsv: 'empty', exercises: [code] })).toThrow()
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
  beforeEach(() => {
    vi.clearAllMocks()
    docker.getImage.mockReturnValue({ inspect: async () => ({}) })
    docker.getContainer.mockReturnValue(container)
    container.inspect.mockResolvedValue({
      Config: { Image: SB.envFor('python-ml')!.image, Labels: { 'codenoms.hardened': '1' } },
      State: { Running: true },
    })
  })

  it.each([true, false])('collects a script run and cleans it up with archive available = %s', async (available) => {
    container.exec.mockImplementation(async ({ Cmd }: { Cmd: string[] }) => {
      const training = Cmd.at(-1) === 'python train.py'
      return {
        start: async () => Readable.from(training ? ['training output\n'] : []),
        inspect: async () => ({ ExitCode: training && !available ? 137 : 0 }),
      }
    })
    container.getArchive.mockImplementation(async ({ path: outputPath }: { path: string }) => {
      if (!available) throw new Error('The script produced no artifact archive')
      const archive = tar.pack()
      const directory = outputPath.split('/').at(-1)
      archive.entry({ name: `${directory}/training.jsonl` }, '{"epoch":1,"loss":0.4}\n')
      archive.finalize()
      return Readable.from(archive)
    })

    const run = await SB.execIn('ml-artifacts', 'python-ml', 'python train.py', { artifacts: true })
    expect(run).toEqual({
      output: 'training output\n', exitCode: available ? 0 : 137, timedOut: !available,
      artifacts: { figures: [], tables: [], metrics: {}, training: available ? [{ epoch: 1, loss: 0.4 }] : [] },
    })
    const [{ path: outputPath }] = container.getArchive.mock.calls[0]
    expect(container.exec).toHaveBeenNthCalledWith(1, expect.objectContaining({ Env: [`THINKLING_OUT=${outputPath}`] }))
    expect(container.exec).toHaveBeenNthCalledWith(2, expect.objectContaining({
      Cmd: ['timeout', '-s', 'KILL', '5', 'bash', '-c', `rm -rf -- ${outputPath}`],
    }))
  })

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

  it('keeps terminal artifacts out of the workspace file tree', async () => {
    const { listFiles } = await import('../../server/workspace-files.ts')
    SB.seedWorkspace('ml-artifacts', [{ path: 'train.py', content: 'print(1)\n' }], { lang: 'python-ml', reset: true })
    fs.mkdirSync(path.join(dataDir, 'workspaces', 'ml-artifacts', '.thinkling'))
    expect(listFiles('ml-artifacts').map((entry) => entry.path)).toEqual(['train.py'])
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
