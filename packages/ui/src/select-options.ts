export type Option = { value: string; label: string; disabled: boolean }

export function filterOptions(options: Option[], query: string) {
  const q = query.trim().toLowerCase()
  return q ? options.filter((o) => o.label.toLowerCase().includes(q)) : options
}

/** Indices always refer to the visible (possibly filtered) list. */
export function enabledIndex(options: Option[], start: number, step: 1 | -1) {
  let i = start
  while (options[i]?.disabled) i += step
  return options[i] ? i : -1
}
