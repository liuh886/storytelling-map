/*
 * GLSL for the 绢本青绿 stage.
 *
 * The terrain shader paints a six-band mineral LUT through a 12-step wash,
 * with per-shot contour density (300 m at 全景, 100 m close), a strong 石青
 * north-aspect, a 花青 ridge line, and a three-level multi-scale form so the
 * panorama reads the big folds while 特写 releases the full DEM relief.
 * Narrative fills (gold 16% / vermilion 10%) are sampled from a runtime mask;
 * rivers, borders and routes live in the 2D 花青 ink overlay.
 *
 * All colours arrive as pre-compensated linear values (palette.js) so ACES +
 * sRGB output lands back on the token colours.
 */

export const TERRAIN_VERT = /* glsl */ `
  uniform sampler2D uData;
  uniform float uExag;
  varying vec2 vUv;
  varying vec3 vWorld;

  void main() {
    vUv = uv;
    float h = texture2D(uData, uv).r;
    vec3 p = vec3(position.x, h * uExag, position.z);
    vec4 wp = modelMatrix * vec4(p, 1.0);
    vWorld = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

export const TERRAIN_FRAG = /* glsl */ `
  precision highp float;

  uniform sampler2D uData;        // full: R height, G elev, B sea
  uniform sampler2D uLevel0;      // full: R gx, G gz, B elev, A ridge
  uniform sampler2D uLevel1;      // 1/4
  uniform sampler2D uLevel2;      // 1/16
  /* Half-res terrain shadow pass (real heightfield ray march, see SHADOW_FRAG). */
  uniform sampler2D uShadowMap;
  uniform vec2 uShadowMapSize;    // drawing-buffer pixels
  uniform sampler2D uTerritoryTex;
  uniform float uDetail;          // 0 panorama .. 1 close-up
  uniform float uExag;
  uniform float uTime;
  uniform float uDpr;
  uniform float uFogFar;
  uniform vec3 uCamPos;
  uniform float uTW;
  uniform float uTD;
  uniform vec2 uFocusPx;          // chapter focus, CSS pixels
  uniform vec2 uViewportPx;

  uniform vec3 uSilk;
  uniform vec3 uSilkHigh;
  uniform vec3 uSilkDeep;
  uniform vec3 uWater;
  uniform vec3 uShiqingLight;
  uniform vec3 uPlain;
  uniform vec3 uHill;
  uniform vec3 uMountain;
  uniform vec3 uDeep;
  uniform vec3 uShiqing;
  uniform vec3 uSummit;
  uniform vec3 uGold;
  uniform vec3 uVermilion;
  uniform vec3 uHuaqing;
  uniform vec3 uZheshi;
  uniform vec3 uSunTint;
  uniform vec3 uRimColor;
  uniform vec3 uSunDir;
  uniform vec3 uRimDir;

  /* 投影：真正的地形自遮蔽。uSunDir 同时驱动坡向明暗与射线方向。 */
  uniform vec3 uShadowTint;      /* cool-ink multiplier, never black */
  uniform float uShadowStrength; /* profile: dawn/dusk strong, storm soft */
  uniform float uShadowFloor;    /* relative luminance floor for shadowed colour */
  uniform vec3 uRimWarm;         /* 金箔 rim: ≤ #c9962e at 12% */
  uniform float uRimStrength;    /* dawn/dusk only */

  /* 氛围：时刻驱动的曝光 / 色温 / 雾。默认值 = 出厂的 morning 观感。 */
  uniform vec3 uLightTint;
  uniform vec3 uSmokeTint;
  uniform float uExposure;
  uniform float uContrast;
  uniform float uHaze;        /* far paper haze mix (0.30 at morning) */
  uniform float uValleyMist;  /* low-elevation drift mist, 0..1 */
  uniform float uMidHaze;     /* mid-distance ink-wash band, 0..1 */
  uniform float uSmoke;       /* storm smoke tint, 0..1 */

  /* 夜观舆图：暗底亮线。uNight 在 profile 过渡中连续插值。 */
  uniform float uNight;
  uniform vec3 uNightLine;    /* 夜版等高线 / 海岸（赭石夜） */
  uniform vec3 uNightRidge;   /* 夜版山脊 / 水线（花青夜） */
  uniform vec3 uNightGold;    /* 夜版金（唯一光源） */
  uniform vec3 uNightWater;   /* 夜版极暗墨蓝水 */

  varying vec2 vUv;
  varying vec3 vWorld;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  /* 导演光照：以章节焦点为中心的明度/饱和度衰减，不是圆形光斑。
   * 归一化到视口宽高 → 椭圆等值线，边缘柔和无环。 */
  vec3 spotlight(vec3 col) {
    vec2 sp = gl_FragCoord.xy / uDpr;
    vec2 fd = (sp - uFocusPx) / max(uViewportPx, vec2(1.0));
    float d = length(fd);
    float t = smoothstep(0.08, 0.62, d);
    float bright = mix(0.06, -0.10, t);
    float sat = mix(1.0, 0.75, t);
    float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
    col = mix(vec3(lum), col, sat);
    return col * (1.0 + bright);
  }

  /*
   * 青绿 LUT. 430 m lands on 石绿 #7c9d84; 550–900 m deepens to 石绿
   * #4f7d5c; 900 m becomes 石青 #2f5f7a; 1600 m+ runs to the summit.
   * Ochre only owns the true plain.
   */
  vec3 mineralLut(float t) {
    if (t < 0.10) return uPlain;
    if (t < 0.16) return mix(uPlain, uHill, (t - 0.10) / 0.06);
    if (t < 0.29) return mix(uHill, uMountain, (t - 0.16) / 0.13);
    if (t < 0.34) return uMountain;
    if (t < 0.43) return mix(uMountain, uDeep, (t - 0.34) / 0.09);
    if (t < 0.52) return mix(uDeep, uShiqing, (t - 0.43) / 0.09);
    if (t < 0.68) return uShiqing;
    if (t < 0.78) return mix(uShiqing, uSummit, (t - 0.68) / 0.10);
    return uSummit;
  }

  void main() {
    vec4 data = texture2D(uData, vUv);
    float water = data.b;

    /* Multi-scale form: 全景 reads the 1/16 folds, 特写 the full relief. */
    vec4 l0 = texture2D(uLevel0, vUv);
    vec4 l1 = texture2D(uLevel1, vUv);
    vec4 l2 = texture2D(uLevel2, vUv);
    float w0 = smoothstep(0.55, 1.0, uDetail);
    float w1 = smoothstep(0.12, 0.55, uDetail) * (1.0 - w0);
    float w2 = max(0.0, 1.0 - w0 - w1);

    float gx = l0.r * w0 + l1.r * w1 + l2.r * w2;
    float gz = l0.g * w0 + l1.g * w1 + l2.g * w2;
    float elev = l0.b * w0 + l1.b * w1 + l2.b * w2;
    float ridgeField = l0.a * w0 + l1.a * w1 + l2.a * w2;

    vec3 n = normalize(vec3(-gx * uExag, 1.0, -gz * uExag));

    float t = pow(clamp(elev / 2600.0, 0.0, 1.0), 0.62);
    float wobble = (vnoise(vWorld.xz * 0.35) - 0.5) * 0.10
                 + (vnoise(vWorld.xz * 0.12) - 0.5) * 0.07;
    float s12 = t * 12.0 + wobble;
    float tq = clamp(floor(s12) / 12.0, 0.0, 1.0);

    vec3 col;
    float shadowTintW = 0.0; /* carried past the fog layers */
    if (water > 0.5) {
      /* 留白的水：冷纸 + 14% 石青冷洗 + 石青淡，波线 35%。 */
      col = uWater;
      float northness = smoothstep(0.0, 1.0, vUv.y);
      col = mix(col, uShiqing, 0.14 * (0.30 + 0.70 * northness));
      col = mix(col, uShiqingLight, 0.02 + 0.02 * northness);

      float px = gl_FragCoord.x / uDpr;
      float py = gl_FragCoord.y / uDpr;
      float row = floor(py / 23.0);
      float ry = py - row * 23.0;
      float rh = hash21(vec2(row, 7.31));
      float rowOn = step(0.22, rh);
      float lineY = 1.0 - smoothstep(0.0, 1.0, abs(ry - (4.0 + rh * 15.0)));
      float segLen = 12.0 + hash21(vec2(row, 3.7)) * 28.0;
      float xoff = uTime * 0.25 + rh * 57.0;
      float seg = floor((px + xoff) / segLen);
      float gap = step(0.55, hash21(vec2(row, seg)));
      col = mix(col, uNightWater, uNight);
      vec3 waveCol = mix(uHuaqing, uNightRidge, uNight);
      col = mix(col, waveCol, mix(0.35, 0.75, uNight) * lineY * rowOn * gap);
    } else {
      col = mineralLut(tq);

      /* 自遮蔽来自半分辨率的真实高程行进 pass（SHADOW_FRAG）；这里只取
       * 屏幕对齐的遮挡度。背向主光的面没有直射光，忽略遮挡，避免双重压暗。 */
      float sunDot = dot(n, uSunDir);
      float occl = texture2D(uShadowMap, gl_FragCoord.xy / uShadowMapSize).r;
      occl *= step(0.02, sunDot);

      /* 颜料颗粒、干笔、绢纹 */
      float g1 = vnoise(vWorld.xz * 6.0) - 0.5;
      float g2 = vnoise(vWorld.xz * 29.0) - 0.5;
      float pxg = gl_FragCoord.x / uDpr;
      float pyg = gl_FragCoord.y / uDpr;
      float grain = hash21(vec2(floor(pxg * 0.8), floor(pyg * 0.8))) - 0.5;
      col *= 1.0 + g1 * 0.055 + g2 * 0.016 + grain * 0.032;
      col = mix(col, col * vec3(1.03, 0.985, 0.94), max(g1, 0.0) * 0.28);

      float mottle = vnoise(vWorld.xz * 0.80 + vec2(17.0, 5.0));
      col = mix(col, col * vec3(1.035, 0.992, 0.94), smoothstep(0.45, 0.85, mottle) * 0.50);
      col = mix(col, col * vec3(0.97, 0.995, 1.02), smoothstep(0.55, 0.15, mottle) * 0.35);

      vec2 slopeDir = normalize(vec2(gx, gz) + vec2(0.0001));
      vec2 contourDir = vec2(-slopeDir.y, slopeDir.x);
      vec2 bp = vec2(dot(vWorld.xz, contourDir), dot(vWorld.xz, slopeDir));
      float brush = vnoise(bp * vec2(2.2, 18.0)) - 0.5;
      col *= 1.0 + brush * 0.032;

      float silkWeave = sin(vWorld.x * 41.0) * sin(vWorld.z * 47.0);
      col *= 1.0 + silkWeave * 0.014;

      /* 坡向/坡度的既有明暗与真实投影分工：坡度项只做形体的微塑形，
       * 直射光项则在阴影里按遮挡度衰减，避免同一处被压暗两次。 */
      float slope = 1.0 - n.y;
      col *= 1.0 - 0.17 * smoothstep(0.06, 0.55, slope);

      float ridgeLit = smoothstep(0.55, 0.90, dot(n, uSunDir));
      col = mix(col, uSilkHigh, 0.065 * ridgeLit);

      float north = smoothstep(0.10, 0.80, -n.z);
      col = mix(col, uShiqing, 0.18 * north);
      float south = smoothstep(0.10, 0.80, n.z);
      col = mix(col, uZheshi, 0.07 * south);

      float inkShade = smoothstep(0.14, 0.62, slope) * (1.0 - max(dot(n, uSunDir), 0.0));
      col = mix(col, uHuaqing, 0.095 * inkShade);

      float lam = max(dot(n, uSunDir), 0.0);
      float shadowAmt = occl * clamp(uShadowStrength, 0.0, 1.5);
      float lamEff = lam * (1.0 - 0.88 * min(shadowAmt, 1.0));
      col *= 0.90 + 0.15 * lamEff + 0.05 * n.y;
      col = mix(col, col * uSunTint, 0.12 * lamEff);

      /* 夜观舆图：在绢上罩一层薄墨，不是换一套灰滤镜。保留石绿/赭石/
       * 石青的关系，只整体降明度并提饱和 4%；金与线在之后叠加，保持亮。 */
      if (uNight > 0.001) {
        float nLum = dot(col, vec3(0.2126, 0.7152, 0.0722));
        vec3 nightTerrain = mix(vec3(nLum), col, 1.04) * 0.55;
        /* 月侧光：只给朝向月亮的坡面一层冷光，让山脊脱离暗底。 */
        float moonFace = smoothstep(0.18, 0.52, dot(n, uSunDir));
        nightTerrain = mix(nightTerrain, uNightRidge * 0.42, moonFace * 0.42);
        col = mix(col, nightTerrain, uNight);
        col = mix(col, uNightRidge, uNight * 1.0 * moonFace);
      }

      /* 投影色在雾之后才乘上去（见 main 尾部），否则平原谷雾会把长影
       * 洗掉。这里只算权重；保留相对明度地板 #6f7f70（见 uShadowFloor），
       * 山体最重处仍能看见等高线。 */
      shadowTintW = min(shadowAmt, 1.0) * (0.72 + 0.28 * lam);

      vec3 V = normalize(uCamPos - vWorld);
      float fres = pow(1.0 - max(dot(n, V), 0.0), 3.0);
      float rimFace = smoothstep(0.0, 0.70, dot(n, uRimDir));
      col += uRimColor * (0.05 * fres * rimFace);

      /* 金色掠边：只在 dawn/dusk（uRimStrength=1）出现，落在朝向太阳的
       * 山脊面，金箔色 ≤12%，像低日擦过石面，不是描边。 */
      float lowSun = smoothstep(0.55, 0.05, uSunDir.y);
      float sunFace = smoothstep(0.58, 0.92, dot(n, uSunDir));
      float goldRim = uRimStrength * lowSun * sunFace
                    * smoothstep(0.05, 0.32, slope)
                    * (1.0 - min(shadowAmt, 1.0));
      col += uRimWarm * (0.12 * goldRim);

      /* 版图：金 20%；明为极淡暖赭水洗 6%，朱砂只留给虚线边界。
       * 夜版金是唯一光源：几乎满色，压在暗底上。 */
      float jin = texture2D(uTerritoryTex, vUv).r;
      float ming = texture2D(uTerritoryTex, vUv).g;
      float jf = smoothstep(0.25, 0.75, jin);
      float mf = smoothstep(0.25, 0.75, ming) * (1.0 - jf);
      vec3 goldCol = mix(uGold, uNightGold, uNight);
      col = mix(col, goldCol, mix(0.20, 1.0, uNight) * jf);
      col = mix(col, mix(uZheshi, uNightLine, uNight * 0.8), mix(0.06, 0.14, uNight) * mf);

      /* 等高线：全景 300 m 一条，近景/特写 100 m 一条。 */
      float contourStep = mix(300.0, 100.0, smoothstep(0.0, 1.0, uDetail));
      float sLine = elev / contourStep + wobble;
      float fwS = max(fwidth(sLine), 0.0001);
      float fraction = fract(sLine);
      float dLine = min(fraction, 1.0 - fraction);
      float corePx = mix(0.60, 1.00, uDetail);
      float haloPx = mix(1.40, 2.20, uDetail);
      float lineCore = 1.0 - smoothstep(0.0, fwS * corePx * 0.5, dLine);
      float lineHalo = 1.0 - smoothstep(0.0, fwS * haloPx * 0.5, dLine);
      col = mix(col, col * vec3(1.04, 0.985, 0.955), 0.26 * lineHalo);
      vec3 lineCol = mix(uZheshi, uNightLine, uNight);
      col = mix(col, lineCol,
        mix(0.34, 0.72, uNight) * lineCore + mix(0.08, 0.22, uNight) * lineHalo);

      /* 墨脊：主要山脊的一笔花青细线，0.6–1.4px。夜版是亮线。 */
      float ridgeW = mix(0.60, 1.40, uDetail);
      float rw = max(fwidth(ridgeField) * ridgeW * 0.5, 0.0015);
      float rLine = 1.0 - smoothstep(0.0, rw, abs(ridgeField - 0.56));
      rLine *= smoothstep(0.06, 0.24, slope);
      vec3 ridgeCol = mix(uHuaqing, uNightRidge, uNight);
      col = mix(col, ridgeCol, mix(0.35, 0.78, uNight) * rLine);

      /* 明暗交界的一笔淡墨。 */
      float term = dot(n, uSunDir);
      float termLine = 1.0 - smoothstep(0.0, max(fwidth(term) * 1.1, 0.0015), abs(term - 0.16));
      vec3 termCol = mix(uHuaqing, uNightRidge, uNight);
      col = mix(col, termCol, mix(0.10, 0.28, uNight) * termLine * smoothstep(0.05, 0.30, slope));
    }

    /* 海岸线 1.2px 花青 @ 65% */
    float coast = 1.0 - smoothstep(0.0, max(fwidth(water) * 1.20, 0.004), abs(water - 0.5));
    vec3 coastCol = mix(uHuaqing, uNightRidge, uNight);
    col = mix(col, coastCol, mix(0.65, 0.85, uNight) * coast);

    /* ---------------------------------------------------- 空气透视三层雾
     * 中景薄雾带 → 谷雾 → 远景入纸。两层新雾都用低频 world 噪声与极慢
     * 漂移，混入纸色与石青淡而不是纯白，避免"白噪声"的颗粒感。 */
    float dist = length(vWorld - uCamPos);
    float dn = dist / uFogFar;

    vec3 mistCol = mix(uSilk, uShiqingLight, 0.10);
    mistCol = mix(mistCol, uSmokeTint, 0.55 * uSmoke);

    /* 中景墨洗带：只在 0.14–0.86 的雾程里出现，边缘完全柔化。 */
    float band = smoothstep(0.14, 0.42, dn) * (1.0 - smoothstep(0.50, 0.86, dn));
    float bandNoise = vnoise(vWorld.xz * 0.075 + vec2(uTime * 0.004, -uTime * 0.0025));
    float bandAmt = band * (0.55 + 0.45 * bandNoise) * uMidHaze * (0.30 + 0.12 * uSmoke);
    col = mix(col, mistCol, bandAmt);

    /* 谷雾：高度 < ~250 m，两层慢噪声交错漂移，像墨在湿纸上化开。 */
    float lowland = 1.0 - smoothstep(40.0, 280.0, elev);
    float driftA = vnoise(vWorld.xz * 0.11 + vec2(uTime * 0.008, uTime * 0.004));
    float driftB = vnoise(vWorld.xz * 0.035 - vec2(uTime * 0.003, -uTime * 0.0015));
    float valley = lowland * smoothstep(0.30, 0.85, driftA * 0.65 + driftB * 0.35);
    col = mix(col, mistCol, valley * uValleyMist * (0.26 + 0.10 * uSmoke));

    /* 远景入纸（原有层）：风暴时纸色向硝烟靠一点。 */
    vec3 hazeCol = mix(uSilk, mistCol, clamp(uSmoke, 0.0, 1.0) * 0.55);
    float haze = uHaze * smoothstep(0.45, 1.0, dn);
    col = mix(col, hazeCol, haze);

    /* 投影色（冷墨，不是黑）：放在所有雾层之后，让低日长影穿过谷雾仍可读；
     * 以 55% 相对明度为地板（#6f7f70 / 平原 ≈ 0.55），确保山体不压成黑块。 */
    if (shadowTintW > 0.0001) {
      vec3 preShadow = col;
      col = mix(col, col * uShadowTint, shadowTintW);
      col = max(col, preShadow * uShadowFloor);
    }

    /* 1.5 world-unit edge dissolve, tight enough not to wash the east peak. */
    float edge = min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y));
    float deckle = (vnoise(vWorld.xz * 0.9) - 0.5) * 0.010;
    float edgeSoft = 1.0 - smoothstep(0.0, 0.022, edge);
    col = mix(col, uSilk, edgeSoft * 0.45);
    float deckleRim = smoothstep(0.0, 0.004, edge) * (1.0 - smoothstep(0.007, 0.020, edge));
    col = mix(col, uSilkDeep, 0.18 * deckleRim);
    float alpha = smoothstep(0.0, 0.016, edge + deckle);

    /* 导演追光保持原结构；其后才是时刻分级，避免新光与焦点打架。 */
    col = spotlight(col);
    col = (col - 0.5) * uContrast + 0.5;
    col *= uExposure;
    col *= uLightTint;

    gl_FragColor = vec4(col, alpha);
  }
