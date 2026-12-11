export const overviewMaps = [
  {
    "id": "ship-knowledge",
    "title": "船舶知识",
    "nodes": [
      {
        "id": "overview",
        "title": "船舶知识",
        "description": "从结构、建造与性能三个方向认识船舶。"
      },
      {
        "id": "hull",
        "title": "船体结构",
        "description": "认识外板、甲板、舱壁和加强构件的结构关系。",
        "parentId": "overview",
        "aliases": [
          "肋位",
          "船体"
        ],
        "mapId": "demo-hull-cad"
      },
      {
        "id": "building",
        "title": "船舶建造",
        "description": "从分段详细设计、生产准备到分段装配与检验。",
        "parentId": "overview",
        "aliases": [
          "分段",
          "装配"
        ],
        "mapId": "shipbuilding"
      },
      {
        "id": "performance",
        "title": "船舶性能",
        "description": "从船模阻力试验理解航速、尺度换算和结果比较。",
        "parentId": "overview",
        "aliases": [
          "阻力",
          "船模"
        ],
        "mapId": "demo-resistance-cae"
      }
    ]
  },
  {
    "id": "industrial-software",
    "title": "工业软件",
    "nodes": [
      {
        "id": "overview",
        "title": "工业软件",
        "description": "从设计、分析、产品数据与生产执行认识船舶工业软件。"
      },
      {
        "id": "cad",
        "title": "设计与建模（CAD）",
        "description": "管理船体三维模型，并为详细设计出图和物料整理提供数据。",
        "parentId": "overview",
        "aliases": [
          "CAD"
        ],
        "mapId": "demo-hull-cad"
      },
      {
        "id": "cae",
        "title": "工程分析（CAE）",
        "description": "利用数值计算分析船舶性能，并与试验结果对照。",
        "parentId": "overview",
        "aliases": [
          "CAE",
          "CFD"
        ],
        "mapId": "demo-resistance-cae"
      },
      {
        "id": "plm",
        "title": "物料与产品数据（PLM）",
        "description": "将设计物料关联到制造物料，并追踪设计版本和变更影响。",
        "parentId": "overview",
        "aliases": [
          "PLM",
          "BOM",
          "EBOM",
          "MBOM"
        ],
        "mapId": "demo-bom-plm"
      },
      {
        "id": "mes",
        "title": "制造执行（MES）",
        "description": "将生产计划落实为工单，跟踪报工、异常和质量记录。",
        "parentId": "overview",
        "aliases": [
          "MES",
          "工单"
        ],
        "mapId": "demo-shopfloor-mes"
      }
    ]
  }
]
