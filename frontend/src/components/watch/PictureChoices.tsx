import { isSettingUp, type useAiSetup } from '../../useAiSetup'
import AiBadge from '../AiBadge'
import Segments from '../Segments'
import { Label } from './SoundChoices'
import type { usePictureChoices } from './usePictureChoices'

/** The AI setup's steps, short enough for the place of its choices. */
const STEP: Record<string, string> = { runtime: 'Installing', model: 'Downloading', measure: 'Measuring the GPU' }

/** The quality and frame rate rows. *fill*: how far the wait for AI frames has gone, 0..1. */
export default function PictureChoices({ choices, setup, waiting, fill }: {
  choices: ReturnType<typeof usePictureChoices>
  setup: ReturnType<typeof useAiSetup>[0]
  waiting: boolean
  fill: number
}) {
  const { c, plain, drawn, qualities, rateChoice, setPeek, preparing, withAi } = choices
  const settingUp = preparing && isSettingUp(setup)
  return (
    <>
      <Label>Quality</Label>
      <Segments label="Quality" choices={qualities} onPeek={setPeek} />

      <div className="grid gap-2" style={{ gridTemplateColumns: withAi ? `minmax(0,${Math.max(1.8, plain.length)}fr) minmax(11rem,${Math.max(drawn.length, 2)}fr)` : 'minmax(0,1fr)' }}>
        <div>
          <Label>Frame rate</Label>
          <Segments label="Frame rate" choices={plain.map(rateChoice)} onPeek={setPeek} />
        </div>
        {withAi && (
          <div>
            <Label><AiBadge waiting={waiting || preparing} />Smoother, drawn by AI</Label>
            {drawn.length > 0
              ? <Segments label="Smoother frame rate, drawn by AI" choices={drawn.map(rateChoice)} onPeek={setPeek} fill={fill} />
              : (
                <div className="h-10 max-lg:h-12.5 text-xs text-base-content/75">
                  {settingUp ? (
                    <>
                      <p className="truncate">{STEP[setup!.step] ?? 'Starting'}{setup!.progress === null ? '…' : `, ${Math.round(setup!.progress * 100)}%`}</p>
                      <progress className="progress progress-primary w-full" value={setup!.progress ?? undefined} max={1} aria-label="AI frames being set up" />
                    </>
                  ) : c.noAi}
                </div>
              )}
          </div>
        )}
      </div>
    </>
  )
}
