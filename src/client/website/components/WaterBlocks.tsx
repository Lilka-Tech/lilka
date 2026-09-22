// @ts-nocheck

import { Mesh, Program, Renderer, Triangle } from 'ogl';
import { useEffect, useRef, useState } from 'react';
import { canUseWebGL } from '../lib/canUseWebGL';

/**
 * Hero scene — translucent glass cubes resting on calm water, rendered in WebGL (ogl).
 *
 * A single full-screen fragment shader raymarches three rounded glass boxes over a still water
 * plane: refraction through the glass, a fresnel rim, and a soft mirror reflection on the water.
 * Dark blue palette to match the app. It is decorative and capped (DPR + target FPS) to stay light.
 * Reduced-motion or no-WebGL visitors get a matching static SVG (public/assets/hero-water-blocks.svg).
 */

const vertex = `#version 300 es
precision highp float;
in vec2 position;
void main() { gl_Position = vec4(position, 0.0, 1.0); }
`;

const fragment = `#version 300 es
precision highp float;
uniform float uTime;
uniform vec2 uResolution;
out vec4 fragColor;

// Sky / backdrop: dark navy with a faint blue lift near the top.
vec3 sky(vec3 rd) {
  float t = clamp(rd.y * 0.5 + 0.5, 0.0, 1.0);
  vec3 top = vec3(0.05, 0.10, 0.20);
  vec3 bottom = vec3(0.03, 0.05, 0.10);
  vec3 col = mix(bottom, top, t);
  // soft glow high up
  col += vec3(0.0, 0.28, 0.55) * pow(clamp(rd.y, 0.0, 1.0), 3.0) * 0.35;
  return col;
}

// Rounded box SDF.
float sdBox(vec3 p, vec3 b, float r) {
  vec3 q = abs(p) - b;
  return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0) - r;
}

// Scene: three boxes sitting on the waterline (y = 0), plus the water plane.
// Returns distance; sets matId (1 = glass, 2 = water).
float map(vec3 p, out int matId) {
  float d = 1e9;
  matId = 0;

  // three glass prisms of different heights, standing on the water
  vec3 p1 = p - vec3(-1.15, 0.75, 0.0);
  float b1 = sdBox(p1, vec3(0.42, 0.75, 0.42), 0.04);
  vec3 p2 = p - vec3(0.0, 1.15, -0.3);
  float b2 = sdBox(p2, vec3(0.5, 1.15, 0.5), 0.04);
  vec3 p3 = p - vec3(1.2, 0.6, 0.15);
  float b3 = sdBox(p3, vec3(0.45, 0.6, 0.45), 0.04);
  float glass = min(b1, min(b2, b3));
  if (glass < d) { d = glass; matId = 1; }

  // water plane at y = 0 with gentle ripples
  float ripple = sin(p.x * 3.0 + uTime * 0.6) * 0.012 + sin(p.z * 2.4 - uTime * 0.4) * 0.012;
  float water = p.y - ripple;
  if (water < d) { d = water; matId = 2; }
  return d;
}

vec3 calcNormal(vec3 p) {
  vec2 e = vec2(0.001, 0.0);
  int m;
  return normalize(vec3(
    map(p + e.xyy, m) - map(p - e.xyy, m),
    map(p + e.yxy, m) - map(p - e.yxy, m),
    map(p + e.yyx, m) - map(p - e.yyx, m)
  ));
}

float rayMarch(vec3 ro, vec3 rd, out int matId) {
  float t = 0.0;
  matId = 0;
  for (int i = 0; i < 90; i++) {
    vec3 p = ro + rd * t;
    int m;
    float d = map(p, m);
    if (d < 0.0015) { matId = m; return t; }
    t += d * 0.85;
    if (t > 22.0) break;
  }
  return -1.0;
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uResolution.xy) / uResolution.y;

  // Camera: slightly above the waterline, looking across the water.
  vec3 ro = vec3(0.0, 1.05, 5.2);
  vec3 ta = vec3(0.0, 0.75, 0.0);
  vec3 fw = normalize(ta - ro);
  vec3 rt = normalize(cross(vec3(0.0, 1.0, 0.0), fw));
  vec3 up = cross(fw, rt);
  vec3 rd = normalize(uv.x * rt + uv.y * up + 1.6 * fw);

  vec3 col = sky(rd);

  int matId;
  float t = rayMarch(ro, rd, matId);
  if (t > 0.0) {
    vec3 p = ro + rd * t;
    vec3 n = calcNormal(p);
    vec3 lightDir = normalize(vec3(-0.4, 0.8, 0.3));

    if (matId == 1) {
      // Glass: refract the sky through it + fresnel rim + a cool tint.
      float fres = pow(1.0 - max(dot(-rd, n), 0.0), 3.0);
      vec3 refr = refract(rd, n, 0.75);
      vec3 refl = reflect(rd, n);
      vec3 through = sky(refr) + vec3(0.10, 0.22, 0.40) * 0.5;
      vec3 rim = sky(refl);
      col = mix(through, rim, fres * 0.8);
      col += vec3(0.25, 0.55, 0.95) * fres * 0.5;         // blue fresnel glow
      col = mix(col, vec3(0.55, 0.75, 1.0), 0.06);        // frosted lift
      float spec = pow(max(dot(reflect(-lightDir, n), -rd), 0.0), 40.0);
      col += vec3(0.8, 0.9, 1.0) * spec * 0.6;
    } else {
      // Water: reflect the scene above; darken with depth; add a faint horizon glow.
      vec3 refl = reflect(rd, n);
      int m2;
      float t2 = rayMarch(p + n * 0.02 + refl * 0.02, refl, m2);
      vec3 reflCol;
      if (t2 > 0.0 && m2 == 1) {
        reflCol = vec3(0.35, 0.55, 0.85);                 // glass silhouette in the water
      } else {
        reflCol = sky(refl);
      }
      float fres = pow(1.0 - max(dot(-rd, n), 0.0), 5.0);
      vec3 deep = vec3(0.02, 0.05, 0.11);
      col = mix(deep, reflCol, clamp(fres + 0.25, 0.0, 1.0));
      col += vec3(0.0, 0.10, 0.22) * exp(-abs(p.z) * 0.15) * 0.4;
    }
  }

  // gentle vignette-free fade at the very bottom into the page (kept subtle)
  col = pow(col, vec3(0.95));
  fragColor = vec4(col, 1.0);
}
`;

