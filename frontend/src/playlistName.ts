/** '' when `name` can be saved, else what to tell the user. Trimmed, case-insensitive against the names in use. */
export function nameError(name: string, taken: string[]): string {
  const n = name.trim()
  if (!n) return 'Give it a name'
  return taken.some(t => t.trim().toLowerCase() === n.toLowerCase()) ? `A playlist called "${n}" already exists` : ''
}
