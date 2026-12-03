import type { TrustLevel } from '../../components/ui'
import type { Overview } from '../../lib/api'

export function overviewTrust(overview: Overview): TrustLevel | undefined {
  if (overview.trust_level) return overview.trust_level
  if (overview.estimated_properties > 0) return 'estimated'
  // Undefined means the trust level is unknown, so the UI shows no label rather than guessing.
  return undefined
}
