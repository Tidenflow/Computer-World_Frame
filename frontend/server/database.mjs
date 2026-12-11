import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { parseMap } from './maps.mjs'
import { overviewMaps } from './overview-maps.mjs'

export function openDatabase(filename) {
  const db = new DatabaseSync(filename)
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 3000;
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin'))
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS maps (
      id TEXT PRIMARY KEY, owner_id TEXT REFERENCES users(id), title TEXT NOT NULL,
      visibility TEXT NOT NULL CHECK (visibility IN ('public', 'private')),
      CHECK (owner_id IS NOT NULL OR visibility = 'public')
    );
    CREATE TABLE IF NOT EXISTS nodes (
      map_id TEXT NOT NULL REFERENCES maps(id), id TEXT NOT NULL, title TEXT NOT NULL,
      description TEXT NOT NULL, category TEXT NOT NULL, aliases TEXT NOT NULL, tags TEXT NOT NULL,
      PRIMARY KEY (map_id, id)
    );
    CREATE TABLE IF NOT EXISTS edges (
      map_id TEXT NOT NULL, from_id TEXT NOT NULL, to_id TEXT NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN ('parent', 'dependency')),
      PRIMARY KEY (map_id, from_id, to_id, kind),
      FOREIGN KEY (map_id, from_id) REFERENCES nodes(map_id, id),
      FOREIGN KEY (map_id, to_id) REFERENCES nodes(map_id, id)
    );
    CREATE TABLE IF NOT EXISTS contributions (
      id TEXT PRIMARY KEY, map_id TEXT NOT NULL, node_id TEXT NOT NULL,
      author_id TEXT NOT NULL REFERENCES users(id), body TEXT NOT NULL, url TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      CHECK (length(body) > 0 OR length(url) > 0),
      FOREIGN KEY (map_id, node_id) REFERENCES nodes(map_id, id)
    );
    CREATE INDEX IF NOT EXISTS contributions_by_node ON contributions(map_id, node_id, created_at);
  `)
  if (!db.prepare('PRAGMA table_info(users)').all().some(({ name }) => name === 'role')) {
    db.exec("ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin'))")
  }
  if (!db.prepare('PRAGMA table_info(contributions)').all().some(({ name }) => name === 'parent_id')) {
    db.exec('ALTER TABLE contributions ADD COLUMN parent_id TEXT REFERENCES contributions(id) ON DELETE CASCADE')
  }
  db.exec(`
    CREATE TABLE IF NOT EXISTS deleted_maps (id TEXT PRIMARY KEY);
    CREATE TABLE IF NOT EXISTS contribution_likes (
      contribution_id TEXT NOT NULL REFERENCES contributions(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id),
      PRIMARY KEY (contribution_id, user_id)
    );
  `)
  if (!db.prepare('PRAGMA table_info(maps)').all().some(({ name }) => name === 'taken_down')) {
    db.exec("ALTER TABLE maps ADD COLUMN taken_down INTEGER NOT NULL DEFAULT 0 CHECK (taken_down IN (0, 1) AND (taken_down = 0 OR visibility = 'private'))")
  }
  if (!db.prepare('SELECT id FROM maps WHERE id = ?').get('shipbuilding')) {
    const sample = JSON.parse(readFileSync(new URL('./shipbuilding.json', import.meta.url), 'utf8'))
    saveMap(db, 'shipbuilding', null, parseMap(sample))
  }
  const findMap = db.prepare('SELECT id FROM maps WHERE id = ?')
  for (const overview of overviewMaps) {
    if (!findMap.get(overview.id)) saveMap(db, overview.id, null, parseMap({ version: 1, ...overview }))
  }
  return db
}

export function saveMap(db, id, ownerId, data) {
  const insertMap = db.prepare('INSERT INTO maps (id, owner_id, title, visibility) VALUES (?, ?, ?, ?)')
  const insertNode = db.prepare('INSERT INTO nodes VALUES (?, ?, ?, ?, ?, ?, ?)')
  const insertEdge = db.prepare('INSERT INTO edges VALUES (?, ?, ?, ?)')
  db.exec('SAVEPOINT import_map')
  try {
    insertMap.run(id, ownerId, data.title, ownerId ? 'private' : 'public')
    for (const node of data.nodes) {
      insertNode.run(id, node.id, node.title, node.description, node.category, JSON.stringify(node.aliases), JSON.stringify(node.tags))
    }
    for (const node of data.nodes) {
      if (node.parentId) insertEdge.run(id, node.id, node.parentId, 'parent')
      for (const dependency of node.deps) insertEdge.run(id, node.id, dependency, 'dependency')
    }
    db.exec('RELEASE import_map')
  } catch (error) {
    db.exec('ROLLBACK TO import_map; RELEASE import_map')
    throw error
  }
}

export function deleteMap(db, mapId) {
  db.exec('SAVEPOINT delete_map')
  try {
    db.prepare('DELETE FROM contributions WHERE map_id = ?').run(mapId)
    db.prepare('DELETE FROM edges WHERE map_id = ?').run(mapId)
    db.prepare('DELETE FROM nodes WHERE map_id = ?').run(mapId)
    db.prepare('DELETE FROM maps WHERE id = ?').run(mapId)
    db.prepare('INSERT INTO deleted_maps (id) VALUES (?) ON CONFLICT DO NOTHING').run(mapId)
    db.exec('RELEASE delete_map')
  } catch (error) {
    db.exec('ROLLBACK TO delete_map; RELEASE delete_map')
    throw error
  }
}

export function getNodes(db, mapId) {
  const nodes = db.prepare('SELECT id, title, description, category, aliases, tags FROM nodes WHERE map_id = ? ORDER BY rowid').all(mapId)
  const byId = new Map(nodes.map((row) => [row.id, {
    ...row, domain: 'theory', aliases: JSON.parse(row.aliases), tags: JSON.parse(row.tags), deps: [],
  }]))
  for (const edge of db.prepare('SELECT from_id, to_id, kind FROM edges WHERE map_id = ?').all(mapId)) {
    const node = byId.get(edge.from_id)
    if (edge.kind === 'parent') node.parentId = edge.to_id
    else node.deps.push(edge.to_id)
  }
  return [...byId.values()]
}