`;

/*
 * Half-resolution terrain shadow pass.
 *
 * Same terrain mesh and the same world positions as TERRAIN_FRAG, but it
 * marches the display-height texture from each fragment toward the key light
 * and writes a 0..1 occlusion mask. The main terrain shader samples that mask
 * with screen-aligned UVs. Running the march at half resolution costs ¼ of
 * the fragments; a constant 16 steps holds 60 fps at 1600×1000, while the real
 * heightfield ray march (and its correct shadow direction) is preserved.
 *
 * Jitter: the first sample gets an IGN phase from gl_FragCoord, so the step
 * pattern is dithered instead of banded. The smoothstep penumbra spans 1–2
 * steps (wider for storm/night), and the linear shadow-map upsample + 3×3
 * blur soften the quarter-res edge without visible stair-stepping.
 */
export const SHADOW_FRAG = /* glsl */ `
  precision highp float;

  uniform sampler2D uShadowData;  // quarter-res, R8 max height for marching
  uniform vec2 uShadowRange;      // (min, max) decoded height
  uniform float uTW;
  uniform float uTD;
  uniform float uExag;
  uniform float uDetail;
  uniform float uShadowStrength;
  uniform float uShadowSoft;
  uniform vec3 uSunDir;

  varying vec2 vUv;
  varying vec3 vWorld;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float ign(vec2 p) {
    return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
  }

  void main() {
    vec3 L = uSunDir;
    float lh = length(L.xz);
    if (lh < 0.02 || uShadowStrength <= 0.001) {
      gl_FragColor = vec4(0.0);
      return;
    }

    vec2 hdir = L.xz / lh;
    /* The march direction is the profile's key-light azimuth; its effective
     * elevation is lowered a little so the low sun throws painterly long
     * shadows across the plain. The slope shading still uses the true uSunDir,
     * so the terminator and the shadow direction agree. */
    float marchY = max(L.y * 0.62, 0.045);
    float tanE = marchY / lh;
    float maxDist = clamp((4.6 * uExag) / marchY, 4.0, 64.0);
    float jitter = ign(gl_FragCoord.xy);
    float occ = -1.0e6;
    float soft;

    vec2 uvScale = vec2(1.0 / max(uTW, 1e-3), -1.0 / max(uTD, 1e-3));
    vec2 uvBase = vWorld.xz * uvScale + 0.5;

    float stepLen = maxDist / 16.0;
    soft = max(stepLen * tanE * 0.9, 0.008) * uShadowSoft;
    float bias = 0.020 * uExag + stepLen * tanE * 0.18;
    vec2 duv = vec2(hdir.x * stepLen, hdir.y * stepLen) * uvScale;
    float dy = stepLen * tanE;
    for (int i = 0; i < 16; i++) {
      float k = float(i) + jitter;
      vec2 uv2 = uvBase + duv * k;
      /* Branch-free loop so the compiler can unroll and overlap fetches;
       * out-of-map samples are masked rather than early-exiting. */
      float inside = step(0.0, uv2.x) * step(uv2.x, 1.0)
                   * step(0.0, uv2.y) * step(uv2.y, 1.0);
      float sh = (texture2D(uShadowData, uv2).r * (uShadowRange.y - uShadowRange.x)
                  + uShadowRange.x) * uExag;
      occ = max(occ, mix(-1.0e6, sh - (vWorld.y + dy * k) - bias, inside));
    }
    float mask = smoothstep(-soft, soft, occ);
    gl_FragColor = vec4(mask, mask, mask, 1.0);
  }
