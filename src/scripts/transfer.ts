import { ref } from 'vue'
import type { Pinia } from 'pinia'
import type { LocationQuery } from 'vue-router'
import tricksJSON from '@/data/tricks.json'
import { useIrrelevantStore, useMasteredStore, useTodoStore } from '@/scripts/store'
import { decodeProgress, encodeProgress, MARK, ProgressCodeError, type Progress, type ProgressCodeProblem } from '@/scripts/progressCode'

const knownIds = new Set(tricksJSON.map(trick => trick.trickID.replace('trick', '')))
export const isKnownTrickId = (id: string): boolean => knownIds.has(id)

const toId = (n: number): string => String(n).padStart(4, '0')

const KEYS = ['mastered', 'todo', 'irrelevant'] as const
const STORES = { mastered: useMasteredStore, todo: useTodoStore, irrelevant: useIrrelevantStore }

// Applies an old transfer link (?mastered=0001,0002&todo=0042&irrelevant=0007) on any page, then returns the query
// without those keys so the caller can drop them from the URL; returns null when there is none.
// New links carry a progress code instead (#p=…); these keep working for links made before.
export function applyTransferQuery(query: LocationQuery, pinia?: Pinia): LocationQuery | null {
    const found = Object.keys(query).filter(key => (KEYS as readonly string[]).includes(key.toLowerCase()))
    if (!found.length) return null
    const rest: LocationQuery = { ...query }
    for (const key of found) {
        const value = query[key]
        const hash = (Array.isArray(value) ? value.join(',') : value) ?? ''
        STORES[key.toLowerCase() as typeof KEYS[number]](pinia).loadHash(hash, isKnownTrickId)
        delete rest[key]
    }
    // a trick keeps one mark: mastered on either device wins over todo, and both win over not interested
    const mastered = useMasteredStore(pinia).list
    const todo = useTodoStore(pinia)
    todo.list = todo.list.filter(id => !mastered.includes(id))
    const irrelevant = useIrrelevantStore(pinia)
    irrelevant.list = irrelevant.list.filter(id => !mastered.includes(id) && !todo.list.includes(id))
    return rest
}

// ---------------------------------------------------------------- progress code

/** The marks on this device. */
export function readProgress(pinia?: Pinia): Progress {
    const marks = new Map<number, number>()
    // in list order, mastered first: a trick on two lists counts as mastered, then to-do (as everywhere else)
    const add = (ids: string[], mark: number) => {
        for (const id of ids) if (!marks.has(Number(id))) marks.set(Number(id), mark)
    }
    add(useMasteredStore(pinia).list, MARK.mastered)
    add(useTodoStore(pinia).list, MARK.todo)
    add(useIrrelevantStore(pinia).list, MARK.irrelevant)
    return { marks, todoOrder: useTodoStore(pinia).list.map(Number) }
}

/** The marks on this device as a progress code. */
export function progressCode(pinia?: Pinia): string {
    return encodeProgress(readProgress(pinia))
}

/** The link that opens the progress page and brings this device's marks along. */
export function progressLink(origin: string, base: string, locale: string, pinia?: Pinia): string {
    return `${origin}${base}${locale}/MyProgress#p=${progressCode(pinia)}`
}

/** Counts per mark, of the tricks this site knows. */
export function countMarks(progress: Progress): { mastered: number, todo: number, irrelevant: number } {
    const counts = { mastered: 0, todo: 0, irrelevant: 0 }
    for (const [n, mark] of knownMarks(progress)) {
        if (mark === MARK.mastered) counts.mastered++
        else if (mark === MARK.todo) counts.todo++
        else if (mark === MARK.irrelevant) counts.irrelevant++
    }
    return counts
}

// Marks this page can show: of known tricks, and of the kinds it knows. A code from a newer page may
// carry more; those are left out here, and the next code made on this device leaves them out too.
const RANK: number[] = [MARK.mastered, MARK.todo, MARK.irrelevant]
function knownMarks(progress: Progress): Map<number, number> {
    return new Map([...progress.marks].filter(([n, mark]) => RANK.includes(mark) && isKnownTrickId(toId(n))))
}

export type ImportMode = 'replace' | 'merge'

/**
 * Puts the marks of another device here. `replace` keeps only theirs; `merge` keeps both, and where both
 * marked a trick, mastered wins over to-do and both win over not interested (as with the old links).
 */
export function applyProgress(progress: Progress, mode: ImportMode, pinia?: Pinia): void {
    const incoming = knownMarks(progress)
    const result = mode === 'merge' ? readProgress(pinia).marks : new Map<number, number>()
    for (const [n, mark] of incoming) {
        const current = result.get(n)
        if (current === undefined || RANK.indexOf(mark) < RANK.indexOf(current)) result.set(n, mark)
    }
    const withMark = (mark: number) => [...result].filter(([, m]) => m === mark).map(([n]) => n)
    // to-do order: those already here keep their place, the new ones follow in the order of the code
    const local = mode === 'merge' ? useTodoStore(pinia).list.map(Number) : []
    const fromCode = progress.todoOrder ?? withMark(MARK.todo).sort((a, b) => a - b)
    const todo = [...new Set([...local, ...fromCode, ...withMark(MARK.todo)])].filter(n => result.get(n) === MARK.todo)

    useMasteredStore(pinia).list = withMark(MARK.mastered).map(toId)
    useTodoStore(pinia).list = todo.map(toId)
    useIrrelevantStore(pinia).list = withMark(MARK.irrelevant).map(toId)
}

function sameMarks(a: Map<number, number>, b: Map<number, number>): boolean {
    return a.size === b.size && [...a].every(([n, mark]) => b.get(n) === mark)
}

/** Progress from another device waiting for the user to choose replace or merge, or a code that could not be read. */
export type PendingImport = { progress: Progress, problem?: undefined } | { progress?: undefined, problem: ProgressCodeProblem }
const pending = ref<PendingImport | null>(null)
export const usePendingImport = () => pending

/**
 * Takes progress from another device. Applied at once when nothing here would change or be lost;
 * otherwise it waits in `usePendingImport` for the import dialog to ask.
 */
export function offerImport(progress: Progress, pinia?: Pinia): 'applied' | 'same' | 'asked' {
    const here = knownMarks(readProgress(pinia))
    if (sameMarks(here, knownMarks(progress))) return 'same'
    if (here.size === 0) {
        applyProgress(progress, 'replace', pinia)
        return 'applied'
    }
    pending.value = { progress }
    return 'asked'
}

/** Reads a code the user typed or pasted (or a whole link) and offers it; throws ProgressCodeError if it is not valid. */
export function importCode(input: string, pinia?: Pinia): 'applied' | 'same' | 'asked' {
    return offerImport(decodeProgress(input), pinia)
}

/**
 * Applies the progress code in a link's hash (#p=…). Returns false when the hash carries none.
 * A broken code is reported through the import dialog rather than dropped silently.
 */
export function applyTransferHash(hash: string, pinia?: Pinia): boolean {
    if (!/^#p=/i.test(hash)) return false
    try {
        importCode(hash, pinia)
    } catch (e) {
        if (!(e instanceof ProgressCodeError)) throw e
        pending.value = { problem: e.problem }
    }
    return true
}
