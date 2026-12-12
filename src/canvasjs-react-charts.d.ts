/*
 * Minimal typings for the untyped official CanvasJS React wrapper.
 * The wrapper is a class component that mounts a CanvasJS chart into a div;
 * option objects are plain CanvasJS option dictionaries.
 */
declare module "@canvasjs/react-charts" {
  import type { ComponentType, CSSProperties } from "react";

  export interface CanvasJSChartProps {
    options?: Record<string, unknown>;
    containerProps?: CSSProperties & Record<string, unknown>;
    onRef?: (chart: unknown) => void;
  }

  const CanvasJSReact: {
    CanvasJS: Record<string, unknown>;
    CanvasJSChart: ComponentType<CanvasJSChartProps>;
  };

  export default CanvasJSReact;
}
