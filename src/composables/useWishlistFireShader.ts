import { drawIdle } from './wishlistFlame';
import { lightWithStars, cancelLaunch } from './wishlistIgnition';
import { onScopeDispose, type InjectionKey } from 'vue';
import { isPointerAllowedForElement, type PointerLikeEvent } from '../ui/topLayerGuard';
import { setSnowdriftThermalState, triggerWinterFlamePopBurst } from './useWinterSnowdrift';

export type WishlistFireController = ReturnType<typeof useWishlistFireShader>;
export const WISHLIST_FIRE_KEY: InjectionKey<WishlistFireController> = Symbol('wishlist-fire-shader');

interface EmberParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  age: number;
  maxAge: number;
}

export interface CardFireProfile {
  seed: number;
  targetHot: boolean;
  frost: number;
  waveActive: boolean;
  wavePhase: number;
  waveStartedAt: number | null;
  frozenPhase?: number;
  cornerPower: number;
  enclose: number;
  flare: number;
  flareEnergy: number;
  pendAngle: number;
  pendVel: number;
  inflowNudged: boolean;
  lastLitCss: number;
  popActive: boolean;
  popPhase: number;
  popStartedAt: number | null;
  popBurstSpawned: boolean;
  embers: EmberParticle[];
  cornerSparks: EmberParticle[];
  lastSnowHot: boolean | null;
  lastSnowWaveActive: boolean | null;
  lastSnowWavePhase: number;
}

interface CardFireController {
  itemId: string;
  el: HTMLElement;
  flameCanvas: HTMLCanvasElement | null;
  prof: CardFireProfile;
  flameWasActive: boolean;
  reducedCornerDrawn: boolean;
  nearby: boolean;
}

interface FireRenderParams {
  w: number;
  h: number;
  padX: number;
  padBot: number;
  nowSec: number;
  seed: number;
  waveActive: boolean;
  waveBoost: number;
  headPos: number;
  tailPos: number;
  converge: number;
  inflow: number;
  cornerPower: number;
  enclose: number;
  flare: number;
  pop: number;
  baubleX: number;
  baubleY: number;
  isLight: boolean;
}

interface FireShaderEngineInstance {
  supported: boolean;
  /** The browser took the WebGL context away (driver reset, sleep, too many contexts). */
  isLost?: () => boolean;
  renderTo2D?: (
    ctx2d: CanvasRenderingContext2D,
    cw: number,
    ch: number,
    dpr: number,
    params: FireRenderParams,
  ) => void;
}

const VS_SRC = `
  attribute vec2 a_pos;
  void main() {
    gl_Position = vec4(a_pos, 0.0, 1.0);
  }
`;

export const WISHLIST_FIRE_WAVE_DURATION_MS = 9200;

