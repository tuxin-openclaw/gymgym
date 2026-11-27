import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Download, Pencil, Share2 } from 'lucide-react'
import { db } from '../lib/db'
import { createWorkoutShareImage, getYearlyWorkoutNumber } from '../lib/workout-share'
import type { Exercise, Settings, Workout } from '../lib/types'
import { Button, IconButton, Sheet, toast } from './ui'

type ShareImage = { file: File; url: string; yearlyNumber: number }

export function WorkoutShareButton({
  workout,
  byId,
  unit,
  compact = false,
}: {
  workout: Workout
  byId: ReadonlyMap<string, Exercise>
  unit: Settings['unit']
  compact?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [image, setImage] = useState<ShareImage | 'error' | null>(null)
  const [sharing, setSharing] = useState(false)
  const [draft, setDraft] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [editError, setEditError] = useState('')
  const yearlyNumber = useLiveQuery(
    () => open ? getYearlyWorkoutNumber(workout).catch(() => null) : undefined,
    [open, workout.id, workout.startedAt],
  )
  const close = useCallback(() => {
    setOpen(false)
    setImage(null)
    setDraft(null)
    setEditError('')
  }, [])

  useEffect(() => {
    if (!open || yearlyNumber === undefined) return
    if (yearlyNumber === null) {
      setImage('error')
      return
    }
    let cancelled = false
    let url: string | undefined
    setImage(null)
    createWorkoutShareImage(workout, byId, unit, yearlyNumber)
      .then((file) => {
        if (cancelled) return
        url = URL.createObjectURL(file)
        setImage({ file, url, yearlyNumber })
      })
      .catch(() => {
        if (!cancelled) setImage('error')
      })
    return () => {
      cancelled = true
      if (url) URL.revokeObjectURL(url)
    }
  }, [open, workout, byId, unit, yearlyNumber])

  const ready = image && image !== 'error' && image.yearlyNumber === yearlyNumber ? image : null
  const canShare = ready && typeof navigator.share === 'function' && navigator.canShare?.({ files: [ready.file] })
  const editing = draft !== null

  const saveYearlyNumber = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (draft === null || saving) return
    const value = Number(draft)
    if (!/^\d+$/.test(draft.trim()) || !Number.isSafeInteger(value) || value < 1) {
      setEditError('请输入大于 0 的整数')
      return
    }
    if (value === yearlyNumber) {
      setDraft(null)
      return
    }
    setSaving(true)
    try {
      const changed = await db.workouts.update(workout.id, { yearlyWorkoutNumber: value })
      if (!changed) throw new Error('Workout not found')
      setImage((previous) => previous && previous !== 'error' && previous.yearlyNumber === value ? previous : null)
      setDraft(null)
    } catch {
      setEditError('保存失败，请重试')
    } finally {
      setSaving(false)
    }
  }

  const share = async () => {
    if (!ready || sharing) return
    setSharing(true)
    try {
      await navigator.share({ files: [ready.file] })
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) {
        toast('无法调起系统分享，请下载图片后分享')
      }
    } finally {
      setSharing(false)
    }
  }

  const download = () => {
    if (!ready) return
    const link = document.createElement('a')
    link.href = ready.url
    link.download = ready.file.name
    link.click()
  }

  return (
    <>
      {compact ? (
        <IconButton label="分享训练战报" onClick={() => setOpen(true)}>
          <Share2 className="size-5" />
        </IconButton>
      ) : (
        <Button block onClick={() => setOpen(true)}>
          <Share2 className="size-4" /> 分享训练战报
        </Button>
      )}
      <Sheet
        open={open}
        onClose={close}
        title={editing ? '修改年度训练次数' : (
          <div className="flex items-center gap-2">
            训练战报
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={!ready}
              onClick={() => {
                if (!ready) return
                setEditError('')
                setDraft(String(ready.yearlyNumber))
              }}
            >
              <Pencil className="size-3.5" /> 修改次数
            </Button>
          </div>
        )}
        footer={!editing && ready && (
          <div className="flex gap-2 pb-2">
            <Button block variant={canShare ? 'secondary' : 'primary'} onClick={download}>
              <Download className="size-4" /> 下载图片
            </Button>
            {canShare && (
              <Button block disabled={sharing} onClick={share}>
                <Share2 className="size-4" /> 分享图片
              </Button>
            )}
          </div>
        )}
      >
        {editing ? (
          <form className="px-5 pt-2 pb-safe" onSubmit={saveYearlyNumber}>
            <p className="text-sm text-ink-2">
              填写这次训练在 {new Date(workout.startedAt).getFullYear()} 年的次数。同年之后的训练会依次加 1。
            </p>
            <label className="mt-4 flex items-center justify-center gap-3 rounded-2xl bg-surface-2 p-3 font-semibold">
              第
              <input
                aria-label="年度训练次数"
                autoFocus
                inputMode="numeric"
                value={draft}
                onFocus={(event) => event.currentTarget.select()}
                onChange={(event) => {
                  setDraft(event.target.value)
                  setEditError('')
                }}
                className="w-28 rounded-xl bg-surface px-3 py-2 text-center text-xl outline-none focus:ring-2 focus:ring-accent"
              />
              次
            </label>
            {editError && <p role="alert" className="mt-2 text-sm text-danger">{editError}</p>}
            <div className="my-4 flex gap-2">
              <Button type="button" block variant="secondary" disabled={saving} onClick={() => setDraft(null)}>取消</Button>
              <Button type="submit" block disabled={saving}>保存</Button>
            </div>
          </form>
        ) : (
          <div className="px-5 pb-4 pt-2">
            {ready ? (
              <img
                src={ready.url}
                alt={`${workout.name}的训练战报`}
                className="selectable mx-auto h-auto max-w-full rounded-2xl"
              />
            ) : (
              <p role="status" className="grid min-h-44 place-items-center text-sm text-ink-3">
                {image === 'error' ? '图片生成失败，请关闭后重试' : '正在生成图片…'}
              </p>
            )}
          </div>
        )}
      </Sheet>
    </>
  )
}
