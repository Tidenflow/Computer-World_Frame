import { randomBytes, scryptSync } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { getNodes, openDatabase, saveMap } from './database.mjs'
import { demoMaps, demoNotes } from './demo-maps.mjs'
import { parseMap } from './maps.mjs'
import { overviewMaps } from './overview-maps.mjs'
import { resourceLinks, studyNodes } from './study-content.mjs'

const usernames = ['林知海', '陈工艺', '许远帆', '周云舟', '沈舾装', '顾海宁']
const password = '111'
const users = usernames.map((username, index) => ({ id: 'demo-user-' + (index + 1), username }))
const maps = demoMaps.map((map, index) => ({
  id: 'demo-' + map.id,
  ownerId: users[index].id,
  visibility: index < 3 ? 'public' : 'private',
  data: parseMap({
    version: 1,
    title: map.title,
    nodes: map.nodes.map(([id, title, parentId, description, deps, aliases]) => ({
      id, title, parentId: parentId || undefined, description, deps, aliases,
      tags: [map.title],
      category: parentId === 'root' ? 'architecture' : parentId ? 'technology' : 'fundamentals',
    })),
  }),
}))

const drafts = [
  ['结构设计复核笔记', '模型定位', '板缝和肋位', '图纸会签'],
  ['物料版本核对草稿', '版本锁定', '清单比对', '变更确认'],
  ['分段完工追溯练习', '工单状态', '检验结果', '交付确认'],
  ['船模试验个人笔记', '尺度记录', '测点确认', '阻力曲线'],
  ['舾装管系复核草稿', '管路流向', '干涉检查', '安装记录'],
  ['套料与余料追踪草稿', '板件标识', '板材排版', '余料登记'],
  ['课程地图验收笔记', '账号和地图归属', '公开范围检查', '节点讨论复核'],
]

