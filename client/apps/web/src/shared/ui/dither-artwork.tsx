import { useEffect, useRef, type CSSProperties } from "react";
import { useCoworkTheme, type CoworkArtworkDitherStyle } from "@/app/providers/theme-store";
import { isImageKnownLoaded, markImageLoaded } from "@/shared/lib/image-cache";

export interface DitherArtworkProps {
  /** 원본 아트워크 경로 */
  src: string;
  /** 캐시 미스 로딩 중 배경으로 먼저 깔 지배적 색상(예: #3b78b8) */
  dominantColor?: string;
  /** 디더링 1셀의 CSS 픽셀 크기 (기본 2) */
  pixelSize?: number;
  /** 가로 초점 0..1 (기본 0.5) */
  focalX?: number;
  /** 세로 초점 0..1 (기본 0.5) */
  focalY?: number;
  /** 추가 확대 배율 (기본 1) */
  zoom?: number;
  /** 하단을 아치형 도트로 투명하게 녹여낼지 여부 */
  fadeBottom?: boolean;
  /** 우측을 아치형 도트로 투명하게 녹여낼지 여부 */
  fadeRight?: boolean;
  /** 디더링 방식 강제 지정 (생략 시 사용자 화면 설정 artworkDitherStyle을 따름) */
  ditherStyle?: CoworkArtworkDitherStyle;
  /** 물결 쉬머 강제 제어 (생략 시 사용자 화면 설정 artworkShimmer를 따름) */
  shimmer?: boolean;
  className?: string;
  style?: CSSProperties;
}

// 8x8 Ordered Bayer 행렬 (Canvas 2D 폴백용, GLSL bayer8과 수학적으로 동일)
const BAYER8 = new Float32Array([
  0, 32, 8, 40, 2, 34, 10, 42,
  48, 16, 56, 24, 50, 18, 58, 26,
  12, 44, 4, 36, 14, 46, 6, 38,
  60, 28, 52, 20, 62, 30, 54, 22,
  3, 35, 11, 43, 1, 33, 9, 41,
  51, 19, 59, 27, 49, 17, 57, 25,
  15, 47, 7, 39, 13, 45, 5, 37,
  63, 31, 55, 23, 61, 29, 53, 21,
]);

// 보석톤 아트 팔레트 (GLSL nearestPalette와 동일)
const ART_PALETTE: ReadonlyArray<readonly [number, number, number]> = [
  [252, 250, 245], // warm cloud white
  [168, 224, 250], // airy cerulean sky
  [46, 134, 226], // cerulean
  [30, 62, 168], // deep cobalt
  [28, 178, 184], // turquoise lake
  [56, 168, 92], // emerald meadow
  [168, 208, 72], // sunlit chartreuse
  [252, 206, 62], // golden buttercup
  [246, 108, 52], // poppy tangerine
  [226, 92, 152], // blossom magenta
  [126, 86, 198], // wildflower violet
  [36, 52, 76], // deep alpine shadow
];

const STYLE_INDEX: Record<CoworkArtworkDitherStyle, number> = {
  bayer: 0,
  halftone: 1,
  palette: 2,
};

const VERT_SRC = `
attribute vec2 a_pos;
varying vec2 v_uv;
void main() {
  v_uv = vec2(a_pos.x * 0.5 + 0.5, 0.5 - a_pos.y * 0.5);
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

const FRAG_SRC = `
precision highp float;

uniform sampler2D u_tex;
uniform vec2 u_res;
uniform vec2 u_imgRes;
uniform vec2 u_focal;
uniform float u_zoom;
uniform float u_cell;
uniform float u_fadeBottom;
uniform float u_fadeRight;
uniform float u_time;
uniform float u_shimmer;
uniform float u_style;

varying vec2 v_uv;

float bayer2(vec2 p) {
  float x = mod(floor(p.x), 2.0);
  float y = mod(floor(p.y), 2.0);
  return 2.0 * x + 3.0 * y - 4.0 * x * y;
}

