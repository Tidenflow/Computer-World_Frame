import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import express from 'express'
import { deleteMap, getNodes, openDatabase, saveMap } from './database.mjs'
import { parseMap, readText, RequestError } from './maps.mjs'
import { overviewMaps } from './overview-maps.mjs'
import { addLearningLinks } from './learning-links.mjs'

const derive = promisify(scrypt)
const cookieName = 'marineframe_session'
const sessionDuration = 12 * 60 * 60 * 1000
const digest = (token) => createHash('sha256').update(token).digest('hex')
const asUser = ({ id, username, role }) => ({ id, username, role })

function getToken(req) {
  const entry = req.headers.cookie?.split(';').map((value) => value.trim())
    .find((value) => value.startsWith(cookieName + '='))
  const token = entry?.slice(cookieName.length + 1)
  return /^[a-f0-9]{64}$/.test(token ?? '') ? token : undefined
}

export function createMarineApp(filename) {
  const db = openDatabase(filename)
  const app = express()
  app.disable('x-powered-by')
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store')
    if (!['GET', 'HEAD'].includes(req.method)) {
      const origin = req.get('origin')
      if (origin && origin !== req.protocol + '://' + req.get('host')) {
        return next(new RequestError(403, '请求来源无效'))
      }
    }
    next()
  })
  app.use('/api', express.json({ limit: '1mb' }))
  app.use('/api', (req, _res, next) => {
    const token = getToken(req)
    if (token) {
      req.sessionHash = digest(token)
      req.user = db.prepare(`
        SELECT u.id, u.username, u.role FROM users u JOIN sessions s ON u.id = s.user_id
        WHERE s.token_hash = ? AND s.expires_at > ?
      `).get(req.sessionHash, Date.now())
    }
    next()
  })

  const cookieOptions = (req) => ({ httpOnly: true, sameSite: 'lax', secure: req.secure, path: '/' })
  const startSession = (req, res, user) => {
    const token = randomBytes(32).toString('hex')
    db.prepare('DELETE FROM sessions WHERE expires_at <= ? OR token_hash = ?').run(Date.now(), req.sessionHash ?? '')
    db.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run(digest(token), user.id, Date.now() + sessionDuration)
    res.cookie(cookieName, token, { ...cookieOptions(req), maxAge: sessionDuration })
  }
  const requireUser = (req) => {
    if (!req.user) throw new RequestError(401, '请先登录')
    return req.user
  }
  const accessibleMap = (req, id = req.params.id) => {
    const map = db.prepare('SELECT * FROM maps WHERE id = ?').get(id)
    if (!map || (map.visibility === 'private' && map.owner_id !== req.user?.id && req.user?.role !== 'admin')) {
      throw new RequestError(404, '地图不存在或当前账号无权访问')
    }
    return map
  }
  const requireMapInteraction = (map, user) => {
    if (map.visibility === 'private' && map.owner_id !== user.id) {
      throw new RequestError(403, '他人的私有地图仅可查看')
    }
  }
  const listContributions = db.prepare(`
    SELECT c.id, c.author_id AS authorId, u.username AS author, c.body, c.url, c.created_at AS createdAt,
      c.parent_id AS parentId,
      (SELECT count(*) FROM contribution_likes l WHERE l.contribution_id = c.id) AS likes,
      EXISTS(SELECT 1 FROM contribution_likes l WHERE l.contribution_id = c.id AND l.user_id = ?) AS liked
    FROM contributions c JOIN users u ON u.id = c.author_id
    WHERE c.map_id = ? AND c.node_id = ? ORDER BY c.created_at DESC, c.id
  `)
  function authorizeNode(req) {
    const map = accessibleMap(req)
    if (!db.prepare('SELECT id FROM nodes WHERE map_id = ? AND id = ?').get(map.id, req.params.nodeId)) {
      throw new RequestError(404, '该节点不存在')
    }
    return map
  }

  app.get('/api/session', (req, res) => res.json(req.user ?? null))
  app.post('/api/users', async (req, res) => {
    const username = readText(req.body?.username, 32, '用户名', true)
    const password = req.body?.password
    if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
      throw new RequestError(400, '密码长度应为 8–128 个字符')
    }
    const salt = randomBytes(16).toString('hex')
    const hash = await derive(password, salt, 64)
    const user = { id: randomUUID(), username, role: 'user' }
    const result = db.prepare('INSERT INTO users (id, username, password_hash) VALUES (?, ?, ?) ON CONFLICT(username) DO NOTHING')
      .run(user.id, username, salt + ':' + hash.toString('hex'))
    if (!result.changes) throw new RequestError(409, '该用户名已注册')
    startSession(req, res, user)
    res.status(201).json(user)
  })
  app.post('/api/sessions', async (req, res) => {
    const username = readText(req.body?.username, 32, '用户名', true)
    const password = req.body?.password
    if (typeof password !== 'string' || !password.length || password.length > 128) {
      throw new RequestError(401, '用户名或密码错误')
    }
    const user = db.prepare('SELECT * FROM users WHERE username = ?').get(username)
    const [salt, expected] = (user?.password_hash ?? '').split(':')
    const hash = await derive(password, salt ?? '0'.repeat(32), 64)
    if (!user || !timingSafeEqual(hash, Buffer.from(expected, 'hex'))) {
      throw new RequestError(401, '用户名或密码错误')
    }
    startSession(req, res, user)
    res.json(asUser(user))
  })
  app.delete('/api/session', (req, res) => {
    if (req.sessionHash) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(req.sessionHash)
    res.clearCookie(cookieName, cookieOptions(req)).status(204).end()
  })

  app.get('/api/maps', (req, res) => {
    const mine = req.query.scope === 'mine'
    const all = req.query.scope === 'all'
    if (all && requireUser(req).role !== 'admin') throw new RequestError(403, '仅管理员可以查看全部地图')
    const condition = all ? '1 = 1' : mine ? 'm.owner_id = ?' : "m.visibility = 'public'"
    const args = mine ? [requireUser(req).id] : []
    res.json(db.prepare(`
      SELECT m.id, m.title, m.owner_id AS ownerId, m.visibility, m.taken_down AS takenDown,
        COALESCE(u.username, 'MarineFrame') AS author
      FROM maps m LEFT JOIN users u ON u.id = m.owner_id
      WHERE ${condition} ORDER BY m.owner_id IS NOT NULL, m.title
    `).all(...args).map((map) => ({ ...map, takenDown: Boolean(map.takenDown) })))
  })
  app.get('/api/maps/search-catalog', (_req, res) => {
    const maps = db.prepare("SELECT id, title, owner_id AS ownerId FROM maps WHERE visibility = 'public' ORDER BY owner_id IS NOT NULL, title").all()
    res.json(maps.map((map) => ({ ...map, nodes: getNodes(db, map.id) })))
  })
  app.post('/api/maps', (req, res) => {
    const user = requireUser(req)
    const map = parseMap(req.body)
    const id = randomUUID()
    saveMap(db, id, user.id, map)
    res.status(201).json({ id, title: map.title, ownerId: user.id, visibility: 'private', takenDown: false, author: user.username })
  })
  app.get('/api/maps/:id', (req, res) => {
    const map = accessibleMap(req)
    const overview = overviewMaps.find(({ id }) => id === map.id)
    const nodes = getNodes(db, map.id)
    addLearningLinks(map.id, nodes)
    if (overview) {
      const publicMap = db.prepare("SELECT title FROM maps WHERE id = ? AND visibility = 'public'")
      for (const node of nodes) {
        const target = overview.nodes.find(({ id }) => id === node.id)?.mapId
        const entry = target && publicMap.get(target)
        if (entry) node.linkedMap = { id: target, title: entry.title }
      }
    }
    const author = map.owner_id
      ? db.prepare('SELECT username FROM users WHERE id = ?').get(map.owner_id).username
      : 'MarineFrame'
    res.json({ id: map.id, title: map.title, ownerId: map.owner_id, visibility: map.visibility, takenDown: Boolean(map.taken_down), author, nodes })
  })
  app.patch('/api/maps/:id/visibility', (req, res) => {
    const user = requireUser(req)
    const map = accessibleMap(req)
    if (map.owner_id !== user.id) throw new RequestError(403, '只有地图所有者可以修改可见性')
    const visibility = req.body?.visibility
    if (visibility !== 'public' && visibility !== 'private') throw new RequestError(400, '可见性无效')
    const result = db.prepare("UPDATE maps SET visibility = ? WHERE id = ? AND (taken_down = 0 OR ? = 'private')")
      .run(visibility, map.id, visibility)
    if (!result.changes) throw new RequestError(403, '地图已下架，解除下架后才能公开')
    res.json({ visibility })
  })
  function managedMap(req) {
    if (requireUser(req).role !== 'admin') throw new RequestError(403, '仅管理员可以管理地图')
    return accessibleMap(req)
  }
  app.patch('/api/maps/:id', (req, res) => {
    const map = managedMap(req)
    const title = readText(req.body?.title, 100, '地图标题', true)
    const visibility = req.body?.visibility ?? map.visibility
    if (visibility !== 'public' && visibility !== 'private') throw new RequestError(400, '可见性无效')
    if (map.owner_id === null && visibility === 'private') throw new RequestError(403, '内置地图须保持公开')
    if (map.visibility === 'private' && visibility === 'public') {
      throw new RequestError(403, '私有地图由所有者通过「我的地图」公开')
    }
    const updated = db.prepare(`
      UPDATE maps SET title = ?,
        taken_down = CASE WHEN visibility = 'public' AND ? = 'private' THEN 1 ELSE taken_down END,
        visibility = COALESCE(?, visibility)
      WHERE id = ? AND (? IS NULL OR ? = 'private' OR visibility = 'public')
      RETURNING title, visibility, taken_down
    `).get(title, req.body?.visibility ?? null, req.body?.visibility ?? null, map.id, req.body?.visibility ?? null, visibility)
    if (!updated) throw new RequestError(403, '私有地图由所有者通过「我的地图」公开')
    res.json({ title: updated.title, visibility: updated.visibility, takenDown: Boolean(updated.taken_down) })
  })
  app.delete('/api/maps/:id/takedown', (req, res) => {
    const map = managedMap(req)
    db.prepare('UPDATE maps SET taken_down = 0 WHERE id = ?').run(map.id)
    res.json({ takenDown: false })
  })
  app.delete('/api/maps/:id', (req, res) => {
    const map = managedMap(req)
    if (map.owner_id === null) throw new RequestError(403, '内置地图是系统入口')
    deleteMap(db, map.id)
    res.status(204).end()
  })

  const notePath = '/api/maps/:id/nodes/:nodeId/contributions'
  app.get(notePath, (req, res) => {
    authorizeNode(req)
    res.json(listContributions.all(req.user?.id ?? null, req.params.id, req.params.nodeId))
  })
  app.post(notePath, (req, res) => {
    const user = requireUser(req)
    const map = authorizeNode(req)
    requireMapInteraction(map, user)
    const parentId = readText(req.body?.parentId, 200, '回复对象') || null
    if (parentId && !db.prepare(`
      SELECT 1 FROM contributions WHERE id = ? AND map_id = ? AND node_id = ? AND parent_id IS NULL
    `).get(parentId, map.id, req.params.nodeId)) throw new RequestError(400, '请选择本节点下的主评论')
    const body = readText(req.body?.body, 2000, '补充正文')
    const url = readText(req.body?.url, 2048, '资料链接')
    if (!body && !url) throw new RequestError(400, '请填写正文或资料链接')
    if (url && !['http:', 'https:'].includes(URL.parse(url)?.protocol)) {
      throw new RequestError(400, '资料链接仅支持 HTTP 或 HTTPS')
    }
    const id = randomUUID()
    const createdAt = Date.now()
    db.prepare('INSERT INTO contributions (id, map_id, node_id, author_id, body, url, created_at, parent_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, map.id, req.params.nodeId, user.id, body, url, createdAt, parentId)
    res.status(201).json({ id, authorId: user.id, author: user.username, body, url, createdAt, parentId, likes: 0, liked: 0 })
  })
  app.put('/api/contributions/:noteId/like', (req, res) => {
    const user = requireUser(req)
    const note = db.prepare('SELECT map_id FROM contributions WHERE id = ?').get(req.params.noteId)
    if (!note) throw new RequestError(404, '补充内容不存在')
    requireMapInteraction(accessibleMap(req, note.map_id), user)
    const liked = req.body?.liked
    if (typeof liked !== 'boolean') throw new RequestError(400, '点赞状态无效')
    const sql = liked
      ? 'INSERT INTO contribution_likes VALUES (?, ?) ON CONFLICT DO NOTHING'
      : 'DELETE FROM contribution_likes WHERE contribution_id = ? AND user_id = ?'
    db.prepare(sql).run(req.params.noteId, user.id)
    const { likes } = db.prepare('SELECT count(*) AS likes FROM contribution_likes WHERE contribution_id = ?').get(req.params.noteId)
    res.json({ likes, liked })
  })
  app.delete('/api/contributions/:noteId', (req, res) => {
    const user = requireUser(req)
    const note = db.prepare('SELECT * FROM contributions WHERE id = ?').get(req.params.noteId)
    if (!note) throw new RequestError(404, '补充内容不存在')
    const map = accessibleMap(req, note.map_id)
    const canModerate = user.role === 'admin' && (map.visibility === 'public' || map.taken_down === 1)
    if (!canModerate) requireMapInteraction(map, user)
    if (note.author_id !== user.id && !canModerate) throw new RequestError(403, '只有作者可以删除补充')
    db.prepare('DELETE FROM contributions WHERE id = ?').run(note.id)
    res.status(204).end()
  })
  app.use('/api', (_req, _res, next) => next(new RequestError(404, '接口不存在')))
  app.use('/api', (error, _req, res, _next) => {
    if (error instanceof RequestError) return res.status(error.status).json({ message: error.message })
    if (error.type === 'entity.too.large') return res.status(413).json({ message: 'JSON 文件不能超过 1 MB' })
    if (error.type === 'entity.parse.failed') return res.status(400).json({ message: 'JSON 格式无效' })
    console.error(error)
    res.status(500).json({ message: '处理请求时出现错误' })
  })
  return { app, db }
}
