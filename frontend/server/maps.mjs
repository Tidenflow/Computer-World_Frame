export class RequestError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

const categories = ['fundamentals', 'technology', 'tooling', 'product', 'architecture', 'platform']
const idPattern = /^[a-zA-Z0-9_-]{1,64}$/
const invalid = (message) => { throw new RequestError(400, message) }

export function readText(value, max, label, required = false) {
  if (value === undefined && !required) return ''
  if (typeof value !== 'string' || value.length > max || (required && !value.trim())) {
    invalid(label + '格式无效或超出长度限制')
  }
  return value.trim()
}

function readList(value, max, label) {
  if (value === undefined) return []
  if (!Array.isArray(value) || value.length > max) invalid(label + '格式无效或数量过多')
  return [...new Set(value.map((item) => readText(item, 64, label, true)))]
}

function checkAcyclic(nodes, references, label) {
  const active = new Set()
  const done = new Set()
  function visit(id) {
    if (active.has(id)) invalid(label + '存在循环：' + id)
    if (done.has(id)) return
    active.add(id)
    for (const next of references(nodes.get(id))) visit(next)
    active.delete(id)
    done.add(id)
  }
  for (const id of nodes.keys()) visit(id)
}

export function parseMap(input) {
  if (!input || input.version !== 1 || !Array.isArray(input.nodes) ||
      input.nodes.length < 1 || input.nodes.length > 200) {
    invalid('需要 version 为 1 的 Map，节点数量应为 1–200')
  }
  const title = readText(input.title, 100, '地图标题', true)
  const nodes = new Map()
  for (const item of input.nodes) {
    if (!item || typeof item.id !== 'string' || !idPattern.test(item.id)) invalid('节点编号无效')
    if (nodes.has(item.id)) invalid('节点编号重复：' + item.id)
    const category = item.category ?? 'fundamentals'
    if (!categories.includes(category)) invalid('节点分类无效：' + item.id)
    nodes.set(item.id, {
      id: item.id,
      title: readText(item.title, 80, '节点标题', true),
      description: readText(item.description, 3000, '节点描述'),
      category,
      aliases: readList(item.aliases, 24, '节点别名'),
      tags: readList(item.tags, 24, '节点标签'),
      parentId: item.parentId === undefined ? undefined : readText(item.parentId, 64, '上级节点', true),
      deps: readList(item.deps, 200, '前置知识'),
    })
  }
  for (const node of nodes.values()) {
    for (const id of [...node.deps, ...(node.parentId ? [node.parentId] : [])]) {
      if (!nodes.has(id)) invalid(node.id + ' 引用了不存在的节点：' + id)
    }
  }
  checkAcyclic(nodes, (node) => node.parentId ? [node.parentId] : [], '知识层级')
  checkAcyclic(nodes, (node) => node.deps, '前置关系')
  return { title, nodes: [...nodes.values()] }
}
