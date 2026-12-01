export class ApiError extends Error {
  readonly status: number
  readonly code: string
  readonly details: unknown

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.details = details
  }
}

const JAPANESE = /[぀-ヿ㐀-鿿]/

/** What the server names in `"<What> not found"`, as the admin calls it. */
const NOT_FOUND_LABELS: Record<string, string> = {
  Backup: 'バックアップ',
  Booking: '予約',
  Category: 'カテゴリ',
  Form: 'フォーム',
  'Form submission': '送信',
  Media: 'メディア',
  Menu: 'メニュー',
  Page: '固定ページ',
  Passkey: 'パスキー',
  'Passkey link': 'リンク',
  Post: '投稿',
  'Post type': '投稿タイプ',
  Redirect: 'リダイレクト',
  Revision: '履歴',
  'Staff member': '担当者',
  'Share link': '共有リンク',
  'Starter content': 'サンプルサイト',
  Tag: 'タグ',
  Theme: 'テーマ',
  User: 'ユーザー',
}

/** Server messages the admin can show as they are meant, in Japanese. */
const KNOWN_MESSAGES: Record<string, string> = {
  'A user with this email address already exists': 'このメールアドレスのユーザーはすでにいます。',
  'Categories must belong to the post type': 'この投稿タイプにないカテゴリが選ばれています。',
  'Category cannot be its own ancestor': 'このカテゴリやその子カテゴリを親にはできません。',
  'Category slug already exists': 'このスラッグはほかのカテゴリで使われています。',
  'Could not find a free slug':
    '空いているスラッグが見つかりませんでした。スラッグを入力してください。',
  'File is empty': 'ファイルが空です。',
  'File is too large': 'ファイルが大きすぎます。20 MB 以下のファイルを選んでください。',
  'Form slug already exists': 'このスラッグはほかのフォームで使われています。',
  'Invalid request body': '送信した内容の形式が正しくありません。',
  'Media does not exist': '選んだメディアが見つかりません。選び直してください。',
  'Menu slug already exists': 'このスラッグはほかのメニューで使われています。',
  'No other administrator can sign in':
    'ほかにログインできる管理者がいないため、変更できません。先に別の管理者を追加してください。',
  'One or more tags do not exist': '選んだタグの一部が見つかりません。選び直してください。',
  'Page cannot be its own ancestor': 'このページやその子ページを親ページにはできません。',
  'Page is not in the trash': 'この固定ページはゴミ箱にありません。',
  'Page path already exists': 'この URL はほかの固定ページで使われています。',
  'Page slug is reserved': 'このスラッグはシステムが使います。別のスラッグを入力してください。',
  'A site can have at most 100 staff members': '担当者は 100 人まで登録できます。',
  'Custom CSS is for administrators': 'ページの CSS は管理者だけが変更できます。',
  'A cancelled booking cannot be confirmed':
    '取り消した予約は確定できません。枠がほかの予約に使われている場合があるためです。',
  'The booking changed meanwhile; reload it':
    'ほかの操作で予約の状態が変わりました。読み込み直してください。',
  'Staff name already exists': 'この名前の担当者はすでにいます。',
  'Parent category does not exist in this post type': '選んだ親カテゴリが見つかりません。',
  'Parent page does not exist': '選んだ親ページが見つかりません。親ページを選び直してください。',
  'Post is not in the trash': 'この投稿はゴミ箱にありません。',
  'Post slug already exists in this post type': 'この URL はほかの投稿で使われています。',
  'Post type does not exist': '投稿タイプが見つかりません。',
  'Post type slug already exists': 'このスラッグはほかの投稿タイプで使われています。',
  'Post type slug is reserved':
    'このスラッグはシステムが使います。別のスラッグを入力してください。',
  'Post type still has posts':
    'この投稿タイプにはまだ投稿があります。先に投稿をすべて削除してください。',
  'Posts cannot be handed to the user being removed': '削除するユーザーには投稿を引き継げません。',
  'Redirect path already exists': 'この転送元のリダイレクトはすでにあります。',
  'Redirect target equals its source': '転送元と転送先が同じです。',
  'Redirect target is required': '転送先を入力してください。',
  'Request body too large': '送信する内容が大きすぎます。',
  'Restore the parent page first': '先に親ページをゴミ箱から元に戻してください。',
  'Setup has already been completed': 'セットアップはすでに完了しています。',
  'Slug is used by a page': 'この URL は固定ページで使われています。',
  'Slug is used by a post type': 'この URL は投稿タイプで使われています。',
  'Starter content conflicts with a concurrent change; try again':
    'ほかの変更と重なりました。もう一度お試しください。',
  'Starter content is already installed': 'サンプルサイトはすでに入っています。',
  'Tag slug already exists': 'このスラッグはほかのタグで使われています。',
  'The last passkey cannot be removed':
    '最後のパスキーは削除できません。先に別のパスキーを追加してください。',
  'The site changed during the import. Run the import again.':
    '取り込みの途中でサイトが変更されました。もう一度取り込んでください。',
  'This file cannot be described (unsupported type or too large)':
    'このファイルの説明は作れません (対応していない種類か、大きすぎます)。',
  'This file cannot have image variants': 'このファイルには縮小版を作れません。',
  'This passkey is already registered': 'このパスキーはすでに登録されています。',
  'This post type does not support categories': 'この投稿タイプではカテゴリを使えません。',
  'This post type does not support tags': 'この投稿タイプではタグを使えません。',
  'Turnstile is not configured': 'Turnstile が設定されていません。',
  'Unsupported Content-Type': '送信した内容の形式が正しくありません。',
  'Unsupported file type':
    'この種類のファイルはアップロードできません。JPEG・PNG・GIF・WebP・AVIF の画像か PDF を選んでください。',
  'You cannot remove your own account': '自分のアカウントは削除できません。',
  // Field-level messages from the shared zod schemas.
  'A 410 rule has no target': '410 (削除済み) のルールには転送先を入れません。',
  'Default exceeds maxLength': '既定値が最大文字数を超えています。',
  'Default must be a valid option or empty': '既定値は選択肢のどれかにするか、空にしてください。',
  'Field names must be unique': '名前がほかの項目と重なっています。',
  'Choose at least one staff member': '担当者を 1 人以上選んでください。',
  'Choose a booking form for events': 'イベントの予約を受け付けるフォームを選んでください。',
  'Give the number of places': '定員を入力してください。',
  'Max must be at least min': '最大値は最小値以上にしてください。',
  'The maximum must not be below the minimum': '最大値は最小値以上にしてください。',
  'Option values must be unique': '値がほかの選択肢と重なっています。',
  'Path is required': 'パスを入力してください。',
  'Path must not contain spaces, ? or #': 'パスに空白・?・# は使えません。',
  'Path uses a reserved slug': 'このパスはシステムが使います。別のパスを入力してください。',
  'Select a valid option': '選択肢から選んでください。',
  'Use an http(s) URL or a path beginning with /':
    '「/」で始まるパスか、https:// で始まる URL を入力してください。',
  'Use lowercase letters, digits and hyphens only':
    '半角の英小文字・数字・ハイフンだけを使えます。',
  'Use no more than 10 email addresses': 'メールアドレスは 10 件までにしてください。',
}

