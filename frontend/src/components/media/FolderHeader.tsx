import type { ReactNode } from 'react'
import type { StorageInfo } from '../../api'
import { crumbsOf, parentPath } from '../../browsePath'
import type { Folder } from '../../useFolder'

/** Where one is in a storage, each step a way back up, and what can be done with the folder. */
export default function FolderHeader({ storage, folder: { path, open }, actions }: { storage: StorageInfo; folder: Folder; actions?: ReactNode }) {
  const crumbs = crumbsOf(path)
  const here = crumbs[crumbs.length - 1]?.name ?? storage.label
  return (
    <div className="flex flex-wrap items-center gap-2 min-h-9">
      {path && (
        <button type="button" onClick={() => open(parentPath(path))} className="hit relative btn btn-ghost btn-square btn-sm shrink-0" aria-label={`Back to ${parentPath(path).split('/').pop() || storage.label}`}>
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M15 5l-7 7 7 7" />
          </svg>
        </button>
      )}
      {/* Phone: the folder's name, with back beside it. */}
      <h2 className="md:hidden font-semibold truncate min-w-0">{here}</h2>
      {/* Desktop: the whole way down, each step a way back up. */}
      <nav aria-label="Folder" className="hidden md:flex items-center gap-1 text-sm min-w-0 flex-wrap">
        <button type="button" onClick={() => path && open('')} className={`truncate ${path ? 'link link-hover text-base-content/70' : 'font-semibold'}`}>
          {storage.label}
        </button>
        {crumbs.map((c, i) => (
          <span key={c.path} className="flex items-center gap-1 min-w-0">
            <span className="text-base-content/30" aria-hidden="true">›</span>
            {i === crumbs.length - 1
              ? <span className="font-semibold truncate" aria-current="page">{c.name}</span>
              : <button type="button" onClick={() => open(c.path)} className="link link-hover text-base-content/70 truncate">{c.name}</button>}
          </span>
        ))}
      </nav>
      {/* Phone: the actions get their own row, full width. */}
      <div className="ml-auto flex items-center gap-2 shrink-0 max-md:ml-0 max-md:basis-full empty:hidden">{actions}</div>
    </div>
  )
}
