import type { BaselineReport } from './api'

const PAGE_WIDTH = 595.28
const PAGE_HEIGHT = 841.89
const MARGIN = 48
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2
const FOOTER_HEIGHT = 36

const REPLACEMENTS: Array<[RegExp, string]> = [
  [/CO₂/g, 'CO2'],
  [/₂/g, '2'],
  [/≥/g, '>='],
  [/≤/g, '<='],
  [/[–—]/g, '-'],
  [/[‘’]/g, "'"],
  [/[“”]/g, '"'],
  [/·/g, '-'],
  [/×/g, 'x'],
  [/…/g, '...'],
  [/°/g, ' deg'],
]

function pdfText(value: string): string {
  return REPLACEMENTS.reduce(
    (text, [pattern, replacement]) => text.replace(pattern, replacement),
    value,
  ).replace(/[^\x20-\x7E]/g, '')
}

export async function downloadBaselineReportPdf(report: BaselineReport): Promise<void> {
  const { jsPDF } = await import('jspdf')
  const doc = new jsPDF({ unit: 'pt', format: 'a4', compress: true })

  doc.setProperties({
    title: `Project Arrow - baseline report ${report.year}`,
    subject: 'National baseline report for Sri Lanka tourist accommodation',
    author: 'Project Arrow',
    creator: 'Project Arrow',
  })

  let y = 140

  const ensureSpace = (height: number) => {
    if (y + height <= PAGE_HEIGHT - MARGIN - FOOTER_HEIGHT) return
    doc.addPage()
    y = MARGIN
  }

  const writeText = (
    text: string,
    options: {
      size?: number
      style?: 'normal' | 'bold'
      color?: [number, number, number]
      lineHeight?: number
      family?: string
    } = {},
  ) => {
    const size = options.size ?? 10
    const lineHeight = options.lineHeight ?? size * 1.45

    doc.setFont(options.family ?? 'helvetica', options.style ?? 'normal')
    doc.setFontSize(size)
    if (options.color) doc.setTextColor(...options.color)

    const lines = doc.splitTextToSize(pdfText(text), CONTENT_WIDTH) as string[]
    for (const line of lines) {
      ensureSpace(lineHeight)
      doc.text(line, MARGIN, y)
      y += lineHeight
    }
  }

  // Header band
  doc.setFillColor(3, 25, 18)
  doc.rect(0, 0, PAGE_WIDTH, 112, 'F')
  doc.setTextColor(248, 249, 251)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(20)
  doc.text('Project Arrow', MARGIN, 44)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(10)
  doc.text('National baseline report', MARGIN, 64)
  doc.setFontSize(9)
  doc.setTextColor(196, 221, 209)
  doc.text(`Reporting year: ${pdfText(report.year)}`, MARGIN, 82)
  doc.setFontSize(8)
  doc.text('Generated for policy analysis - indicative figures', MARGIN, 97)
  doc.setFontSize(9)
  doc.setTextColor(43, 227, 139)
  doc.text(pdfText(report.badge), PAGE_WIDTH - MARGIN, 82, { align: 'right' })

  writeText(`Sri Lanka tourist accommodation - FY ${report.year}`, {
    size: 16,
    style: 'bold',
    color: [3, 25, 18],
    lineHeight: 21,
  })
  writeText(report.generated_for, {
    size: 10,
    color: [72, 118, 116],
    lineHeight: 14,
  })

  y += 8
  doc.setDrawColor(43, 227, 139)
  doc.setLineWidth(2)
  doc.line(MARGIN, y, MARGIN + 64, y)
  y += 20

  for (const section of report.sections) {
    ensureSpace(48)
    writeText(section.heading.toUpperCase(), {
      size: 11,
      style: 'bold',
      color: [3, 25, 18],
      lineHeight: 15,
    })
    y += 2
    writeText(section.body, {
      size: 10,
      color: [25, 45, 38],
      lineHeight: 14,
    })
    y += 14
  }

  ensureSpace(60)
  writeText('Report coverage', {
    size: 11,
    style: 'bold',
    color: [3, 25, 18],
    lineHeight: 15,
  })
  y += 2

  for (const category of report.categories) {
    const coverage = category.suppressed
      ? `${category.category}: suppressed (k < 5)`
      : `${category.category}: ${category.property_count} properties, median ${category.median ?? 'n/a'}`
    writeText(coverage, {
      size: 9,
      color: [72, 118, 116],
      lineHeight: 12,
    })
  }

  ensureSpace(86)
  doc.setFillColor(244, 248, 246)
  doc.roundedRect(MARGIN, y, CONTENT_WIDTH, 64, 6, 6, 'F')
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(9)
  doc.setTextColor(3, 25, 18)
  doc.text('Dataset citation', MARGIN + 12, y + 18)
  doc.setFont('courier', 'normal')
  doc.setFontSize(8)
  doc.setTextColor(72, 118, 116)
  doc.text(pdfText(`SHA-256 ${report.dataset_hash}`), MARGIN + 12, y + 34)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8)
  doc.text(
    `${report.properties_reporting} properties reported - ${report.suppressed_districts} district groups suppressed (k < 5)`,
    MARGIN + 12,
    y + 50,
  )

  const pageCount = doc.getNumberOfPages()
  for (let page = 1; page <= pageCount; page += 1) {
    doc.setPage(page)
    doc.setDrawColor(37, 84, 84)
    doc.setLineWidth(0.5)
    doc.line(MARGIN, PAGE_HEIGHT - 36, PAGE_WIDTH - MARGIN, PAGE_HEIGHT - 36)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(8)
    doc.setTextColor(72, 118, 116)
    doc.text('Project Arrow - policy baseline report', MARGIN, PAGE_HEIGHT - 22)
    doc.text(`Page ${page} of ${pageCount}`, PAGE_WIDTH - MARGIN, PAGE_HEIGHT - 22, {
      align: 'right',
    })
  }

  const safeYear = report.year.replace(/[^\w-]+/g, '-')
  doc.save(`project-arrow-baseline-${safeYear}.pdf`)
}
