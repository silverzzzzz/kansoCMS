import { PAGE_CSS_MAX_LENGTH } from '@kanso/shared'
import { useQuery } from '@tanstack/react-query'
import { Link, useRouteContext } from '@tanstack/react-router'
import { useRef, useState } from 'react'
import { api } from '../../api/client.ts'
import { type PageItem, pagesListQuery, sectionCatalogQuery } from '../../api/queries.ts'
import { unwrap } from '../../api/request.ts'
import {
  contentErrors,
  contentPayload,
  contentValue,
  type PageDraft,
  parsePageDraft,
} from '../../lib/content-values.ts'
import { descendantIds, flattenPageTree } from '../../lib/page-tree.ts'
import { CodeField } from '../code/CodeField.tsx'
import { CodeWorkspace } from '../code/CodeWorkspace.tsx'
import { pagePreview } from '../code/DraftPreview.tsx'
import { SelectField, TextField } from '../fields.tsx'
import { Alert } from '../ui.tsx'
import { ContentForm } from './ContentForm.tsx'
import { ContentRecordFrame } from './ContentRecordFrame.tsx'
import { useContentRecord } from './useContentRecord.ts'

export function PageContentEditor({
  item,
  reload,
}: {
  item?: PageItem
  reload?: () => Promise<void>
}) {
  const { user } = useRouteContext({ from: '/_auth' })
  const isAdmin = user.role === 'admin'
  const pages = useQuery(pagesListQuery({ perPage: '100' })).data?.items ?? []
  const catalog = useQuery({ ...sectionCatalogQuery, enabled: !item })
  const storedTime = useRef(item?.publishedAt ?? null)
  const { value, setValue, save, editorKey, setUploading, setInvalidBody } =
    useContentRecord<PageDraft>({
      kind: 'page',
      item,
      resource: `page:${item?.id ?? 'new'}`,
      parse: parsePageDraft,
      initial: () => ({
        content: contentValue(item),
        parentId: item?.parentId ?? null,
        sortOrder: item?.sortOrder ?? 0,
        templateId: 'richtext',
        sections: null,
        customCss: item?.customCss ?? '',
      }),
      write: async (draft, baseUpdatedAt) => {
        const json = {
          ...contentPayload(draft.content, storedTime.current),
          parentId: draft.parentId,
          sortOrder: draft.sortOrder,
          // Only administrators change it; others leave the stored CSS untouched.
          ...(isAdmin ? { customCss: draft.customCss.trim() || null } : {}),
        }
        const result = item
          ? await unwrap(
              api.pages[':id'].$patch({
                param: { id: String(item.id) },
                json: { ...json, baseUpdatedAt },
              }),
            )
          : await unwrap(api.pages.$post({ json: { ...json, sections: draft.sections } }))
        storedTime.current = result.item.publishedAt
        return {
          id: result.item.id,
          updatedAt: result.item.updatedAt,
          content: contentValue({ ...result.item, bodyJson: draft.content.bodyJson }),
        }
      },
    })
  const errors = contentErrors(save.error)
  // The code editor loads when the section is opened; it starts open when there is CSS.
  const [cssOpen, setCssOpen] = useState(() => (item?.customCss ?? '') !== '')
  const [cssExpanded, setCssExpanded] = useState(false)
  const setCss = (customCss: string) => setValue((old) => ({ ...old, customCss }))
  const excluded = item ? descendantIds(pages, item.id) : new Set<number>()
  const parent = pages.find((page) => page.id === value.parentId)
  const path = parent ? `/${parent.path}/${value.content.slug}` : `/${value.content.slug}`
  const templates = catalog.data?.templates ?? []
  return (
    <ContentRecordFrame
      kind="page"
      item={item}
      heading={item ? '固定ページを編集' : '固定ページを作成'}
      listLabel="固定ページの一覧"
      publicPath={item && `/${item.path}`}
      save={save}
      reload={reload}
    >
      {item?.sections != null && (
        <div className="mt-4">
          <Alert tone="info">
            このページは
            <Link to="/customize" search={{ page: item.id }} className="underline">
              カスタマイズ (セクション)
            </Link>
            で表示が管理されています。ここで編集した本文は、セクションをやめるまで公開ページに表示されません。
          </Alert>
        </div>
      )}
      <ContentForm
        kind="page"
        creating={!item}
        saved={item ? { status: item.status, updatedAt: item.updatedAt } : undefined}
        value={value.content}
        onChange={(patch) => setValue((old) => ({ ...old, content: { ...old.content, ...patch } }))}
        editorKey={editorKey}
        onUploadingChange={setUploading}
        onInvalidChange={setInvalidBody}
        save={save}
        onReload={reload}
        publicPath={path}
        // Previews of HTML blocks show the page with its CSS (both administrators only).
        customCss={isAdmin ? value.customCss : null}
      >
        <section className="space-y-4 border border-neutral-200 bg-white p-4">
          {!item && (
            <>
              <SelectField
                label="テンプレート"
                value={value.templateId}
                onChange={(event) => {
                  const templateId = event.target.value
                  const template = templates.find((template) => template.id === templateId)
                  const sections =
                    template?.sections.map((section) => ({
                      ...section,
                      id: crypto.randomUUID(),
                    })) ?? null
                  setValue((old) => ({ ...old, templateId, sections }))
                }}
              >
                <option value="richtext">リッチテキスト（セクションなし）</option>
                {templates.map((template) => (
                  <option key={template.id} value={template.id}>
                    {template.name} — {template.description}
                  </option>
                ))}
              </SelectField>
              {value.sections && (
                <p className="text-xs text-neutral-600">
                  セクション構成:{' '}
                  {value.sections
                    .map(
                      (section) =>
                        catalog.data?.items.find((entry) => entry.type === section.type)?.label ??
                        section.type,
                    )
                    .join(' / ')}
                  。作成後はカスタマイズ画面で内容を編集できます。
                </p>
              )}
            </>
          )}
          <SelectField
            label="親ページ"
            name="parentId"
            error={errors.parentId}
            value={value.parentId ?? ''}
            onChange={(event) => {
              const parentId = event.target.value ? Number(event.target.value) : null
              setValue((old) => ({ ...old, parentId }))
            }}
          >
            <option value="">なし</option>
            {flattenPageTree(pages)
              .filter(({ page }) => !excluded.has(page.id))
              .map(({ page, depth }) => (
                <option key={page.id} value={page.id}>
                  {'—'.repeat(depth)} {page.title}
                </option>
              ))}
          </SelectField>
          <TextField
            label="表示順"
            name="sortOrder"
            type="number"
            error={errors.sortOrder}
            value={value.sortOrder}
            onChange={(event) => {
              const sortOrder = Number(event.target.value)
              setValue((old) => ({ ...old, sortOrder }))
            }}
          />
        </section>
        {(isAdmin || value.customCss !== '') && (
          <details
            className="border border-neutral-200 bg-white p-4"
            open={cssOpen || errors.customCss ? true : undefined}
            onToggle={(event) => setCssOpen(event.currentTarget.open)}
          >
            <summary className="cursor-pointer text-sm font-semibold">このページの CSS</summary>
            {(cssOpen || errors.customCss) && (
              <div className="mt-4">
                <CodeField
                  label="CSS"
                  language="css"
                  readOnly={!isAdmin}
                  error={
                    errors.customCss ??
                    (value.customCss.length > PAGE_CSS_MAX_LENGTH
                      ? `${PAGE_CSS_MAX_LENGTH.toLocaleString('ja-JP')} 文字までです (いま ${value.customCss.length.toLocaleString('ja-JP')} 文字)。`
                      : undefined)
                  }
                  hint={
                    isAdmin
                      ? 'このページにだけ効く CSS です。公開ページの <head> に <style> として入ります。埋め込んだ iframe の中には効きません。'
                      : '管理者だけが変更できます。'
                  }
                  value={value.customCss}
                  onChange={setCss}
                  onExpand={isAdmin ? () => setCssExpanded(true) : undefined}
                />
              </div>
            )}
          </details>
        )}
        {cssExpanded && (
          <CodeWorkspace
            title="このページの CSS"
            label="CSS"
            language="css"
            value={value.customCss}
            onChange={setCss}
            preview={pagePreview({
              title: value.content.title,
              bodyJson: value.content.bodyJson,
              customCss: value.customCss,
            })}
            onClose={() => setCssExpanded(false)}
          />
        )}
      </ContentForm>
    </ContentRecordFrame>
  )
}