export const WISHLIST_FIRE_FRAGMENT_SHADER = `
  precision highp float;

  uniform vec2  u_canvasSize;
  uniform vec2  u_cardSize;
  uniform vec2  u_padOffset;
  uniform float u_time;
  uniform float u_dpr;
  uniform float u_seed;
  uniform float u_waveActive;
  uniform float u_waveBoost;
  uniform float u_head;
  uniform float u_tail;
  uniform float u_converge;
  uniform float u_inflow;
  uniform float u_corner;
  uniform float u_enclose;
  uniform float u_flare;
  uniform float u_pop;
  uniform vec2  u_baublePos;
  uniform float u_isLight;

  vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
  vec2 mod289(vec2 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
  vec3 permute(vec3 x) { return mod289(((x * 34.0) + 1.0) * x); }

  float snoise(vec2 v) {
    const vec4 C = vec4(0.211324865405187, 0.366025403784439,
                       -0.577350269189626, 0.024390243902439);
    vec2 i  = floor(v + dot(v, C.yy));
    vec2 x0 = v - i + dot(i, C.xx);
    vec2 i1 = (x0.x > x0.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
    vec4 x12 = x0.xyxy + C.xxzz;
    x12.xy -= i1;
    i = mod289(i);
    vec3 p = permute(permute(i.y + vec3(0.0, i1.y, 1.0)) + i.x + vec3(0.0, i1.x, 1.0));
    vec3 m = max(0.5 - vec3(dot(x0, x0), dot(x12.xy, x12.xy), dot(x12.zw, x12.zw)), 0.0);
    m = m * m;
    m = m * m;
    vec3 x = 2.0 * fract(p * C.xxx) - 1.0;
    vec3 h = abs(x) - 0.5;
    vec3 ox = floor(x + 0.5);
    vec3 a0 = x - ox;
    m *= 1.79284291400159 - 0.85373472095314 * (a0 * a0 + h * h);
    vec3 g;
    g.x  = a0.x  * x0.x  + h.x  * x0.y;
    g.yz = a0.yz * x12.xz + h.yz * x12.yw;
    return 130.0 * dot(m, g);
  }

  float laminarFbm(vec2 p) {
    mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
    float f = 0.64 * snoise(p);
    p = rot * p * 1.82 + vec2(2.3, 4.1);
    f += 0.36 * snoise(p);
    return f;
  }

  float sdRoundedBox(vec2 p, vec2 b, float r) {
    vec2 q = abs(p) - b + r;
    return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;
  }

  float smax(float a, float b, float k) {
    float h = clamp(0.5 + 0.5 * (b - a) / max(0.001, k), 0.0, 1.0);
    return mix(a, b, h) + k * h * (1.0 - h);
  }

  float evalWaveFuel(vec2 q, vec2 halfS) {
    if (u_waveActive < 0.5) return 0.0;
    float vFrac = clamp((q.y + halfS.y) / max(1.0, u_cardSize.y), 0.0, 1.0);
    float uHoriz = clamp((q.x + halfS.x) / max(1.0, u_cardSize.x), 0.0, 1.0);
    float cornerDist = min(uHoriz, 1.0 - uHoriz) * 2.0;

    float botMaskE = (1.0 - smoothstep(0.0, 0.12, vFrac)) * smoothstep(0.04, 0.22, cornerDist);
    float topMaskE = smoothstep(0.88, 1.0, vFrac);
    float sEnter = mix(vFrac * 0.96, cornerDist * 0.22, botMaskE);
    sEnter = mix(sEnter, 0.96 + cornerDist * 0.18, topMaskE);

    float invU = 1.0 - uHoriz;
    float sLeave = 0.10 * invU + (0.72 + 0.90 * invU) * vFrac;

    float lead  = u_head * 1.36;
    float trail = u_tail * 1.86;
    float enter = clamp((lead - sEnter) / 0.22, 0.0, 1.0);
    float leave = clamp((sLeave - trail + 0.14) / 0.26, 0.0, 1.0);
    return sin(enter * 1.5707963) * sin(leave * 1.5707963);
  }

  vec2 evalInflowStream(vec2 p, vec2 halfS, float t) {
    if (u_inflow <= 0.003 || u_inflow >= 0.998) return vec2(0.0);
    if (p.x < -halfS.x - 14.0 || p.x > -halfS.x + 56.0 || p.y > halfS.y + 18.5 || p.y < halfS.y - 52.0) {
      return vec2(0.0);
    }

    float outX   = max(0.0, -halfS.x - p.x);
    float outTop = max(0.0, p.y - halfS.y);
    float gapFenceIn = (1.0 - smoothstep(10.5, 13.0, outX))
                     * (1.0 - smoothstep(15.0, 18.0, outTop));
    if (gapFenceIn <= 0.004) return vec2(0.0);

    vec2 bCenter = vec2(-halfS.x + u_baublePos.x, halfS.y - u_baublePos.y);
    vec2 wick = vec2(bCenter.x, bCenter.y - 9.2);
    vec2 v = p - wick;
    float r = length(v);
    if (r > 54.0) return vec2(0.0);

    float ang = atan(v.y, v.x);
    float sectorMask = smoothstep(0.98, 1.26, ang) * (1.0 - smoothstep(2.80, 3.08, ang));
    if (sectorMask <= 0.004) return vec2(0.0);

    float dSphere = length(p - bCenter) - 14.5;
    float glassWallMask = 1.0 - smoothstep(-1.2, 0.7, dSphere);
    float rimGuard = mix(1.0, glassWallMask, smoothstep(2.52, 2.90, ang) + (1.0 - smoothstep(1.02, 1.32, ang)));
    rimGuard = clamp(rimGuard, 0.0, 1.0);

    float swirlAng = ang + (r / 30.0) * 0.34 * sin(ang - 2.12);
    vec2 fUv = vec2(swirlAng * 2.30 + u_seed * 3.1, r / 13.0 + t * 1.40);
    float curlIn = laminarFbm(fUv);
    float detailIn = snoise(fUv * 1.85 + vec2(curlIn * 0.65, t * 1.25));

    float fanWave = 0.5 + 0.5 * sin(swirlAng * 6.4 + curlIn * 1.65 + r * 0.08 + t * 1.30 + u_seed * 2.1);
    float tongueCrest = pow(clamp(fanWave * 1.20 - 0.14, 0.0, 1.0), 1.65);

    float diveFront = 1.0 - smoothstep(0.0, 0.40, u_inflow);
    float rInner = max(0.0, 27.0 * diveFront - 7.5 * tongueCrest * (1.0 - 0.5 * diveFront));

    float retract = smoothstep(0.20, 0.95, u_inflow);
    float rOuter = mix(26.5, 5.5, retract) + mix(21.5, 8.0, retract) * tongueCrest;

    float endGlassClip = mix(1.0, glassWallMask, smoothstep(0.72, 0.95, u_inflow));

    float enterIn = smoothstep(rInner - 1.8, rInner + 4.2, r);
    float leaveOut = 1.0 - smoothstep(rOuter - 8.5, rOuter + 1.2, r);
    float radialBody = enterIn * leaveOut;
    if (radialBody <= 0.004) return vec2(0.0);

    float ridge = pow(clamp(1.0 - abs(curlIn * 0.92), 0.0, 1.0), 1.15);
    float normR = clamp((r - rInner) / max(5.0, rOuter - rInner), 0.0, 1.0);
    float coreFocus = mix(1.10, 0.64, pow(normR, 0.75));
    float inflowEnv = sin(clamp(u_inflow * 1.03, 0.0, 1.0) * 3.14159265);

    float hInflow = radialBody
                  * (0.34 + 0.76 * tongueCrest)
                  * (0.68 + 0.34 * ridge + 0.12 * detailIn)
                  * coreFocus
                  * sectorMask
                  * rimGuard
                  * endGlassClip
                  * gapFenceIn
                  * pow(inflowEnv, 0.34);

    float sInflow = radialBody * (1.0 - tongueCrest * 0.6) * smoothstep(0.4, 0.95, normR)
                  * sectorMask * rimGuard * endGlassClip * gapFenceIn * inflowEnv * 0.45;

    return vec2(hInflow, sInflow);
  }

  vec2 evalLanternFlame(vec2 p, vec2 halfS, float t) {
    if (u_pop > 0.001) {
      vec2 bCenter = vec2(-halfS.x + u_baublePos.x, halfS.y - u_baublePos.y);
      vec2 dp = p - (bCenter + vec2(0.0, -1.0 + u_pop * 3.0));
      float dist = length(dp);
      float ang = atan(dp.y, dp.x);
      float wobble = snoise(vec2(cos(ang) * 1.8 + u_seed, sin(ang) * 1.8 - u_pop * 4.5)) * (1.8 + 3.2 * u_pop);

      if (u_pop < 0.24) {
        float k = u_pop / 0.24;
        float rad = mix(6.5, 11.2, sin(k * 1.5707963)) + wobble * 0.35;
        float h = (1.0 - smoothstep(rad * 0.25, rad, dist)) * (1.0 + 0.35 * k);
        return vec2(h, 0.0);
      } else {
        float k = clamp((u_pop - 0.24) / 0.76, 0.0, 1.0);
        float outerR = mix(11.2, 16.5, pow(k, 0.55)) + wobble * 0.75;
        float innerR = mix(0.5,  16.2, pow(k, 0.42)) - wobble * 0.45;
        float ring = smoothstep(innerR - 1.2, innerR + 1.4, dist) * (1.0 - smoothstep(outerR - 1.6, outerR + 0.8, dist));
        float droplets = smoothstep(0.25 + k * 0.55, 0.85, 0.5 + 0.5 * sin(ang * 7.0 + wobble * 1.4));
        float fade = 1.0 - smoothstep(0.45, 0.96, k);
        float dSphere = dist - 14.4;
        float glassClip = 1.0 - smoothstep(-1.0, 1.2, dSphere);
        return vec2(ring * mix(1.0, droplets, k) * fade * 1.15 * glassClip, fade * 0.45 * glassClip * (1.0 - smoothstep(8.0, 14.0, dist)));
      }
    }

    if (u_corner <= 0.004) return vec2(0.0);

    vec2 bCenter = vec2(-halfS.x + u_baublePos.x, halfS.y - u_baublePos.y);
    vec2 hearthOpen  = vec2(-halfS.x + 6.0, halfS.y - 14.0);
    vec2 hearthGlass = vec2(bCenter.x, bCenter.y - 11.2);
    vec2 hearth = mix(hearthOpen, hearthGlass, u_enclose);

    float tf = t * (1.0 + 0.85 * u_flare);
    vec2 lp = p - hearth;
    float baseH = mix(25.0, mix(17.2, 25.2, u_flare), u_enclose);
    float hFlame = baseH * (0.90 + (0.10 + 0.06 * u_flare) * sin(tf * 3.1 + u_seed * 1.9)) * (0.45 + 0.55 * u_corner);
    float vy = lp.y / max(3.5, hFlame);
    if (vy < -0.15 || vy > 1.22) return vec2(0.0);

    float sWave = sin(vy * 4.5 - tf * 3.6 + u_seed * 2.3) * (1.9 + 1.4 * u_flare)
                + snoise(vec2(vy * 1.7 - tf * 2.0, u_seed * 4.7)) * (1.7 + 1.3 * u_flare);
    float sway = sWave * pow(clamp(vy, 0.0, 1.2), 0.85);

    float lowBase = smoothstep(-0.13, 0.13, vy);
    float slenderTaper = pow(clamp(1.08 - vy, 0.0, 1.08), mix(0.80, 0.66, u_flare));
    float baseW = mix(6.4, mix(4.6, 6.8, u_flare), u_enclose);
    float halfW = baseW * lowBase * slenderTaper * (0.45 + 0.55 * u_corner);

    float rx = abs(lp.x - sway) / max(0.35, halfW);

    float lickMod = snoise(vec2((lp.x - sway) * 0.22, vy * 2.5 - tf * 2.5 + u_seed * 3.1)) * (0.24 + 0.14 * u_flare) * clamp(vy, 0.0, 1.1);
    float heat = clamp(1.06 + 0.24 * u_flare - rx + lickMod, 0.0, 1.25)
               * smoothstep(-0.13, 0.04, vy)
               * smoothstep(1.16, 0.14, vy);

    float wisp = (1.0 - abs(rx - 0.85)) * smoothstep(0.26, 0.65, vy) * (1.0 - smoothstep(0.92, 1.20, vy)) * (0.55 + 0.35 * u_flare);

    float dSphere = length(p - bCenter) - 14.5;
    float glassContain = mix(1.0, 1.0 - smoothstep(-1.4, 0.7, dSphere), u_enclose);

    return vec2(heat * glassContain * u_corner, max(0.0, wisp) * glassContain * u_corner);
  }

  vec4 firePalette(float heat, float smokeRibbon, float ambientGlow, float isLight) {
    float flameMask = smoothstep(0.24, 0.295, heat);

    vec3 cOuterOrange = vec3(0.97, 0.49, 0.09);
    vec3 cCrimsonFold = isLight > 0.5 ? vec3(0.84, 0.19, 0.06) : vec3(0.87, 0.22, 0.08);
    vec3 cSunYellow   = vec3(1.00, 0.82, 0.08);
    vec3 cPaleLemon   = vec3(1.00, 0.93, 0.52);
    vec3 cWhiteCore   = vec3(1.00, 0.99, 0.93);

    vec3 flameCol = cOuterOrange;
    flameCol = mix(flameCol, cCrimsonFold, smoothstep(0.30, 0.35, heat));
    flameCol = mix(flameCol, cOuterOrange, smoothstep(0.41, 0.46, heat));
    flameCol = mix(flameCol, cSunYellow,   smoothstep(0.47, 0.525, heat));
    flameCol = mix(flameCol, cPaleLemon,   smoothstep(0.68, 0.74, heat));
    flameCol = mix(flameCol, cWhiteCore,   smoothstep(0.79, 0.86, heat));

    float smokeAlpha = smokeRibbon * (1.0 - flameMask * 0.65) * (isLight > 0.5 ? 0.13 : 0.14);
    vec3 smokeCol = isLight > 0.5 ? vec3(0.92, 0.58, 0.32) : vec3(0.88, 0.90, 0.95);

    float glowAlpha = ambientGlow * (isLight > 0.5 ? 0.16 : 0.22) * (1.0 - flameMask);
    vec3 glowCol = vec3(1.00, 0.62, 0.16);

    float totalAlpha = clamp(flameMask * 0.97 + smokeAlpha + glowAlpha, 0.0, 1.0);
    if (totalAlpha <= 0.004) return vec4(0.0);

    vec3 premul = flameCol * (flameMask * 0.97) + smokeCol * smokeAlpha + glowCol * glowAlpha;
    return vec4(premul, totalAlpha);
  }

  void main() {
    vec2 cssFrag = gl_FragCoord.xy / u_dpr;
    vec2 cardCenter = u_padOffset + u_cardSize * 0.5;
    vec2 p = cssFrag - cardCenter;
    vec2 halfS = u_cardSize * 0.5;

    if (u_waveActive < 0.5) {
      if (p.x > -halfS.x + 50.0 || p.y < halfS.y - 50.0 || p.x < -halfS.x - 12.0 || p.y > halfS.y + 14.0) {
        gl_FragColor = vec4(0.0);
        return;
      }
    }

    float dRaw = sdRoundedBox(p, halfS, 17.0);
    bool inTopLeftLanternZone = (u_inflow > 0.003)
      ? (p.x < -halfS.x + 92.0 && p.y > halfS.y - 84.0)
      : (p.x < -halfS.x + 50.0 && p.y > halfS.y - 50.0);
    if ((!inTopLeftLanternZone && dRaw < -4.0) || dRaw > 21.0) {
      gl_FragColor = vec4(0.0);
      return;
    }

    float t = u_time * 0.44;

    vec2 lanternRes = evalLanternFlame(p, halfS, t);
    float heat = lanternRes.x;
    float smokeRibbon = lanternRes.y;
    float ambientGlow = pow(clamp(lanternRes.x * 1.15, 0.0, 1.0), 1.8) * 0.55;

    if (u_inflow > 0.003) {
      vec2 inflowRes = evalInflowStream(p, halfS, t);
      if (inflowRes.x > 0.004 || inflowRes.y > 0.004) {
        heat = smax(heat, inflowRes.x, 0.16);
        smokeRibbon = max(smokeRibbon, inflowRes.y);
        ambientGlow = max(ambientGlow, pow(clamp(inflowRes.x, 0.0, 1.0), 1.7) * 0.42);
      }
    }

    if (u_waveActive > 0.5 && dRaw >= -3.8 && dRaw <= 19.5) {
      float outX   = max(0.0, abs(p.x) - halfS.x);
      float outTop = max(0.0, p.y - halfS.y);
      float outBot = max(0.0, -halfS.y - p.y);
      float gapFence = (1.0 - smoothstep(10.8, 13.1, outX))
                     * (1.0 - smoothstep(15.5, 18.3, outTop))
                     * (1.0 - smoothstep(5.5,  8.5,  outBot));

      if (gapFence > 0.004) {
        vec2 seedOff = vec2(u_seed * 11.3, u_seed * 6.7);
        vec2 uv = vec2(p.x / 18.0, p.y / 38.0) + seedOff;
        float qx = laminarFbm(uv + vec2(0.0, -t * 1.35));
        float qy = laminarFbm(uv + vec2(3.7, -t * 1.55 + 2.1));
        float curl = laminarFbm(uv * 1.25 + 0.54 * vec2(qx, qy) + vec2(1.4, -t * 1.80));

        float sideMask = smoothstep(halfS.x - 16.0, halfS.x + 1.0, abs(p.x)) * (1.0 - smoothstep(halfS.y - 4.0, halfS.y + 10.0, p.y));
        float topMask  = smoothstep(halfS.y - 12.0, halfS.y + 3.0, p.y);

        float wallPhase = p.y / 11.5 - t * 3.2 + curl * 1.35 + u_seed * 2.7;
        float wallEnv   = 0.5 + 0.5 * sin(wallPhase) * (0.72 + 0.28 * snoise(vec2(p.y / 28.0 - t, sign(p.x))));
        float wallTongue = pow(clamp(wallEnv * 1.16 - 0.10, 0.0, 1.0), 1.55);

        float topLeanShift = u_converge * max(0.0, p.y - (halfS.y - 4.0)) * 0.36;
        float topPhase = (p.x + topLeanShift) / 8.2 + curl * 1.55 - p.y / 19.0 + u_seed * 4.1 + t * 1.05;
        float topEnv   = 0.5 + 0.5 * sin(topPhase) * (0.74 + 0.26 * snoise(vec2(p.x / 22.0, -t * 1.05)));
        float topTongue = pow(clamp(topEnv * 1.18 - 0.12, 0.0, 1.0), 1.65);

        float tongueCrest = mix(topTongue, wallTongue, sideMask);

        float wallInward = -sign(p.x) * sideMask * (1.2 + 11.4 * wallTongue);
        float lateralSway = curl * 6.0 * (1.0 - 0.45 * sideMask);
        float upwardAdvect = 5.5 + 15.5 * mix(qy * 0.5 + 0.5, topTongue, topMask);

        vec2 pAdv = vec2(p.x + wallInward - lateralSway * 0.55 + topMask * topLeanShift, p.y - upwardAdvect);
        float wFuel = max(evalWaveFuel(p, halfS) * 0.82, evalWaveFuel(pAdv, halfS));

        if (wFuel > 0.01) {
          float maxLocalReach = (0.9 + (11.8 * sideMask + 17.2 * topMask + 6.2 * (1.0 - max(sideMask, topMask))) * tongueCrest) * wFuel;
          float distOut = max(dRaw, 0.0);
          float dNorm = distOut / max(0.65, maxLocalReach);

          float thinBase = (1.0 - smoothstep(0.0, 1.1 * wFuel, distOut)) * 0.34;
          float ridge = pow(clamp(1.0 - abs(curl * 0.95), 0.0, 1.0), 1.15);
          float verticalProfile = pow(clamp(1.04 - dNorm, 0.0, 1.0), 0.62);
          float tongueBody = (0.66 + 0.38 * ridge) * verticalProfile * smoothstep(0.01, 0.16, tongueCrest);

          float interiorTrim = smoothstep(-2.8, 0.4, dRaw);
          float wHeat = (tongueBody * 0.98 + thinBase) * pow(wFuel, 0.55) * interiorTrim * gapFence;

          float wSmoke = smoothstep(0.76, 0.95, 1.0 - abs(curl))
                       * smoothstep(0.35, 0.85, dNorm)
                       * (1.0 - smoothstep(0.95, 1.32, dNorm))
                       * wFuel * interiorTrim * gapFence;

          heat = smax(heat, wHeat, 0.14);
          smokeRibbon = max(smokeRibbon, wSmoke);
          ambientGlow = max(ambientGlow, (1.0 - smoothstep(0.0, 7.5, distOut)) * 0.38 * wFuel * interiorTrim * gapFence);
        }
      }
    }

    gl_FragColor = firePalette(heat, smokeRibbon, ambientGlow, u_isLight);
  }
`;

