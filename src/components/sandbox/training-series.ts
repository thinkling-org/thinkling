type TrainingRow = Record<string, number>
export type TrainingPoint = readonly [number, number]
export interface TrainingSeries {
  key: string
  points: TrainingPoint[]
}

const X_KEYS = ['epoch', 'step', 'iteration', 'iter'] as const

export function collectTrainingSeries(rows: TrainingRow[]) {
  const xKey = X_KEYS.find((key) => rows.some((row) => Number.isFinite(row[key])))
  const xs = rows.map((row, i) => xKey && Number.isFinite(row[xKey]) ? row[xKey] : i + 1)
  const keys = [...new Set(rows.flatMap((row) => Object.keys(row)))].filter((key) => key !== xKey)
  const series: TrainingSeries[] = keys.map((key) => ({
    key,
    points: rows.flatMap((row, i) => Number.isFinite(row[key]) ? [[xs[i], row[key]] as const] : []),
  })).filter(({ points }) => points.length > 0)
  return { xKey, lastX: xs.at(-1), series }
}

export function validationTrend(train: TrainingSeries, validation: TrainingSeries) {
  const best = validation.points.reduce((min, point) => point[1] < min[1] ? point : min)
  const trainByX = new Map(train.points)
  const aligned = validation.points.filter(([x]) => trainByX.has(x)).slice(-4)
  if (aligned.length < 4) return { best, overfitting: false }

  const [firstX, firstLoss] = aligned[0]
  const [lastX, lastLoss] = aligned[3]
  const overfitting = lastX > best[0]
    && lastLoss > firstLoss
    && lastLoss - best[1] > Math.abs(best[1]) * 0.02
    && trainByX.get(lastX)! < trainByX.get(firstX)!
  return { best, overfitting }
}
