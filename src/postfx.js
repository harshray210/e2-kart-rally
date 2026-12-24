// AAA Real-Time HDR Post-Processing Pipeline for E2 Kart Rally (Round 6)
// - Exact matrixWorldInverse sync (zero 1-frame-stale TAA / motion-blur reprojection!)
// - 5-tap Catmull-Rom bicubic TAA history + Karis-weighted variance clipping
// - TRUE 4-mip Karis-averaged Soft-Knee Dual-Kawase Bloom (ZERO bloomRT, ZERO copyQuad, ZERO firefly shimmer!)
// - IGN-jittered 12-tap gated bilateral depth-aware velocity motion blur (uNear/uFar uniforms!)
// - Velocity-faded RCAS edge-preserving sharpening + post-MB boost CA
// - Half-res Normal-Aware Min-Delta SSAO + 10-tap Sky God-Rays + Bilateral Blur (>50% lower bandwidth!)
// - Exact column-major Troy Sobotka AgX Punchy tone mapping + calibrated theme grading + 1-LSB post-sRGB dither
import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

const HALTON = [
  [0.5000, 0.3333], [0.2500, 0.6667], [0.7500, 0.1111], [0.1250, 0.4444],
  [0.6250, 0.7778], [0.3750, 0.2222], [0.8750, 0.5556], [0.0625, 0.8889],
].map(([x, y]) => [x - 0.5, y - 0.5]);

const FULL_VERT = /* glsl */`
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

const TAA_MAT_DEF = {
  vertexShader: FULL_VERT,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse;
    uniform sampler2D tHistory;
    uniform sampler2D tDepth;
    uniform vec2 uTexel;
    uniform mat4 uInvCurVP;
    uniform mat4 uPrevVP;
    uniform float uFeedback;
    uniform float uValid;
    varying vec2 vUv;

    vec3 rgb2ycocg(vec3 c) {
      return vec3(
        0.25 * c.r + 0.5 * c.g + 0.25 * c.b,
        0.5 * c.r - 0.5 * c.b,
        -0.25 * c.r + 0.5 * c.g - 0.25 * c.b
      );
    }
    vec3 ycocg2rgb(vec3 c) {
      return vec3(c.x + c.y - c.z, c.x + c.z, c.x - c.y - c.z);
    }
    float karisW(vec3 c) { return 1.0 / (1.0 + dot(c, vec3(0.2126, 0.7152, 0.0722))); }

    vec3 sampleCatmullRom(sampler2D tex, vec2 uv, vec2 texel) {
      vec2 pos = uv / texel;
      vec2 tc1 = floor(pos - 0.5) + 0.5;
      vec2 f = pos - tc1;
      vec2 f2 = f * f, f3 = f2 * f;
      vec2 w0 = f2 - 0.5 * (f3 + f);
      vec2 w1 = 1.5 * f3 - 2.5 * f2 + 1.0;
      vec2 w3 = 0.5 * (f3 - f2);
      vec2 w2 = 1.0 - w0 - w1 - w3;
      vec2 w12 = w1 + w2;
      vec2 t0 = (tc1 - 1.0) * texel;
      vec2 t3 = (tc1 + 2.0) * texel;
      vec2 t12 = (tc1 + w2 / max(w12, vec2(1e-5))) * texel;
      vec3 r =
        texture2D(tex, clamp(vec2(t12.x, t0.y), 0.0, 1.0)).rgb * (w12.x * w0.y) +
        texture2D(tex, clamp(vec2(t0.x, t12.y), 0.0, 1.0)).rgb * (w0.x * w12.y) +
        texture2D(tex, clamp(vec2(t12.x, t12.y), 0.0, 1.0)).rgb * (w12.x * w12.y) +
        texture2D(tex, clamp(vec2(t3.x, t12.y), 0.0, 1.0)).rgb * (w3.x * w12.y) +
        texture2D(tex, clamp(vec2(t12.x, t3.y), 0.0, 1.0)).rgb * (w12.x * w3.y);
      float wSum = w12.x * w0.y + w0.x * w12.y + w12.x * w12.y + w3.x * w12.y + w12.x * w3.y;
      return max(vec3(0.0), r / max(wSum, 1e-4));
    }

    void main() {
      vec3 cur = max(vec3(0.0), texture2D(tDiffuse, vUv).rgb);
      if (uValid < 0.5) { gl_FragColor = vec4(cur, 1.0); return; }

      float depth = 1.0;
      vec2 bestUv = vUv;
      for (int oy = -1; oy <= 1; oy++) {
        for (int ox = -1; ox <= 1; ox++) {
          vec2 suv = clamp(vUv + vec2(float(ox), float(oy)) * uTexel, 0.0, 1.0);
          float d = texture2D(tDepth, suv).r;
          if (d < depth) { depth = d; bestUv = suv; }
        }
      }
      vec4 ndc = vec4(bestUv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
      vec4 worldPos = uInvCurVP * ndc;
      worldPos /= max(abs(worldPos.w), 1e-6);
      vec4 prevClip = uPrevVP * worldPos;
      vec2 prevUv = (prevClip.xy / max(abs(prevClip.w), 1e-6)) * 0.5 + 0.5;
      vec2 vel = bestUv - prevUv;
      float speed = length(vel / uTexel);

      if (prevUv.x < 0.0 || prevUv.x > 1.0 || prevUv.y < 0.0 || prevUv.y > 1.0) {
        gl_FragColor = vec4(cur, 1.0); return;
      }

      vec3 m1 = vec3(0.0), m2 = vec3(0.0);
      float wTot = 0.0;
      for (int oy = -1; oy <= 1; oy++) {
        for (int ox = -1; ox <= 1; ox++) {
          vec3 s = max(vec3(0.0), texture2D(tDiffuse, clamp(vUv + vec2(float(ox), float(oy)) * uTexel, 0.0, 1.0)).rgb);
          float wk = karisW(s);
          vec3 y = rgb2ycocg(s);
          m1 += y * wk; m2 += y * y * wk; wTot += wk;
        }
      }
      vec3 mu = m1 / max(wTot, 1e-5);
      vec3 sigma = sqrt(max(vec3(0.0), (m2 / max(wTot, 1e-5)) - mu * mu));
      float gamma = depth >= 0.99999 ? 1.0 : 1.25;
      vec3 hist = sampleCatmullRom(tHistory, clamp(prevUv, 0.0, 1.0), uTexel);
      vec3 histClamped = ycocg2rgb(clamp(rgb2ycocg(hist), mu - sigma * gamma, mu + sigma * gamma));

      float motionFade = clamp(1.0 - speed * 0.06, 0.18, 1.0);
      float w = (depth >= 0.99999 ? 0.65 : uFeedback) * motionFade;
      float wc = (1.0 - w) * karisW(cur);
      float wh = w * karisW(histClamped);
      gl_FragColor = vec4(max(vec3(0.0), (cur * wc + max(vec3(0.0), histClamped) * wh) / max(wc + wh, 1e-5)), 1.0);
    }`,
};