let sharedEngine: FireShaderEngineInstance | null = null;

function createFireShaderEngine(): FireShaderEngineInstance {
  if (typeof document === 'undefined') return { supported: false };
  const glCanvas = document.createElement('canvas');
  let gl: WebGLRenderingContext | null = null;
  try {
    gl = glCanvas.getContext('webgl', {
      alpha: true,
      premultipliedAlpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: false,
    });
  } catch {
    return { supported: false };
  }
  if (!gl) return { supported: false };

  const compile = (type: number, src: string): WebGLShader | null => {
    const sh = gl!.createShader(type);
    if (!sh) return null;
    gl!.shaderSource(sh, src);
    gl!.compileShader(sh);
    if (!gl!.getShaderParameter(sh, gl!.COMPILE_STATUS)) {
      gl!.deleteShader(sh);
      return null;
    }
    return sh;
  };

  const vs = compile(gl.VERTEX_SHADER, VS_SRC);
  const fs = compile(gl.FRAGMENT_SHADER, WISHLIST_FIRE_FRAGMENT_SHADER);
  if (!vs || !fs) {
    if (vs) gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
    return { supported: false };
  }

  const prog = gl.createProgram();
  if (!prog) return { supported: false };
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    gl.deleteProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    return { supported: false };
  }

  gl.useProgram(prog);
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
    gl.STATIC_DRAW,
  );
  const aPos = gl.getAttribLocation(prog, 'a_pos');
  gl.enableVertexAttribArray(aPos);
  gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

  const locs = {
    canvasSize: gl.getUniformLocation(prog, 'u_canvasSize'),
    cardSize: gl.getUniformLocation(prog, 'u_cardSize'),
    padOffset: gl.getUniformLocation(prog, 'u_padOffset'),
    time: gl.getUniformLocation(prog, 'u_time'),
    dpr: gl.getUniformLocation(prog, 'u_dpr'),
    seed: gl.getUniformLocation(prog, 'u_seed'),
    waveActive: gl.getUniformLocation(prog, 'u_waveActive'),
    waveBoost: gl.getUniformLocation(prog, 'u_waveBoost'),
    head: gl.getUniformLocation(prog, 'u_head'),
    tail: gl.getUniformLocation(prog, 'u_tail'),
    converge: gl.getUniformLocation(prog, 'u_converge'),
    inflow: gl.getUniformLocation(prog, 'u_inflow'),
    corner: gl.getUniformLocation(prog, 'u_corner'),
    enclose: gl.getUniformLocation(prog, 'u_enclose'),
    flare: gl.getUniformLocation(prog, 'u_flare'),
    pop: gl.getUniformLocation(prog, 'u_pop'),
    baublePos: gl.getUniformLocation(prog, 'u_baublePos'),
    isLight: gl.getUniformLocation(prog, 'u_isLight'),
  };

  return {
    supported: true,
    isLost: () => gl!.isContextLost(),
    renderTo2D(ctx2d, cw, ch, dpr, params) {
      if (!gl || gl.isContextLost()) return;
      const pw = Math.floor(cw * dpr);
      const ph = Math.floor(ch * dpr);
      if (pw <= 0 || ph <= 0) return;
      if (glCanvas.width < pw || glCanvas.height < ph) {
        glCanvas.width = Math.max(glCanvas.width, pw);
        glCanvas.height = Math.max(glCanvas.height, ph);
      }

      gl.viewport(0, 0, pw, ph);
      gl.enable(gl.SCISSOR_TEST);
      const crop = !params.waveActive && !params.pop;
      const dx = crop ? Math.floor((params.padX - 13) * dpr) : 0;
      const dy = crop ? Math.floor((params.padBot + params.h - 51) * dpr) : 0;
      const dw = crop ? Math.ceil(65 * dpr) : pw;
      const dh = crop ? Math.ceil(67 * dpr) : ph;
      gl.scissor(dx, dy, dw, dh);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);

      gl.uniform2f(locs.canvasSize, cw, ch);
      gl.uniform2f(locs.cardSize, params.w, params.h);
      gl.uniform2f(locs.padOffset, params.padX, params.padBot);
      gl.uniform1f(locs.time, params.nowSec);
      gl.uniform1f(locs.dpr, dpr);
      gl.uniform1f(locs.seed, params.seed);
      gl.uniform1f(locs.waveActive, params.waveActive ? 1.0 : 0.0);
      gl.uniform1f(locs.waveBoost, params.waveBoost || 0.0);
      gl.uniform1f(locs.head, params.headPos);
      gl.uniform1f(locs.tail, params.tailPos);
      gl.uniform1f(locs.converge, params.converge || 0.0);
      gl.uniform1f(locs.inflow, params.inflow || 0.0);
      gl.uniform1f(locs.corner, params.cornerPower);
      gl.uniform1f(locs.enclose, params.enclose || 0.0);
      gl.uniform1f(locs.flare, params.flare || 0.0);
      gl.uniform1f(locs.pop, params.pop || 0.0);
      gl.uniform2f(locs.baublePos, params.baubleX || 21.0, params.baubleY || 25.0);
      gl.uniform1f(locs.isLight, params.isLight ? 1.0 : 0.0);

      gl.drawArrays(gl.TRIANGLES, 0, 6);

      if (crop) {
        ctx2d.drawImage(glCanvas, dx, glCanvas.height - dy - dh, dw, dh,
          dx / dpr, (ph - dy - dh) / dpr, dw / dpr, dh / dpr);
        return;
      }
      ctx2d.drawImage(
        glCanvas,
        0,
        glCanvas.height - ph,
        pw,
        ph,
        0,
        0,
        cw,
        ch,
      );
    },
  };
}