`;

/* 3×3 Gaussian blur for the quarter-res shadow mask. The ray march is jittered
 * per texel to break step-banding; this pass removes the resulting per-texel
 * stipple and widens the penumbra to ~1–2 march steps at screen scale. */
export const SHADOW_BLUR_FRAG = /* glsl */ `
  precision highp float;
  uniform sampler2D uShadowMap;
  uniform vec2 uShadowTexel;
  varying vec2 vUv;

  float tap(vec2 uv) {
    return texture2D(uShadowMap, uv).r;
  }

  void main() {
    vec2 o = uShadowTexel;
    float s = tap(vUv) * 0.25;
    s += tap(vUv + vec2(o.x, 0.0)) * 0.125;
    s += tap(vUv - vec2(o.x, 0.0)) * 0.125;
    s += tap(vUv + vec2(0.0, o.y)) * 0.125;
    s += tap(vUv - vec2(0.0, o.y)) * 0.125;
    s += tap(vUv + o) * 0.0625;
    s += tap(vUv + vec2(o.x, -o.y)) * 0.0625;
    s += tap(vUv + vec2(-o.x, o.y)) * 0.0625;
    s += tap(vUv - o) * 0.0625;
    gl_FragColor = vec4(vec3(s), 1.0);
  }
`;

export const SILK_VERT = /* glsl */ `
  varying vec3 vWorld;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorld = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