const filename = process.env.MARINEFRAME_DB || fileURLToPath(new URL('../../data/marineframe.sqlite', import.meta.url))
mkdirSync(dirname(resolve(filename)), { recursive: true })
const db = openDatabase(filename)
try {
  db.exec('BEGIN IMMEDIATE')
  const findUser = db.prepare('SELECT username FROM users WHERE id = ?')
  const insertUser = db.prepare('INSERT INTO users (id, username, password_hash) VALUES (?, ?, ?)')
  for (const { id, username } of users) {
    const existing = findUser.get(id)
    if (existing?.username === username) continue
    const salt = randomBytes(16).toString('hex')
    const hash = scryptSync(password, salt, 64).toString('hex')
    insertUser.run(id, username, salt + ':' + hash)
  }
  const administrator = db.prepare("SELECT id, username FROM users WHERE username = ? AND role = 'admin'").get('贾明昊')
  if (administrator) users.push(administrator)
  else {
    const salt = randomBytes(16).toString('hex')
    const hash = scryptSync(password, salt, 64).toString('hex')
    db.prepare("INSERT INTO users (id, username, password_hash, role) VALUES (?, ?, ?, 'admin')")
      .run('demo-admin', '贾明昊', salt + ':' + hash)
    users.push({ id: 'demo-admin', username: '贾明昊' })
  }

  const findMap = db.prepare('SELECT owner_id FROM maps WHERE id = ?')
  const wasDeleted = db.prepare('SELECT 1 FROM deleted_maps WHERE id = ?')
  const setVisibility = db.prepare('UPDATE maps SET visibility = ? WHERE id = ?')
  for (const { id, ownerId, visibility, data } of maps) {
    const existing = findMap.get(id)
    if (existing?.owner_id === ownerId || wasDeleted.get(id)) continue
    saveMap(db, id, ownerId, data)
    setVisibility.run(visibility, id)
  }
  const marker = db.prepare("SELECT 1 FROM nodes WHERE map_id = 'ship-knowledge' AND id = 'hull-1'")
  if (!marker.get()) setVisibility.run('private', 'demo-resistance-cae')
  for (const [index, [title, ...topics]] of drafts.entries()) {
    const ownerId = users[index].id
    const id = 'demo-personal-' + (index + 1)
    if (findMap.get(id) || wasDeleted.get(id)) continue
    saveMap(db, id, ownerId, parseMap({ version: 1, title, nodes: [
      { id: 'root', title, description: '个人练习记录，供自己回看并补充。' },
      ...topics.map((topic, i) => ({
        id: 'step-' + (i + 1), title: topic, parentId: 'root',
        description: ['明确要核对的对象与资料出处。', '用同一个样例记录核查过程及发现的问题。', '把结论和待复核事项一同记录。'][i],
      })),
    ] }))
  }

  const content = new Map()
  const insertNode = db.prepare('INSERT INTO nodes VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(map_id, id) DO NOTHING')
  const insertEdge = db.prepare('INSERT INTO edges VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING')
  for (const [id, root] of [
    ...overviewMaps.map(({ id }) => [id, 'overview']),
    ['shipbuilding', 'root'],
    ...maps.slice(0, 3).map(({ id }) => [id, 'root']),
  ]) {
    if (!findMap.get(id)) continue
    const authored = studyNodes(id, root)
    const existing = getNodes(db, id)
    const oldIds = new Set(existing.map((node) => node.id))
    parseMap({ version: 1, title: id, nodes: [...existing, ...authored.filter((node) => !oldIds.has(node.id))] })
    for (const node of authored) {
      content.set(id + '/' + node.id, node)
      if (!oldIds.has(node.id)) insertNode.run(id, node.id, node.title, node.description, node.category, JSON.stringify(node.aliases ?? []), JSON.stringify(node.tags ?? []))
    }
    for (const node of authored) {
      if (!oldIds.has(node.id)) insertEdge.run(id, node.id, node.parentId, 'parent')
    }
  }

  const insertNote = db.prepare(`
    INSERT INTO contributions (id, map_id, node_id, author_id, body, url, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING
  `)
  const timestamp = Date.now()
  demoNotes.forEach(([mapId, nodeId, authorIndex, body, url = ''], index) => {
    if (!findMap.get(mapId)) return
    insertNote.run('demo-note-' + (index + 1), mapId, nodeId, users[authorIndex].id, body, url, timestamp - index * 60_000)
  })
  const insertReply = db.prepare(`
    INSERT INTO contributions (id, map_id, node_id, author_id, body, url, created_at, parent_id)
    VALUES (?, ?, ?, ?, ?, '', ?, ?) ON CONFLICT(id) DO NOTHING
  `)
  const insertLike = db.prepare('INSERT INTO contribution_likes VALUES (?, ?) ON CONFLICT DO NOTHING')
  const seededMaps = db.prepare("SELECT id FROM maps WHERE id LIKE 'demo-%' OR owner_id IS NULL").all()
  for (const { id: mapId } of seededMaps) {
    const nodes = getNodes(db, mapId)
    const titles = new Map(nodes.map(({ id, title }) => [id, title]))
    for (const [index, node] of nodes.entries()) {
      const prefix = 'study-comment-' + mapId + '--' + node.id
      const added = insertNote.run(prefix + '-1', mapId, node.id, users[index % users.length].id,
        node.description || '整理这个概念时，我先确认它在图谱中对应的是哪个业务环节。', '', timestamp - index * 60_000)
      if (!added.changes) continue
      const parent = titles.get(node.parentId)
      const authored = content.get(mapId + '/' + node.id)
      insertNote.run(prefix + '-2', mapId, node.id, users[(index + 2) % users.length].id,
        parent ? '我把「' + node.title + '」放在「' + parent + '」下面做笔记，记录它关联的图纸、数据表或工序。' :
          '复习「' + node.title + '」时，我先选一个分段或工单作例子，再沿各分支查资料。',
        authored?.source ?? (node.title === '初稳性高度' ? resourceLinks.imo : ''), timestamp - (index + 1) * 60_000)
      insertNote.run(prefix + '-3', mapId, node.id, users[(index + 4) % users.length].id,
        '做「' + node.title + '」的练习，我会把使用的资料版本与判断依据记下来，方便同组同学复核。',
        '', timestamp - (index + 2) * 60_000)
      insertReply.run(prefix + '-reply', mapId, node.id, users[(index + 1) % users.length].id,
        '我会沿这条线索再核对一个样例，把遇到的差异记到「' + node.title + '」笔记。', timestamp, prefix + '-1')
      insertLike.run(prefix + '-1', users[(index + 2) % users.length].id)
    }
  }
  db.exec('COMMIT')
} catch (error) {
  db.exec('ROLLBACK')
  throw error
} finally {
  db.close()
}

console.log(`已导入 ${users.length} 个演示账号的私有地图、5 张公开主地图和节点评论`)
