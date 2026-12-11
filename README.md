# fe-data-stock

证券数据平台的 Vue 前端。公开行情与登录后的管理端、系统访问风控分别构建。前端通过 `be-data-stock` 提供的管理或公开 API 读取数据。

| 模块 | 路径 | 用途 |
| --- | --- | --- |
| `stock-dashboard` | `/stock-dashboard/` | 市场总览、个股和 ETF 行情 |
| `admin` | `/admin/` | 量化研究、持仓、证券资料、监控配置、用户和授权 |
| `risk-dashboard` | `/risk-dashboard/` | 系统访问统计、地域地图、采集状态 |

## 快速开始

使用 Node.js 22 或更高版本及 [package.json](package.json) 声明的 pnpm 版本。

```bash
pnpm install
pnpm dev admin
```

单模块开发从 `http://127.0.0.1:5173/admin/` 进入。跨模块联调使用 `pnpm dev all`，由管理端入口代理另外两个模块，保留同源登录和导航。代理配置、端口映射和静态部署见 [前端开发与部署](docs/development.md)。

## 开发检查

```bash
pnpm lint
pnpm type-check
pnpm test
pnpm build:prod admin
```

把最后一个参数替换为 `stock-dashboard` 或 `risk-dashboard` 可分别构建两个大屏。生产产物位于 `dist/<模块>/`。

## 文档入口

- [前端文档索引](docs/README.md)
- [管理端设计规范](design-system/vita-stock-admin/MASTER.md)
- [编码与接口约定](AGENTS.md)
- [项目文档总览](../docs/README.md)