/** A lost context never draws again, so a new one is made; the pause keeps a browser that refuses from being asked every frame. */
const FIRE_ENGINE_RETRY_MS = 2000;
let engineRetryAt = 0;

export function getSharedFireShaderEngine(): FireShaderEngineInstance {
  if (!sharedEngine) {
    sharedEngine = createFireShaderEngine();
  } else if (sharedEngine.isLost?.()) {
    const now = performance.now();
    if (now >= engineRetryAt) {
      engineRetryAt = now + FIRE_ENGINE_RETRY_MS;
      const next = createFireShaderEngine();
      if (next.supported && !next.isLost?.()) sharedEngine = next;
    }
  }
  return sharedEngine;
}

export function resetSharedFireShaderEngineForTest(): void {
  sharedEngine = null;
  engineRetryAt = 0;
}

function easeSine(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return 0.5 - 0.5 * Math.cos(Math.PI * c);
}

function easeGentle(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return 0.78 * c + 0.22 * easeSine(c);
}

export function computeWishlistWaveTimeline(
  wavePhase: number,
  waveActive: boolean,
  targetHot: boolean,
): { headPos: number; tailPos: number; converge: number; inflow: number } {
  return {
    headPos: easeSine(wavePhase / 0.44),
    tailPos: easeGentle((wavePhase - 0.20) / 0.77),
    converge: waveActive ? easeGentle((wavePhase - 0.46) / 0.48) : 0.0,
    inflow:
      waveActive && targetHot
        ? Math.max(0, Math.min(1, (wavePhase - 0.58) / 0.40))
        : 0.0,
  };
}

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
}

