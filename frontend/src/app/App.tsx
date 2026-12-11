import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { ArrowUp, Download, Globe2, Lock, LockOpen, LogOut, Pencil, Trash2, Upload, UserRound } from 'lucide-react'
import { Graph2D } from './components/Graph2D'
import { GraphFilterBar } from './components/GraphFilterBar'
import { Header } from './components/Header'
import { Sidebar } from './components/Sidebar'
import { DetailPanel } from './components/DetailPanel'
import { ExplorerIntro } from './components/ExplorerIntro'
import { UnlockedNodesView } from './components/UnlockedNodesView'
import { WelcomeTooltip } from './components/WelcomeTooltip'
import { Button } from './components/ui/button'
import { MarineAccount } from './components/MarineAccount'
import { MarineNode } from './components/MarineNode'
import { api, ApiError, errorMessage, uploadMap, type MarineMap, type MapSummary, type User } from './marine-api'
import { buildNodeLearningContext, buildVisibleGraphNodes } from './services/app-services'
import { nodeKey, useMarineSearch } from './hooks/use-marine-search'
import { NODE_CATEGORY_ORDER, type Node, type NodeCategory, type SearchMatch } from './types'
import './marine.css'

const categories = new Set(NODE_CATEGORY_ORDER)
const Graph3D = lazy(() => import('./components/Graph3D').then(({ Graph3D }) => ({ default: Graph3D })))
const defaultMapId = 'ship-knowledge'
const readMapId = () => new URLSearchParams(window.location.search).get('map') || defaultMapId
type MapScope = 'public' | 'mine' | 'all'

