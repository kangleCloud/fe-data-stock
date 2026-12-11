# 前端开发与部署

前端使用 Vue 3、TypeScript、Vite、Element Plus、Pinia、Vue Router 和 Axios。按业务域在 `src/api/` 和 `src/types/` 维护契约，页面放在 `src/views/`，可复用交互放在 `src/components/` 和 `src/composables/`。静态路由、后台路由映射和页面权限入口位于 `src/router/`。

## 本地联调

`pnpm dev <模块>` 启动指定入口，默认端口为 5173。`pnpm dev all` 使用三个连续端口，默认依次为管理端 5173、风控 5174、行情 5175。通过管理端入口访问另外两个路径时，Vite 代理到相应模块。端口冲突时可使用 `STOCK_DEV_PORT_BASE=15173 pnpm dev all` 改用 15173–15175。

管理端和公开接口的默认代理目标为本机 `19001` 和 `19002`。本地需要覆盖时，在 `.env.development.local` 配置以下变量。

```dotenv
VITE_API_BASE_URL=/admin/api
VITE_API_PROXY_TARGET=http://127.0.0.1:19001
VITE_OPENAPI_PROXY_TARGET=http://127.0.0.1:19002
```

## 认证和 API

管理端获取验证码后登录，按服务端返回的 Token 信息恢复会话，并读取 `/auth/info` 与 `/auth/routers`。动态路由从已有页面映射解析。页面和操作入口分别由导航权限、按钮权限控制，服务端负责最终鉴权。会话过期回登录页，权限变化时重新读取权限与路由。

业务接口的方法与 Java Controller 对齐。JSON 使用 `request`，SSE 使用 `requestStream`，两者集中在 [请求层](../src/utils/request.ts)。通用响应为 `{ code, success, msg, content }`，分页内容为 `{ list, total }`。接口路径使用相对 API 基址的写法。

## 部署检查

- 在部署目标构建需要的模块。静态服务分别托管 `dist/admin/`、`dist/stock-dashboard/` 和 `dist/risk-dashboard/`，并为每个入口的前端子路由配置回退到相应 `index.html`。
- 同源反向代理 `/admin/api/` 到管理服务，代理 `/openapi/api/` 到公开 API。公开行情 SSE 代理需保持事件流实时送达。
- 若站点根路径跳转到 `/stock-dashboard/`，核对跳转保留查询参数并使用外部可达的地址。禁止将内部服务端口暴露在浏览器跳转中。
- 验证直达模块子路由、登录后的跨模块导航、行情事件流重连及本地地图静态资源加载。敏感配置留在部署环境。

[入口及代理配置](../vite.config.ts) · [仓库开发约定](../AGENTS.md)
