import { execFile } from 'node:child_process'

interface Space { id: string; name: string | null; folder: string | null; machine: string | null }
export type FindSpace = (clone: string, machine: string) => Promise<string | null>

/** Runs `herdr-app` in this computer. It fails when Herdr is not installed or its window is closed. */
const herdrApp = (...args: string[]) => new Promise<unknown>((resolve, reject) => {
  execFile('herdr-app', args, { timeout: 5_000, maxBuffer: 4 << 20 }, (error, stdout) => { if (error) reject(error); else try { resolve(JSON.parse(stdout)) } catch (cause) { reject(cause as Error) } })
})

/**
 * The space of the Herdr window for a clone: a terminal with its id in the label `herdr.space` opens there as a tab.
 * Without one, it makes a space, and never changes what the person is looking at. Null leaves the agent out of the window.
 */
export const spaceFinder = (run = herdrApp): FindSpace => async (clone, machine) => {
  const name = clone.slice(clone.lastIndexOf('/') + 1), on = machine === 'local' ? null : machine
  const find = async () => {
    const { spaces } = await run('ls') as { spaces: Space[] }, here = spaces.filter(space => (space.machine || null) === on)
    return (here.find(({ folder }) => folder === clone) ?? // A space with the name of the clone, unless it is for another folder with the same name.
      here.find(space => space.name === name && (!space.folder || clone.startsWith(`${space.folder.replace(/\/$/, '')}/`))))?.id ?? null
  }
  try {
    const found = await find()
    if (found) return found
    await run('do', 'space.new', JSON.stringify({ name, folder: clone, machine: on ?? '', focus: false }))
    return await find()
  } catch { return null }
}
