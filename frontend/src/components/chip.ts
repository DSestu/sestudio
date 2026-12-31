/** A filter's pill, pressed or not. */
export const chip = (on: boolean) => `rounded-full border px-3.5 h-9 max-sm:h-11 text-sm whitespace-nowrap transition-colors ${on ? 'border-primary bg-primary/16' : 'border-base-content/20 hover:border-primary/70'}`
