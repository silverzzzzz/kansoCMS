import { MEDIA_MAX_BYTES, MEDIA_MIME_TYPES } from '@kanso/shared'
import { ApiError } from '../api/errors.ts'
import type { MediaItem } from '../api/queries.ts'
import { uploadImageVariants } from './image-variants.ts'
import { markSignedOut } from './session.ts'

export function mediaFileError(file: File): string | null {
  if (file.size > MEDIA_MAX_BYTES) return '20 MB を超えています'
  if (!(MEDIA_MIME_TYPES as readonly string[]).includes(file.type)) return '対応していない形式です'
  return null
}

/** POST with XMLHttpRequest: unlike fetch(), it reports how much of the body was sent. */
function postMedia(file: File, onProgress?: (ratio: number) => void): Promise<MediaItem> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest()
    request.open('POST', '/api/v1/media')
    request.responseType = 'json'
    request.upload.addEventListener('progress', (event) => {
      if (event.lengthComputable) onProgress?.(event.loaded / event.total)
    })
    request.addEventListener('load', () => {
      const body = request.response as {
        item?: MediaItem
        error?: { code: string; message: string; details?: unknown }
      } | null
      if (request.status >= 200 && request.status < 300 && body?.item) {
        resolve(body.item)
        return
      }
      if (request.status === 401) markSignedOut()
      reject(
        new ApiError(
          request.status,
          body?.error?.code ?? 'internal',
          body?.error?.message ?? 'The server returned an invalid response',
          body?.error?.details,
        ),
      )
    })
    // The same message fetch() gives, so errorMessage() treats it as a lost connection.
    request.addEventListener('error', () => reject(new TypeError('Failed to fetch')))
    const form = new FormData()
    form.append('file', file)
    request.send(form)
  })
}

export async function uploadMediaFile(file: File, onProgress?: (ratio: number) => void) {
  const item = await postMedia(file, onProgress)
  // The original is available even if the optional responsive copies fail.
  return (await uploadImageVariants(item, file).catch(() => null)) ?? item
}
