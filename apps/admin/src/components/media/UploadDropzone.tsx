import { MEDIA_MIME_TYPES } from '@kanso/shared'
import { useQueryClient } from '@tanstack/react-query'
import { useId, useState } from 'react'
import { errorMessage } from '../../api/errors.ts'
import type { MediaItem } from '../../api/queries.ts'
import { notify } from '../../lib/notices.ts'
import { mediaFileError, uploadMediaFile } from '../../lib/upload-media.ts'
import { Alert, Button } from '../ui.tsx'

export function UploadDropzone({ onUploaded }: { onUploaded?: (item: MediaItem) => void }) {
  const inputId = useId()
  const queryClient = useQueryClient()
  const [dragging, setDragging] = useState(false)
  const [progress, setProgress] = useState<{ index: number; total: number; ratio: number } | null>(
    null,
  )
  const [failures, setFailures] = useState<string[]>([])

  async function upload(files: File[]) {
    const accepted: File[] = []
    const messages: string[] = []
    for (const file of files) {
      const error = mediaFileError(file)
      if (error) messages.push(`${file.name}: ${error}`)
      else accepted.push(file)
    }
    let successCount = 0
    let withoutAlt = 0

    for (const [index, file] of accepted.entries()) {
      setProgress({ index: index + 1, total: accepted.length, ratio: 0 })
      try {
        const item = await uploadMediaFile(file, (ratio) =>
          setProgress({ index: index + 1, total: accepted.length, ratio }),
        )
        successCount += 1
        if (item.mime.startsWith('image/') && !item.alt) withoutAlt += 1
        onUploaded?.(item)
      } catch (error) {
        messages.push(`${file.name}: ${errorMessage(error, 'アップロードできませんでした')}`)
      }
    }
    setProgress(null)
    setFailures(messages)
    if (successCount > 0) {
      notify(
        withoutAlt > 0
          ? `${successCount} 件アップロードしました。画像には「…」の「代替テキストを編集」から説明を入れてください。`
          : `${successCount} 件アップロードしました。`,
      )
      await queryClient.invalidateQueries({ queryKey: ['media'] })
    }
  }

  return (
    <div>
      <fieldset
        className={`border border-dashed p-6 text-center ${dragging ? 'border-neutral-950 bg-neutral-100' : 'border-neutral-300 bg-white'}`}
        onDragEnter={(event) => {
          event.preventDefault()
          setDragging(true)
        }}
        onDragOver={(event) => event.preventDefault()}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault()
          setDragging(false)
          void upload(Array.from(event.dataTransfer.files))
        }}
      >
        <legend className="sr-only">メディアのアップロード</legend>
        <p className="text-sm text-neutral-700">ファイルをここにドロップ</p>
        <p className="my-2 text-xs text-neutral-500">または</p>
        <label htmlFor={inputId} className="inline-block cursor-pointer">
          <span className="border border-neutral-300 bg-white px-4 py-2 text-sm font-medium hover:border-neutral-950">
            ファイルを選択
          </span>
        </label>
        <input
          id={inputId}
          className="sr-only"
          type="file"
          multiple
          accept={MEDIA_MIME_TYPES.join(',')}
          disabled={progress !== null}
          onChange={(event) => {
            void upload(Array.from(event.currentTarget.files ?? []))
            event.currentTarget.value = ''
          }}
        />
        {progress && (
          <div className="mx-auto mt-3 max-w-xs text-sm">
            <p>
              アップロード中 {progress.index} / {progress.total} ({Math.round(progress.ratio * 100)}
              %)
            </p>
            <progress
              className="mt-2 block h-1.5 w-full accent-neutral-950"
              max={1}
              value={progress.ratio}
              aria-label="アップロードの進み具合"
            />
          </div>
        )}
      </fieldset>
      {failures.length > 0 && (
        <div className="mt-3">
          <Alert tone="error">
            <p>アップロードできないファイルがありました。</p>
            <ul className="mt-1 list-disc pl-5">
              {failures.map((message) => (
                <li key={message}>{message}</li>
              ))}
            </ul>
            <Button
              type="button"
              variant="secondary"
              size="small"
              className="mt-3"
              onClick={() => setFailures([])}
            >
              閉じる
            </Button>
          </Alert>
        </div>
      )}
    </div>
  )
}
