# 管理端设计规范

适用于 `admin` 入口，包括风控服务器配置。独立大屏分别查阅[公开行情](pages/market-dashboard.md)和[系统风控](pages/access-security-center.md)。

## 视觉与交互

- 复用[基础样式](../../src/styles/index.css)和[管理端主题](../../src/styles/adminTheme.css)中的背景、面板、主色、文本层级、圆角和阴影。沿用系统字体与 Element Plus 组件。状态同时提供文字或图标，普通文字对比度至少 4.5∶1，大字与必要的交互图形至少 3∶1。
- 控件提供可识别的悬停、焦点、操作中和禁用反馈，悬停时布局保持稳定。遵循[界面文案和可访问性约定](../../AGENTS.md#ui-与可访问性)。
- 表单使用关联标签，错误提示靠近对应字段，失败时保留可修正的输入。删除和权限变更明确说明对象及后果，提交中防止重复操作。抽屉和弹窗支持键盘操作，关闭后焦点返回触发位置。

## 外观与登录

- 登录页右上角和后台头像左侧复用[外观设置](../../src/components/admin/ThemeSwitch.vue)。默认跟随系统，也可固定浅色或深色。偏好保存在本机浏览器的 `vita-stock-admin:theme`，在管理端标签页间同步，退出后保留。独立大屏和公共入口保持原主题。
- 登录页使用居中单卡，最大宽度 420px、圆角 16px，窄屏两侧留白 16px。品牌和标题置于表单上方，输入框与登录按钮高 44px。验证码与输入框同行，失败时原位重试。保留安全提示和页底备案链接。
- 页面、卡片、正文和次要文字分别使用 `--color-background`、`--color-surface`、`--color-text` 和 `--color-text-secondary`。主色背景搭配 `--color-on-primary`。主题在管理端文档根节点生效，弹窗、下拉菜单和抽屉沿用同一组 Element Plus 变量。
- [管理端图表](../../src/charts/adminColors.ts)按当前配色更新轴线、标签、图例与提示框。证券涨红跌绿，金额保留正负号。切换主题时保持路由、表单、验证码、查询条件和分页，直接更新样式及图表选项，不重新加载数据。

## 管理端列表

- 按「标题与主操作、筛选、表格、分页」排列。复用[列表样式](../../src/styles/admin.css)中的 `.admin-page-heading`、`.admin-list-panel` 和 `.admin-filter-form`。总数只显示一次，保留单位、来源和状态原因。
- 筛选只经表单提交，重置使用独立按钮。点击与回车各触发一次查询，中文输入法选词时避免误提交。加载、空结果和失败分别反馈。
- Element Plus 表格使用 `.admin-table`、`flexible`、`scrollbar-always-on` 和 `:scrollbar-tabindex="0"`，给表格区域命名并按内容设置列宽。原生表格使用 [AdminTableScroll](../../src/components/admin/AdminTableScroll.vue)。只在列溢出时常显一条底部横向滚动条，页面保持自然纵向滚动。
- 金额、比例和数量右对齐，长说明可换行。小于 768px 时解除挤占内容的双侧固定列，操作列留在表尾。键盘和触屏都能到达最后一列。
- 分页放在滚动区外。已有条数选择和跳页的列表复用 [AdminPagination](../../src/components/admin/AdminPagination.vue)，窄屏先显示翻页导航，其他控件可换行。

布局改动可用 375、768、1024、1440px 检查断点。关注长文本、固定导航和抽屉是否遮挡内容或键盘焦点。
