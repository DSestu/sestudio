import type { Note } from '../../activityToast'

export default function ActivityToast({ note, onAct }: { note: Note | null; onAct: () => void }) {
  return (
    // Always there, so a screen reader hears what appears in it.
    <div
      role="status"
      className="fixed left-1/2 -translate-x-1/2 z-50 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] md:bottom-6 max-w-[calc(100vw-2rem)]"
    >
      {note && (
        <div className={`flex items-center gap-4 rounded-box bg-neutral text-neutral-content shadow-lg pl-4 pr-1 h-12 text-sm ${note.failed ? 'ring-1 ring-error/70' : ''}`}>
          <span className="truncate">{note.text}</span>
          <button className="btn btn-ghost btn-sm h-10 text-primary font-semibold" onClick={onAct}>
            {note.failed ? 'Retry' : 'Undo'}
          </button>
        </div>
      )}
    </div>
  )
}
