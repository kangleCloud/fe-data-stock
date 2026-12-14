import { createStockApp } from "@/createStockApp";
import { permissionDirective } from "@/directives/permission";
import router from "@/router";
import { pinia } from "@/stores";
import { useThemeStore } from "@/stores/theme";
import "@/styles/index.css";
import "element-plus/theme-chalk/dark/css-vars.css";
import "@/styles/adminTheme.css";
import "@/styles/admin.css";
import "@/styles/market.css";

const app = createStockApp();

app.use(pinia);
useThemeStore(pinia);
app.use(router);
app.directive("permission", permissionDirective);
app.mount("#app");
