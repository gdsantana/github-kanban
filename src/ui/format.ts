const relative = new Intl.RelativeTimeFormat('pt-BR', { numeric: 'auto', style: 'short' })
const units: [Intl.RelativeTimeFormatUnit, number][] = [['year', 31_536_000], ['month', 2_592_000], ['week', 604_800], ['day', 86_400], ['hour', 3_600], ['minute', 60]]
export function timeAgo(date: string | number) {
  const seconds = (new Date(date).getTime() - Date.now()) / 1000
  const unit = units.find(([, size]) => Math.abs(seconds) >= size)
  return unit ? relative.format(Math.trunc(seconds / unit[1]), unit[0]) : 'agora'
}
export const shortName = (repo: string) => repo.slice(repo.indexOf('/') + 1)
export function matchesText(text: string, item: { title: string; number: number; repo: string; labels: { name: string }[]; author: { login: string } | null }) {
  const haystack = `${item.title} #${item.number} ${item.repo} ${item.author?.login ?? ''} ${item.labels.map(label => label.name).join(' ')}`.toLowerCase()
  return text.toLowerCase().split(/\s+/).every(word => haystack.includes(word))
}
export const byUpdate = <T extends { updatedAt: string }>(a: T, b: T) => b.updatedAt.localeCompare(a.updatedAt)
export const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`
