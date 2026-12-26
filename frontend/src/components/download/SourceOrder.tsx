import { DEFAULT_HOST_ORDER, DEFAULT_SITE_ORDER } from '../../downloadPrefs'
import RankRow from '../RankRow'

export interface SiteOption {
  id: string
  label: string
}

/** The saved ranking of sites and hosts, and what there is to rank. */
export interface SourceOrderProps {
  /** Sites this title can be fetched from; fewer than two hides the row. */
  siteOptions?: SiteOption[]
  /** Most-wanted first. Unranked entries are fallback. */
  preferredSites?: string[]
  preferredHosts?: string[]
  /** Every host that can be ranked, and the orders "Reset" restores. */
  hostOptions?: string[]
  defaultHosts?: string[]
  defaultSites?: string[]
  /** Persist a changed ranking. */
  onPreferences: (patch: { preferred_sites?: string[]; preferred_hosts?: string[] }) => void
}

/** Click a chip to rank it, click a ranked one to unrank. Ranked entries are
 *  tried first, unranked ones stay as fallback, so an order can change what is
 *  used but never what is possible. */
export default function SourceOrder({
  siteOptions = [], preferredSites = [], preferredHosts = [], hostOptions = [],
  defaultHosts = DEFAULT_HOST_ORDER, defaultSites = DEFAULT_SITE_ORDER, onPreferences,
}: SourceOrderProps) {
  return (
    <div className="flex flex-col gap-3">
      <p className="text-xs text-base-content/75 leading-relaxed">
        Click in the order you want them tried: the first click is choice 1. Click a numbered one to take it out.
        The rest are still tried, after the numbered ones.
      </p>
      {siteOptions.length > 1 && (
        <RankRow
          label="Site"
          options={siteOptions.map(s => ({ value: s.id, label: s.label }))}
          order={preferredSites}
          onChange={order => onPreferences({ preferred_sites: order })}
        />
      )}
      {hostOptions.length > 1 && (
        <RankRow
          label="Host"
          options={hostOptions.map(h => ({ value: h, label: h }))}
          order={preferredHosts}
          onChange={order => onPreferences({ preferred_hosts: order })}
        />
      )}
      <button
        type="button"
        onClick={() => onPreferences({ preferred_sites: defaultSites, preferred_hosts: defaultHosts })}
        className="btn btn-ghost btn-sm max-lg:h-11 self-start -ml-2"
      >
        Reset order
      </button>
    </div>
  )
}