function isLightTheme(): boolean {
  return typeof document !== 'undefined' && document.documentElement.dataset.theme === 'light';
}

function createProfile(isHot: boolean, index: number): CardFireProfile {
  return {
    seed: index * 1.7 + 0.6,
    targetHot: isHot,
    frost: isHot ? 0 : 1,
    waveActive: false,
    wavePhase: isHot ? 1 : 0,
    waveStartedAt: null,
    cornerPower: isHot ? 1 : 0,
    enclose: isHot ? 1 : 0,
    flare: 0,
    flareEnergy: 0,
    pendAngle: 0,
    pendVel: 0,
    inflowNudged: false,
    lastLitCss: isHot ? 1 : 0,
    popActive: false,
    popPhase: 0,
    popStartedAt: null,
    popBurstSpawned: false,
    embers: [],
    cornerSparks: [],
    lastSnowHot: null,
    lastSnowWaveActive: null,
    lastSnowWavePhase: -1,
  };
}

function applyProfileCssVars(el: HTMLElement, prof: CardFireProfile): void {
  el.style.setProperty('--frost-factor', prof.frost.toFixed(3));
  el.style.setProperty('--lantern-open', (prof.enclose || 0).toFixed(3));
  const lit = prof.popActive
    ? Math.max(0, 1 - (prof.popPhase || 0) * 1.15)
    : (prof.cornerPower || 0);
  el.style.setProperty('--bauble-lit', lit.toFixed(3));
  el.style.setProperty('--bauble-flare', (prof.flare || 0).toFixed(3));
  el.style.setProperty('--bauble-angle', `${(-(prof.pendAngle || 0)).toFixed(4)}rad`);
  if (!prof.popActive) {
    el.style.setProperty('--bauble-pop-scale', '1');
  }
}

function syncSnowdriftState(ctrl: CardFireController, force = false): void {
  const { el, prof } = ctrl;
  const changed =
    force
    || prof.lastSnowHot !== prof.targetHot
    || prof.lastSnowWaveActive !== prof.waveActive
    || (prof.waveActive && Math.abs(prof.wavePhase - prof.lastSnowWavePhase) >= 0.02);
  if (!changed) return;
  prof.lastSnowHot = prof.targetHot;
  prof.lastSnowWaveActive = prof.waveActive;
  prof.lastSnowWavePhase = prof.wavePhase;
  setSnowdriftThermalState(el, {
    hot: prof.targetHot,
    waveActive: prof.waveActive,
    wavePhase: prof.wavePhase,
  });
}