const SLUG_TAKEN = /slug already exists|path already exists|^Slug is used by/i

/** A `fetch` that never reached the server (offline, DNS, CORS, aborted connection). */
export function isConnectionError(error: unknown): boolean {
  return (
    error instanceof TypeError &&
    /failed to fetch|networkerror|load failed|network request failed|network connection was lost/i.test(
      error.message,
    )
  )
}

/** The session ended (or never existed); the user has to sign in again. */
export function isSignedOut(error: unknown): boolean {
  return error instanceof ApiError && error.status === 401
}

/**
 * A message the admin can show for any failure: Japanese, without server
 * internals. Client-side errors that already carry Japanese text keep it.
 */
export function errorMessage(
  error: unknown,
  fallback = '処理できませんでした。もう一度お試しください。',
): string {
  if (isConnectionError(error)) {
    return 'サーバーに接続できません。接続を確認して、もう一度お試しください。'
  }
  if (error instanceof ApiError) {
    const known = KNOWN_MESSAGES[error.message]
    if (known) return known
    if (/^A user can register up to \d+ passkeys$/.test(error.message)) {
      return '登録できるパスキーは 10 個までです。'
    }
    if (JAPANESE.test(error.message)) return error.message
    switch (error.code) {
      case 'unauthorized':
        return 'ログインの有効期限が切れました。もう一度ログインしてください。'
      case 'forbidden':
        return 'この操作は管理者だけが行えます。'
      case 'not_found': {
        const label = NOT_FOUND_LABELS[error.message.replace(/ not found$/, '')]
        return `${label ?? '対象'}が見つかりません。削除された可能性があります。`
      }
      case 'rate_limited':
        return '操作が続いたため、一時的に受け付けを止めています。少し待ってからもう一度お試しください。'
      case 'stale':
        return 'この画面を開いたあとに、別の画面で保存されています。'
      case 'conflict':
        return 'ほかの内容と重なるため、処理できませんでした。'
      case 'validation':
        return '入力内容を確認してください。'
    }
    if (error.status === 413) return '送信する内容が大きすぎます。'
    if (error.status >= 500) {
      return 'サーバーでエラーが発生しました。少し時間をおいて、もう一度お試しください。'
    }
    return fallback
  }
  if (error instanceof Error && JAPANESE.test(error.message)) return error.message
  return fallback
}

/** A server message (for example a CSV row problem) in Japanese, or a generic prompt. */
export function translateMessage(message: string): string {
  if (JAPANESE.test(message)) return message
  return KNOWN_MESSAGES[message] ?? '形式が正しくありません。'
}

/**
 * Messages per form field (`details[].path`). Server validation text is
 * English, so a field gets a generic Japanese prompt unless the text is known.
 */
export function fieldErrors(error: unknown): Record<string, string> {
  if (!(error instanceof ApiError)) return {}
  if (error.status === 409 && SLUG_TAKEN.test(error.message)) {
    return { slug: 'このスラッグは使われています。別のスラッグを入力してください。' }
  }
  if (!Array.isArray(error.details)) return {}

  const result: Record<string, string> = {}
  for (const detail of error.details) {
    if (!detail || typeof detail !== 'object') continue
    if (!('path' in detail) || typeof detail.path !== 'string') continue
    if (!('message' in detail) || typeof detail.message !== 'string') continue
    result[detail.path] = JAPANESE.test(detail.message)
      ? detail.message
      : (KNOWN_MESSAGES[detail.message] ?? '入力内容を確認してください。')
  }
  return result
}