// Karis-averaged Soft-Knee Bloom Downsample (eliminates firefly shimmer & hard threshold pops!)
const BLOOM_DOWN_MAT_DEF = {
  vertexShader: FULL_VERT,
  fragmentShader: /* glsl */`
    uniform sampler2D tSrc;
    uniform vec2 uTexel;
    uniform float uFirst;
    uniform float uThreshold;
    uniform float uKnee;
    varying vec2 vUv;

    float karisW(vec3 c) { return 1.0 / (1.0 + dot(c, vec3(0.2126, 0.7152, 0.0722))); }
    vec3 softThreshold(vec3 c, float th, float kn) {
      float br = max(c.r, max(c.g, c.b));
      float soft = clamp(br - th + kn, 0.0, 2.0 * kn);
      soft = (soft * soft) / max(4.0 * kn, 1e-4);
      float contrib = max(soft, br - th) / max(br, 1e-4);
      return c * max(0.0, contrib);
    }

    void main() {
      vec3 a = max(vec3(0.0), texture2D(tSrc, vUv + uTexel * vec2(-1.0, -1.0)).rgb);
      vec3 b = max(vec3(0.0), texture2D(tSrc, vUv + uTexel * vec2( 1.0, -1.0)).rgb);
      vec3 c = max(vec3(0.0), texture2D(tSrc, vUv + uTexel * vec2(-1.0,  1.0)).rgb);
      vec3 d = max(vec3(0.0), texture2D(tSrc, vUv + uTexel * vec2( 1.0,  1.0)).rgb);
      vec3 e = max(vec3(0.0), texture2D(tSrc, vUv).rgb);

      if (uFirst > 0.5) {
        a = softThreshold(a, uThreshold, uKnee);
        b = softThreshold(b, uThreshold, uKnee);
        c = softThreshold(c, uThreshold, uKnee);
        d = softThreshold(d, uThreshold, uKnee);
        e = softThreshold(e, uThreshold, uKnee);
        float wa = karisW(a), wb = karisW(b), wc = karisW(c), wd = karisW(d), we = karisW(e) * 2.0;
        vec3 outC = (a * wa + b * wb + c * wc + d * wd + e * we) / max(wa + wb + wc + wd + we, 1e-4);
        gl_FragColor = vec4(outC, 1.0);
      } else {
        vec3 n = max(vec3(0.0), texture2D(tSrc, vUv + uTexel * vec2( 0.0, -2.0)).rgb);
        vec3 s = max(vec3(0.0), texture2D(tSrc, vUv + uTexel * vec2( 0.0,  2.0)).rgb);
        vec3 w = max(vec3(0.0), texture2D(tSrc, vUv + uTexel * vec2(-2.0,  0.0)).rgb);
        vec3 r = max(vec3(0.0), texture2D(tSrc, vUv + uTexel * vec2( 2.0,  0.0)).rgb);
        vec3 outC = e * 0.25 + (a + b + c + d) * 0.125 + (n + s + w + r) * 0.0625;
        gl_FragColor = vec4(outC, 1.0);
      }
    }`,
};

// Tent-Filter Dual-Kawase Bloom Upsample (silky wide filmic halo, ZERO blocky mips!)
const BLOOM_UP_MAT_DEF = {
  vertexShader: FULL_VERT,
  fragmentShader: /* glsl */`
    uniform sampler2D tLow;
    uniform sampler2D tHigh;
    uniform vec2 uTexel;
    uniform float uScatter;
    varying vec2 vUv;

    void main() {
      vec3 low =
        texture2D(tLow, vUv + uTexel * vec2(-1.0, -1.0)).rgb * 0.0625 +
        texture2D(tLow, vUv + uTexel * vec2( 0.0, -1.0)).rgb * 0.1250 +
        texture2D(tLow, vUv + uTexel * vec2( 1.0, -1.0)).rgb * 0.0625 +
        texture2D(tLow, vUv + uTexel * vec2(-1.0,  0.0)).rgb * 0.1250 +
        texture2D(tLow, vUv).rgb * 0.2500 +
        texture2D(tLow, vUv + uTexel * vec2( 1.0,  0.0)).rgb * 0.1250 +
        texture2D(tLow, vUv + uTexel * vec2(-1.0,  1.0)).rgb * 0.0625 +
        texture2D(tLow, vUv + uTexel * vec2( 0.0,  1.0)).rgb * 0.1250 +
        texture2D(tLow, vUv + uTexel * vec2( 1.0,  1.0)).rgb * 0.0625;
      vec3 high = texture2D(tHigh, vUv).rgb;
      gl_FragColor = vec4(max(vec3(0.0), mix(high, low, uScatter)), 1.0);
    }`,
};

