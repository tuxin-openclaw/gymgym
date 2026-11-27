import productIcon from '/icon.svg?raw'
import { db } from './db'
import { isWorkingSet, workoutStats } from './stats'
import type { Exercise, Settings, Tracking, Workout, WorkoutSet } from './types'
import { dayKey, fmtClock, fmtDate, fmtDuration, fmtNumber } from './utils'

const WIDTH = 432
const SCALE = 2.5
const MARGIN = 28
const RIGHT = WIDTH - MARGIN
const ACCENT = '#c6f432'
const WHITE = '#f4f7ef'
const MUTED = '#a8b2a4'
const FONT = 'system-ui, "PingFang SC", "Microsoft YaHei", sans-serif'
const EXERCISE_FONT = `650 15px ${FONT}`
const ROW_HEIGHT = 32
const EXERCISE_LINE_HEIGHT = 20
const graphemes = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter() : undefined

function wrapExerciseName(ctx: CanvasRenderingContext2D, name: string, width: number) {
  const lines: string[] = []
  let line = ''
  for (const word of name.trim().split(/\s+/)) {
    const next = line ? `${line} ${word}` : word
    if (ctx.measureText(next).width <= width) {
      line = next
      continue
    }
    if (line) lines.push(line)
    line = ''
    const chars = graphemes ? Array.from(graphemes.segment(word), ({ segment }) => segment) : Array.from(word)
    for (const char of chars) {
      if (line && ctx.measureText(line + char).width > width) {
        lines.push(line)
        line = ''
      }
      line += char
    }
  }
  lines.push(line)
  return lines
}

function representativeSet(sets: WorkoutSet[], unit: Settings['unit'], tracking?: Tracking) {
  const timed = tracking ? tracking === 'time' || tracking === 'cardio' : sets.some((s) => s.duration || s.distance)
  // 只比较相同单位，并保留同一组的实际数据。
  const fields = timed ? ['distance', 'duration'] as const : ['weight', 'reps'] as const
  const [primary, secondary] = fields
  const best = sets.reduce<WorkoutSet | undefined>((prev, s) => {
    if (!prev) return s
    const difference = (s[primary] ?? 0) - (prev[primary] ?? 0)
    if (difference > 0 || (difference === 0 && (s[secondary] ?? 0) > (prev[secondary] ?? 0))) return s
    return prev
  }, undefined)
  if (!best) return ''
  const { weight, reps, duration, distance } = best
  if (timed) return [duration ? fmtClock(duration) : '', distance ? `${fmtNumber(distance, 2)} km` : ''].filter(Boolean).join(' · ')
  return [weight ? `${fmtNumber(weight, 2)} ${unit}` : '', reps ? `${reps} 次` : ''].filter(Boolean).join(' × ')
}

export async function getYearlyWorkoutNumber({ id, startedAt }: Pick<Workout, 'id' | 'startedAt'>) {
  const year = new Date(startedAt).getFullYear()
  const yearStart = new Date(year, 0, 1).getTime()
  let number = 0
  // IndexedDB 按开始时间遍历，同一时刻按主键排序。
  await db.workouts.where('startedAt').between(yearStart, startedAt, true, true).each((record) => {
    if (record.startedAt === startedAt && record.id > id) return
    const saved = record.yearlyWorkoutNumber
    number = saved !== undefined && Number.isSafeInteger(saved) && saved > 0 ? saved : number + 1
  })
  return number
}

