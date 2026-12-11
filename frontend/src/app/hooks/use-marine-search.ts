import { useEffect, useMemo, useRef, useState } from 'react'
import { api, type MarineMap } from '../marine-api'
import { searchWithSemanticFallback } from '../services/search-pipeline'
import { isModelReady, preloadModel, semanticSearch } from '../services/semantic-search'
import type { SearchMatch } from '../types'

type SearchMap = Pick<MarineMap, 'id' | 'title' | 'ownerId' | 'nodes'>
const matchLimit = 5

export const nodeKey = (mapId: string, nodeId: string) => mapId + ':' + nodeId

function semanticMaps(catalog: SearchMap[]) {
  return Object.fromEntries(catalog.filter((map) => map.ownerId === null).map((map) => [
    map.id, { nodes: map.nodes.map((node) => ({ ...node, id: nodeKey(map.id, node.id) })) },
  ]))
}

export function useMarineSearch(map: MarineMap | null, revision: number, userId?: string) {
  const [query, setQuery] = useState('')
  const [result, setResult] = useState<{ query: string; matches: SearchMatch[] }>({ query: '', matches: [] })
  const [catalog, setCatalog] = useState<SearchMap[]>([])
  const [ready, setReady] = useState(false)
  const [searching, setSearching] = useState(false)
  const request = useRef(0)

  useEffect(() => {
    let active = true
    api<SearchMap[]>('/maps/search-catalog').then((maps) => {
      if (active) setCatalog(maps)
    }).catch(() => { if (active) setCatalog([]) })
    return () => { active = false }
  }, [revision])

  useEffect(() => {
    let active = true
    api<SearchMap[]>('/maps/search-catalog').then(async (maps) => {
      const prepared = semanticMaps(maps)
      if (Object.keys(prepared).length === 0) return
      await preloadModel(prepared)
      const loaded = await isModelReady()
      if (active) setReady(loaded)
    }).catch(() => { if (active) setReady(false) })
    return () => { active = false }
  }, [])

  const accessible = useMemo(() => {
    const entries = new Map(catalog.map((entry) => [entry.id, entry]))
    if (map) entries.set(map.id, map)
    return entries
  }, [catalog, map])
  const matches = result.matches.filter((match) => accessible.has(match.mapId))

  function clear() {
    request.current++
    setQuery('')
    setResult({ query: '', matches: [] })
    setSearching(false)
  }

  useEffect(clear, [userId])

  async function search(input = query) {
    const text = input.trim()
    if (!text) return clear()
    const token = ++request.current
    setQuery(text)
    setSearching(true)
    try {
      const publicMaps = await api<SearchMap[]>('/maps/search-catalog')
      if (token !== request.current) return
      setCatalog(publicMaps)
      const maps = Object.fromEntries(publicMaps.map((entry) => [entry.id, entry]))
      if (map?.visibility === 'private') {
        const privateMap = await api<MarineMap>('/maps/' + encodeURIComponent(map.id)).catch(() => null)
        if (privateMap) maps[privateMap.id] = privateMap
      }
      const rules = await searchWithSemanticFallback(text, maps, new Set())
      if (token !== request.current) return
      const list = [...rules.matches]
      setResult({ query: text, matches: list })
      if (!ready || list.length >= matchLimit) return
      const documents = semanticMaps(publicMaps)
      const ranked = await semanticSearch(text, documents)
      if (token !== request.current) return
      const seen = new Set(list.map((item) => nodeKey(item.mapId, item.id)))
      for (const { nodeId } of ranked) {
        const separator = nodeId.indexOf(':')
        const entry = maps[nodeId.slice(0, separator)]
        const node = entry?.nodes.find((item) => item.id === nodeId.slice(separator + 1))
        if (!node || seen.has(nodeId)) continue
        list.push({ ...node, mapId: entry.id, mapTitle: entry.title })
      }
      setResult({ query: text, matches: list.slice(0, matchLimit) })
    } catch {
      if (token === request.current) {
        setResult((previous) => previous.query === text ? previous : { query: text, matches: [] })
      }
    } finally {
      if (token === request.current) setSearching(false)
    }
  }

  return { query, setQuery, matches, resultQuery: result.query, searching, ready, search, clear, accessible }
}
