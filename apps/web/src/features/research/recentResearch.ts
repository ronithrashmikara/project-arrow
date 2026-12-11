export type RecentResearchItem = {
  id: string
  title: string
  institution: string
  summary: string
  description: string
  contactEmail?: string
  datasetName: string
  releaseVersion: string
  publishedOn: string
}

// Sample data until researcher posting is approved.
export const recentResearch: RecentResearchItem[] = [
  {
    id: 'rr-1',
    title: 'Coastal tourism emissions baseline',
    institution: 'University of Colombo',
    summary:
      'An assessment of emissions intensity along the southern coastal belt using district-level aggregates.',
    description:
      'This study estimates emissions intensity for hotels along the southern coastal belt. It uses district-level aggregates to compare properties without identifying any individual business.\n\nResults show how guest-night intensity varies between coastal districts and where further efficiency work could have the largest effect.',
    contactEmail: 'research@example.org',
    datasetName: 'District aggregates',
    releaseVersion: 'v1.0',
    publishedOn: '2026-11-18',
  },
  {
    id: 'rr-2',
    title: 'Seasonal guest-night intensity in the hill country',
    institution: 'Sabaragamuwa University',
    summary:
      'A comparison of peak and off-peak emissions intensity across the available reporting years.',
    description:
      'Peak and off-peak months are compared using the seasonality series for all available reporting years. The analysis focuses on changes in guest-night intensity rather than total emissions.\n\nThe note highlights which months place the greatest pressure on energy and water use, and how that pattern has shifted over time.',
    datasetName: 'Seasonality series',
    releaseVersion: 'v1.0',
    publishedOn: '2026-10-02',
  },
  {
    id: 'rr-3',
    title: 'Category-level energy use in boutique hotels',
    institution: 'Sri Lanka Institute of Tourism and Hotel Management',
    summary:
      'A review of how emissions intensity differs between SLTDA accommodation categories.',
    description:
      'This review looks at how emissions intensity differs between SLTDA accommodation categories. It draws on category statistics to compare the typical range within each group.\n\nBoutique and small hotels are examined separately from larger resorts so that category-level differences are not hidden by national averages.',
    contactEmail: 'data@example.org',
    datasetName: 'Category statistics',
    releaseVersion: 'v1.1',
    publishedOn: '2026-09-14',
  },
  {
    id: 'rr-4',
    title: 'District emissions trends for regional planning',
    institution: 'Ministry of Tourism Development',
    summary:
      'A regional planning note drawing on district totals and guest-night figures for the current year.',
    description:
      'A regional planning note that uses district totals and guest-night figures to describe current emissions trends. It is intended to support planning discussions rather than to rank individual properties.\n\nThe note also flags districts where the data suggests further investigation would be useful.',
    datasetName: 'District aggregates',
    releaseVersion: 'v1.0',
    publishedOn: '2026-08-21',
  },
]