float bayer8(vec2 p) {
  float v = bayer2(p) * 16.0
          + bayer2(floor(p * 0.5)) * 4.0
          + bayer2(floor(p * 0.25));
  return v / 64.0 - 0.5;
}

float colorDistSq(vec3 a, vec3 b) {
  vec3 d = a - b;
  return d.r * d.r * 0.30 + d.g * d.g * 0.59 + d.b * d.b * 0.11;
}

vec3 nearestPalette(vec3 c) {
  vec3 best = vec3(0.988, 0.980, 0.961);
  float bestD = colorDistSq(c, best);
  vec3 p;
  float d;

  p = vec3(0.659, 0.878, 0.980); d = colorDistSq(c, p); if (d < bestD) { bestD = d; best = p; }
  p = vec3(0.180, 0.525, 0.886); d = colorDistSq(c, p); if (d < bestD) { bestD = d; best = p; }
  p = vec3(0.118, 0.243, 0.659); d = colorDistSq(c, p); if (d < bestD) { bestD = d; best = p; }
  p = vec3(0.110, 0.698, 0.722); d = colorDistSq(c, p); if (d < bestD) { bestD = d; best = p; }
  p = vec3(0.220, 0.659, 0.361); d = colorDistSq(c, p); if (d < bestD) { bestD = d; best = p; }
  p = vec3(0.659, 0.816, 0.282); d = colorDistSq(c, p); if (d < bestD) { bestD = d; best = p; }
  p = vec3(0.988, 0.808, 0.243); d = colorDistSq(c, p); if (d < bestD) { bestD = d; best = p; }
  p = vec3(0.965, 0.424, 0.204); d = colorDistSq(c, p); if (d < bestD) { bestD = d; best = p; }
  p = vec3(0.886, 0.361, 0.596); d = colorDistSq(c, p); if (d < bestD) { bestD = d; best = p; }
  p = vec3(0.494, 0.337, 0.776); d = colorDistSq(c, p); if (d < bestD) { bestD = d; best = p; }
  p = vec3(0.141, 0.204, 0.298); d = colorDistSq(c, p); if (d < bestD) { bestD = d; best = p; }

  return best;
}