function drawFallbackBaubleFlame(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  baubleX: number,
  baubleY: number,
  cornerPower: number,
  flare: number,
  nowSec: number,
  seed: number,
): void {
  if (cornerPower <= 0.02) return;
  const cx = x0 + baubleX;
  const cy = y0 + baubleY + 3;
  const sway = Math.sin(nowSec * 3.2 + seed) * (1.2 + flare * 1.4);
  const h = (14 + flare * 5) * cornerPower;
  const w = (4.8 + flare * 1.5) * cornerPower;
  ctx.save();
  const grad = ctx.createRadialGradient(cx + sway * 0.4, cy - h * 0.25, 0.5, cx, cy - h * 0.35, h);
  grad.addColorStop(0, 'rgba(255, 252, 237, 0.96)');
  grad.addColorStop(0.4, 'rgba(255, 209, 20, 0.92)');
  grad.addColorStop(0.75, 'rgba(247, 125, 23, 0.85)');
  grad.addColorStop(1, 'rgba(222, 56, 20, 0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.ellipse(cx + sway * 0.35, cy - h * 0.35, w, h * 0.6, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

export function useWishlistFireShader(options?: { isDragging?: () => boolean }) {
  const profiles = new Map<string, CardFireProfile>();
  const controllers = new Map<string, CardFireController>();

  let rafId: number | null = null;
  let lastTick: number | null = null;
  let disposed = false;

  let prevPtr: { x: number; y: number; t: number } | null = null;
  let smoothVx = 0;
  let smoothVy = 0;
  let touchPtr: { x: number; y: number; t: number } | null = null;
  let touchSmoothVx = 0;
  let touchSmoothVy = 0;
  let lastTouchPointerTs = -Infinity;
  let pointerTouchCancelled = false;

  function drawCardFlames(ctrl: CardFireController, nowSec: number, dt: number): void {
    const { flameCanvas, prof } = ctrl;
    if (!flameCanvas || drawIdle(flameCanvas, prof, nowSec, isLightTheme())) return;
    const rect = ctrl.el.getBoundingClientRect();
    const isNarrow = typeof window !== 'undefined' && window.innerWidth <= 640;
    const padX = isNarrow ? 16 : 30;
    const padTop = 52;
    const padBot = 20;
    const cw = Math.round(rect.width + padX * 2);
    const ch = Math.round(rect.height + padTop + padBot);
    if (cw <= 40 || ch <= 54) return;

    const dpr = Math.min(2, (typeof window !== 'undefined' ? window.devicePixelRatio : 1) || 1);
    const targetW = Math.floor(cw * dpr);
    const targetH = Math.floor(ch * dpr);
    if (flameCanvas.width !== targetW || flameCanvas.height !== targetH) {
      flameCanvas.width = targetW;
      flameCanvas.height = targetH;
    }

    const ctx = flameCanvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cw, ch);

    const hasWave = prof.waveActive || prof.embers.length > 0;
    const cp = prof.cornerPower || 0;
    if (!hasWave && !prof.popActive && cp <= 0.008 && prof.cornerSparks.length === 0) return;

    const x0 = padX;
    const y0 = padTop;
    const w = rect.width;
    const h = rect.height;
    const light = isLightTheme();

    const { headPos, tailPos, converge, inflow } = computeWishlistWaveTimeline(
      prof.wavePhase,
      prof.waveActive,
      prof.targetHot,
    );

    const pAng = prof.pendAngle || 0;
    const baubleX = 21.0 + 25.0 * Math.sin(pAng);
    const baubleY = 25.0 * Math.cos(pAng);

    const engine = getSharedFireShaderEngine();
    if (engine.supported && engine.renderTo2D && !engine.isLost?.()) {
      engine.renderTo2D(ctx, cw, ch, dpr, {
        w,
        h,
        padX,
        padBot,
        nowSec,
        seed: prof.seed || 1.0,
        waveActive: prof.waveActive,
        waveBoost: prof.waveActive ? Math.sin(prof.wavePhase * Math.PI) : 0.0,
        headPos,
        tailPos,
        converge,
        inflow,
        cornerPower: cp,
        enclose: prof.enclose || 0,
        flare: prof.flare || 0,
        pop: prof.popActive ? prof.popPhase || 0 : 0,
        baubleX,
        baubleY,
        isLight: light,
      });
    } else {
      drawFallbackBaubleFlame(ctx, x0, y0, baubleX, baubleY, cp, prof.flare || 0, nowSec, prof.seed || 1);
    }

    if (dt > 0 && prof.waveActive && Math.random() < 0.14 && prof.embers.length < 8) {
      const onLeft = Math.random() < 0.5;
      const ey = y0 + h * (0.18 + Math.random() * 0.65);
      prof.embers.push({
        x: onLeft ? x0 - 2 - Math.random() * 5 : x0 + w + 2 + Math.random() * 5,
        y: ey,
        vx: (onLeft ? -1 : 1) * (2 + Math.random() * 4),
        vy: -(14 + Math.random() * 18),
        r: 1.1 + Math.random() * 1.1,
        age: 0,
        maxAge: 0.55 + Math.random() * 0.4,
      });
    }

    const drawSparkList = (list: EmberParticle[]) => {
      for (let i = list.length - 1; i >= 0; i--) {
        const sp = list[i]!;
        sp.age += dt;
        if (sp.age >= sp.maxAge) {
          list.splice(i, 1);
          continue;
        }
        sp.x += (sp.vx + Math.sin(nowSec * 4.8 + i) * 6) * dt;
        sp.y += sp.vy * dt;
        const alpha = Math.sin((1 - sp.age / sp.maxAge) * Math.PI * 0.5);
        ctx.fillStyle = light
          ? `rgba(242, 118, 18, ${alpha * 0.82})`
          : `rgba(255, 220, 124, ${alpha * 0.84})`;
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, sp.r * alpha, 0, Math.PI * 2);
        ctx.fill();
      }
    };
    drawSparkList(prof.embers);
    drawSparkList(prof.cornerSparks);
  }

  function needsTick(reducedMotion: boolean): boolean {
    if (disposed) return false;
    if (typeof document !== 'undefined' && document.hidden) return false;
    for (const ctrl of controllers.values()) {
      if (!ctrl.el.isConnected || !ctrl.nearby) continue;
      const { prof } = ctrl;
      if (prof.waveActive || prof.popActive) return true;
      if (prof.embers.length > 0 || prof.cornerSparks.length > 0) return true;
      if (!reducedMotion && (prof.targetHot || (prof.cornerPower || 0) > 0.008)) return true;
      if (reducedMotion && prof.targetHot && !ctrl.reducedCornerDrawn) return true;
      const targetFrost = prof.targetHot ? 0 : 1;
      if (Math.abs(prof.frost - targetFrost) > 0.004) return true;
      const targetEnclose = prof.targetHot || prof.popActive ? 1 : 0;
      if (Math.abs((prof.enclose || 0) - targetEnclose) > 0.002) return true;
      const targetCorner = prof.targetHot ? 1 : 0;
      if (Math.abs((prof.cornerPower || 0) - targetCorner) > 0.003) return true;
      if (Math.abs(prof.flare || 0) > 0.002 || Math.abs(prof.flareEnergy || 0) > 0.002) return true;
      if (Math.abs(prof.pendAngle || 0) > 0.0005 || Math.abs(prof.pendVel || 0) > 0.001) return true;
      const hasAnyFlames =
        prof.waveActive
        || prof.popActive
        || prof.embers.length > 0
        || (prof.cornerPower || 0) > 0.008
        || prof.cornerSparks.length > 0;
      if (!hasAnyFlames && ctrl.flameWasActive) return true;
    }
    return false;
  }

  function tick(now: number): void {
    rafId = null;
    if (disposed) return;
    if (typeof document !== 'undefined' && document.hidden) return;

    const dt = lastTick !== null ? Math.min(0.05, Math.max(0.001, (now - lastTick) / 1000)) : 0.016;
    const nowSec = now / 1000;
    lastTick = now;

    const reducedMotion = prefersReducedMotion();

    controllers.forEach((ctrl) => {
      const { el, prof } = ctrl;
      if (!el.isConnected) return;

      if (!ctrl.nearby || el.dataset.gathering) return;
      if (typeof prof.frozenPhase === 'number') {
        prof.waveActive = prof.frozenPhase < 1;
        prof.wavePhase = prof.frozenPhase;
        el.dataset.wavePhase = prof.wavePhase.toFixed(3);
      } else if (prof.waveActive) {
        const durMs = prof.targetHot ? WISHLIST_FIRE_WAVE_DURATION_MS : 1200;
        const startAt = prof.waveStartedAt ?? now;
        prof.wavePhase = Math.min(1, Math.max(0, (now - startAt) / durMs));
        el.dataset.wavePhase = prof.wavePhase.toFixed(3);
        if (prof.wavePhase >= 1) {
          prof.waveActive = false;
          el.dataset.wavePhase = '1.000';
        }
      }

      if (prof.popActive) {
        const popStartAt = prof.popStartedAt ?? now;
        prof.popPhase = Math.min(1, Math.max(0, (now - popStartAt) / 440));
        const popScale =
          prof.popPhase < 0.24
            ? 1 + 0.13 * Math.sin((prof.popPhase / 0.24) * (Math.PI * 0.5))
            : 1 + 0.13 * Math.cos(((prof.popPhase - 0.24) / 0.76) * (Math.PI * 0.5)) * (1 - prof.popPhase);
        el.style.setProperty('--bauble-pop-scale', popScale.toFixed(3));

        if (prof.popPhase >= 0.23 && !prof.popBurstSpawned && !reducedMotion) {
          prof.popBurstSpawned = true;
          const rect = el.getBoundingClientRect();
          const pAng = prof.pendAngle || 0;
          const bx = rect.left + 21.0 + 25.0 * Math.sin(pAng);
          const by = rect.top + 25.0 * Math.cos(pAng);
          triggerWinterFlamePopBurst(bx, by);
        }
        if (prof.popPhase >= 1) {
          prof.popActive = false;
          prof.popPhase = 0;
          el.classList.remove('is-popping');
          el.style.setProperty('--bauble-pop-scale', '1');
        }
      }

      prof.flareEnergy = (prof.flareEnergy || 0) * Math.exp(-dt * 1.45);
      if (prof.flareEnergy < 0.002) prof.flareEnergy = 0;
      const prevFlare = prof.flare || 0;
      const flareDiff = prof.flareEnergy - prevFlare;
      if (Math.abs(flareDiff) > 0.002) {
        const fRate = flareDiff > 0 ? 6.2 : 2.1;
        prof.flare = Math.max(0, Math.min(1, prevFlare + flareDiff * Math.min(1, dt * fRate)));
        el.style.setProperty('--bauble-flare', prof.flare.toFixed(3));
      } else if (prof.flareEnergy === 0 && prof.flare !== 0) {
        prof.flare = 0;
        el.style.setProperty('--bauble-flare', '0.000');
      }

      if (Math.abs(prof.pendAngle || 0) > 0.0005 || Math.abs(prof.pendVel || 0) > 0.001) {
        const ang = prof.pendAngle || 0;
        const vel = prof.pendVel || 0;
        prof.pendVel = vel + (-54.0 * ang - 3.6 * vel) * dt;
        prof.pendAngle = Math.max(-0.26, Math.min(0.26, ang + prof.pendVel * dt));
        if (Math.abs(prof.pendAngle) < 0.0005 && Math.abs(prof.pendVel) < 0.001) {
          prof.pendAngle = 0;
          prof.pendVel = 0;
        }
        el.style.setProperty('--bauble-angle', `${(-prof.pendAngle).toFixed(4)}rad`);
      }

      let targetCorner = 0;
      let targetEnclose = 0;
      if (prof.targetHot) {
        targetEnclose = 1;
        if (prof.waveActive) {
          const kindleProg = Math.max(0, Math.min(1, (prof.wavePhase - 0.64) / 0.32));
          targetCorner = 0.5 - 0.5 * Math.cos(Math.PI * kindleProg);
          if (prof.wavePhase > 0.63 && prof.wavePhase < 0.98) {
            const arrivalBell = Math.sin(
              Math.max(0, Math.min(1, (prof.wavePhase - 0.63) / 0.35)) * Math.PI,
            );
            prof.flareEnergy = Math.max(prof.flareEnergy || 0, 0.72 * arrivalBell);
            if (!prof.inflowNudged && prof.wavePhase > 0.68) {
              prof.inflowNudged = true;
              prof.pendVel = (prof.pendVel || 0) - 0.45;
            }
          }
        } else {
          targetCorner = 1;
        }
      } else {
        targetCorner = 0;
        targetEnclose = prof.popActive ? 1 : 0;
      }

      if (Math.abs((prof.cornerPower || 0) - targetCorner) > 0.003) {
        if (prof.targetHot && (prof.waveActive || targetCorner >= 0.999)) {
          prof.cornerPower = targetCorner;
        } else {
          const rate = prof.targetHot ? 4.5 : prof.popActive ? 9.0 : 2.4;
          const diff = targetCorner - (prof.cornerPower || 0);
          prof.cornerPower = (prof.cornerPower || 0) + Math.sign(diff) * Math.min(Math.abs(diff), dt * rate);
        }
      } else if (prof.cornerPower !== targetCorner) {
        prof.cornerPower = targetCorner;
      }

      const litFactor = prof.popActive
        ? Math.max(0, 1 - (prof.popPhase || 0) * 1.15)
        : prof.cornerPower || 0;
      if (
        Math.abs((prof.lastLitCss ?? -1) - litFactor) > 0.004
        || ((litFactor === 0 || litFactor === 1) && prof.lastLitCss !== litFactor)
      ) {
        prof.lastLitCss = litFactor;
        el.style.setProperty('--bauble-lit', litFactor.toFixed(3));
      }

      if (Math.abs((prof.enclose || 0) - targetEnclose) > 0.002) {
        prof.enclose =
          prof.targetHot || prof.popActive
            ? targetEnclose
            : Math.max(0, (prof.enclose || 0) - dt * 2.4);
        el.style.setProperty('--lantern-open', prof.enclose.toFixed(3));
      } else if (prof.enclose !== targetEnclose) {
        prof.enclose = targetEnclose;
        el.style.setProperty('--lantern-open', prof.enclose.toFixed(3));
      }

      const targetFrost = prof.targetHot ? 0 : 1;
      if (Math.abs(prof.frost - targetFrost) > 0.004) {
        const rate = prof.targetHot ? 0.55 : 0.24;
        const diff = targetFrost - prof.frost;
        prof.frost += Math.sign(diff) * Math.min(Math.abs(diff), dt * rate);
        el.style.setProperty('--frost-factor', prof.frost.toFixed(3));
      } else if (prof.frost !== targetFrost) {
        prof.frost = targetFrost;
        el.style.setProperty('--frost-factor', prof.frost.toFixed(3));
      }

      syncSnowdriftState(ctrl);

      const hasAnyFlames =
        prof.waveActive
        || prof.popActive
        || prof.embers.length > 0
        || (prof.cornerPower || 0) > 0.008
        || prof.cornerSparks.length > 0;

      if (!reducedMotion && hasAnyFlames && ctrl.flameCanvas) {
        drawCardFlames(ctrl, nowSec, dt);
        ctrl.flameWasActive = true;
      } else if (reducedMotion && prof.targetHot && !ctrl.reducedCornerDrawn && ctrl.flameCanvas) {
        drawCardFlames(ctrl, 0, 0);
        ctrl.reducedCornerDrawn = true;
        ctrl.flameWasActive = true;
      } else if (!hasAnyFlames && ctrl.flameWasActive && ctrl.flameCanvas) {
        const fctx = ctrl.flameCanvas.getContext('2d');
        fctx?.clearRect(0, 0, ctrl.flameCanvas.width, ctrl.flameCanvas.height);
        ctrl.flameWasActive = false;
        ctrl.reducedCornerDrawn = false;
      }
    });

    if (needsTick(reducedMotion)) {
      rafId = requestAnimationFrame(tick);
    }
  }

  function ensureLoopRunning(): void {
    if (disposed || rafId !== null) return;
    if (typeof requestAnimationFrame !== 'function') return;
    if (!needsTick(prefersReducedMotion())) return;
    lastTick = typeof performance !== 'undefined' ? performance.now() : Date.now();
    rafId = requestAnimationFrame(tick);
  }

  function resetTouchPtr(): void {
    touchPtr = null;
    touchSmoothVx = 0;
    touchSmoothVy = 0;
    pointerTouchCancelled = false;
  }

  function applyBaublePointerMove(
    x2: number,
    y2: number,
    isTouch: boolean,
    guardEvent: PointerLikeEvent,
  ): void {
    if (disposed) return;
    const now = performance.now();
    if (options?.isDragging?.()) {
      if (isTouch) {
        touchPtr = { x: x2, y: y2, t: now };
        touchSmoothVx = 0;
        touchSmoothVy = 0;
      } else {
        prevPtr = { x: x2, y: y2, t: now };
        smoothVx = 0;
        smoothVy = 0;
      }
      return;
    }

    const prev = isTouch ? touchPtr : prevPtr;
    if (isTouch && !prev) {
      touchPtr = { x: x2, y: y2, t: now };
      touchSmoothVx = 0;
      touchSmoothVy = 0;
      return;
    }

    if (prev) {
      const dt = Math.max(5, now - prev.t) / 1000;
      const rawVx = Math.max(-1100, Math.min(1100, (x2 - prev.x) / dt));
      const rawVy = Math.max(-1100, Math.min(1100, (y2 - prev.y) / dt));
      if (isTouch) {
        touchSmoothVx = touchSmoothVx * 0.52 + rawVx * 0.48;
        touchSmoothVy = touchSmoothVy * 0.52 + rawVy * 0.48;
      } else {
        smoothVx = smoothVx * 0.52 + rawVx * 0.48;
        smoothVy = smoothVy * 0.52 + rawVy * 0.48;
      }
    }
    const mvx = isTouch ? touchSmoothVx : smoothVx;
    const mvy = isTouch ? touchSmoothVy : smoothVy;
    const speed = Math.hypot(mvx, mvy);
    const x1 = prev ? prev.x : x2;
    const y1 = prev ? prev.y : y2;
    const stepDist = Math.hypot(x2 - x1, y2 - y1);
    if (isTouch) {
      touchPtr = { x: x2, y: y2, t: now };
    } else {
      prevPtr = { x: x2, y: y2, t: now };
    }
    if (stepDist < 0.35) return;

    let woke = false;
    let anyAllowed = false;
    controllers.forEach((ctrl) => {
      const { el, prof } = ctrl;
      if (!el.isConnected) return;
      if (el.dataset.gathering || (!prof.targetHot && !prof.popActive)) return;
      if (!isPointerAllowedForElement(el, guardEvent)) return;
      anyAllowed = true;
      const rect = el.getBoundingClientRect();
      if (rect.bottom < -20 || rect.top > window.innerHeight + 30) return;

      const bx = rect.left + 21;
      const by = rect.top + 25;
      const dist = Math.hypot(x2 - bx, y2 - by);
      const senseR = 148;
      if (dist < senseR) {
        const u = 1 - dist / senseR;
        const prox = u * u * (3 - 2 * u);
        const breeze = Math.min(1, 0.35 + speed / 320);
        prof.flareEnergy = Math.min(
          1.0,
          Math.max(prof.flareEnergy || 0, prox * (0.42 + 0.65 * breeze)) + stepDist * 0.014 * prox,
        );
        const torque = Math.max(
          -0.45,
          Math.min(0.45, (mvx * 0.0014 - mvy * 0.0003) * prox * Math.min(1, stepDist / 9)),
        );
        prof.pendVel = Math.max(-2.4, Math.min(2.4, (prof.pendVel || 0) + torque));
        woke = true;
      }
    });

    if (!anyAllowed) {
      if (isTouch) {
        touchSmoothVx = 0;
        touchSmoothVy = 0;
      } else {
        smoothVx = 0;
        smoothVy = 0;
      }
    }
    if (woke) ensureLoopRunning();
  }

  function onPointerDown(e: PointerEvent): void {
    if (disposed || e.pointerType !== 'touch') return;
    pointerTouchCancelled = false;
    touchPtr = { x: e.clientX, y: e.clientY, t: performance.now() };
    touchSmoothVx = 0;
    touchSmoothVy = 0;
  }

  function onPointerMove(e: PointerEvent): void {
    if (disposed) return;
    if (e.pointerType === 'touch') {
      lastTouchPointerTs = e.timeStamp;
      pointerTouchCancelled = false;
      applyBaublePointerMove(e.clientX, e.clientY, true, e);
      return;
    }
    applyBaublePointerMove(e.clientX, e.clientY, false, e);
  }

  function onPointerUp(e: PointerEvent): void {
    if (e.pointerType === 'touch') resetTouchPtr();
  }

  function onPointerCancel(e: PointerEvent): void {
    if (e.pointerType === 'touch') pointerTouchCancelled = true;
  }

  function onTouchStart(e: TouchEvent): void {
    if (disposed) return;
    if (e.touches.length !== 1) {
      resetTouchPtr();
      return;
    }
    const t0 = e.touches[0];
    if (t0) {
      touchPtr = { x: t0.clientX, y: t0.clientY, t: performance.now() };
      touchSmoothVx = 0;
      touchSmoothVy = 0;
    }
  }

  function onTouchMove(e: TouchEvent): void {
    if (disposed) return;
    if (e.touches.length !== 1) {
      resetTouchPtr();
      return;
    }
    if (!pointerTouchCancelled && Math.abs(e.timeStamp - lastTouchPointerTs) < 12) return;
    const t0 = e.touches[0];
    if (!t0) return;
    applyBaublePointerMove(t0.clientX, t0.clientY, true, {
      clientX: t0.clientX,
      clientY: t0.clientY,
      target: e.target,
    });
  }

  function onTouchEnd(e: TouchEvent): void {
    if (e.touches.length === 0) resetTouchPtr();
  }

  function onVisibilityChange(): void {
    if (disposed) return;
    if (typeof document !== 'undefined' && !document.hidden) {
      ensureLoopRunning();
    } else if (rafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('pointerdown', onPointerDown, { passive: true });
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerup', onPointerUp, { passive: true });
    window.addEventListener('pointercancel', onPointerCancel, { passive: true });
    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: true });
    window.addEventListener('touchend', onTouchEnd, { passive: true });
    window.addEventListener('touchcancel', onTouchEnd, { passive: true });
  }
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibilityChange);
  }

  function registerCard(
    itemId: string,
    el: HTMLElement,
    flameCanvas: HTMLCanvasElement | null,
    isHot: boolean,
    index: number,
    nearby = true,
  ): void {
    if (disposed) return;
    let prof = profiles.get(itemId);
    if (!prof) {
      prof = createProfile(isHot, index);
      profiles.set(itemId, prof);
    } else {
      prof.targetHot = isHot;
    }
    const ctrl: CardFireController = {
      itemId,
      el,
      flameCanvas,
      prof,
      flameWasActive: false,
      reducedCornerDrawn: false,
      nearby,
    };
    controllers.set(itemId, ctrl);
    applyProfileCssVars(el, prof);
    syncSnowdriftState(ctrl, true);
    ensureLoopRunning();
  }

  // Scrolling a long list must not allocate full-size fallback canvases off screen.
  function setCardNearby(itemId: string, nearby: boolean): void {
    const ctrl = controllers.get(itemId);
    if (!ctrl || ctrl.nearby === nearby) return;
    ctrl.nearby = nearby;
    ctrl.reducedCornerDrawn = false;
    if (nearby) ensureLoopRunning();
    else if (ctrl.flameCanvas && !ctrl.flameCanvas.dataset.wick) {
      ctrl.flameCanvas.width = ctrl.flameCanvas.height = 1;
    }
  }

  function unregisterCard(itemId: string, el?: HTMLElement): void {
    const existing = controllers.get(itemId);
    if (!existing) return;
    if (el && existing.el !== el) return;
    cancelLaunch(existing.el);
    controllers.delete(itemId);
  }

  function setCardHot(itemId: string, nextHot: boolean, opts?: { animate?: boolean }): void {
    const ctrl = controllers.get(itemId);
    if (!ctrl) {
      const prof = profiles.get(itemId);
      if (prof) prof.targetHot = nextHot;
      return;
    }
    const { el, prof } = ctrl;
    const animate = (opts?.animate ?? true) && !el.dataset.gathering;
    cancelLaunch(el);
    const reduced = prefersReducedMotion();
    prof.targetHot = nextHot;

    if (nextHot) {
      prof.popActive = false;
      prof.popPhase = 0;
      el.classList.remove('is-popping');
      if (el.dataset.finish) {
        lightWithStars(el, prof, ctrl.flameCanvas, animate && !reduced);
        ctrl.reducedCornerDrawn = false;
        applyProfileCssVars(el, prof);
      } else if (animate && !reduced) {
        prof.waveActive = true;
        prof.wavePhase = 0;
        prof.waveStartedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
        prof.inflowNudged = false;
        prof.cornerPower = 0;
        prof.enclose = 1;
        prof.flare = 0;
        prof.flareEnergy = 0;
        prof.lastLitCss = 0;
        prof.pendVel = (prof.pendVel || 0) + 0.36;
        el.style.setProperty('--lantern-open', '1.000');
        el.style.setProperty('--bauble-lit', '0.000');
        el.style.setProperty('--bauble-flare', '0.000');
        el.style.setProperty('--bauble-pop-scale', '1');
      } else {
        prof.waveActive = false;
        prof.wavePhase = 1;
        prof.cornerPower = 1;
        prof.enclose = 1;
        prof.frost = 0;
        ctrl.reducedCornerDrawn = false;
        applyProfileCssVars(el, prof);
      }
    } else {
      prof.waveActive = false;
      if (animate && !reduced) {
        prof.popActive = true;
        prof.popPhase = 0;
        prof.popStartedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
        prof.popBurstSpawned = false;
        el.classList.add('is-popping');
        prof.pendVel = (prof.pendVel || 0) + (Math.random() < 0.5 ? 0.95 : -0.95);
      } else {
        prof.popActive = false;
        prof.popPhase = 0;
        prof.cornerPower = 0;
        prof.enclose = 0;
        prof.frost = 1;
        el.classList.remove('is-popping');
        applyProfileCssVars(el, prof);
      }
    }

    syncSnowdriftState(ctrl, true);
    ensureLoopRunning();
  }

  function syncCardHot(itemId: string, isHot: boolean): void {
    const ctrl = controllers.get(itemId);
    if (!ctrl) return;
    if (ctrl.prof.targetHot === isHot) return;
    setCardHot(itemId, isHot, { animate: false });
  }

  function setFrozenWavePhase(itemId: string, phaseOrNull: number | null): boolean {
    const ctrl = controllers.get(itemId);
    if (!ctrl) return false;
    ctrl.prof.frozenPhase = typeof phaseOrNull === 'number' ? phaseOrNull : undefined;
    if (typeof phaseOrNull === 'number') {
      ctrl.prof.waveActive = phaseOrNull < 1;
      ctrl.prof.wavePhase = phaseOrNull;
    }
    ensureLoopRunning();
    return true;
  }

  function isLoopRunning(): boolean {
    return rafId !== null;
  }

  function isWebGLSupported(): boolean {
    return getSharedFireShaderEngine().supported;
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    if (rafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerCancel);
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('touchcancel', onTouchEnd);
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', onVisibilityChange);
    }
    controllers.forEach(({ el }) => cancelLaunch(el));
    controllers.clear();
    profiles.clear();
  }

  onScopeDispose(dispose);

  /** Every lit bauble flares up and rocks once, a little apart from its neighbour. */
  function flareAll(energy = 0.9): void {
    const still = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    let woke = false;
    controllers.forEach(({ el, prof, nearby }) => {
      if (!nearby || !el.isConnected || el.dataset.gathering || !prof.targetHot || prof.popActive) return;
      prof.flareEnergy = Math.max(prof.flareEnergy || 0, energy);
      if (!still) prof.pendVel = Math.max(-2.4, Math.min(2.4, (prof.pendVel || 0) + energy * (0.7 + 0.5 * Math.sin((prof.seed || 1) * 7.3))));
      woke = true;
    });
    if (woke) ensureLoopRunning();
  }

  return {
    registerCard,
    setCardNearby,
    unregisterCard,
    flareAll,
    setCardHot,
    syncCardHot,
    setFrozenWavePhase,
    isLoopRunning,
    isWebGLSupported,
    dispose,
  };
}
