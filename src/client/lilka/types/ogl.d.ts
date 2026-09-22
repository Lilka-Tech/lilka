declare module 'ogl' {
  export class Renderer {
    [key: string]: any;
    gl: WebGLRenderingContext | WebGL2RenderingContext;
    constructor(options?: Record<string, any>);
    setSize(width: number, height: number): void;
    render(options: Record<string, any>): void;
  }

  export class Program {
    [key: string]: any;
    uniforms: Record<string, { value: any }>;
    constructor(gl: WebGLRenderingContext | WebGL2RenderingContext, options: Record<string, any>);
  }

  export class Geometry {
    [key: string]: any;
    attributes: Record<string, any>;
    constructor(gl: WebGLRenderingContext | WebGL2RenderingContext, options?: Record<string, any>);
  }

  export class Mesh {
    [key: string]: any;
    constructor(gl: WebGLRenderingContext | WebGL2RenderingContext, options?: Record<string, any>);
  }

  export class Camera {
    [key: string]: any;
    projectionMatrix: { data: Float32Array };
    position: { set(x: number, y: number, z: number): void };
    constructor(gl: WebGLRenderingContext | WebGL2RenderingContext, options?: Record<string, any>);
  }

  export class Color {
    [key: string]: any;
    r: number;
    g: number;
    b: number;
    constructor(...args: any[]);
  }

  export class Triangle extends Geometry {
    constructor(gl: WebGLRenderingContext | WebGL2RenderingContext, options?: Record<string, any>);
  }
}
