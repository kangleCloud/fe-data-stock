# 系统访问与安全态势中心

管理端的系统风控入口打开独立的 `/risk-dashboard/`。查看要求 `system:risk:view`，异常明细还要求 `system:risk:exception:view`。页面按北京时间查询访问趋势、请求类型、HTTP 状态、接口与来源明细及地域排行。4xx、5xx 占比以筛选范围内的请求总量为分母。权限失效时停止读取受保护数据。

## QPS 与地图

- 每分钟请求 QPS 由单独接口读取，与历史日期筛选和入库进度独立。显示整数 QPS、采样时点及覆盖状态。确认的空闲分钟显示零，缺失分钟显示 `—`。
- 大屏使用 MapLibre 和 L7 渲染本地地图，支持中国／世界和 2D／3D 切换。鼠标拖动、双指缩放、按钮、方向键和加减键可以移动视图。宽屏可直接用滚轮缩放，紧凑窗口需要 Ctrl 或 ⌘ 加滚轮。
- 飞线从可定位的地域代表点指向配置且可定位的地图入口。代表点用于展示地域汇聚。点选已核验编码后可查询省内城市或国家／地区一级行政区，未知值、内部请求及未定位区域保留文字说明。长整型计数保留十进制精度。
- WebGL 不可用时降级为二维视图。地图数据读取失败时仍可查看文字统计及排行。减少动态效果时关闭飞线动画。 [风控页面规范](../design-system/vita-stock-admin/pages/access-security-center.md) · [风控地图资产](risk-map-assets.md)

## 监控配置

从动态菜单进入风控服务器配置。查看要求 `system:risk:view` 和 `system:risk:config:view`，修改还要求 `system:risk:config:update`。配置包括 Nginx 入口对应的地图代理、服务器采集目标、配置同步和最新资源样本。地图地址可由服务端通过高德定位或手工录入经纬度及坐标系。采集目标可通过本地或 SSH 方式采集资源。 [配置 API](../src/api/riskMonitor.ts)

[访问与监控数据契约](../../docs/risk-monitor-v1-contract.md)
