export function districtLabel({
  district,
  province,
  suppressed,
  medianIntensity,
  propertyCount,
}: {
  district: string
  province: string
  suppressed: boolean
  medianIntensity?: number
  propertyCount?: number
}): string {
  if (suppressed) {
    return `${district}, ${province}: figures withheld, fewer than 5 consenting properties`
  }
  const median = medianIntensity ?? 0
  const count = propertyCount ?? 0
  return `${district}, ${province}: median ${median} kg CO₂e per guest night, ${count} properties`
}