void main() {
  vec2 px = vec2(gl_FragCoord.x, u_res.y - gl_FragCoord.y);
  float isHalftone = step(0.5, u_style) * step(u_style, 1.5);
  float isPalette = step(1.5, u_style);

  // 컬러 도트 하프톤은 원형 망점이 또렷하게 숨 쉬도록 셀 간격을 넓힘
  float activeCell = mix(u_cell, u_cell * 2.15, isHalftone);
  vec2 cellIdx = floor(px / activeCell);
  vec2 cellCenter = (cellIdx + 0.5) * activeCell;
  vec2 cellUv = cellCenter / u_res;

  // object-fit: cover + focal point + zoom 매핑
  float scale = max(u_res.x / u_imgRes.x, u_res.y / u_imgRes.y) * u_zoom;
  vec2 drawSize = u_imgRes * scale;
  vec2 offset = (u_res - drawSize) * u_focal;
  vec2 texUv = (cellCenter - offset) / drawSize;

  // 천천히 살아 움직이는 물결 쉬머 (옵션 활성 시에만 작동)
  float shimmerWave = 0.0;
  if (u_shimmer > 0.5) {
    float w1 = sin(cellUv.x * 5.2 + cellUv.y * 2.4 - u_time * 0.72);
    float w2 = cos(cellUv.x * 3.1 - cellUv.y * 4.6 + u_time * 0.54);
    shimmerWave = (w1 + w2) * 0.5;
    texUv.x += shimmerWave * 0.0026;
    texUv.y += sin(cellUv.x * 4.4 + u_time * 0.6) * 0.0014;
  }

  vec3 col = texture2D(u_tex, clamp(texUv, 0.001, 0.999)).rgb;

  // 원색 채도 보정
  float luma = dot(col, vec3(0.299, 0.587, 0.114));
  float satFactor = mix(1.16, 1.24, max(isHalftone, isPalette));
  col = clamp(mix(vec3(luma), col, satFactor), 0.0, 1.0);

  if (u_shimmer > 0.5) {
    col = clamp(col + max(0.0, shimmerWave) * 0.026, 0.0, 1.0);
  }

  float bVal = bayer8(cellIdx);
  float bShift = u_shimmer > 0.5 ? shimmerWave * 0.14 : 0.0;

  // 모드 1: 컬러 도트 하프톤 (리소그래프 원형 망점 + 하단 도트 축소 페이드)
  if (isHalftone > 0.5) {
    float fadeAlpha = 1.0;
    if (u_fadeBottom > 0.5) {
      float nx = (cellUv.x - 0.5) * 2.0;
      float archLift = (1.0 - nx * nx) * 0.14;
      float rawT = (cellUv.y + archLift - 0.46) / 0.54;
      if (rawT > 0.0) {
        float t = clamp(rawT, 0.0, 1.0);
        fadeAlpha = clamp(1.0 - t * t * 1.15, 0.0, 1.0);
      }
    }
    if (u_fadeRight > 0.5) {
      float ny = (cellUv.y - 0.5) * 2.0;
      float archLift = (1.0 - ny * ny) * 0.09;
      float rawTx = (cellUv.x + archLift - 0.50) / 0.48;
      if (rawTx > 0.0) {
        float tx = clamp(rawTx, 0.0, 1.0);
        fadeAlpha = min(fadeAlpha, clamp(1.0 - tx * tx * 1.18, 0.0, 1.0));
      }
    }

    vec2 local = (px - cellCenter) / (activeCell * 0.5);
    float dist = length(local);
    float rad = clamp((0.96 - luma * 0.34 + (bVal + bShift) * 0.22) * fadeAlpha, 0.0, 0.95);
    float aa = 1.5 / activeCell;
    float dotMask = 1.0 - smoothstep(rad - aa, rad + aa, dist);
    float tintAlpha = fadeAlpha * 0.22;
    float outAlpha = mix(tintAlpha, fadeAlpha, dotMask);
    vec3 outCol = mix(col, clamp(col * 1.04, 0.0, 1.0), dotMask);
    gl_FragColor = vec4(outCol * outAlpha, outAlpha);
    return;
  }

  // 모드 0(풀컬러 베이어 8x8) / 모드 2(10색 아트 팔레트)
  vec3 q;
  if (isPalette > 0.5) {
    vec3 dithered = clamp(col + vec3((bVal + bShift) * 0.26), 0.0, 1.0);
    q = nearestPalette(dithered);
  } else {
    float levels = 4.0;
    float spread = 0.90;
    q = clamp(floor(col * levels + 0.5 + (bVal + bShift) * spread) / levels, 0.0, 1.0);
  }

  // 하단 아치형 베이어 도트 투명 페이드 (라이트/다크 어떤 배경에도 자동 융화)
  float alpha = 1.0;
  if (u_fadeBottom > 0.5) {
    float nx = (cellUv.x - 0.5) * 2.0;
    float archLift = (1.0 - nx * nx) * 0.13;
    float rawT = (cellUv.y + archLift - 0.48) / 0.52;
    if (rawT > 0.0) {
      float t = clamp(rawT, 0.0, 1.0);
      float cutoff = t * 1.12 + (bVal + bShift * 0.45) * 0.42;
      if (cutoff > 0.78) {
        alpha = 0.0;
      } else {
        alpha = clamp(1.0 - t * t * 0.92, 0.0, 1.0);
      }
    }
  }
  if (u_fadeRight > 0.5) {
    float ny = (cellUv.y - 0.5) * 2.0;
    float archLift = (1.0 - ny * ny) * 0.09;
    float rawTx = (cellUv.x + archLift - 0.52) / 0.46;
    if (rawTx > 0.0) {
      float tx = clamp(rawTx, 0.0, 1.0);
      float cutoffX = tx * 1.14 + (bVal + bShift * 0.45) * 0.44;
      if (cutoffX > 0.78) {
        alpha = 0.0;
      } else {
        alpha = min(alpha, clamp(1.0 - tx * tx * 0.92, 0.0, 1.0));
      }
    }
  }

  gl_FragColor = vec4(q * alpha, alpha);
}
`;

const imageCache = new Map<string, Promise<HTMLImageElement>>();

function loadArtworkImage(src: string): Promise<HTMLImageElement> {
  const cached = imageCache.get(src);
  if (cached) return cached;
  const promise = new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => resolve(img);
    img.onerror = (err) => {
      imageCache.delete(src);
      reject(err);
    };
    img.src = src;
  });
  imageCache.set(src, promise);
  return promise;
}

/** CSS object-position 문자열("74% 32%")을 0..1 초점 좌표로 변환합니다. */
export function parseArtworkPosition(position?: string): { focalX: number; focalY: number } {
  if (!position) return { focalX: 0.5, focalY: 0.5 };
  const tokens = position.trim().split(/\s+/);
  const parseToken = (raw: string | undefined, fallback: number): number => {
    if (!raw) return fallback;
    if (raw === "left" || raw === "top") return 0;
    if (raw === "center") return 0.5;
    if (raw === "right" || raw === "bottom") return 1;
    if (raw.endsWith("%")) {
      const n = Number.parseFloat(raw);
      return Number.isFinite(n) ? Math.max(0, Math.min(1, n / 100)) : fallback;
    }
    return fallback;
  };
  return {
    focalX: parseToken(tokens[0], 0.5),
    focalY: parseToken(tokens[1], 0.5),
  };
}

function nearestPalette2D(r: number, g: number, b: number): readonly [number, number, number] {
  let best = ART_PALETTE[0]!;
  let bestD = 1e9;
  for (let i = 0; i < ART_PALETTE.length; i += 1) {
    const p = ART_PALETTE[i]!;
    const dr = r - p[0];
    const dg = g - p[1];
    const db = b - p[2];
    const d = dr * dr * 0.3 + dg * dg * 0.59 + db * db * 0.11;
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  return best;
}

interface WebGlPipeline {
  gl: WebGLRenderingContext;
  program: WebGLProgram;
  buffer: WebGLBuffer;
  texture: WebGLTexture;
  uniforms: {
    res: WebGLUniformLocation | null;
    imgRes: WebGLUniformLocation | null;
    focal: WebGLUniformLocation | null;
    zoom: WebGLUniformLocation | null;
    cell: WebGLUniformLocation | null;
    fadeBottom: WebGLUniformLocation | null;
    fadeRight: WebGLUniformLocation | null;
    time: WebGLUniformLocation | null;
    shimmer: WebGLUniformLocation | null;
    style: WebGLUniformLocation | null;
  };
}

function compileShader(
  gl: WebGLRenderingContext,
  type: number,
  source: string,
): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function createWebGlPipeline(
  canvas: HTMLCanvasElement,
  img: HTMLImageElement,
): WebGlPipeline | null {
  const gl = canvas.getContext("webgl", {
    alpha: true,
    antialias: false,
    depth: false,
    stencil: false,
    premultipliedAlpha: true,
    preserveDrawingBuffer: true,
    powerPreference: "low-power",
  });
  if (!gl) return null;

  const vert = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
  const frag = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
  if (!vert || !frag) {
    if (vert) gl.deleteShader(vert);
    if (frag) gl.deleteShader(frag);
    return null;
  }

  const program = gl.createProgram();
  if (!program) {
    gl.deleteShader(vert);
    gl.deleteShader(frag);
    return null;
  }
  gl.attachShader(program, vert);
  gl.attachShader(program, frag);
  gl.linkProgram(program);
  gl.deleteShader(vert);
  gl.deleteShader(frag);

  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }

  const buffer = gl.createBuffer();
  const texture = gl.createTexture();
  if (!buffer || !texture) {
    if (buffer) gl.deleteBuffer(buffer);
    if (texture) gl.deleteTexture(texture);
    gl.deleteProgram(program);
    return null;
  }

  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
    gl.STATIC_DRAW,
  );

  const posLoc = gl.getAttribLocation(program, "a_pos");
  gl.enableVertexAttribArray(posLoc);
  gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);

  gl.useProgram(program);
  const texLoc = gl.getUniformLocation(program, "u_tex");
  if (texLoc) gl.uniform1i(texLoc, 0);

  return {
    gl,
    program,
    buffer,
    texture,
    uniforms: {
      res: gl.getUniformLocation(program, "u_res"),
      imgRes: gl.getUniformLocation(program, "u_imgRes"),
      focal: gl.getUniformLocation(program, "u_focal"),
      zoom: gl.getUniformLocation(program, "u_zoom"),
      cell: gl.getUniformLocation(program, "u_cell"),
      fadeBottom: gl.getUniformLocation(program, "u_fadeBottom"),
      fadeRight: gl.getUniformLocation(program, "u_fadeRight"),
      time: gl.getUniformLocation(program, "u_time"),
      shimmer: gl.getUniformLocation(program, "u_shimmer"),
      style: gl.getUniformLocation(program, "u_style"),
    },
  };
}

function renderCanvas2DFallback(
  canvas: HTMLCanvasElement,
  img: HTMLImageElement,
  opts: {
    cellPx: number;
    focalX: number;
    focalY: number;
    zoom: number;
    fadeBottom: boolean;
    fadeRight: boolean;
    ditherStyle: CoworkArtworkDitherStyle;
  },
): void {
  const W = canvas.width;
  const H = canvas.height;
  if (W <= 0 || H <= 0) return;

  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return;

  const off = document.createElement("canvas");
  off.width = W;
  off.height = H;
  const octx = off.getContext("2d", { willReadFrequently: true });
  if (!octx) return;

  const iw = img.naturalWidth || 1;
  const ih = img.naturalHeight || 1;
  const scale = Math.max(W / iw, H / ih) * opts.zoom;
  const dw = iw * scale;
  const dh = ih * scale;
  const dx = (W - dw) * opts.focalX;
  const dy = (H - dh) * opts.focalY;
  octx.drawImage(img, dx, dy, dw, dh);
  const src = octx.getImageData(0, 0, W, H).data;

  if (opts.ditherStyle === "halftone") {
    const spacing = Math.max(3, Math.round(opts.cellPx * 2.15));
    ctx.clearRect(0, 0, W, H);

    for (let cy = 0; cy < H; cy += spacing) {
      for (let cx = 0; cx < W; cx += spacing) {
        const sx = Math.min(W - 1, cx + (spacing >> 1));
        const sy = Math.min(H - 1, cy + (spacing >> 1));
        const idx = (sy * W + sx) * 4;
        const r0 = src[idx] ?? 0;
        const g0 = src[idx + 1] ?? 0;
        const b0 = src[idx + 2] ?? 0;
        const luma = 0.299 * r0 + 0.587 * g0 + 0.114 * b0;
        const r = Math.max(0, Math.min(255, luma + (r0 - luma) * 1.24));
        const g = Math.max(0, Math.min(255, luma + (g0 - luma) * 1.24));
        const b = Math.max(0, Math.min(255, luma + (b0 - luma) * 1.24));

        let fadeAlpha = 1;
        if (opts.fadeBottom) {
          const nx = ((cx + spacing * 0.5) / W - 0.5) * 2;
          const archLift = (1 - nx * nx) * 0.14;
          const rawT = ((cy + spacing * 0.5) / H + archLift - 0.46) / 0.54;
          if (rawT > 0) {
            const t = Math.min(1, rawT);
            fadeAlpha = Math.max(0, 1 - t * t * 1.15);
          }
        }
        if (opts.fadeRight) {
          const ny = ((cy + spacing * 0.5) / H - 0.5) * 2;
          const archLift = (1 - ny * ny) * 0.09;
          const rawTx = ((cx + spacing * 0.5) / W + archLift - 0.5) / 0.48;
          if (rawTx > 0) {
            const tx = Math.min(1, rawTx);
            fadeAlpha = Math.min(fadeAlpha, Math.max(0, 1 - tx * tx * 1.18));
          }
        }
        if (fadeAlpha <= 0.03) continue;

        const bx = Math.floor(cx / spacing) & 7;
        const by = Math.floor(cy / spacing) & 7;
        const bVal = (BAYER8[by * 8 + bx] ?? 0) / 64 - 0.5;
        const lumaNorm = luma / 255;

        ctx.fillStyle = `rgba(${Math.round(r)},${Math.round(g)},${Math.round(b)},${(fadeAlpha * 0.22).toFixed(3)})`;
        ctx.fillRect(cx, cy, spacing, spacing);

        const radFactor = Math.max(0, Math.min(0.95, (0.96 - lumaNorm * 0.34 + bVal * 0.22) * fadeAlpha));
        const rad = spacing * 0.5 * radFactor;
        if (rad > 0.35) {
          ctx.fillStyle = `rgba(${Math.round(r)},${Math.round(g)},${Math.round(b)},${fadeAlpha.toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(cx + spacing * 0.5, cy + spacing * 0.5, rad, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    return;
  }

  const out = ctx.createImageData(W, H);
  const dst = out.data;
  const cell = Math.max(1, Math.round(opts.cellPx));
  const cols = Math.ceil(W / cell);
  const rows = Math.ceil(H / cell);
  const sat = opts.ditherStyle === "palette" ? 1.24 : 1.16;

  for (let gy = 0; gy < rows; gy += 1) {
    const py0 = gy * cell;
    const py1 = Math.min(H, py0 + cell);
    const sy = Math.min(H - 1, py0 + (cell >> 1));

    for (let gx = 0; gx < cols; gx += 1) {
      const px0 = gx * cell;
      const px1 = Math.min(W, px0 + cell);
      const sx = Math.min(W - 1, px0 + (cell >> 1));
      const idx = (sy * W + sx) * 4;

      const r0 = src[idx] ?? 0;
      const g0 = src[idx + 1] ?? 0;
      const b0 = src[idx + 2] ?? 0;
      const luma = 0.299 * r0 + 0.587 * g0 + 0.114 * b0;
      const r = Math.max(0, Math.min(255, luma + (r0 - luma) * sat));
      const g = Math.max(0, Math.min(255, luma + (g0 - luma) * sat));
      const b = Math.max(0, Math.min(255, luma + (b0 - luma) * sat));

      const bVal = (BAYER8[(gy & 7) * 8 + (gx & 7)] ?? 0) / 64 - 0.5;
      let or: number;
      let og: number;
      let ob: number;

      if (opts.ditherStyle === "palette") {
        const p = nearestPalette2D(
          Math.max(0, Math.min(255, r + bVal * 66)),
          Math.max(0, Math.min(255, g + bVal * 66)),
          Math.max(0, Math.min(255, b + bVal * 66)),
        );
        or = p[0];
        og = p[1];
        ob = p[2];
      } else {
        const levels = 4;
        const spread = 0.9;
        or = Math.round(
          Math.max(0, Math.min(1, Math.floor((r / 255) * levels + 0.5 + bVal * spread) / levels)) *
            255,
        );
        og = Math.round(
          Math.max(0, Math.min(1, Math.floor((g / 255) * levels + 0.5 + bVal * spread) / levels)) *
            255,
        );
        ob = Math.round(
          Math.max(0, Math.min(1, Math.floor((b / 255) * levels + 0.5 + bVal * spread) / levels)) *
            255,
        );
      }

      let alpha = 255;
      if (opts.fadeBottom) {
        const nx = ((px0 + cell * 0.5) / W - 0.5) * 2;
        const archLift = (1 - nx * nx) * 0.13;
        const rawT = ((py0 + cell * 0.5) / H + archLift - 0.48) / 0.52;
        if (rawT > 0) {
          const t = Math.min(1, rawT);
          const cutoff = t * 1.12 + bVal * 0.42;
          alpha = cutoff > 0.78 ? 0 : Math.round(Math.max(0, 1 - t * t * 0.92) * 255);
        }
      }
      if (opts.fadeRight) {
        const ny = ((py0 + cell * 0.5) / H - 0.5) * 2;
        const archLift = (1 - ny * ny) * 0.09;
        const rawTx = ((px0 + cell * 0.5) / W + archLift - 0.52) / 0.46;
        if (rawTx > 0) {
          const tx = Math.min(1, rawTx);
          const cutoffX = tx * 1.14 + bVal * 0.44;
          alpha = cutoffX > 0.78 ? 0 : Math.min(alpha, Math.round(Math.max(0, 1 - tx * tx * 0.92) * 255));
        }
      }

      for (let y = py0; y < py1; y += 1) {
        let rowOff = (y * W + px0) * 4;
        for (let x = px0; x < px1; x += 1) {
          dst[rowOff] = or;
          dst[rowOff + 1] = og;
          dst[rowOff + 2] = ob;
          dst[rowOff + 3] = alpha;
          rowOff += 4;
        }
      }
    }
  }

  ctx.putImageData(out, 0, 0);
}

/**
 * 풀컬러 디더링 쉐이더 아트워크 컴포넌트 (베이어 8x8 · 컬러 도트 하프톤 · 10색 아트 팔레트).
 * - WebGL 1 프래그먼트 쉐이더로 원색을 100% 보존하며 세 가지 디더링 질감을 실시간 렌더링합니다.
 * - WebGL 미지원 환경에서는 동일한 수학식의 Canvas 2D 폴백으로 자동 전환합니다.
 * - 화면 설정(artworkShimmer)이 켜져 있고 모션 축소 설정이 꺼져 있으면 저전력(~30fps) 물결 쉬머를 재생합니다.
 */
export function DitherArtwork({
  src,
  dominantColor,
  pixelSize = 2,
  focalX = 0.5,
  focalY = 0.5,
  zoom = 1,
  fadeBottom = false,
  fadeRight = false,
  ditherStyle,
  shimmer,
  className,
  style,
}: DitherArtworkProps) {
  const { artworkShimmer, artworkDitherStyle } = useCoworkTheme();
  const shimmerEnabled = shimmer ?? artworkShimmer;
  const activeStyle = ditherStyle ?? artworkDitherStyle;
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;

    let cancelled = false;
    let rafId = 0;
    let pipeline: WebGlPipeline | null = null;
    let loadedImg: HTMLImageElement | null = null;
    let isVisible = true;
    let lastDrawTime = 0;
    const startTime = performance.now();

    const reducedMotionMql = window.matchMedia("(prefers-reduced-motion: reduce)");
    let prefersReduced = reducedMotionMql.matches;

    const shouldAnimate = () =>
      Boolean(pipeline) && shimmerEnabled && !prefersReduced && isVisible && !document.hidden;

    const syncSize = (): { w: number; h: number; dpr: number } => {
      const rect = wrap.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(1, Math.round(rect.width * dpr));
      const h = Math.max(1, Math.round(rect.height * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      return { w, h, dpr };
    };

    const drawFrame = (nowMs: number) => {
      if (cancelled || !loadedImg) return;
      const { w, h, dpr } = syncSize();
      if (w < 2 || h < 2) return;

      const cellPx = Math.max(1, pixelSize * dpr);

      if (pipeline) {
        const { gl, program, uniforms } = pipeline;
        gl.viewport(0, 0, w, h);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.useProgram(program);

        const elapsed = shouldAnimate() ? (nowMs - startTime) * 0.001 : 0;
        if (uniforms.res) gl.uniform2f(uniforms.res, w, h);
        if (uniforms.imgRes) {
          gl.uniform2f(uniforms.imgRes, loadedImg.naturalWidth || 1, loadedImg.naturalHeight || 1);
        }
        if (uniforms.focal) gl.uniform2f(uniforms.focal, focalX, focalY);
        if (uniforms.zoom) gl.uniform1f(uniforms.zoom, zoom);
        if (uniforms.cell) gl.uniform1f(uniforms.cell, cellPx);
        if (uniforms.fadeBottom) gl.uniform1f(uniforms.fadeBottom, fadeBottom ? 1 : 0);
        if (uniforms.fadeRight) gl.uniform1f(uniforms.fadeRight, fadeRight ? 1 : 0);
        if (uniforms.time) gl.uniform1f(uniforms.time, elapsed);
        if (uniforms.shimmer) gl.uniform1f(uniforms.shimmer, shouldAnimate() ? 1 : 0);
        if (uniforms.style) gl.uniform1f(uniforms.style, STYLE_INDEX[activeStyle]);

        gl.drawArrays(gl.TRIANGLES, 0, 6);
      } else {
        renderCanvas2DFallback(canvas, loadedImg, {
          cellPx,
          focalX,
          focalY,
          zoom,
          fadeBottom,
          fadeRight,
          ditherStyle: activeStyle,
        });
      }

      wrap.setAttribute("data-ready", "");
    };

    const stopLoop = () => {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    const tick = (now: number) => {
      if (cancelled) return;
      if (!shouldAnimate()) {
        stopLoop();
        return;
      }
      if (now - lastDrawTime >= 33) {
        lastDrawTime = now;
        drawFrame(now);
      }
      rafId = requestAnimationFrame(tick);
    };

    const syncLoop = () => {
      stopLoop();
      drawFrame(performance.now());
      if (shouldAnimate()) {
        rafId = requestAnimationFrame(tick);
      }
    };

    const onVisibility = () => syncLoop();
    const onReducedMotion = (e: MediaQueryListEvent) => {
      prefersReduced = e.matches;
      syncLoop();
    };

    const resizeObserver = new ResizeObserver(() => {
      drawFrame(performance.now());
    });
    resizeObserver.observe(wrap);

    const intersectionObserver = new IntersectionObserver(
      (entries) => {
        isVisible = entries.some((entry) => entry.isIntersecting);
        syncLoop();
      },
      { threshold: 0.01 },
    );
    intersectionObserver.observe(wrap);

    document.addEventListener("visibilitychange", onVisibility);
    reducedMotionMql.addEventListener("change", onReducedMotion);

    const wasCached = isImageKnownLoaded(src) || imageCache.has(src);
    if (wasCached) {
      wrap.setAttribute("data-cached", "");
    } else {
      wrap.removeAttribute("data-cached");
    }

    void loadArtworkImage(src)
      .then((img) => {
        if (cancelled) return;
        markImageLoaded(src);
        loadedImg = img;
        pipeline = createWebGlPipeline(canvas, img);
        syncLoop();
      })
      .catch(() => {
        // 이미지 로드 실패 시 폴백 img 상태 유지
      });

    return () => {
      cancelled = true;
      stopLoop();
      resizeObserver.disconnect();
      intersectionObserver.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      reducedMotionMql.removeEventListener("change", onReducedMotion);
      if (pipeline) {
        const { gl, program, buffer, texture } = pipeline;
        gl.deleteTexture(texture);
        gl.deleteBuffer(buffer);
        gl.deleteProgram(program);
        pipeline = null;
      }
    };
  }, [src, pixelSize, focalX, focalY, zoom, fadeBottom, fadeRight, activeStyle, shimmerEnabled]);

  const fallbackPos = `${Math.round(focalX * 100)}% ${Math.round(focalY * 100)}%`;
  const mergedStyle: CSSProperties | undefined = dominantColor
    ? ({ ...style, "--cowork-art-dominant": dominantColor } as CSSProperties)
    : style;

  return (
    <div
      ref={wrapRef}
      className={className ? `cowork-dither-art ${className}` : "cowork-dither-art"}
      data-fade-bottom={fadeBottom ? "" : undefined}
      data-fade-right={fadeRight ? "" : undefined}
      style={mergedStyle}
      aria-hidden="true"
    >
      <img
        src={src}
        alt=""
        className="cowork-dither-art-fallback"
        style={{ objectPosition: fallbackPos }}
      />
      <canvas ref={canvasRef} className="cowork-dither-art-canvas" />
    </div>
  );
}
