//helpers
import {useCategoryStore, useCurSearchStore, useIrrelevantStore, useMarkedStore, useMasteredStore, useSelCategoryStore, useSelDifficultyStore, useTodoStore} from "@/scripts/store";
import { TrickNode, Trick } from "@/scripts/trickStore";
// types only: a value import from Vue Flow would pull the whole graph library into the first page load
import type { Position, Node } from '@vue-flow/core'

export function list2Trick(list: Array<any>): Trick {
    return Object({
        trickID: list[0].slice(5),
        title: list[1],
        videoID: list[2],
        difficulty: list[3],
        category: list[4].toLowerCase(),
        releaseDate: new Date(list[5]),
        requirements: list[6].map((t: string) => t.slice(5)),
        connections: list[7].map((t: string) => t.slice(5))
    })
}

export function getOrientation(): string {
  return window.innerWidth > window.innerHeight ? "Landscape" : "Portrait";
}

// the values of Vue Flow's Position enum, by orientation 0–3; anything else is Top
const POSITIONS = ['top', 'right', 'bottom', 'left'] as Position[]

export function getPosition(orientation: number): Position {
  return POSITIONS[orientation] ?? POSITIONS[0]
}

export function strToUrl(str: string): string {
    return str.replaceAll(' ', '+')
}

export function UrlToStr(str: string): string {
    return str.replaceAll('+', ' ')
}

export function getCategorySizes(tricks: Array<Trick>): Array<number> {
    const categories = useCategoryStore().categories;
    const catSizes = new Array(categories.length).fill(0)
    for (let i = 0; i < tricks.length; i++) {
        const idx = categories.indexOf(tricks[i].category)
        catSizes[idx] += 1; 
    }
    return catSizes
}

// Folds a title or a query for matching: locale tag ("de{...}"), accents, case, hyphens and extra spaces go.
function foldForSearch(str: string): string {
    return str.replace(/^[a-z]{2}\{(.*)\}$/, '$1')
        .normalize('NFD').replace(/\p{Diacritic}/gu, '')
        .toLowerCase().replaceAll('-', ' ').replace(/\s+/g, ' ').trim()
}

export function trickMatchesSearch(trick: Trick, searchVal: string | null): boolean {
    const search = searchVal ? foldForSearch(searchVal) : ''
    if (!search) return true
    return trick.title.some(title => foldForSearch(title).includes(search))
}

export function getSortedTricks(tricks: Array<Trick>, sortOption: string): Array<Trick>  {
    try{
        switch (sortOption) {
            case 'difficultyDown':
                return [...tricks].sort((a, b) => b.difficulty - a.difficulty || a.title[0].localeCompare(b.title[0]));
            case 'difficultyUp':
                return [...tricks].sort((a, b) => a.difficulty - b.difficulty || a.title[0].localeCompare(b.title[0]));
            case 'nameUp':
                return [...tricks].sort((a, b) => a.title[0].localeCompare(b.title[0]));
            case 'nameDown':
                return [...tricks].sort((a, b) => b.title[0].localeCompare(a.title[0]));
            case 'releasedDown':
                return [...tricks].sort((a, b) => a.releaseDate.getTime() - b.releaseDate.getTime());
            case 'releasedUp':
                return [...tricks].sort((a, b) => b.releaseDate.getTime() - a.releaseDate.getTime());
            default:
                return [...tricks];
        }
    }
    catch(e) {
        console.log("Error while sorting tricks");
        return tricks;
    }
}

export function getFilteredTricks(tricks: Array<Trick>): Array<Trick> {
            const selDifficulties = useSelDifficultyStore().val;
            const selCategories = useSelCategoryStore().categories;
            const curSearch = useCurSearchStore().val;
            const markedStore = useMarkedStore();
            const masteredStore = useMasteredStore();
            const todoStore = useTodoStore();
            const irrelevantStore = useIrrelevantStore();

            const filtered = [];
            try{
                for(let i = 0; i < tricks.length; i++) {
                    // if in between difficulty
                    if( selDifficulties[0] <= tricks[i].difficulty && tricks[i].difficulty <= selDifficulties[1]) {
                        // if matches selected categories
                        if((selCategories.length > 0) ? selCategories.includes(tricks[i].category) : true) {
                            // if search at least partially matches
                            if(trickMatchesSearch(tricks[i], curSearch)) {
                                // if selected mastered matches 
                                if( (markedStore.selMarkers.includes('mastered') && masteredStore.isMastered(tricks[i]))
                                    || (markedStore.selMarkers.includes('non-mastered') && !masteredStore.isMastered(tricks[i]))
                                ) {
                                    // todo and irrelevant narrow the list to those marks; with neither picked, any trick passes
                                    if( (markedStore.selMarkers.includes('todo') && todoStore.isOnTodo(tricks[i]))
                                        || (!markedStore.selMarkers.includes('todo') && !markedStore.selMarkers.includes('irrelevant'))
                                        || (markedStore.selMarkers.includes('irrelevant') && irrelevantStore.isIrrelevant(tricks[i]))) 
                                    {
                                        filtered.push(tricks[i]);
                                    }
                                }
                            }
                        }
                    }
                }
                return filtered;
            }
            catch(e) {
                console.log("Error occured while filtering tricks", e)
                return tricks;
            }
        }

export function trickToNode(trick: Trick, orientation = 3): TrickNode {
    return Object({
        name: trick.title[0],
        children: [],
        orientation: orientation,
        difficulty: trick.difficulty,
        width: 1,
        height: 1
    });
}

export function graphSearch(trickTitle: string, graph: TrickNode): TrickNode | null {
    const visited = new Set<string>();

    function dfs(node: TrickNode): TrickNode | null {
        visited.add(node.name);

        if (node.name === trickTitle) {
            return node;
        }

        for (const child of node.children) {
            if (!visited.has(child.name)) {
                const result = dfs(child);
                if (result) {
                    return result;
                }
            }
        }

        return null;
    }

    return dfs(graph);
}

export function getNodeIdxById(id: string, nodes: Array<Node>) {
    for (let i = 0; i < nodes.length; i++) {
        if (nodes[i].id === id) {
            return i;
        }
    }
    return -1;
}

export function getSpaceIdx(name: string, spaces: Array<Array<any>>): number {
    for (let y = 0; y < 5; y++) {
        for (let x = 0; x < spaces[0].length; x++) {
            if (spaces[y][x] === name) {
                return x
            }
        }
    }
    console.log(name, 'not found in spaces')
    return 0;
}

export function checkSpace(y: number, x: number, width: number, height: number, spaces: Array<Array<any>>): boolean {
    for (let i = y; i < y + height; i++) {
        for (let j = x; j < x + width; j++) {
            if (spaces[i][j] !== false) {
                return false;
            }
        }
    }
    return true;
}

function changeTimeZone(date: Date, timeZone: string) {
    if (typeof date === 'string') {
        return new Date(
            new Date(date).toLocaleString('en-US', {
                timeZone,
            }),
        );
    }

    return new Date(
        date.toLocaleString('en-US', {
            timeZone,
        }),
    );
}

export function isReleased(trick: Trick) {
    let trickDate = new Date(trick.releaseDate);
    let today = new Date();
    today = changeTimeZone(today, 'Europe/Berlin');
    // UNIX timestamp of trick in the past
    return (Math.floor(trickDate.getTime() / 1000) < Math.floor(today.getTime() / 1000));
}