export const SILK_FRAG = /* glsl */ `
  precision highp float;
  uniform vec3 uSilk;
  uniform vec3 uSilkDeep;
  uniform vec3 uCamPos;
  uniform float uDpr;
  uniform vec2 uFocusPx;
  uniform vec2 uViewportPx;
  uniform vec3 uLightTint;
  uniform float uExposure;
  uniform float uContrast;
  varying vec3 vWorld;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }
  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  vec3 spotlight(vec3 col) {
    vec2 sp = gl_FragCoord.xy / uDpr;
    vec2 fd = (sp - uFocusPx) / max(uViewportPx, vec2(1.0));
    float d = length(fd);
    float t = smoothstep(0.08, 0.62, d);
    float bright = mix(0.06, -0.10, t);
    float sat = mix(1.0, 0.75, t);
    float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
    col = mix(vec3(lum), col, sat);
    return col * (1.0 + bright);
  }

  void main() {
    vec2 p = vWorld.xz;
    float dist = length(vWorld - uCamPos);
    float detail = 1.0 - smoothstep(30.0, 190.0, dist);
    float n1 = vnoise(p * 0.055);
    float n2 = vnoise(p * 0.31);
    float g = (n1 - 0.5) * 0.05 + (n2 - 0.5) * 0.032 * detail;
    vec3 col = uSilk * (1.0 + g);

    float weave = sin(p.x * 21.0 + p.y * 3.0) * sin(p.y * 23.0 - p.x * 2.0);
    col *= 1.0 + 0.006 * weave * detail;

    col = mix(col, uSilkDeep, smoothstep(180.0, 620.0, dist) * 0.35);
    col = spotlight(col);
    col = (col - 0.5) * uContrast + 0.5;
    col *= uExposure;
    col *= uLightTint;

    gl_FragColor = vec4(col, 1.0);
  }
`;