export function WaterBlocks({ reduced }: { reduced: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const [webgl] = useState(canUseWebGL);
  const animate = !reduced && webgl;

  useEffect(() => {
    if (!animate) return;
    const container = host.current;
    if (!container) return;

    const renderer = new Renderer({ dpr: Math.min(window.devicePixelRatio || 1, 1.5), alpha: true, antialias: true });
    const gl = renderer.gl;
    container.appendChild(gl.canvas);

    const geometry = new Triangle(gl);
    const program = new Program(gl, {
      vertex,
      fragment,
      uniforms: {
        uTime: { value: 0 },
        uResolution: { value: [1, 1] },
      },
    });
    const mesh = new Mesh(gl, { geometry, program });

    const resize = () => {
      const w = container.clientWidth;
      const h = container.clientHeight;
      renderer.setSize(w, h);
      program.uniforms.uResolution.value = [gl.canvas.width, gl.canvas.height];
    };
    window.addEventListener('resize', resize);
    resize();

    let raf = 0;
    let last = performance.now();
    let acc = 0;
    const frameMs = 1000 / 30; // cap at 30fps — calm water needs no more
    const start = performance.now();
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      acc += now - last;
      last = now;
      if (acc < frameMs) return;
      acc = 0;
      program.uniforms.uTime.value = (now - start) / 1000;
      renderer.render({ scene: mesh });
    };
    raf = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
      if (container.contains(gl.canvas)) container.removeChild(gl.canvas);
      const ext = gl.getExtension('WEBGL_lose_context');
      ext?.loseContext();
    };
  }, [animate]);

  return (
    <div className="water-scene" aria-hidden="true">
      {animate ? (
        <div ref={host} className="water-gl" />
      ) : (
        <img className="water-fallback" src="/assets/hero-water-blocks.svg" alt="" width={840} height={720} />
      )}
    </div>
  );
}
