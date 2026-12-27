const PATHS = {
  back: 'M15 5l-7 7 7 7',
  prev: 'M6 14l6-6 6 6',
  next: 'M6 10l6 6 6-6',
  again: 'M5 12a7 7 0 107-7H7M10 2L7 5l3 3',
  heard: 'M5 12.5l4.500 4.500L19 7.500',
  send: 'M3 5a2 2 0 012-2h14a2 2 0 012 2v14a2 2 0 01-2 2h-5M3 11a6 6 0 016 6M3 15a2 2 0 012 2M3 19h.01',
  voices: 'M4 10v4M8 7v10M12 4v16M16 8v8M20 10v4',
}
export const Icon = ({ name, className = 'size-5' }: { name: keyof typeof PATHS; className?: string }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={PATHS[name]} />
  </svg>
)

/** An icon alone, 44 px, with its name said and shown. */
export const IconButton = ({ name, label, keys, onClick, className = '' }: {
  name: keyof typeof PATHS; label: string; onClick: () => void; className?: string
  /** The key that does the same, as it is written on it. */
  keys?: string
}) => (
  <button type="button" aria-label={label} title={keys ? `${label} (${keys})` : label} onClick={onClick} className={`grid size-11 shrink-0 place-items-center rounded-xl hover:bg-white/8 ${className}`}>
    <Icon name={name} />
  </button>
)

export function PlayButton({ playing, onClick, className = 'size-13' }: { playing: boolean; onClick: () => void; className?: string }) {
  return (
    <button
      type="button" aria-label={playing ? 'Pause' : 'Play'} onClick={onClick}
      className={`grid shrink-0 place-items-center rounded-full bg-primary text-primary-content transition-[filter] duration-150 hover:brightness-110 ${className}`}
    >
      <svg viewBox="0 0 24 24" className="size-[42%]" fill="currentColor" aria-hidden="true">
        <path d={playing ? 'M7 5h3.600v14H7zM13.400 5H17v14h-3.600z' : 'M8 5v14l11-7z'} />
      </svg>
    </button>
  )
}