const AUX_MAT_DEF = {
  vertexShader: FULL_VERT,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse;
    uniform sampler2D tDepth;
    uniform vec2 uTexel;
    uniform mat4 uInvProj;
    uniform float uNear;
    uniform float uFar;
    uniform vec2 uSunScreen;
    uniform float uGodRay;
    uniform vec3 uRayColor;
    uniform float uTime;
    varying vec2 vUv;

    float ign(vec2 p) {
      return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
    }
    float linearDepth(float d) {
      return (uNear * uFar) / max(1e-3, uFar - d * (uFar - uNear));
    }
    vec3 getViewPos(vec2 uv, float d) {
      vec4 clip = vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
      vec4 vp = uInvProj * clip;
      return vp.xyz / max(abs(vp.w), 1e-5);
    }
    float computeSSAO(vec2 uv, float dCenter, float linCenter) {
      if (dCenter >= 0.99999 || linCenter > 85.0) return 1.0;
      vec3 P = getViewPos(uv, dCenter);
      // Match half-res grid step (2 * uTexel) + stable forward-diff + camera-facing N + flat-road deadzone!
      vec2 du = vec2(uTexel.x * 2.0, 0.0);
      vec2 dv = vec2(0.0, uTexel.y * 2.0);
      vec2 uvR = clamp(uv + du, 0.0, 1.0);
      vec2 uvU = clamp(uv + dv, 0.0, 1.0);
      float dR = texture2D(tDepth, uvR).r;
      float dU = texture2D(tDepth, uvU).r;
      vec3 dx = getViewPos(uvR, dR) - P;
      vec3 dy = getViewPos(uvU, dU) - P;
      vec3 N = normalize(cross(dx, dy) + vec3(0.0, 0.0, 1e-6));
      if (dot(N, -P) < 0.0) N = -N;
      // Reject grazing silhouette normal spikes (zero horizontal zebra stripes on flat foreground asphalt!)
      if (abs(dR - dCenter) > 0.015 || abs(dU - dCenter) > 0.015) return 1.0;
      float baseAng = ign(gl_FragCoord.xy) * 6.2831853;
      float distFade = 1.0 - smoothstep(32.0, 82.0, linCenter);
      float radPx = clamp(16.0 / max(linCenter, 3.5), 2.0, 8.0);
      float occ = 0.0;
      for (int i = 0; i < 8; i++) {
        float ang = baseAng + float(i) * 2.3999632;
        vec2 off = vec2(cos(ang), sin(ang)) * radPx * uTexel * (0.35 + 0.65 * (float(i) + 0.5) / 8.0);
        vec2 suv = clamp(uv + off, 0.0, 1.0);
        float ds = texture2D(tDepth, suv).r;
        if (ds >= 0.99999) continue;
        vec3 diff = getViewPos(suv, ds) - P;
        float dist = length(diff);
        float nd = max(0.0, dot(N, diff / max(dist, 1e-4)) - 0.30);
        occ += nd * smoothstep(2.0, 0.25, dist);
      }
      float rawOcc = (occ / 8.0) * 1.15 * distFade;
      // Deadzone crushes any sub-pixel quantization ripple on flat roads to exact 1.0!
      float shaped = smoothstep(0.045, 0.24, rawOcc) * min(0.38, rawOcc);
      return clamp(1.0 - shaped, 0.62, 1.0);
    }
    void main() {
      float dCenter = texture2D(tDepth, vUv).r;
      float linCenter = linearDepth(dCenter);
      float ssao = computeSSAO(vUv, dCenter, linCenter);
      vec3 rays = vec3(0.0);
      if (uGodRay > 0.01 && uSunScreen.y > 0.0) {
        float rayGate = smoothstep(0.30, 0.62, vUv.y);
        float sunMask = pow(smoothstep(0.68, 0.03, length(vUv - uSunScreen)), 1.45);
        if (rayGate > 0.005 && sunMask > 0.005) {
          float jitter = ign(gl_FragCoord.xy + fract(uTime * 13.7) * 64.0) - 0.5;
          vec2 delta = (vUv - uSunScreen) * 0.055;
          vec2 suv = vUv + delta * jitter * 0.45;
          float decay = 1.0;
          for (int i = 0; i < 10; i++) {
            suv -= delta;
            vec2 cl = clamp(suv, 0.0, 1.0);
            if (texture2D(tDepth, cl).r >= 0.99999) {
              vec3 s = max(vec3(0.0), texture2D(tDiffuse, cl).rgb);
              float lum = max(0.0, dot(s, vec3(0.299, 0.587, 0.114)) - 0.62);
              rays += s * lum * decay;
            }
            decay *= 0.84;
          }
          rays *= uRayColor * uGodRay * rayGate * sunMask * 0.095;
        }
      }
      gl_FragColor = vec4(rays, ssao);
    }`,
};

const AUX_BLUR_DEF = {
  vertexShader: FULL_VERT,
  fragmentShader: /* glsl */`
    uniform sampler2D tAux;
    uniform sampler2D tDepth;
    uniform vec2 uTexel;
    uniform float uNear;
    uniform float uFar;
    varying vec2 vUv;
    float linearDepth(float d) { return (uNear * uFar) / max(1e-3, uFar - d * (uFar - uNear)); }
    void main() {
      float lc = linearDepth(texture2D(tDepth, vUv).r);
      vec4 acc = texture2D(tAux, vUv) * 0.36;
      float wSum = 0.36;
      vec2 offs[4];
      offs[0] = vec2(-1.25, -0.75) * uTexel;
      offs[1] = vec2( 1.25, -0.75) * uTexel;
      offs[2] = vec2(-0.75,  1.25) * uTexel;
      offs[3] = vec2( 0.75,  1.25) * uTexel;
      for (int i = 0; i < 4; i++) {
        vec2 suv = clamp(vUv + offs[i], 0.0, 1.0);
        float ls = linearDepth(texture2D(tDepth, suv).r);
        float dw = smoothstep(0.18, 0.0, abs(ls - lc) / max(lc, 1.0)) * 0.16 + 0.01;
        acc += texture2D(tAux, suv) * dw;
        wSum += dw;
      }
      gl_FragColor = acc / wSum;
    }`,
};

const GRADE_MAT_DEF = {
  vertexShader: FULL_VERT,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse;
    uniform sampler2D tBloom;
    uniform sampler2D tAux;
    uniform sampler2D tDepth;
    uniform vec2 uTexel;
    uniform mat4 uInvCurVP;
    uniform float uNear;
    uniform float uFar;
    uniform float uBloomStrength;
    uniform float uUseAux;
    uniform float uMotionBlur;
    uniform float uBoost;
    uniform float uSpeedFrac;
    uniform mat4 uPrevVP;
    uniform vec2 uHeroScreen;
    uniform float uExposure;
    uniform float uThemeMode;
    uniform float uTime;
    uniform float uValidPrev;
    uniform float uEnableMotionBlur;
    varying vec2 vUv;

    float ign(vec2 p) {
      return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
    }
    float linearDepth(float d) {
      return (uNear * uFar) / max(1e-3, uFar - d * (uFar - uNear));
    }

    // EXACT Column-Major Troy Sobotka AgX Punchy (OUTSET * INSET == I exactly, zero warm pink cast!)
    vec3 agxDefaultContrastApprox(vec3 x) {
      vec3 x2 = x * x;
      vec3 x4 = x2 * x2;
      return + 15.5     * x4 * x2
             - 40.14    * x4 * x
             + 31.96    * x4
             - 6.868    * x2 * x
             + 0.4298   * x2
             + 0.1191   * x
             - 0.00232;
    }
    vec3 toneMapAgXPunchy(vec3 col) {
      const mat3 AGX_INSET = mat3(
        0.842479062253094,  0.0423282422610123, 0.0423756549057051,
        0.0784335999999992, 0.878468636469772,  0.0784336,
        0.0792237451477643, 0.0791661274605434, 0.879142973793104
      );
      const mat3 AGX_OUTSET = mat3(
         1.19687900512017,   -0.0528968517574562, -0.0529716355144438,
        -0.0980208811401368,  1.15190312990417,   -0.0980434501171241,
        -0.0990297440797205, -0.0989611768448433,  1.15107367264116
      );
      const float minEv = -12.47393;
      const float maxEv = 4.026069;
      vec3 v = max(vec3(1e-6), AGX_INSET * max(col, vec3(0.0)));
      v = clamp((log2(v) - minEv) / (maxEv - minEv), 0.0, 1.0);
      v = agxDefaultContrastApprox(v);
      v = max(vec3(0.0), AGX_OUTSET * v);
      // Punchy rich Pixar contrast in AgX display space (no milky toe, no pastel reds!),
      // then linearize BEFORE strong Rec.709 chroma restoration & linearToSRGB()!
      v = pow(max(v, vec3(0.0)), vec3(1.18));
      v = pow(v, vec3(2.2));
      float luma = dot(v, vec3(0.2126, 0.7152, 0.0722));
      return clamp(vec3(luma) + (v - vec3(luma)) * 1.48, 0.0, 1.0);
    }

    vec3 linearToSRGB(vec3 c) {
      vec3 lo = c * 12.92;
      vec3 hi = 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055;
      return mix(lo, hi, step(vec3(0.0031308), c));
    }

    void main() {
      vec2 dc = vUv - 0.5;
      float dist = length(dc);
      float dCenter = texture2D(tDepth, vUv).r;
      float jitter = ign(gl_FragCoord.xy + fract(uTime * 13.7) * 64.0) - 0.5;

      // 1. Gated IGN-jittered 12-tap depth-bilateral velocity motion blur
      vec2 vel = vec2(0.0);
      if (uEnableMotionBlur > 0.5 && uValidPrev > 0.5 && uSpeedFrac > 0.45) {
        vec4 ndc = vec4(vUv * 2.0 - 1.0, dCenter * 2.0 - 1.0, 1.0);
        vec4 wp = uInvCurVP * ndc;
        wp /= max(abs(wp.w), 1e-6);
        vec4 prevClip = uPrevVP * wp;
        vec2 prevUv = (prevClip.xy / max(abs(prevClip.w), 1e-6)) * 0.5 + 0.5;
        vec2 camVel = (vUv - prevUv) * uMotionBlur * smoothstep(0.45, 0.95, uSpeedFrac);
        vec2 radVel = normalize(dc + vec2(1e-5)) * (dist * dist) * (uBoost * 0.015);
        vel = camVel + radVel;

        float heroDist = length((vUv - uHeroScreen) * vec2(1.25, 1.55));
        vel *= smoothstep(0.18, 0.42, heroDist);

        float vl = length(vel);
        float maxR = 0.006 + uBoost * 0.0055;
        if (vl > maxR) vel *= maxR / vl;
      }

      vec3 col = max(vec3(0.0), texture2D(tDiffuse, vUv).rgb);
      float linCenter = linearDepth(dCenter);
      if (dot(vel, vel) > 0.0000004) {
        vec3 acc = col;
        float wSum = 1.0;
        for (int i = 0; i < 12; i++) {
          float fi = ((float(i) + 0.5 + jitter * 0.85) / 12.0) - 0.5;
          vec2 suv = clamp(vUv + vel * fi * 2.0, 0.0, 1.0);
          float ls = linearDepth(texture2D(tDepth, suv).r);
          float dw = smoothstep(4.5, 0.0, abs(ls - linCenter)) * (1.0 - abs(fi) * 0.5) + 0.04;
          vec3 s = max(vec3(0.0), texture2D(tDiffuse, suv).rgb);
          float l = dot(s, vec3(0.2126, 0.7152, 0.0722));
          if (l > 2.2) s *= 2.2 / l;
          acc += s * dw;
          wSum += dw;
        }
        col = acc / wSum;
      }

      // 2. Subtle boost-only edge CA (zero double vision during heavy MB)
      float vLen = length(vel);
      float ca = uBoost * dist * dist * 0.0020 * (1.0 - smoothstep(0.001, 0.006, vLen));
      if (ca > 0.0001) {
        vec2 off = dc * ca;
        col.r = mix(col.r, max(0.0, texture2D(tDiffuse, clamp(vUv + off, 0.0, 1.0)).r), 0.22);
        col.b = mix(col.b, max(0.0, texture2D(tDiffuse, clamp(vUv - off, 0.0, 1.0)).b), 0.22);
      }

      // 3. Velocity-faded AMD RCAS micro-sharpening
      float sharpAmt = 0.20 * (1.0 - smoothstep(0.0004, 0.0020, vLen));
      if (sharpAmt > 0.01) {
        vec3 cN = max(vec3(0.0), texture2D(tDiffuse, clamp(vUv + vec2(0.0, uTexel.y), 0.0, 1.0)).rgb);
        vec3 cS = max(vec3(0.0), texture2D(tDiffuse, clamp(vUv - vec2(0.0, uTexel.y), 0.0, 1.0)).rgb);
        vec3 cE = max(vec3(0.0), texture2D(tDiffuse, clamp(vUv + vec2(uTexel.x, 0.0), 0.0, 1.0)).rgb);
        vec3 cW = max(vec3(0.0), texture2D(tDiffuse, clamp(vUv - vec2(uTexel.x, 0.0), 0.0, 1.0)).rgb);
        vec3 mn = min(col, min(min(cN, cS), min(cE, cW)));
        vec3 mx = max(col, max(max(cN, cS), max(cE, cW)));
        col = clamp(col + (col - (cN + cS + cE + cW) * 0.25) * sharpAmt, mn, mx);
      }

      // 3b & 5. Composite bilateral-blurred half-res SSAO + sky god-rays (SINGLE fetch!)
      vec4 aux = uUseAux > 0.5 ? texture2D(tAux, vUv) : vec4(0.0, 0.0, 0.0, 1.0);
      float maxC = max(col.r, max(col.g, col.b));
      float emisMask = smoothstep(0.85, 1.85, maxC);
      col *= mix(clamp(aux.a, 0.62, 1.0), 1.0, emisMask);

      // 4. Composite normalized silky Karis soft-knee Dual-Kawase bloom directly in linear HDR!
      if (uBloomStrength > 0.001) {
        col += max(vec3(0.0), texture2D(tBloom, vUv).rgb) * uBloomStrength;
      }
      col += max(vec3(0.0), aux.rgb);

      // 6. Exposure + Linear AgX Punchy Cinematic Tone Mapping
      col *= uExposure;
      col = toneMapAgXPunchy(col);

      // 7. Theme Color Grade (rich deep shadows, crisp sunlit warmth — zero hazy milk!)
      float lum = dot(col, vec3(0.299, 0.587, 0.114));
      if (uThemeMode < 0.5) {
        col *= mix(vec3(0.96, 0.99, 1.04), vec3(1.04, 1.01, 0.96), smoothstep(0.22, 0.86, lum));
      } else if (uThemeMode < 1.5) {
        col *= mix(vec3(0.96, 0.89, 1.05), vec3(1.08, 0.95, 0.84), smoothstep(0.22, 0.86, lum));
      } else {
        col *= mix(vec3(0.94, 0.97, 1.06), vec3(1.03, 1.04, 1.08), smoothstep(0.16, 0.80, lum));
      }

      // 8. Soft vignette + Linear -> sRGB + exact 1-LSB post-sRGB anti-banding dither!
      float vig = smoothstep(1.12, 0.40, dist);
      col *= mix(0.84, 1.0, vig);
      vec3 srgb = linearToSRGB(clamp(col, 0.0, 1.0));
      gl_FragColor = vec4(clamp(srgb + (ign(gl_FragCoord.xy) - 0.5) / 255.0, 0.0, 1.0), 1.0);
    }`,
};