/* Final overlay: mounting vignette + a whisper of film grain. Raw sRGB. */
export const POST_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

export const POST_FRAG = /* glsl */ `
  precision highp float;
  uniform float uTime;
  uniform float uAspect;
  uniform float uGrain;

  /* 时刻屏幕层：清晨侧光（≤8%）与风暴顶缘阴云带。没有 bloom / 光柱 sprite。 */
  uniform float uVignette;   /* 默认 0.20，大厅的装裱暗角 */
  uniform float uShaft;
  uniform vec2 uShaftDir;
  uniform vec3 uShaftTint;
  uniform float uCloud;
  uniform vec3 uCloudTint;
  uniform vec3 uOverlayInk;
  uniform vec3 uOverlaySilk;
  uniform vec3 uOverlaySilkHigh;

  varying vec2 vUv;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }
  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  void main() {
    /* 椭圆暗角：宽椭圆等值线，0.20 峰值，无硬环。横轴略微放宽以贴合横幅。 */
    vec2 q = abs(vUv - 0.5) * 2.0;
    float r = length(q * vec2(0.86, 1.0));
    float vig = uVignette * smoothstep(0.34, 1.14, r);

    float mistNoise = 0.68 + 0.32 * vnoise(vUv * vec2(9.0, 4.0) + vec2(0.0, uTime * 0.006));
    float mist = (smoothstep(0.78, 1.02, vUv.y) * 0.07
                + smoothstep(0.16, -0.02, vUv.y) * 0.05) * mistNoise;

    /* 清晨侧光：沿主光方向的横向渐变，极低频的"纸纹"调制，峰值 ≤ 8%。 */
    vec2 shaftDir = normalize(uShaftDir + vec2(1e-4));
    float shaftProj = dot(vUv - 0.5, shaftDir);
    float shaftFall = smoothstep(-0.55, 0.72, shaftProj);
    float shaftRipple = 0.55
      + 0.45 * smoothstep(0.18, 0.82,
          vnoise(vUv * vec2(3.2, 6.0) + vec2(uTime * 0.010, uTime * 0.003)));
    float shaftA = uShaft * shaftFall * shaftRipple;

    /* 风暴：三层阴云（顶缘 / 中段 / 低垂）压下来。深墨灰、不纯黑；
     * 每层用不同频率的慢噪声，读作云体，不是灰滤镜。 */
    float cloudFall = smoothstep(0.70, 1.0, vUv.y);
    float cloudNoise = 0.5 + 0.5 * vnoise(vUv * vec2(4.0, 2.5) + vec2(uTime * 0.004, 0.0));
    float cloudMid = smoothstep(0.44, 0.60, vUv.y) * (1.0 - smoothstep(0.68, 0.84, vUv.y));
    float midNoise = 0.5 + 0.5 * vnoise(vUv * vec2(3.0, 4.0) + vec2(uTime * 0.0025, 0.0));
    float cloudLow = smoothstep(0.22, 0.38, vUv.y) * (1.0 - smoothstep(0.44, 0.60, vUv.y));
    float lowNoise = 0.5 + 0.5 * vnoise(vUv * vec2(2.0, 6.0) + vec2(-uTime * 0.003, 0.0));
    float cloudA = uCloud * (0.50 * cloudFall * (0.60 + 0.40 * cloudNoise)
                           + 0.30 * cloudMid * (0.55 + 0.45 * midNoise)
                           + 0.20 * cloudLow * (0.55 + 0.45 * lowNoise));

    float n = hash21(gl_FragCoord.xy + floor(uTime * 18.0) * vec2(13.7, 7.3));
    float grain = (n - 0.5) * uGrain;
    float grainA = abs(grain) * 0.55;

    vec3 ink = uOverlayInk;
    vec3 silk = uOverlaySilk;
    vec3 silkHigh = uOverlaySilkHigh;
    vec3 grainCol = mix(ink, silkHigh, step(0.0, grain));

    float alpha = clamp(vig + mist + grainA + shaftA + cloudA, 0.0, 0.46);
    vec3 col = (ink * vig + silk * mist + grainCol * grainA
              + uShaftTint * shaftA + uCloudTint * cloudA) / max(alpha, 0.0001);

    gl_FragColor = vec4(col, alpha);
  }
`;
