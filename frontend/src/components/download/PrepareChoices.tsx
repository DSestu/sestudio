import { PARTS } from '../../improve'
import type { DownloadChoices } from '../../useDownloadChoices'

/** What AI makes ahead of the picked videos (docs/SPEC-ai-voices.md, D6). */
export default function PrepareChoices({ choices }: { choices: Pick<DownloadChoices, 'items' | 'parts' | 'prepare' | 'setPrepare'> }) {
  const { items, parts, prepare, setPrepare } = choices
  if (!prepare) return null
  const fetched = items.filter(i => i.embed_url && !i.original).length
  return (
    <div>
      <div role="group" aria-label="Prepare with AI" className="grid gap-x-8 sm:grid-cols-2">
        {parts.map(part => (
          <label key={part} className="flex min-h-11 cursor-pointer sm:last:odd:col-span-2 items-center justify-between gap-3 text-sm lg:min-h-9">
            {PARTS[part]}
            <input
              type="checkbox"
              className="toggle toggle-primary toggle-sm"
              checked={prepare.includes(part)}
              onChange={e => setPrepare(parts.filter(p => (p === part ? e.target.checked : prepare.includes(p))))}
            />
          </label>
        ))}
      </div>
      <p className="mt-2 text-[13px] text-base-content/85" aria-live="polite">
        {prepare.length ? (
          <>
            Made one at a time, while nobody is watching with AI.
            {fetched > 0 && ` ${items.length === 1 ? 'It is' : fetched === items.length ? 'They are' : 'Those not on the server are'} downloaded first.`}
          </>
        ) : 'Turn on what to prepare.'}
      </p>
    </div>
  )
}
