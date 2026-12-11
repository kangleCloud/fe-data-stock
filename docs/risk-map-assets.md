# 风控地图资产

| 层级 | 运行时资产 | 来源、版本和许可 |
| --- | --- | --- |
| 大屏主地图 | 中国省界、国界、轻量世界背景及世界交互边界 | [主地图许可](../public/maps/risk-dashboard/LICENSES.md) |
| 本地回退 | geoBoundaries 中国省份和 Natural Earth 1:110m 国家边界 | [回退许可](../public/maps/risk-v1/LICENSES.md) · [回退清单](../public/maps/risk-v1/manifest.json) |
| 地域细分 | OCHA HDX 的中国地级市和 Natural Earth 1:10m 的境外一级行政区 | [细分许可](../public/maps/risk-detail-v2/LICENSES.md) · [细分清单](../public/maps/risk-detail-v2/manifest.json) |

中国视图使用经映射的省级 `adcode` 和独立国界描边。世界背景与交互边界由同一来源按不同精度简化，世界交互资源在使用时加载。维护者可在前端仓库执行 `python3 scripts/build-risk-dashboard-maps.py --check`，按同一工作区 `map-resources/` 的原始资产校验主地图派生文件。来源和哈希以许可证、清单和运行时配置为准。 [生成脚本](../scripts/build-risk-dashboard-maps.py) · [主地图运行时配置](../src/data/riskMapAssets.json)

## 编码和统计

- 地图按显式编码映射匹配地域统计。世界视图将已知大陆省份累计至中国，香港、澳门和台湾分别按现有编码展示。缺少可靠编码的地图要素保留轮廓，缺少边界的统计保留在文字明细。超出 JavaScript 安全整数的计数仍按十进制精确处理。
- 中国地级市编码通过行政字典核验，境外一级行政区通过父级国家和可核验的区划代码匹配。语言标签独立于行政代码。未核验的地名或轮廓不承担统计归属。 [中国城市字典](../src/data/geoAdministrativeCities.json) · [细分运行时配置](../src/data/riskDetailAssets.json)
- 飞线和热力使用地域代表点。代表点生成器优先取主要多边形面积质心，并验证其位于面内。地图上的服务器入口坐标由配置给出。 [代表点生成器](../scripts/build-risk-centers.py) · [代表点资产](../src/data/risk-region-centers.json)

## 本地加载

主地图和细分从随应用交付的本地静态目录加载。加载器核对 SHA256、几何及编码，在视图切换或卸载时丢弃失效请求。MapLibre 样式仅包含本地背景，不依赖外部瓦片、字形或精灵。使用资产前核对对应许可证和署名。 [地图页面行为](risk-dashboard.md)
