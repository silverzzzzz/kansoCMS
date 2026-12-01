import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { api } from '../../api/client.ts'
import { errorMessage } from '../../api/errors.ts'
import { updatesQuery } from '../../api/queries.ts'
import { unwrap } from '../../api/request.ts'
import { formatDateTime } from '../../lib/datetime.ts'
import { Alert, Button } from '../ui.tsx'
import { UpdateFlags } from './UpdateFlags.tsx'

// One string each: JSX would add or drop spaces at the line breaks the formatter chooses.
const whatIsSent = (repository: string) =>
  `1 日に 1 回、GitHub の ${repository} で公開されているリリースの一覧を読み込みます。` +
  'このサイトの内容や利用者の情報は送りません (Cloudflare の仕組みにより、通信にはこのサイトのドメイン名が付きます)。' +
  '更新は自動では行われず、「更新の手順」に沿って手元の PC から行います。' +
  '確認をやめるには、apps/server/wrangler.jsonc の UPDATE_REPOSITORY を空にしてデプロイします。'
const CHECKS_OFF =
  '新しいバージョンの確認は止めてあります。' +
  '再開するには、apps/server/wrangler.jsonc の UPDATE_REPOSITORY に GitHub のリポジトリ (例: silverzzzzz/kansoCMS) を書いてデプロイします。'

/** `2026-12-20` as a date in the reader's format, without shifting it across time zones. */
function formatDay(day: string): string {
  const [year, month, date] = day.split('-').map(Number)
  if (!year || !month || !date) return day
  return new Intl.DateTimeFormat('ja-JP', { dateStyle: 'medium' }).format(
    new Date(year, month - 1, date),
  )
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 px-4 py-3 text-sm">
      <dt className="w-44 shrink-0 text-neutral-600">{label}</dt>
      <dd className="min-w-0 font-medium text-neutral-950">{children}</dd>
    </div>
  )
}

/**
 * 設定 → 更新: the running version, what the daily check found, and what that
 * check sends. Updating itself is done outside the admin, so this section
 * only informs.
 */
export function UpdatesSection() {
  const queryClient = useQueryClient()
  const updates = useQuery(updatesQuery)
  const check = useMutation({
    mutationFn: () => unwrap(api.updates.check.$post()),
    onSuccess: (data) => queryClient.setQueryData(updatesQuery.queryKey, data),
  })
  const view = updates.data
  const latest = view?.releases[0]
  const attempted = formatDateTime(view?.attemptedAt ?? null)

  return (
    <section className="mt-8 space-y-5 border border-neutral-200 bg-white p-5">
      <h2 id="updates-settings" className="scroll-mt-36 text-lg font-semibold">
        更新
      </h2>
      {updates.error && <Alert tone="error">バージョンの情報を取得できませんでした。</Alert>}
      {check.error && (
        <Alert tone="error">{errorMessage(check.error, '確認できませんでした。')}</Alert>
      )}

      {view && (
        <>
          <dl className="divide-y divide-neutral-200 border border-neutral-200">
            <Row label="このサイトのバージョン">{view.current}</Row>
            {view.repository && (
              <>
                <Row label="最新のバージョン">
                  {latest ? (
                    <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span>{`${latest.version} (${formatDay(latest.date)})`}</span>
                      <UpdateFlags
                        security={view.security}
                        migrations={view.migrations}
                        breaking={view.breaking}
                      />
                    </span>
                  ) : view.checkedAt ? (
                    'このサイトが最新です'
                  ) : (
                    'まだ確認していません'
                  )}
                </Row>
                <Row label="最後に確認した日時">
                  {formatDateTime(view.checkedAt, 'まだ確認していません')}
                </Row>
              </>
            )}
          </dl>

          {view.failed && (
            <Alert tone="info">
              {view.checkedAt
                ? `直近の確認 (${attempted}) は失敗しました。表示しているのは、最後に確認できたときの内容です。`
                : `直近の確認 (${attempted}) は失敗しました。次の確認は 1 日以内に自動で行われます。`}
            </Alert>
          )}

          {view.releases.length > 0 && (
            <div>
              <h3 className="text-sm font-semibold text-neutral-950">
                このサイトより新しいバージョン
              </h3>
              <ul className="mt-2 divide-y divide-neutral-200 border border-neutral-200">
                {view.releases.map((release) => (
                  <li key={release.version} className="px-4 py-3 text-sm">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span className="font-medium text-neutral-950">{release.version}</span>
                      <span className="text-neutral-600">{formatDay(release.date)}</span>
                      <UpdateFlags
                        security={release.security}
                        migrations={release.migrations}
                        breaking={release.breaking}
                      />
                      <a
                        href={release.notesUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="ml-auto underline underline-offset-4"
                      >
                        {`${release.version} のリリースノート`}
                      </a>
                    </div>
                    {release.summary && (
                      <p className="mt-1 leading-6 text-neutral-600">{release.summary}</p>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {view.repository ? (
            <>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <Button
                  type="button"
                  variant="secondary"
                  disabled={check.isPending}
                  onClick={() => check.mutate()}
                >
                  {check.isPending ? '確認中…' : '今すぐ確認'}
                </Button>
                {view.guideUrl && (
                  <a
                    href={view.guideUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-sm underline underline-offset-4"
                  >
                    更新の手順
                  </a>
                )}
              </div>
              <p className="max-w-3xl text-sm leading-6 break-words text-neutral-600">
                {whatIsSent(view.repository)}
              </p>
            </>
          ) : (
            <p className="max-w-3xl text-sm leading-6 break-words text-neutral-600">{CHECKS_OFF}</p>
          )}
        </>
      )}
    </section>
  )
}