export async function createWorkoutShareImage(
  workout: Workout,
  byId: ReadonlyMap<string, Exercise>,
  unit: Settings['unit'],
  yearlyNumber: number,
) {
  const icon = new Image()
  icon.src = `data:image/svg+xml,${encodeURIComponent(productIcon)}`
  await icon.decode()

  const stats = workoutStats(workout)
  const exercises = workout.exercises.filter((exercise) => exercise.sets.some((set) => set.done))
  const rows = exercises.map((exercise) => {
    const working = exercise.sets.filter(isWorkingSet)
    const definition = byId.get(exercise.exerciseId)
    return {
      name: definition?.zh || exercise.exerciseId.replace(/_/g, ' '),
      sets: working.length ? `${working.length} 组` : `热身 ${exercise.sets.filter((set) => set.done).length} 组`,
      highlight: representativeSet(working, unit, definition?.tracking),
    }
  })
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Canvas unavailable')
  const ctx = context
  const hasHighlights = rows.some((row) => row.highlight)
  const setsRight = hasHighlights ? 267 : RIGHT
  ctx.font = EXERCISE_FONT
  const exerciseRows = rows.map((row) => {
    const lines = wrapExerciseName(ctx, row.name, setsRight - MARGIN - 76)
    return { ...row, lines, height: ROW_HEIGHT + (lines.length - 1) * EXERCISE_LINE_HEIGHT }
  })
  const rowsHeight = exerciseRows.reduce((total, row) => total + row.height, 0)
  const height = 328 + Math.max(ROW_HEIGHT, rowsHeight)
  canvas.width = WIDTH * SCALE
  canvas.height = height * SCALE
  ctx.scale(SCALE, SCALE)
  ctx.textBaseline = 'middle'

  function text(value: string, x: number, y: number, size: number, color: string, weight = 500, align: CanvasTextAlign = 'left', maxWidth?: number) {
    ctx.font = `${weight} ${size}px ${FONT}`
    ctx.fillStyle = color
    ctx.textAlign = align
    if (maxWidth === undefined) {
      ctx.fillText(value, x, y)
      return
    }
    const chars = Array.from(value.trim().replace(/\s+/g, ' '))
    let label = chars.slice(0, 128).join('') + (chars.length > 128 ? '…' : '')
    if (ctx.measureText(label).width > maxWidth) {
      const clipped = chars.slice(0, 128)
      do {
        clipped.pop()
        label = clipped.join('') + '…'
      } while (ctx.measureText(label).width > maxWidth && clipped.length)
    }
    ctx.fillText(label, x, y)
  }

  const background = ctx.createLinearGradient(0, 0, WIDTH, height)
  background.addColorStop(0, '#1b281b')
  background.addColorStop(0.48, '#141a17')
  background.addColorStop(1, '#101412')
  ctx.fillStyle = background
  ctx.fillRect(0, 0, WIDTH, height)

  // Slanted rails frame the headline and fade into the background.
  const rails = ctx.createLinearGradient(295, 145, 428, 0)
  rails.addColorStop(0, '#c6f43200')
  rails.addColorStop(1, '#c6f43244')
  ctx.strokeStyle = rails
  ctx.lineWidth = 1
  for (let x = 337; x <= 409; x += 12) {
    ctx.beginPath()
    ctx.moveTo(x, 153)
    ctx.lineTo(x + 84, -12)
    ctx.stroke()
  }
  ctx.drawImage(icon, MARGIN, 27, 26, 26)
  text('GymGym', MARGIN + 35, 40, 17, WHITE, 800)

  const year = new Date(workout.startedAt).getFullYear()
  const countLabel = year === new Date().getFullYear() ? '今年训练次数' : `${year} 年训练次数`
  const count = String(yearlyNumber)
  const countRight = RIGHT - 12
  ctx.font = `650 12px ${FONT}`
  const labelWidth = ctx.measureText(countLabel).width
  ctx.font = `850 30px ${FONT}`
  const countSize = Math.min(30, Math.floor(30 * 112 / ctx.measureText(count).width))
  ctx.font = `850 ${countSize}px ${FONT}`
  const labelRight = countRight - ctx.measureText(count).width - 8
  const badgeLeft = labelRight - labelWidth - 12
  ctx.beginPath()
  ctx.roundRect(badgeLeft, 19, RIGHT - badgeLeft, 42, 13)
  ctx.fillStyle = '#202e22'
  ctx.fill()
  ctx.strokeStyle = '#c6f43240'
  ctx.stroke()
  text(countLabel, labelRight, 43, 12, '#d6efab', 650, 'right')
  text(count, countRight, 40, countSize, ACCENT, 850, 'right')

  text(workout.name.trim() || '训练记录', MARGIN, 103, 36, WHITE, 850, 'left', RIGHT - MARGIN)
  text(fmtDate(workout.startedAt, true), MARGIN, 139, 14, MUTED, 550)

  const duration = stats.duration < 60 ? `${Math.floor(stats.duration)} 秒` : fmtDuration(stats.duration)
  const metrics = [
    { label: '训练时长', value: duration },
    ...(stats.volume > 0 ? [{ label: '训练容量', value: `${fmtNumber(stats.volume, 1)} ${unit}` }] : []),
    { label: '有效组数', value: `${stats.sets} 组` },
    { label: '训练动作', value: `${stats.exercises} 个` },
  ]
  const panelWidth = RIGHT - MARGIN
  const firstWidth = metrics.length === 4 ? 113 : 139
  const metricWidth = (panelWidth - firstWidth) / (metrics.length - 1)
  ctx.beginPath()
  ctx.roundRect(MARGIN, 167, panelWidth, 84, 16)
  ctx.fillStyle = '#28352a'
  ctx.fill()
  ctx.beginPath()
  ctx.roundRect(MARGIN, 167, firstWidth, 84, [16, 0, 0, 16])
  ctx.fillStyle = ACCENT
  ctx.fill()
  metrics.forEach(({ label, value }, index) => {
    const first = index === 0
    const width = first ? firstWidth : metricWidth
    const left = first ? MARGIN : MARGIN + firstWidth + (index - 1) * metricWidth
    if (index > 1) {
      ctx.fillStyle = '#415041'
      ctx.fillRect(left, 186, 1, 46)
    }
    const x = left + width / 2
    ctx.font = `800 23px ${FONT}`
    const valueSize = ctx.measureText(value).width > width - 14 ? 17 : 23
    text(label, x, 190, 11, first ? '#314216' : '#becab9', 650, 'center')
    text(value, x, 220, valueSize, first ? '#14200e' : WHITE, 800, 'center', width - 12)
  })

  text('动作摘要', MARGIN, 287, 16, WHITE, 750)
  if (hasHighlights) text('代表组', RIGHT, 287, 11, MUTED, 550, 'right')
  ctx.fillStyle = '#354037'
  ctx.fillRect(MARGIN, 305, panelWidth, 1)

  let y = 326
  if (!exerciseRows.length) text('没有已完成的动作', MARGIN, y, 14, MUTED)
  for (const row of exerciseRows) {
    row.lines.forEach((line, index) => text(line, MARGIN, y + index * EXERCISE_LINE_HEIGHT, 15, WHITE, 650))
    const center = y + (row.height - ROW_HEIGHT) / 2
    text(row.sets, setsRight, center, 13, MUTED, 550, 'right')
    if (row.highlight) text(row.highlight, RIGHT, center, 14, '#d6efab', 650, 'right', RIGHT - setsRight - 12)
    y += row.height
    ctx.fillStyle = '#2b342c'
    ctx.fillRect(MARGIN, y - ROW_HEIGHT / 2, panelWidth, 1)
  }

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((image) => image ? resolve(image) : reject(new Error('PNG export failed')), 'image/png')
  })
  return new File([blob], `GymGym-${dayKey(workout.startedAt)}.png`, { type: 'image/png' })
}
