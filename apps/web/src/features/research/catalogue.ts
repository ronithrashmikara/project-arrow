export type CatalogueDataset = {
  id: string
  name: string
  description: string
  rows: number
  kThreshold: number
  sha256: string
}

// Placeholder sample data until the 8.5b catalogue endpoint exists.
export const catalogue: CatalogueDataset[] = [
  {
    id: 'district-aggregates',
    name: 'District aggregates',
    description: 'Emissions totals and intensity by district for the selected reporting year.',
    rows: 12480,
    kThreshold: 5,
    sha256: 'c026f962e37d6ea39013839ec4d5f5bf5a5ae485b2d5982ebe5981ef66509ce4',
  },
  {
    id: 'category-statistics',
    name: 'Category statistics',
    description: 'Emissions distributions grouped by SLTDA accommodation category.',
    rows: 3960,
    kThreshold: 5,
    sha256: '0acb24dbb3a6b27face3681ec803a88eb4063d549ea44b30dc3ab9a063a4b32b',
  },
  {
    id: 'seasonality-series',
    name: 'Seasonality series',
    description: 'Monthly emissions and guest-night series across the available reporting years.',
    rows: 1248,
    kThreshold: 5,
    sha256: '24b6fa25fa6c30fa272241ac2f0fefcfa3614953f740718900ad3c594b610e4f',
  },
]
