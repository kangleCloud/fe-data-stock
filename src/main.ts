import { createStockApp } from "@/createStockApp";
import { permissionDirective } from "@/directives/permission";
import router from "@/router";
import { pinia } from "@/stores";
import "@/styles/index.css";
import "@/styles/admin.css";
import "@/styles/market.css";

const app = createStockApp();

app.use(pinia);
app.use(router);
app.directive("permission", permissionDirective);
app.mount("#app");
