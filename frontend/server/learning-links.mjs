import { resourceLinks } from './study-content.mjs'

const references = {
  naval: ['MIT OCW｜船舶建筑原理', 'https://ocw.mit.edu/courses/2-700-principles-of-naval-architecture-fall-2014/'],
  stability: ['IMO｜船舶设计与稳性', resourceLinks.imo],
  structure: ['IACS｜船舶共同结构规范', resourceLinks.iacs],
  load: ['IMO｜国际载重线公约', 'https://www.imo.org/en/OurWork/Safety/Pages/LoadLines.aspx'],
  ballast: ['IMO｜压载水管理', 'https://www.imo.org/en/OurWork/Environment/Pages/BallastWaterManagement.aspx'],
  fire: ['IMO｜船舶防火', 'https://www.imo.org/en/OurWork/Safety/Pages/FireProtection-default.aspx'],
  test: ['ITTC｜船模试验与技术资料', 'https://www.ittc.info/'],
  cad: ['FreeCAD｜参数化建模与工程图', 'https://www.freecad.org/features.php'],
  cfd: ['OpenFOAM｜流体仿真用户指南', 'https://doc.cfd.direct/openfoam/user-guide-v13'],
  step: ['NIST｜STEP 文件分析与检查', 'https://www.nist.gov/services-resources/software/step-file-analyzer-and-viewer'],
  ifc: ['IfcOpenShell｜IFC 文档', 'https://docs.ifcopenshell.org/'],
  bom: ['Odoo｜物料清单配置', 'https://www.odoo.com/documentation/19.0/applications/inventory_and_mrp/manufacturing/basic_setup/bill_configuration.html'],
  plm: ['Odoo｜产品生命周期管理', 'https://www.odoo.com/documentation/19.0/applications/inventory_and_mrp/plm.html'],
  shop: ['Odoo｜车间工单执行', 'https://www.odoo.com/documentation/19.0/applications/inventory_and_mrp/manufacturing/shop_floor.html'],
  quality: ['Odoo｜质量检查与告警', 'https://www.odoo.com/documentation/19.0/applications/inventory_and_mrp/quality.html'],
  weld: ['TWI｜焊接变形的类型与成因', 'https://www.twi-global.com/technical-knowledge/job-knowledge/distortion-types-and-causes-033'],
  isa: ['ISA｜ISA-95 企业与制造系统集成', resourceLinks.isa],
  opc: ['OPC Foundation｜OPC UA 的 ISA-95 信息模型', 'https://reference.opcfoundation.org/ISA-95/v100/docs/5'],
  twin: ['NIST｜数字孪生研究与资源', 'https://www.nist.gov/digital-twins'],
  backup: ['SQLite｜在线备份文档', 'https://www.sqlite.org/backup.html'],
}

const mapReferences = {
  'ship-knowledge': { overview: 'naval', hull: 'structure', performance: 'stability', 'performance-1': 'load', 'performance-3': 'test', general: 'naval', building: 'structure', 'building-2': 'weld', systems: 'naval', 'systems-2': 'ballast' },
  'industrial-software': { overview: 'isa', cad: 'cad', 'cad-3': 'step', cae: 'cfd', 'cae-2': 'structure', 'cae-3': 'test', plm: 'plm', 'plm-1': 'bom', mes: 'shop', 'mes-3': 'quality', integration: 'isa', 'integration-2': 'twin', 'integration-3': 'backup' },
  shipbuilding: { root: 'structure', hull: 'structure', design: 'cad', prep: 'shop', 'study-1-2': 'weld', 'study-2': 'cad', 'study-3': 'shop', 'study-4': 'shop', 'study-4-2': 'weld', 'study-5': 'quality' },
  'demo-hull-cad': { root: 'cad', review: 'structure', 'study-4': 'structure', 'study-5': 'step' },
  'demo-bom-plm': { root: 'plm', design: 'bom', manufacturing: 'bom', 'study-2': 'bom', 'study-3': 'bom', 'study-5-3': 'isa' },
  'demo-shopfloor-mes': { root: 'shop', closure: 'quality', 'study-3-2': 'weld', 'study-4': 'quality', 'study-5-3': 'isa' },
  'demo-resistance-cae': { root: 'test', cfd: 'cfd' },
  'demo-piping-draft': { root: 'structure', schema: 'ballast', arrange: 'cad' },
  'demo-nesting-draft': { root: 'shop', data: 'cad' },
  'demo-personal-1': { root: 'cad' },
  'demo-personal-2': { root: 'plm' },
  'demo-personal-3': { root: 'shop' },
  'demo-personal-4': { root: 'test' },
  'demo-personal-5': { root: 'structure' },
  'demo-personal-6': { root: 'shop' },
  'demo-personal-7': { root: 'isa' },
}

const termReferences = new Map([
  ['STEP', 'step'], ['IFC', 'ifc'], ['ISA-95', 'isa'], ['OPC UA', 'opc'],
  ['数字孪生', 'twin'], ['数据备份', 'backup'], ['恢复演练', 'backup'],
  ['初稳性高度', 'stability'], ['自由液面修正', 'stability'], ['复原力臂曲线', 'stability'],
  ['载重线', 'load'], ['傅汝德数', 'test'], ['推进效率', 'test'],
  ['阻力曲线', 'test'], ['压载水', 'ballast'], ['消防水', 'fire'],
  ['焊接变形', 'weld'], ['焊接与检验', 'weld'], ['板材', 'structure'], ['腐蚀裕度', 'structure'],
  ['设计物料清单（EBOM）', 'bom'], ['制造物料清单（MBOM）', 'bom'],
  ['物料清单（BOM）', 'bom'], ['EBOM', 'bom'], ['MBOM', 'bom'], ['船体 CAD 建模', 'cad'],
])

export function addLearningLinks(mapId, nodes) {
  if (!Object.hasOwn(mapReferences, mapId)) return
  const byId = new Map(nodes.map((node) => [node.id, node]))
  const sections = mapReferences[mapId]
  for (const node of nodes) {
    let key = termReferences.get(node.title)
    for (let ancestor = node; ancestor && !key; ancestor = byId.get(ancestor.parentId)) {
      if (Object.hasOwn(sections, ancestor.id)) key = sections[ancestor.id]
    }
    if (key) {
      const [title, url] = references[key]
      node.resources = [{ title, url }]
    }
  }
}
