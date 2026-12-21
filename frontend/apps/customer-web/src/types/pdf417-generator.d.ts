declare module "pdf417-generator" {
  export const PDF417: {
    draw(
      code: string,
      canvas: {
        width: number;
        height: number;
        getContext(type: "2d"): {
          fillStyle: string | CanvasGradient | CanvasPattern;
          scale(x: number, y: number): void;
          fillRect(x: number, y: number, w: number, h: number): void;
        } | null;
      },
      aspectratio?: number,
      ecl?: number,
      devicePixelRatio?: number,
      lineColor?: string,
    ): boolean | void;
  };
}
