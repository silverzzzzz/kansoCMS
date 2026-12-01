import { DEFAULT_SUBMISSION_MESSAGES, type SubmissionMessages } from '@kanso/shared'

export type SiteMessages = {
  notFound: { title: string; body: string; home: string }
  /** A path with a 410 rule (removed on purpose). */
  gone: { title: string; body: string; home: string }
  maintenance: { title: string; body: string }
  /** The bar above a draft preview: staff preview, or a shared link. */
  preview: { draft: string; shared: string; edit: string }
  home: { running: string; hintBefore: string; hintAfter: string }
  archive: {
    categoryHeading: (term: string, type: string) => string
    tagHeading: (term: string, type: string) => string
    authorHeading: (author: string, type: string) => string
  }
  post: { toc: string; related: string; yes: string }
  pagination: { newer: string; older: string }
  search: {
    title: string
    label: string
    placeholder: string
    button: string
    resultCount: (n: number) => string
    noResults: string
    kindPage: string
  }
  form: {
    submit: string
    selectPlaceholder: string
    honeypotLabel: string
    successDefault: string
    genericError: string
    turnstileFailed: string
    turnstileUnconfigured: string
    rateLimited: string
  }
  validation: SubmissionMessages
  calendar: {
    previous: string
    next: string
    closed: string
    allDay: string
    specialHours: string
    /** Heading of the list below the month table. */
    monthList: string
    noEntries: string
    upcoming: string
  }
}

export const en: SiteMessages = {
  search: {
    title: 'Search',
    label: 'Search this site',
    placeholder: 'Search…',
    button: 'Search',
    resultCount: (n) => `${n} results`,
    noResults: 'No results.',
    kindPage: 'Page',
  },
  notFound: {
    title: 'Page not found',
    body: 'Page not found. It may have moved or been removed.',
    home: 'Go to the home page',
  },
  gone: { title: 'Page Removed', body: 'This page has been removed.', home: 'Go to the home page' },
  maintenance: { title: 'Under maintenance', body: 'Please check back soon.' },
  preview: {
    draft: 'Draft preview. This content is not published.',
    shared: 'Shared draft preview. The content may change before it is published.',
    edit: 'Back to the editor',
  },
  home: {
    running: 'kansoCMS is running.',
    hintBefore: 'Create a page with the path ',
    hintAfter: ' to replace this.',
  },
  archive: {
    categoryHeading: (term, type) => `${term} – ${type}`,
    tagHeading: (term, type) => `#${term} – ${type}`,
    authorHeading: (author, type) => `${author} – ${type}`,
  },
  post: { toc: 'Contents', related: 'Related posts', yes: 'Yes' },
  pagination: { newer: 'Newer posts', older: 'Older posts' },
  form: {
    submit: 'Send',
    selectPlaceholder: '— Select —',
    honeypotLabel: 'Leave this field empty',
    successDefault: 'Thank you. Your message has been sent.',
    genericError: 'Invalid submission',
    turnstileFailed: 'Turnstile verification failed',
    turnstileUnconfigured: 'Turnstile is not configured',
    rateLimited: 'Too many submissions. Please wait a few minutes and try again.',
  },
  validation: DEFAULT_SUBMISSION_MESSAGES,
  calendar: {
    previous: 'Previous month',
    next: 'Next month',
    closed: 'Closed',
    allDay: 'All day',
    specialHours: 'Special hours',
    monthList: 'This month',
    noEntries: 'Nothing scheduled.',
    upcoming: 'Upcoming',
  },
}

export const ja: SiteMessages = {
  search: {
    title: '検索',
    label: 'サイト内検索',
    placeholder: '検索…',
    button: '検索',
    resultCount: (n) => `${n} 件`,
    noResults: '該当する結果はありません。',
    kindPage: 'ページ',
  },
  notFound: {
    title: 'ページが見つかりません',
    body: 'お探しのページは見つかりませんでした。URL が変わったか、ページが削除された可能性があります。',
    home: 'トップページへ',
  },
  gone: {
    title: 'ページは削除されました',
    body: 'お探しのページは削除されました。',
    home: 'トップページへ',
  },
  maintenance: {
    title: 'ただいまメンテナンス中です',
    body: 'しばらくしてからもう一度アクセスしてください。',
  },
  preview: {
    draft: '下書きのプレビューです。この内容はまだ公開されていません。',
    shared: '共有された下書きのプレビューです。公開前の内容のため、変わることがあります。',
    edit: '編集画面に戻る',
  },
  home: {
    running: 'kansoCMS は動作しています。',
    hintBefore: 'パス ',
    hintAfter: ' のページを作成すると、この画面が置き換わります。',
  },
  archive: {
    categoryHeading: (term, type) => `${term} – ${type}`,
    tagHeading: (term, type) => `#${term} – ${type}`,
    authorHeading: (author, type) => `${author} – ${type}`,
  },
  post: { toc: '目次', related: '関連記事', yes: 'あり' },
  pagination: { newer: '新しい投稿', older: '古い投稿' },
  form: {
    submit: '送信',
    selectPlaceholder: '— 選択してください —',
    honeypotLabel: 'この欄は空のままにしてください',
    successDefault: 'お問い合わせありがとうございます。送信が完了しました。',
    genericError: '入力内容に誤りがあります。',
    turnstileFailed: 'Turnstile の認証に失敗しました。もう一度お試しください。',
    turnstileUnconfigured: 'Turnstile が設定されていません。',
    rateLimited:
      '送信が続いたため、受け付けを一時的に止めています。数分たってからもう一度お試しください。',
  },
  validation: {
    required: '必須項目です',
    maxLength: (n) => `${n} 文字以内で入力してください`,
    email: 'メールアドレスの形式が正しくありません',
    tel: '電話番号の形式が正しくありません',
    select: '選択肢から選んでください',
    date: '日付を入力してください',
    number: '数字を入力してください',
    integer: '整数を入力してください',
    min: (n) => `${n} 以上を入力してください`,
    max: (n) => `${n} 以下を入力してください`,
  },
  calendar: {
    previous: '前の月',
    next: '次の月',
    closed: '休み',
    allDay: '終日',
    specialHours: '特別営業',
    monthList: 'この月の予定',
    noEntries: '予定はありません。',
    upcoming: 'これからの予定',
  },
}

export function resolveMessages(locale: string): SiteMessages {
  try {
    const canonical = Intl.getCanonicalLocales(locale)[0]
    const primary = canonical?.split('-')[0]?.toLowerCase()
    return primary === 'ja' ? ja : en
  } catch {
    return en
  }
}
