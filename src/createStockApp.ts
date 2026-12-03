import { provideGlobalConfig } from "element-plus";
import zhCn from "element-plus/es/locale/lang/zh-cn";
import "dayjs/locale/zh-cn";
import { createApp } from "vue";

import App from "@/App.vue";

export function createStockApp() {
  const app = createApp(App);
  provideGlobalConfig({ locale: zhCn }, app, true);
  return app;
}