export function createPostFX(renderer, scene, camera, width, height, dpr) {
  const w = Math.max(1, width | 0);
  const h = Math.max(1, height | 0);
  const rw = Math.max(1, Math.round(w * dpr));
  const rh = Math.max(1, Math.round(h * dpr));

  const isWebGL2 = !!(renderer.capabilities && renderer.capabilities.isWebGL2);
  const rtType = isWebGL2 ? THREE.HalfFloatType : THREE.UnsignedByteType;

  const depthTex = new THREE.DepthTexture(rw, rh);
  depthTex.type = isWebGL2 ? THREE.UnsignedIntType : THREE.UnsignedShortType;
  depthTex.format = THREE.DepthFormat;

  const sceneRT = new THREE.WebGLRenderTarget(rw, rh, {
    type: rtType, format: THREE.RGBAFormat,
    minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
    depthBuffer: true, stencilBuffer: false, depthTexture: depthTex,
  });

  const colorOpts = {
    type: rtType, format: THREE.RGBAFormat,
    minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
    depthBuffer: false, stencilBuffer: false,
  };
  const histA = new THREE.WebGLRenderTarget(rw, rh, colorOpts);
  const histB = new THREE.WebGLRenderTarget(rw, rh, colorOpts);
  const hw = Math.max(1, rw >> 1), hh = Math.max(1, rh >> 1);
  const auxRT = new THREE.WebGLRenderTarget(hw, hh, colorOpts);
  const auxBlurRT = new THREE.WebGLRenderTarget(hw, hh, colorOpts);

  // 4-mip Dual-Kawase pyramid (skip unused upRTs[MIPS-1] allocation!)
  const MIPS = 4;
  const downRTs = [];
  const upRTs = [];
  for (let i = 0; i < MIPS; i++) {
    const mw = Math.max(1, rw >> (i + 1));
    const mh = Math.max(1, rh >> (i + 1));
    downRTs.push(new THREE.WebGLRenderTarget(mw, mh, colorOpts));
    if (i < MIPS - 1) upRTs.push(new THREE.WebGLRenderTarget(mw, mh, colorOpts));
  }

  const downMat = new THREE.ShaderMaterial({
    uniforms: {
      tSrc: { value: null },
      uTexel: { value: new THREE.Vector2(1 / rw, 1 / rh) },
      uFirst: { value: 1.0 },
      uThreshold: { value: 1.18 },
      uKnee: { value: 0.35 },
    },
    vertexShader: BLOOM_DOWN_MAT_DEF.vertexShader,
    fragmentShader: BLOOM_DOWN_MAT_DEF.fragmentShader,
    depthWrite: false, depthTest: false,
  });
  const downQuad = new FullScreenQuad(downMat);

  const upMat = new THREE.ShaderMaterial({
    uniforms: {
      tLow: { value: null },
      tHigh: { value: null },
      uTexel: { value: new THREE.Vector2(1 / rw, 1 / rh) },
      uScatter: { value: 0.42 },
    },
    vertexShader: BLOOM_UP_MAT_DEF.vertexShader,
    fragmentShader: BLOOM_UP_MAT_DEF.fragmentShader,
    depthWrite: false, depthTest: false,
  });
  const upQuad = new FullScreenQuad(upMat);

  const taaMat = new THREE.ShaderMaterial({
    uniforms: {
      tDiffuse: { value: sceneRT.texture },
      tHistory: { value: histA.texture },
      tDepth: { value: depthTex },
      uTexel: { value: new THREE.Vector2(1 / rw, 1 / rh) },
      uInvCurVP: { value: new THREE.Matrix4() },
      uPrevVP: { value: new THREE.Matrix4() },
      uFeedback: { value: 0.80 },
      uValid: { value: 0.0 },
    },
    vertexShader: TAA_MAT_DEF.vertexShader,
    fragmentShader: TAA_MAT_DEF.fragmentShader,
    depthWrite: false, depthTest: false,
  });
  const taaQuad = new FullScreenQuad(taaMat);

  const auxMat = new THREE.ShaderMaterial({
    uniforms: {
      tDiffuse: { value: sceneRT.texture },
      tDepth: { value: depthTex },
      uTexel: { value: new THREE.Vector2(1 / rw, 1 / rh) },
      uInvProj: { value: new THREE.Matrix4() },
      uNear: { value: camera.near || 0.5 },
      uFar: { value: camera.far || 2200 },
      uSunScreen: { value: new THREE.Vector2(0.5, 0.72) },
      uGodRay: { value: 0.0 },
      uRayColor: { value: new THREE.Color(0xffe6b8) },
      uTime: { value: 0.0 },
    },
    vertexShader: AUX_MAT_DEF.vertexShader,
    fragmentShader: AUX_MAT_DEF.fragmentShader,
    depthWrite: false, depthTest: false,
  });
  const auxQuad = new FullScreenQuad(auxMat);

  const auxBlurMat = new THREE.ShaderMaterial({
    uniforms: {
      tAux: { value: auxRT.texture },
      tDepth: { value: depthTex },
      uTexel: { value: new THREE.Vector2(1 / hw, 1 / hh) },
      uNear: { value: camera.near || 0.5 },
      uFar: { value: camera.far || 2200 },
    },
    vertexShader: AUX_BLUR_DEF.vertexShader,
    fragmentShader: AUX_BLUR_DEF.fragmentShader,
    depthWrite: false, depthTest: false,
  });
  const auxBlurQuad = new FullScreenQuad(auxBlurMat);

  const gradeMat = new THREE.ShaderMaterial({
    uniforms: {
      tDiffuse: { value: sceneRT.texture },
      tBloom: { value: upRTs[0].texture },
      tAux: { value: auxBlurRT.texture },
      tDepth: { value: depthTex },
      uTexel: { value: new THREE.Vector2(1 / rw, 1 / rh) },
      uInvCurVP: { value: new THREE.Matrix4() },
      uPrevVP: { value: new THREE.Matrix4() },
      uNear: { value: camera.near || 0.5 },
      uFar: { value: camera.far || 2200 },
      uBloomStrength: { value: 0.16 },
      uUseAux: { value: 1.0 },
      uMotionBlur: { value: 0.44 },
      uBoost: { value: 0.0 },
      uSpeedFrac: { value: 0.0 },
      uHeroScreen: { value: new THREE.Vector2(0.5, 0.36) },
      uExposure: { value: 0.99 },
      uThemeMode: { value: 0.0 },
      uTime: { value: 0.0 },
      uValidPrev: { value: 0.0 },
      uEnableMotionBlur: { value: 1.0 },
    },
    vertexShader: GRADE_MAT_DEF.vertexShader,
    fragmentShader: GRADE_MAT_DEF.fragmentShader,
    depthWrite: false, depthTest: false,
  });
  const gradeQuad = new FullScreenQuad(gradeMat);

  const renderPass = { scene };
  const prevVP = new THREE.Matrix4();
  const curVP = new THREE.Matrix4();
  const invCurVP = new THREE.Matrix4();
  const cachedInvProj = new THREE.Matrix4();
  let lastProjSig = '';
  const savedProj = new THREE.Matrix4();

  let hasPrev = false;
  let validHist = false;
  let writeIdx = 0;
  let frame = 0;
  let enableTaa = true;
  let enableBloom = true;
  let enableMB = true;

  return {
    renderPass,
    composer: { setPixelRatio() {}, setSize() {} },
    setSize(nw, nh, ndpr) {
      const pw = Math.max(1, Math.round(nw * ndpr));
      const ph = Math.max(1, Math.round(nh * ndpr));
      sceneRT.setSize(pw, ph);
      histA.setSize(pw, ph);
      histB.setSize(pw, ph);
      const nhw = Math.max(1, pw >> 1), nhh = Math.max(1, ph >> 1);
      auxRT.setSize(nhw, nhh);
      auxBlurRT.setSize(nhw, nhh);
      for (let i = 0; i < MIPS; i++) {
        const mw = Math.max(1, pw >> (i + 1));
        const mh = Math.max(1, ph >> (i + 1));
        downRTs[i].setSize(mw, mh);
        if (i < MIPS - 1) upRTs[i].setSize(mw, mh);
      }
      taaMat.uniforms.uTexel.value.set(1 / pw, 1 / ph);
      auxMat.uniforms.uTexel.value.set(1 / pw, 1 / ph);
      auxBlurMat.uniforms.uTexel.value.set(1 / nhw, 1 / nhh);
      gradeMat.uniforms.uTexel.value.set(1 / pw, 1 / ph);
      hasPrev = false;
      validHist = false;
    },
    setTier(tier) {
      if (tier === 'high') { enableTaa = true; enableBloom = true; enableMB = true; }
      else if (tier === 'medium') { enableTaa = false; enableBloom = true; enableMB = false; }
      else { enableTaa = false; enableBloom = false; enableMB = false; }
      hasPrev = false;
      validHist = false;
    },
    resetHistory() {
      hasPrev = false;
      validHist = false;
    },
    renderFrame({ dt, time, boostAmt, speedFrac, allowMotionBlur = true, sunScreenX, sunScreenY, heroScreenX = 0.5, heroScreenY = 0.36, godRay, rayColorHex, exposure, theme }) {
      const activeScene = renderPass.scene || scene;
      const pw = Math.max(1, sceneRT.width);
      const ph = Math.max(1, sceneRT.height);

      camera.updateMatrixWorld(true);
      camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
      curVP.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      invCurVP.copy(curVP).invert();

      // Step 1: Render linear HDR scene with Halton sub-pixel jitter
      savedProj.copy(camera.projectionMatrix);
      if (enableTaa) {
        const [jx, jy] = HALTON[frame % HALTON.length];
        camera.projectionMatrix.elements[8] += (jx * 2.0) / pw;
        camera.projectionMatrix.elements[9] += (jy * 2.0) / ph;
      }
      renderer.setRenderTarget(sceneRT);
      renderer.clear();
      renderer.render(activeScene, camera);
      if (enableTaa) camera.projectionMatrix.copy(savedProj);

      // Step 2: 5-tap Catmull-Rom TAA
      let colorTex = sceneRT.texture;
      if (enableTaa) {
        const readHist = writeIdx === 0 ? histA : histB;
        const writeHist = writeIdx === 0 ? histB : histA;
        taaMat.uniforms.tDiffuse.value = sceneRT.texture;
        taaMat.uniforms.tHistory.value = readHist.texture;
        taaMat.uniforms.tDepth.value = depthTex;
        taaMat.uniforms.uInvCurVP.value.copy(invCurVP);
        taaMat.uniforms.uPrevVP.value.copy(hasPrev ? prevVP : curVP);
        taaMat.uniforms.uValid.value = validHist ? 1.0 : 0.0;
        renderer.setRenderTarget(writeHist);
        taaQuad.render(renderer);
        colorTex = writeHist.texture;
        writeIdx = 1 - writeIdx;
        validHist = true;
      }

      // Step 3: 4-mip Karis Soft-Knee Dual-Kawase Bloom (NO full-res bloomRT copy!)
      if (enableBloom) {
        let srcTex = colorTex;
        let sw = pw, sh = ph;
        for (let i = 0; i < MIPS; i++) {
          downMat.uniforms.tSrc.value = srcTex;
          downMat.uniforms.uTexel.value.set(1 / sw, 1 / sh);
          downMat.uniforms.uFirst.value = i === 0 ? 1.0 : 0.0;
          renderer.setRenderTarget(downRTs[i]);
          downQuad.render(renderer);
          srcTex = downRTs[i].texture;
          sw = downRTs[i].width;
          sh = downRTs[i].height;
        }
        let lowTex = downRTs[MIPS - 1].texture;
        let lw = downRTs[MIPS - 1].width, lh = downRTs[MIPS - 1].height;
        for (let i = MIPS - 2; i >= 0; i--) {
          upMat.uniforms.tLow.value = lowTex;
          upMat.uniforms.tHigh.value = downRTs[i].texture;
          upMat.uniforms.uTexel.value.set(1 / lw, 1 / lh);
          renderer.setRenderTarget(upRTs[i]);
          upQuad.render(renderer);
          lowTex = upRTs[i].texture;
          lw = upRTs[i].width;
          lh = upRTs[i].height;
        }
      }

      // Step 3b: Half-res SSAO + god-rays (High tier only — Medium mobile keeps fast bloom only!)
      const useAux = enableTaa;
      if (useAux) {
        const pe = camera.projectionMatrix.elements;
        const sig = `${pe[0].toFixed(4)},${pe[5].toFixed(4)},${pe[10].toFixed(4)},${pe[14].toFixed(4)}`;
        if (sig !== lastProjSig) {
          cachedInvProj.copy(camera.projectionMatrix).invert();
          lastProjSig = sig;
        }
        auxMat.uniforms.tDiffuse.value = colorTex;
        auxMat.uniforms.tDepth.value = depthTex;
        auxMat.uniforms.uInvProj.value.copy(cachedInvProj);
        auxMat.uniforms.uNear.value = camera.near || 0.5;
        auxMat.uniforms.uFar.value = camera.far || 2200;
        auxMat.uniforms.uSunScreen.value.set(sunScreenX, sunScreenY);
        auxMat.uniforms.uGodRay.value = godRay;
        auxMat.uniforms.uRayColor.value.setHex(rayColorHex);
        auxMat.uniforms.uTime.value = time;
        renderer.setRenderTarget(auxRT);
        auxQuad.render(renderer);

        auxBlurMat.uniforms.tAux.value = auxRT.texture;
        auxBlurMat.uniforms.tDepth.value = depthTex;
        auxBlurMat.uniforms.uNear.value = camera.near || 0.5;
        auxBlurMat.uniforms.uFar.value = camera.far || 2200;
        renderer.setRenderTarget(auxBlurRT);
        auxBlurQuad.render(renderer);
      }

      // Step 4: Final MB + RCAS + Bloom + Aux(SSAO/Rays) + AgX Punchy + Grade + sRGB
      gradeMat.uniforms.tDiffuse.value = colorTex;
      gradeMat.uniforms.tBloom.value = upRTs[0].texture;
      gradeMat.uniforms.tAux.value = auxBlurRT.texture;
      gradeMat.uniforms.tDepth.value = depthTex;
      gradeMat.uniforms.uInvCurVP.value.copy(invCurVP);
      gradeMat.uniforms.uPrevVP.value.copy(hasPrev ? prevVP : curVP);
      gradeMat.uniforms.uNear.value = camera.near || 0.5;
      gradeMat.uniforms.uFar.value = camera.far || 2200;
      gradeMat.uniforms.uBloomStrength.value = enableBloom ? (theme === 'night' ? 0.20 : theme === 'sunset' ? 0.11 : 0.08) : 0.0;
      gradeMat.uniforms.uUseAux.value = useAux ? 1.0 : 0.0;
      gradeMat.uniforms.uValidPrev.value = hasPrev ? 1.0 : 0.0;
      gradeMat.uniforms.uEnableMotionBlur.value = (enableMB && allowMotionBlur) ? 1.0 : 0.0;
      gradeMat.uniforms.uBoost.value = boostAmt;
      gradeMat.uniforms.uSpeedFrac.value = speedFrac;
      gradeMat.uniforms.uHeroScreen.value.set(heroScreenX, heroScreenY);
      gradeMat.uniforms.uExposure.value = exposure;
      gradeMat.uniforms.uThemeMode.value = theme === 'night' ? 2.0 : theme === 'sunset' ? 1.0 : 0.0;
      gradeMat.uniforms.uTime.value = time;
      renderer.setRenderTarget(null);
      gradeQuad.render(renderer);

      prevVP.copy(curVP);
      hasPrev = true;
      frame++;
    },
    dispose() {
      sceneRT.dispose();
      histA.dispose();
      histB.dispose();
      auxRT.dispose();
      auxBlurRT.dispose();
      for (const rt of downRTs) rt.dispose();
      for (const rt of upRTs) rt.dispose();
      depthTex.dispose();
      downMat.dispose(); downQuad.dispose();
      upMat.dispose(); upQuad.dispose();
      taaMat.dispose(); taaQuad.dispose();
      auxMat.dispose(); auxQuad.dispose();
      auxBlurMat.dispose(); auxBlurQuad.dispose();
      gradeMat.dispose(); gradeQuad.dispose();
    },
  };
}
