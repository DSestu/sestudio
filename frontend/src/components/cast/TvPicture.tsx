import { useState, type CSSProperties, type ReactNode } from 'react'
import type { TvImage } from '../../castState'
import { Glyph } from '../private/glyphs'

const image = ({ src, at }: TvImage): CSSProperties => ({
  backgroundImage: `url("${src}")`,
  ...(at === null
    ? { backgroundSize: 'cover', backgroundPosition: '50% 25%' }
    : { backgroundSize: '1000% 100%', backgroundPositionX: `${at / 9 * 100}%` }),
})

/** A TV, with what it plays on it: *picture*, null for a dark screen. */
export default function TvPicture({ picture, small, off, className = '', children }: {
  picture: TvImage | 'lock' | null
  small?: boolean
  /** Its picture grey: it does not answer. Or nearly dark: it has not started. */
  off?: 'silent' | 'waiting'
  className?: string
  /** What lies over the picture. */
  children?: ReactNode
}) {
  const now = picture === 'lock' ? null : picture
  // The one before stays under the one that comes in.
  const [layers, setLayers] = useState([now, null])
  if (now?.src !== layers[0]?.src || now?.at !== layers[0]?.at) setLayers([now, layers[0]])
  const [over, under] = layers
  const tone = off === 'silent' ? 'grayscale brightness-60' : off === 'waiting' ? 'brightness-[.32] grayscale' : ''
  return (
    <div className={className}>
      <div className={`relative z-1 bg-[#030507] ${small
        ? 'rounded-sm p-0.5 pb-[3px] shadow-[0_0_0_1px_oklch(46%_.02_240)]'
        : 'rounded-[7px] p-1 pb-[7px] shadow-[0_0_0_1px_oklch(42%_.02_240),0_14px_26px_rgb(0_0_0/.5)]'}`}
      >
        <div className={`relative aspect-video overflow-hidden bg-linear-to-br from-[#1a222a] to-[#0b1015] ${small ? 'rounded-xs' : 'rounded-[3px]'}`}>
          <div aria-hidden="true" className={`absolute inset-0 transition-[filter] duration-180 motion-reduce:transition-none ${tone}`}>
            {under && over && <i className="absolute inset-0" style={image(under)} />}
            {over && <i key={`${over.src} ${over.at}`} className="absolute inset-0 animate-frame" style={image(over)} />}
          </div>
          {picture === 'lock' && (
            <span className="absolute inset-0 grid place-items-center text-base-content/75"><Glyph d="lock" className={small ? 'size-4' : 'size-8'} /></span>
          )}
          {children}
        </div>
      </div>
      <div aria-hidden="true" className={`mx-auto w-[18%] bg-linear-to-b from-[oklch(24%_.015_240)] to-[oklch(34%_.015_240)] [clip-path:polygon(22%_0,78%_0,86%_100%,14%_100%)] ${small ? 'h-1' : 'h-3'}`} />
      <div aria-hidden="true" className={`mx-auto w-[38%] rounded-t-[3px] rounded-b-[1px] bg-[oklch(42%_.015_240)] ${small ? 'h-0.5' : 'h-1'}`} />
    </div>
  )
}
