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
  /** The booking steps of a booking form and the cancel page (Phase 20). */
  booking: {
    notTaking: string
    chooseDate: string
    chooseEvent: string
    chooseTime: string
    chooseStaff: string
    chooseDays: string
    details: string
    confirm: string
    previousMonth: string
    nextMonth: string
    levels: { open: string; few: string; full: string; closed: string }
    remaining: (n: number) => string
    full: string
    noEvents: string
    noSlots: string
    anyStaff: string
    anyStaffHint: string
    days: (n: number) => string
    until: (date: string) => string
    changeChoice: string
    when: string
    dates: string
    event: string
    staff: string
    /** The default word for the number booked, by form mode. */
    quantity: string
    units: string
    toConfirm: string
    book: string
    edit: string
    doneHeading: string
    pendingHeading: string
    pendingNote: string
    code: string
    keepLink: string
    errorFull: string
    errorUnavailable: string
    errorInvalid: string
    yes: string
    no: string
    /** Joins the answers of a group of checkboxes. */
    separator: string
    pageTitle: string
    statusLabel: string
    status: { pending: string; confirmed: string; cancelled: string }
    form: string
    cancel: string
    cancelUntil: (deadline: string) => string
    cancelClosed: string
    cancelled: string
    notFound: string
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
  booking: {
    notTaking: 'Bookings are not being taken at the moment.',
    chooseDate: 'Choose a date',
    chooseEvent: 'Choose an event',
    chooseTime: 'Choose a time',
    chooseStaff: 'Choose who you would like',
    chooseDays: 'Choose how many days',
    details: 'Your details',
    confirm: 'Check your booking',
    previousMonth: 'Previous month',
    nextMonth: 'Next month',
    levels: { open: 'Available', few: 'Few left', full: 'Full', closed: 'Not bookable' },
    remaining: (n) => `${n} left`,
    full: 'Full',
    noEvents: 'No events can be booked this month.',
    noSlots: 'No times can be booked on this day.',
    anyStaff: 'No preference',
    anyStaffHint: 'Whoever is free will take your booking.',
    days: (n) => (n === 1 ? '1 day' : `${n} days`),
    until: (date) => `until ${date}`,
    changeChoice: 'Change',
    when: 'Date and time',
    dates: 'Dates',
    event: 'Event',
    staff: 'With',
    quantity: 'People',
    units: 'Quantity',
    toConfirm: 'Continue',
    book: 'Book',
    edit: 'Edit your details',
    doneHeading: 'Your booking is confirmed',
    pendingHeading: 'Your booking request has been received',
    pendingNote: 'The booking is confirmed once we have checked it.',
    code: 'Booking number',
    keepLink:
      'This page shows your booking and lets you cancel it. No confirmation email is sent, so bookmark this page or keep its address.',
    errorFull: 'That time has just been taken. Please choose another.',
    errorUnavailable: 'That time cannot be booked. Please choose again.',
    errorInvalid: 'Something was missing from your booking. Please choose again.',
    yes: 'Yes',
    no: 'No',
    separator: ', ',
    pageTitle: 'Your booking',
    statusLabel: 'Status',
    status: { pending: 'Awaiting confirmation', confirmed: 'Confirmed', cancelled: 'Cancelled' },
    form: 'Booking',
    cancel: 'Cancel this booking',
    cancelUntil: (deadline) => `You can cancel until ${deadline}.`,
    cancelClosed: 'It is too late to cancel here. Please contact us.',
    cancelled: 'Your booking has been cancelled.',
    notFound: 'This booking was not found. Please check the link.',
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
  booking: {
    notTaking: '現在、予約は受け付けていません。',
    chooseDate: '日付を選んでください',
    chooseEvent: '予定を選んでください',
    chooseTime: '時間を選んでください',
    chooseStaff: '担当者を選んでください',
    chooseDays: '日数を選んでください',
    details: 'お客さまの情報',
    confirm: '予約内容の確認',
    previousMonth: '前の月',
    nextMonth: '次の月',
    levels: { open: '空きあり', few: '残りわずか', full: '満席', closed: '受付なし' },
    remaining: (n) => `残り ${n}`,
    full: '満席',
    noEvents: 'この月に予約できる予定はありません。',
    noSlots: 'この日に予約できる時間はありません。',
    anyStaff: '指名なし',
    anyStaffHint: '空いている担当者が担当します。',
    days: (n) => `${n} 日間`,
    until: (date) => `${date}まで`,
    changeChoice: '選び直す',
    when: '日時',
    dates: '日程',
    event: '予定',
    staff: '担当者',
    quantity: '人数',
    units: '数',
    toConfirm: '確認画面へ進む',
    book: 'この内容で予約する',
    edit: '入力内容を修正する',
    doneHeading: '予約が確定しました',
    pendingHeading: '予約の申し込みを受け付けました',
    pendingNote: 'お店が確認してから予約が確定します。',
    code: '予約番号',
    keepLink:
      'このページで予約の確認と取り消しができます。確認のメールは届かないので、このページをブックマークするか URL を控えておいてください。',
    errorFull: '選んだ枠はちょうど埋まりました。別の日時を選んでください。',
    errorUnavailable: '選んだ日時は予約できません。もう一度選んでください。',
    errorInvalid: '予約の内容が足りません。もう一度選んでください。',
    yes: 'はい',
    no: 'いいえ',
    separator: '、',
    pageTitle: '予約の確認',
    statusLabel: '状態',
    status: { pending: '確認待ち', confirmed: '確定', cancelled: '取り消し済み' },
    form: '予約',
    cancel: '予約を取り消す',
    cancelUntil: (deadline) => `${deadline}まで取り消せます。`,
    cancelClosed: '取り消しの締め切りを過ぎました。取り消すときはお店にご連絡ください。',
    cancelled: '予約を取り消しました。',
    notFound: '予約が見つかりません。リンクが正しいかご確認ください。',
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