export default function App() {
  const [user, setUser] = useState<User | null>(null)
  const [scope, setScope] = useState<MapScope>('public')
  const [maps, setMaps] = useState<MapSummary[]>([])
  const [mapId, setMapId] = useState(readMapId)
  const [map, setMap] = useState<MarineMap | null>(null)
  const [selectedId, setSelectedId] = useState('')
  const [branchId, setBranchId] = useState('')
  const [workspace, setWorkspace] = useState<'map' | 'unlocked'>('map')
  const [viewMode, setViewMode] = useState<'2d' | '3d'>('2d')
  const [selectedCategories, setSelectedCategories] = useState(categories)
  const [showIntro, setShowIntro] = useState(() => localStorage.getItem('marineframe-intro-dismissed') !== 'true')
  const [unlocked, setUnlocked] = useState<Set<string>>(() => {
    try { return new Set(JSON.parse(localStorage.getItem('marineframe-unlocked') ?? '[]')) }
    catch { return new Set() }
  })
  const [accountOpen, setAccountOpen] = useState(false)
  const [error, setError] = useState('')
  const [mapError, setMapError] = useState('')
  const [pending, setPending] = useState(false)
  const [editingMapId, setEditingMapId] = useState('')
  const [revision, setRevision] = useState(0)
  const search = useMarineSearch(map, revision, user?.id)
  const mapRef = useRef(mapId)
  mapRef.current = mapId
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    api<User | null>('/session').then(setUser).catch((error) => setError(errorMessage(error)))
  }, [])

  useEffect(() => {
    const refresh = () => setRevision((value) => value + 1)
    const restore = () => {
      setMap(null)
      setMapId(readMapId())
      setSelectedId('')
      setBranchId('')
      search.clear()
      setMapError('')
      refresh()
    }
    window.addEventListener('focus', refresh)
    window.addEventListener('popstate', restore)
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') refresh()
    }, 5000)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', refresh)
      window.removeEventListener('popstate', restore)
    }
  }, [])

  useEffect(() => {
    let active = true
    if ((scope === 'mine' && !user) || (scope === 'all' && user?.role !== 'admin')) {
      setMaps([])
      return
    }
    api<MapSummary[]>('/maps?scope=' + scope).then((items) => {
      if (active) setMaps(items)
    }).catch((error) => {
      if (!active) return
      setMaps([])
      setError(errorMessage(error))
    })
    return () => { active = false }
  }, [scope, user?.id, user?.role, revision])

  const loseAccess = useCallback((id: string) => {
    if (mapRef.current !== id) return
    setMap(null)
    setSelectedId('')
    setBranchId('')
    setEditingMapId('')
    setMapError('地图不存在或当前账号无权访问')
    setMaps((previous) => previous.filter((item) => item.id !== id))
  }, [])

  useEffect(() => {
    let active = true
    api<MarineMap>('/maps/' + encodeURIComponent(mapId)).then((data) => {
      if (!active) return
      setMap((previous) => previous && JSON.stringify(previous) === JSON.stringify(data) ? previous : data)
      setMapError('')
    }).catch((error) => {
      if (!active) return
      if (error instanceof ApiError && error.status === 404) loseAccess(mapId)
      else {
        setMap(null)
        setMapError(errorMessage(error))
      }
    })
    return () => { active = false }
  }, [mapId, revision, user?.id, loseAccess])

  function openMap(id: string, nodeId = '') {
    setError('')
    setWorkspace('map')
    setSelectedId(nodeId)
    setBranchId(nodeId)
    search.setQuery('')
    if (id === mapId) {
      setRevision((value) => value + 1)
      return
    }
    window.history.pushState(null, '', '?map=' + encodeURIComponent(id))
    setMap(null)
    setMapError('')
    setMapId(id)
  }

  const visibleMaps = scope === 'public' ? maps.filter(({ id }) => id !== 'shipbuilding') : maps

  function changeScope(nextScope: MapScope) {
    if (nextScope === 'mine' && !user) {
      setAccountOpen(true)
      return
    }
    if (nextScope !== scope) setMaps([])
    setScope(nextScope)
  }

  async function importFile(file: File) {
    setPending(true)
    setError('')
    try {
      const created = await uploadMap(file)
      changeScope('mine')
      openMap(created.id)
      setRevision((value) => value + 1)
    } catch (error) {
      setError(errorMessage(error))
    } finally {
      setPending(false)
    }
  }

  async function toggleVisibility(current: MarineMap) {
    const next = current.visibility === 'public' ? 'private' : 'public'
    setPending(true)
    setError('')
    try {
      const updated = await api<{ visibility: MarineMap['visibility'] }>('/maps/' + current.id + '/visibility', 'PATCH', { visibility: next })
      setMap((previous) => previous?.id === current.id ? { ...previous, visibility: updated.visibility } : previous)
      setRevision((value) => value + 1)
    } catch (error) {
      setError(errorMessage(error))
      setRevision((value) => value + 1)
    } finally {
      setPending(false)
    }
  }

  async function saveMapEdits(event: FormEvent<HTMLFormElement>, current: MarineMap) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setPending(true)
    setError('')
    try {
      const changes = await api<Pick<MarineMap, 'title' | 'visibility' | 'takenDown'>>('/maps/' + current.id, 'PATCH', {
        title: form.get('title'),
        visibility: form.get('visibility') === 'private' ? 'private' : undefined,
      })
      setMap((previous) => previous?.id === current.id ? { ...previous, ...changes } : previous)
      setEditingMapId('')
      setRevision((value) => value + 1)
    } catch (error) {
      setError(errorMessage(error))
    } finally {
      setPending(false)
    }
  }

  async function liftTakedown(current: MarineMap) {
    setPending(true)
    setError('')
    try {
      await api('/maps/' + current.id + '/takedown', 'DELETE')
      setMap((previous) => previous?.id === current.id ? { ...previous, takenDown: false } : previous)
      setRevision((value) => value + 1)
    } catch (error) {
      setError(errorMessage(error))
    } finally {
      setPending(false)
    }
  }

  async function removeMap(current: MarineMap) {
    if (!window.confirm('删除「' + current.title + '」？地图、节点及其评论将永久删除。')) return
    setPending(true)
    setError('')
    try {
      await api('/maps/' + current.id, 'DELETE')
      setMaps((previous) => previous.filter(({ id }) => id !== current.id))
      if (mapRef.current === current.id) openMap(defaultMapId)
      setRevision((value) => value + 1)
    } catch (error) {
      setError(errorMessage(error))
    } finally {
      setPending(false)
    }
  }

  async function logout() {
    setPending(true)
    setError('')
    try {
      await api('/session', 'DELETE')
      if (map?.visibility === 'private') openMap(defaultMapId)
      setUser(null)
      setMaps([])
      setScope('public')
    } catch (error) {
      setError(errorMessage(error))
    } finally {
      setPending(false)
    }
  }

  const progressPrefix = user?.id ?? 'guest'
  const progressKey = (id: string, nodeId: string) => nodeKey(progressPrefix, nodeKey(id, nodeId))
  const graphNodes = useMemo(() => map?.nodes.map((node) => ({
    ...node, unlocked: !node.parentId || unlocked.has(nodeKey(progressPrefix, nodeKey(map.id, node.id))),
    targetMap: node.linkedMap?.id,
  })) ?? [], [map, unlocked, progressPrefix])
  const selected = graphNodes.find((node) => node.id === selectedId) ?? null
  const managing = scope === 'all' && user?.role === 'admin'
  const drawnNodes = useMemo(
    () => buildVisibleGraphNodes(graphNodes, branchId || null),
    [graphNodes, branchId],
  )
  const focus = graphNodes.find((node) => node.id === branchId)
  const parent = focus?.parentId ? graphNodes.find((node) => node.id === focus.parentId) : undefined
  const availableMaps = [...search.accessible.values()]
  const unlockedRecords = availableMaps.flatMap((entry) => entry.nodes
    .filter((node) => node.parentId && unlocked.has(progressKey(entry.id, node.id)))
    .map((node) => ({ node: { ...node, unlocked: true }, mapId: entry.id, mapTitle: entry.title })))
  const totalNodes = availableMaps.reduce((total, entry) => total + entry.nodes.filter((node) => node.parentId).length, 0)
  const currentTotal = graphNodes.filter((node) => node.parentId).length
  const currentUnlocked = graphNodes.filter((node) => node.parentId && node.unlocked).length

  function updateProgress(id: string, nodeId: string, toggle = false) {
    setUnlocked((previous) => {
      const key = progressKey(id, nodeId)
      if (!toggle && previous.has(key)) return previous
      const next = new Set(previous)
      if (toggle && next.has(key)) next.delete(key)
      else next.add(key)
      try { localStorage.setItem('marineframe-unlocked', JSON.stringify([...next])) } catch { /* Optional local storage. */ }
      return next
    })
  }
  function dismissIntro() {
    setShowIntro(false)
    try { localStorage.setItem('marineframe-intro-dismissed', 'true') } catch { /* Optional local storage. */ }
  }
  function selectNode(node: Node) {
    dismissIntro()
    setSelectedId(node.id)
    search.setQuery('')
    setBranchId(node.id)
    if (map && node.parentId) updateProgress(map.id, node.id)
  }
  function openBranch(node: Node) {
    setBranchId(node.id)
    setSelectedId('')
    search.setQuery('')
  }
  function selectMatch(match: SearchMatch) {
    dismissIntro()
    openMap(match.mapId, match.id)
    if (match.parentId) updateProgress(match.mapId, match.id)
  }
  function toggleCategory(category: NodeCategory) {
    setSelectedCategories((previous) => {
      const next = new Set(previous)
      if (next.has(category)) next.delete(category)
      else next.add(category)
      return next
    })
  }

  return (
    <div className="mf-app h-screen flex flex-col bg-white">
      <WelcomeTooltip marine />
      <Header
        activeWorkspace={workspace} onWorkspaceChange={setWorkspace}
        viewMode={viewMode} onViewModeChange={setViewMode}
        brand={['船舶工业软件知识开放探索系统', 'MarineFrame']}
        searchPlaceholder="搜索 BOM、船体结构、车间生产进度..."
        searchQuery={search.query} onSearchChange={search.setQuery} onSearchSubmit={() => void search.search()}
        breadcrumbs={map ? [map.title] : []} searchResults={search.matches}
        searchResultQuery={search.resultQuery} isSearching={search.searching} isModelReady={search.ready}
        onSelectSearchResult={selectMatch}
        account={user ? <div className="flex shrink-0 items-center gap-2">
          <span className="text-sm">{user.username}{user.role === 'admin' && '（管理员）'}</span>
          <Button variant="ghost" size="icon" aria-label="退出登录" disabled={pending} onClick={() => void logout()}><LogOut size={18} /></Button>
        </div> : <Button variant="outline" onClick={() => setAccountOpen(true)}><UserRound size={16} />登录</Button>}
      />

      <div className="relative flex flex-1 overflow-hidden bg-[#F6F8FB]">
        <Sidebar
          currentMap={mapId} selectedNodeId={selectedId || null}
          recentSearchMatches={search.matches} recentSearchQuery={search.resultQuery}
          onMapChange={openMap} onSelectRecentMatch={selectMatch}
          mapEntries={visibleMaps.map((item) => ({
            id: item.id, name: item.title,
            caption: scope === 'all'
              ? (item.takenDown ? '已下架' : item.visibility === 'private' ? '私有' : '公开') + ' · 作者 ' + item.author
              : item.takenDown ? '已下架' : item.visibility === 'public' ? '作者 ' + item.author : '私有',
          }))}
          mapControls={<div className="flex flex-wrap gap-1">
            <Button size="sm" variant={scope === 'public' ? 'default' : 'outline'} onClick={() => changeScope('public')}>公开地图</Button>
            <Button size="sm" variant={scope === 'mine' ? 'default' : 'outline'} onClick={() => changeScope('mine')}>我的地图</Button>
            {user?.role === 'admin' && <Button size="sm" variant={scope === 'all' ? 'default' : 'outline'} onClick={() => changeScope('all')}>Map 管理</Button>}
          </div>}
          mapFooter={<div className="flex flex-wrap items-center gap-2">
            <input ref={input} type="file" accept=".json,application/json" aria-label="选择地图 JSON" hidden onChange={(event) => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (file) void importFile(file)
            }} />
            <Button size="sm" disabled={pending} onClick={() => user ? input.current?.click() : setAccountOpen(true)}><Upload size={16} />上传 Map</Button>
            <a className="flex items-center gap-1 text-xs text-[#475569] hover:underline" href="/sample-map.json" download><Download size={14} />示例 JSON</a>
          </div>}
        />
        <main className="relative min-w-0 flex-1">
          {workspace === 'unlocked' ? (
            <UnlockedNodesView records={unlockedRecords} totalNodes={totalNodes} selectedNodeId={selectedId || null}
              onSelectRecord={(record) => openMap(record.mapId, record.node.id)} onLocateRecord={(record) => openMap(record.mapId, record.node.id)} />
          ) : <div className="flex h-full flex-col">
            {map && <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#D8DEE8] bg-white px-4 py-2">
              <div className="flex min-w-0 flex-wrap items-center gap-2 text-xs text-[#64748B]">
                {map.visibility === 'private' ? <Lock size={14} /> : <Globe2 size={14} />}
                <span>{map.takenDown ? '已下架' : map.visibility === 'private' ? '私有' : '公开'}</span>
                {map.visibility === 'public' && <span>作者 {map.author}</span>}
                {parent && <Button variant="ghost" size="sm" onClick={() => openBranch(parent)} aria-label="返回上一级"><ArrowUp size={16} /></Button>}
              </div>
              {managing && <div className="mf-map-actions">
                <Button size="sm" variant="outline" disabled={pending} onClick={() => { setError(''); setEditingMapId(map.id) }}><Pencil size={16} />编辑地图</Button>
                {map.takenDown && <Button size="sm" variant="outline" disabled={pending} onClick={() => void liftTakedown(map)}><LockOpen size={16} />解除下架</Button>}
                {map.ownerId !== null && <Button size="sm" variant="outline" disabled={pending} onClick={() => void removeMap(map)}><Trash2 size={16} />删除地图</Button>}
              </div>}
              {!managing && !map.takenDown && user && map.ownerId === user.id && <Button size="sm" variant="outline" disabled={pending} onClick={() => void toggleVisibility(map)}>
                {map.visibility === 'private' ? '设为公开' : '设为私有'}
              </Button>}
            </div>}
            {error && <p className="mf-error mf-feedback" role="alert">{error}</p>}
            {map ? <div className={selected ? 'relative min-h-0 flex-1 mr-[380px]' : 'relative min-h-0 flex-1'}>
              <GraphFilterBar selectedCategories={selectedCategories} unlockedCount={currentUnlocked} totalNodes={currentTotal}
                onCategoryToggle={toggleCategory} onSelectAllCategories={() => setSelectedCategories(categories)} onClearCategories={() => setSelectedCategories(new Set())} />
              {viewMode === '2d' ? <Graph2D key={map.id} nodes={drawnNodes} selectedNode={selected} selectedCategories={selectedCategories}
                onNodeClick={selectNode} onNodeDoubleClick={selectNode} onToggleLock={(id) => updateProgress(map.id, id, true)} /> :
                <Suspense fallback={<p className="p-4" role="status">正在加载 3D 图谱…</p>}>
                  <Graph3D key={map.id} nodes={drawnNodes} selectedNode={selected} selectedCategories={selectedCategories}
                    onNodeClick={selectNode} unlockedCount={currentUnlocked} totalNodes={currentTotal} />
                </Suspense>}
              {showIntro && !selected && <ExplorerIntro totalUnlocked={unlockedRecords.length} totalNodes={totalNodes}
                isModelReady={search.ready} marine onExplore={(query) => { dismissIntro(); void search.search(query) }} onClose={dismissIntro} />}
            </div> : mapError ? <div className="m-4 space-y-2"><p role="alert">{mapError}</p><Button variant="outline" onClick={() => openMap(defaultMapId)}>打开船舶知识</Button></div>
              : <p className="m-4" role="status">正在加载地图…</p>}
          </div>}
          {workspace === 'map' && map && selected && <DetailPanel
            node={selected} mapTitle={map.title} learningContext={buildNodeLearningContext({ ...map, nodes: graphNodes }, selected)}
            onClose={() => setSelectedId('')} onToggleLock={(id) => updateProgress(map.id, id, true)}
            onNavigateToMap={openMap} onSelectNode={selectNode}>
            <MarineNode key={nodeKey(map.id, selected.id)} map={map} node={selected} user={user}
              onLogin={() => setAccountOpen(true)} onAccessLost={loseAccess} />
          </DetailPanel>}
        </main>
      </div>
      {map && managing && map.id === editingMapId && <div className="mf-scrim">
        <section className="mf-dialog" role="dialog" aria-modal="true" aria-labelledby="mf-map-edit-title">
          <div className="mf-panel-heading"><h2 id="mf-map-edit-title">编辑地图</h2></div>
          <form key={map.id} onSubmit={(event) => void saveMapEdits(event, map)}>
            <label>地图标题<input name="title" defaultValue={map.title} required maxLength={100} autoFocus /></label>
            {map.ownerId !== null && map.visibility === 'public' && <label>可见性<select name="visibility" defaultValue={map.visibility}>
              <option value="public">公开</option><option value="private">下架并设为私有</option>
            </select></label>}
            {error && <p className="mf-error" role="alert">{error}</p>}
            <div className="mf-map-actions">
              <button type="button" className="mf-button" disabled={pending} onClick={() => { setEditingMapId(''); setError('') }}>取消</button>
              <button className="mf-primary" disabled={pending}>保存修改</button>
            </div>
          </form>
        </section>
      </div>}
      {accountOpen && <MarineAccount onClose={() => setAccountOpen(false)} onLogin={(account) => {
        setUser(account); setAccountOpen(false); setError('')
      }} />}
    </div>
  )
}
