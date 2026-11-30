// CSV parsing and quick column statistics for the machine learning IDE's Data tab.

export interface Table {
  columns: string[]
  rows: string[][]
  columnCount: number
  hasMoreRows: boolean
}

export const MAX_CSV_PREVIEW_SIZE = 1_000_000
export const CSV_PREVIEW_PAGE_SIZE = 16
export const isCsvFile = (path: string) => /\.csv$/i.test(path)

export function isCompactCsvPreview(table: Table) {
  return table.columnCount <= 1 && table.rows.length <= CSV_PREVIEW_PAGE_SIZE && !table.hasMoreRows
}

/** Parse CSV text (comma separated, double quotes escape commas, quotes and line breaks). */
export function parseCsv(text: string, maxRows = 5000, maxColumns = 128): Table {
  const records: string[][] = []
  let field = ''
  let record: string[] = []
  let quoted = false
  const source = text.replace(/^﻿/, '')
  for (let i = 0; i < source.length; i++) {
    const char = source[i]
    if (quoted) {
      if (char === '"' && source[i + 1] === '"') {
        field += '"'
        i++
      } else if (char === '"') quoted = false
      else field += char
    } else if (char === '"' && !field) quoted = true
    else if (char === ',') {
      record.push(field)
      field = ''
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && source[i + 1] === '\n') i++
      record.push(field)
      field = ''
      if (record.some((value) => value !== '')) records.push(record)
      record = []
      if (records.length > maxRows + 1) break
    } else field += char
  }
  if (field || record.length) {
    record.push(field)
    if (record.some((value) => value !== '')) records.push(record)
  }
  const [header = [], ...rows] = records
  const columns = header.slice(0, maxColumns).map((name, i) => name.trim() || `column ${i + 1}`)
  return {
    columns,
    rows: rows.slice(0, maxRows).map((row) => columns.map((_, i) => row[i] ?? '')),
    columnCount: header.length,
    hasMoreRows: rows.length > maxRows,
  }
}

const MISSING = new Set(['', 'na', 'nan', 'null', 'none', 'n/a'])
export const isMissing = (value: string) => MISSING.has(value.trim().toLowerCase())

export interface ColumnStats {
  name: string
  numeric: boolean
  missing: number
  unique: number
  mean?: number
  median?: number
  std?: number
  min?: number
  max?: number
  values?: number[]
  categories?: { value: string; count: number }[]
}

/** Per-column statistics. A column is numeric when every present value parses as a finite number. */
export function columnStats(table: Table): ColumnStats[] {
  return table.columns.map((name, index) => {
    const raw = table.rows.map((row) => row[index] ?? '')
    const present = raw.filter((value) => !isMissing(value))
    const numbers = present.map(Number)
    const numeric = present.length > 0 && numbers.every(Number.isFinite)
    const stats: ColumnStats = { name, numeric, missing: raw.length - present.length, unique: new Set(present).size }
    if (!numeric) {
      const counts = new Map<string, number>()
      for (const value of present) counts.set(value, (counts.get(value) ?? 0) + 1)
      return {
        ...stats,
        categories: [...counts].map(([value, count]) => ({ value, count })).sort((a, b) => b.count - a.count).slice(0, 8),
      }
    }
    const sorted = [...numbers].sort((a, b) => a - b)
    const mean = numbers.reduce((sum, v) => sum + v, 0) / numbers.length
    const variance = numbers.length > 1 ? numbers.reduce((sum, v) => sum + (v - mean) ** 2, 0) / (numbers.length - 1) : 0
    const middle = sorted.length >> 1
    return {
      ...stats,
      mean,
      median: sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2,
      std: Math.sqrt(variance),
      min: sorted[0],
      max: sorted.at(-1),
      values: numbers,
    }
  })
}

const CORRELATION_COLUMNS = 32

/** Pearson correlation over rows where both values are present, for the first 32 numeric columns. */
export function correlations(table: Table, stats = columnStats(table)) {
  const numeric = stats.flatMap((column, index) => column.numeric ? [{ name: column.name, index }] : [])
  const columns = numeric.slice(0, CORRELATION_COLUMNS)
  const values = columns.map(({ index }) => Float64Array.from(table.rows, (row) => isMissing(row[index]) ? NaN : Number(row[index])))
  const matrix: (number | null)[][] = columns.map(() => Array(columns.length).fill(null))
  for (let i = 0; i < columns.length; i++) {
    for (let j = i; j < columns.length; j++) {
      matrix[i][j] = matrix[j][i] = pearson(values[i], values[j])
    }
  }
  return { columns: columns.map(({ name }) => name), matrix, hasMoreColumns: numeric.length > columns.length }
}

function pearson(xs: Float64Array, ys: Float64Array) {
  let count = 0
  let meanX = 0
  let meanY = 0
  let sumXX = 0
  let sumYY = 0
  let sumXY = 0
  for (let i = 0; i < xs.length; i++) {
    const x = xs[i]
    const y = ys[i]
    if (Number.isNaN(x) || Number.isNaN(y)) continue
    count++
    const dx = x - meanX
    const dy = y - meanY
    meanX += dx / count
    meanY += dy / count
    sumXX += dx * (x - meanX)
    sumYY += dy * (y - meanY)
    sumXY += dx * (y - meanY)
  }
  if (count < 2 || sumXX <= 0 || sumYY <= 0) return null
  const value = sumXY / Math.sqrt(sumXX) / Math.sqrt(sumYY)
  return Number.isFinite(value) ? Math.max(-1, Math.min(1, value)) : null
}

/** Equal-width histogram bins of a numeric column. */
export function histogram(values: readonly number[], bins = 12) {
  if (!values.length) return []
  const min = Math.min(...values)
  const max = Math.max(...values)
  const width = (max - min) / bins || 1
  const counts = Array.from({ length: bins }, (_, i) => ({ from: min + i * width, to: min + (i + 1) * width, count: 0 }))
  for (const value of values) counts[Math.min(bins - 1, Math.floor((value - min) / width))].count++
  return counts
}

/** Training curve rows from scikit-learn's verbose output ("Iteration 3, loss = 0.41"), when thinkling.log was not used. */
export function trainingFromOutput(output = '') {
  return [...output.matchAll(/^Iteration (\d+), loss = ([-+\d.eE]+)/gm)]
    .map((match) => ({ epoch: Number(match[1]), loss: Number(match[2]) }))
    .filter((row) => Number.isFinite(row.loss))
}
