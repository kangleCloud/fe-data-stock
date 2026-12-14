import { BarChart, PieChart, LineChart, TreemapChart, MapChart, LinesChart, ScatterChart } from "echarts/charts";
import {
  AriaComponent,
  GridComponent,
  LegendComponent,
  GeoComponent,
  MarkLineComponent,
  TooltipComponent,
  VisualMapComponent,
} from "echarts/components";
import * as echarts from "echarts/core";
import { CanvasRenderer } from "echarts/renderers";

echarts.use([
  BarChart,
  PieChart,
  LineChart,
  TreemapChart,
  MapChart,
  LinesChart,
  ScatterChart,
  TooltipComponent,
  GridComponent,
  LegendComponent,
  GeoComponent,
  MarkLineComponent,
  VisualMapComponent,
  AriaComponent,
  CanvasRenderer,
]);

export { echarts };
