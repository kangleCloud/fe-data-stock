# fe-data-stock 开发约定

## 找到受影响的入口

本仓库使用 Vite、Vue 3、TypeScript、Element Plus、Pinia、Vue Router 和 Axios。沿用现有技术栈及按需引入方式。

| 入口 | 范围 | 界面修改时查阅 |
| --- | --- | --- |
| `admin` | 登录、管理页面、量化、持仓和监控配置 | [管理端规范](design-system/vita-stock-admin/MASTER.md) |
| `stock-dashboard` | 公开行情、个股和 ETF 监控 | [行情大屏](design-system/vita-stock-admin/pages/market-dashboard.md) |
| `risk-dashboard` | 受权限保护的系统访问与安全态势 | [风控大屏](design-system/vita-stock-admin/pages/access-security-center.md) |

从相关页面、组件和测试入手。跨仓库变更与 `be-data-stock` 对齐接口、路由、权限和样例，浏览器只访问管理或公开 API。说明受影响的入口、已验证的行为和仍需联调的部分。保留已有修改，提交时使用 Conventional Commits，未经要求不提交或部署。

## 编码约定

- 使用 `<script setup lang="ts">` 和 Composition API，保持 TypeScript 严格检查。公共结构显式定义类型，使用 `@/` 导入 `src/`。
- 页面放在 `src/views/`。组件用 PascalCase，组合函数用 `useXxx`，变量与函数用 camelCase，常量用 UPPER_SNAKE_CASE。业务计算移出模板，Pinia 管理跨页状态，临时表单和筛选就近维护。
- 复用已有权限、状态和配置，在实际操作处检查前置条件，不为假设的问题增加限制。保留数据归属、金额精度、删除及权限变更确认，处理重复提交和失败。

## 接口、路由与会话

- 在 `src/api/` 和 `src/types/` 按业务维护契约。复用[请求层](src/utils/request.ts)的唯一 Axios 实例和统一认证、错误处理。JSON 使用 `request` 解包 `CommonResult<T>`，分页用 `PageResponse<T>`。GET、POST 方法及路径、查询和请求体字段位置与 Controller 一致。SSE 使用 `requestStream`，沿用[快照重同步](src/composables/useSnapshotSse.ts)。
- [动态路由](src/router/dynamic.ts) 从受控页面映射解析后端组件，未知组件进入诊断页。保留页面与按钮权限、会话过期及权限刷新处理。桌面和移动端复用[菜单导航](src/layout/menuNavigation.ts)，系统风控在新标签页打开。
- 会话凭据仅通过[存储工具](src/utils/storage.ts)保存和恢复。私有配置、生产地址、令牌、密码及密钥不得进入仓库、日志、界面报错或测试输出。

## UI 与可访问性

- 界面只保留帮助用户理解、判断或完成操作的必要文案，删除重复说明和装饰性文字。保留标签、单位、数据口径、必要署名、风险提示、操作确认和错误原因。
- 复用现有 CSS 变量、系统字体，功能图标用 `@element-plus/icons-vue`，不引入外部字体或 Tailwind。图标按钮有可访问名称，焦点清晰，支持键盘与窄屏操作，尊重 `prefers-reduced-motion`。
- [ui-ux-pro-max](.codex/skills/ui-ux-pro-max/SKILL.md) 等第三方 Skill 仅供按需参考，不修改其说明、脚本、数据或参考文件。
- 项目 UI 设计规范在 `design-system/vita-stock-admin/` 下独立维护。管理端规范写入 `MASTER.md`，行情和风控大屏规范分别写入上表对应的页面文档。第三方建议与项目规范冲突时，以项目规范为准。

## 按影响验证

- Node.js 22+，pnpm 版本见 [package.json](package.json)。在仓库根目录用 `pnpm dev admin` 启动单入口，跨入口用 `pnpm dev all`。[代理与部署路径](docs/development.md)。
- 代码改动运行 `pnpm lint`、`pnpm test`，按受影响入口执行 `pnpm build admin`，其他模块替换命令末尾的 `admin`。构建包含 `pnpm type-check`，可单独用于开发检查。
- 请求、权限、路由和表单行为变化补相应用例。界面修改检查桌面与窄屏上的关键操作及状态。仅改文档或 Skill 时检查引用、示例与相关脚本。
