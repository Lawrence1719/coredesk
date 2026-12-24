import pdfMake from "pdfmake/build/pdfmake"
import fonts from "pdfmake/build/vfs_fonts"
import type { Content, CustomTableLayout, TDocumentDefinitions } from "pdfmake/interfaces"
import { type BusinessDocument, documentFilename } from "./documents"

const ink = "#172232"
const secondary = "#465467"
const divider = "#d7dfe7"

// Permit breaks in long SKUs, URLs and reference numbers, without changing stored text.
const wrap = (value: string, limit = 28) =>
  value.replace(new RegExp("(\\S{" + limit + "})(?=\\S)", "gu"), "$1\u200b")

export function pdfDefinition(d: BusinessDocument): TDocumentDefinitions {
  const small = !!d.receipt
  const { brand } = d
  const width = small ? (80 * 72) / 25.4 : 595.28
  const inset = small ? 12 : 44
  const inner = width - 2 * inset
  const gap = small ? 6 : 16
  const content: Content[] = []
  const rule = (color: string, thickness: number): Content => ({
    canvas: [
      { type: "line", x1: 0, y1: 0, x2: inner, y2: 0, lineWidth: thickness, lineColor: color },
    ],
  })
  const logo: Content[] = brand.logo
    ? [{ image: brand.logo, fit: small ? [70, 32] : [108, 45], margin: [0, 0, 0, 6] }]
    : []
  const sender: Content[] = [
    ...logo,
    { text: wrap(brand.name, small ? 20 : 23), fontSize: small ? 12 : 17, bold: true },
    { text: wrap(brand.details), color: secondary, margin: [0, 3, 0, 0] },
  ]
  const title: Content[] = [
    { text: d.title, bold: true, fontSize: small ? 10 : 22 },
    { text: d.status === d.number ? "" : wrap(d.number, 19), margin: [0, 2, 0, 0] },
    { text: d.status, bold: true, color: secondary, margin: [0, 3, 0, 0] },
  ]
  content.push(
    rule(brand.accent, 3),
    small
      ? {
          stack: [...sender, { stack: title, margin: [0, 8, 0, 0] }],
          alignment: "center",
          margin: [0, 9, 0, 8],
        }
      : {
          columns: [
            { stack: sender, width: "*" },
            { stack: title, width: 185, alignment: "right" },
          ],
          columnGap: 20,
          margin: [0, 14, 0, 18],
        },
  )
  if (d.notice)
    content.push({ text: d.notice, bold: true, color: "#942a24", margin: [0, 0, 0, 12] })
  const facts: Content[] = d.facts.map(([label, value]) => ({
    columns: [
      { text: label, color: secondary, width: small ? 48 : 82 },
      { text: wrap(value, small ? 19 : 21), alignment: "right", width: "*" },
    ],
    columnGap: 4,
    margin: [0, 0, 0, 3],
  }))
  if (d.party)
    content.push({
      columns: [
        {
          width: "*",
          stack: [
            { text: d.party.label.toUpperCase(), color: secondary, fontSize: 9 },
            { text: wrap(d.party.name), bold: true, margin: [0, 4, 0, 2] },
            { text: wrap(d.party.details), color: secondary },
          ],
        },
        { width: 217, stack: facts },
      ],
      columnGap: 16,
    })
  else content.push(...facts)
  const rowPadding = small ? 4 : d.rows.length > 15 ? 5 : 7
  const layout: CustomTableLayout = {
    hLineWidth: (i) => (i === 1 ? 1 : 0.5),
    hLineColor: (i) => (i === 1 ? ink : divider),
    vLineWidth: () => 0,
    paddingTop: () => rowPadding,
    paddingBottom: () => rowPadding,
    paddingLeft: (i) => (i === 0 ? 0 : small ? 2 : 5),
    paddingRight: (i) => (i === d.columns.length - 1 ? 0 : small ? 2 : 5),
  }
  const widths: Record<number, Array<number | "*">> = {
    2: ["*", 68],
    3: ["*", 110, 110],
    4: ["*", 82, 92, 98],
    5: ["*", 72, 85, 46, 96],
  }
  const row = (cells: string[], header = false): Content[] =>
    cells.map((value, i) => ({
      text: wrap(value, i === 0 ? (small ? 16 : 24) : small ? 11 : 13),
      alignment: i === 0 ? "left" : "right",
      bold: header,
      color: header ? secondary : ink,
      fontSize: header || small ? 8.5 : 10,
    }))
  content.push({
    table: {
      headerRows: 1,
      dontBreakRows: !d.rows.some((cells) => cells.some((cell) => cell.split("\n").length > 25)),
      widths: widths[d.columns.length],
      body: [row(d.columns, true), ...d.rows.map((cells) => row(cells))],
    },
    layout,
    margin: [0, gap, 0, 6],
  })
  const totals: Content[] = d.totals.map(([label, value, strong]) => ({
    columns: [
      { text: wrap(label, small ? 17 : 24), width: "*" },
      { text: wrap(value, small ? 12 : 19), alignment: "right", width: small ? 72 : 116 },
    ],
    columnGap: 5,
    bold: !!strong,
    fontSize: small ? (strong ? 10 : 8.5) : strong ? 12 : 10,
    margin: [0, strong ? 5 : 2, 0, 2],
  }))
  // Keep a short closing section together instead of printing a page with only a footer.
  const closing: Content[] = []
  const closingText = [...d.notes.map(([, value]) => value), brand.footer].join("\n")
  const together =
    !small &&
    totals.length < 10 &&
    closingText.length <= 600 &&
    closingText.split("\n").length <= 10
  closing.push({
    columns: [
      { text: "", width: small ? 0 : "*" },
      { stack: totals, width: small ? inner : 268 },
    ],
    unbreakable: !together && totals.length < 10,
  })
  for (const [label, value] of d.notes) {
    // Keep short instructions with their label. Longer blocks must still paginate.
    closing.push({
      stack: [
        {
          text: label.toUpperCase(),
          fontSize: 9,
          bold: true,
          color: secondary,
          margin: [0, 16, 0, 4],
        },
        { text: wrap(value, 50) },
      ],
      unbreakable: !together && value.length <= 500 && value.split("\n").length <= 10,
    })
  }
  if (brand.footer)
    closing.push({
      stack: [
        rule(divider, 0.6),
        {
          text: wrap(brand.footer, small ? 22 : 50),
          color: secondary,
          fontSize: 9,
          margin: [0, 8, 0, 0],
          alignment: "center",
        },
      ],
      margin: [0, 16, 0, 0],
      unbreakable: !together && brand.footer.split("\n").length <= 10,
    })
  if (together) content.push({ stack: closing, unbreakable: true })
  else content.push(...closing)
  return {
    info: { title: d.title + " " + d.number, author: brand.name },
    pageSize: small ? { width, height: "auto" } : "A4",
    pageMargins: [inset, small ? 12 : 46, inset, small ? 12 : 52],
    defaultStyle: { color: ink, fontSize: small ? 8.5 : 10, lineHeight: 1.18 },
    content,
    footer: small
      ? undefined
      : (page, count) => ({
          columns: [
            { text: d.title + " · " + d.number.slice(0, 42) },
            { text: page + " / " + count, alignment: "right" },
          ],
          margin: [inset, 16, inset, 0],
          fontSize: 8,
          color: secondary,
        }),
  }
}

// The browser bundle and its embedded font are lazy-loaded by the download button.
// No document data, logo or shared-link token is sent to a conversion service.
export async function downloadDocument(d: BusinessDocument) {
  // The browser font bundle exposes the VFS directly in this release.
  const vfs = fonts.vfs ?? (fonts as unknown as Record<string, string>)
  if (d.brand.logo) {
    const logo = new Image()
    logo.src = d.brand.logo
    await logo.decode()
  }
  const file = pdfMake.createPdf(pdfDefinition(d), undefined, undefined, vfs)
  await new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error("PDF generation timed out")), 45000)
    file.download(documentFilename(d), () => {
      clearTimeout(timeout)
      resolve()
    })
  })
}
