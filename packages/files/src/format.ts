export function formatBytes(n: number) {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10 * 1024 ? 1 : 0)} KB`
  const mb = n / 1024 / 1024
  return `${mb.toFixed(Number.isInteger(mb) ? 0 : 1)} MB`
}
