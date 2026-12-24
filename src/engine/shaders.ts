// The programs that run on the graphics chip.
//
// One cell of the grid holds:
//   W   x water lying on the paper, y dampness of the paper (1 wet, 0 dry),
//       z how far inside a wet area this is (1 middle, 0 outside),
//       w height of the paper here (0 dip, 1 high point)
//   P   paint floating in the water, twelve kinds in three textures
//   D   paint settled on the paper, the same twelve kinds
//
// `origin` is where the pattern of the paper starts, in page units. It lies at the same
// distance from the middle on every page, so a larger page does not shift the pattern.

const head = `precision highp float; precision highp int; precision highp sampler2D;
`;

/** Covers a list of rectangles, given in units of \`size\`. */
export const rectVertex = `${head}
layout(location=0) in vec4 rect;
uniform vec2 size;
void main() {
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  gl_Position = vec4((rect.xy + corner * rect.zw) / size * 2.0 - 1.0, 0.0, 1.0);
}`;

/** Moves rectangles from one texture to another, number for number. */
export const moveVertex = `${head}
layout(location=0) in vec4 rect;
layout(location=1) in vec2 start;
uniform vec2 size;
out vec2 at;
void main() {
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  at = start + corner * rect.zw;
  gl_Position = vec4((rect.xy + corner * rect.zw) / size * 2.0 - 1.0, 0.0, 1.0);
}`;
export const moveFragment = `${head}
uniform sampler2D source;
in vec2 at;
out vec4 result;
void main() {
  result = texelFetch(source, ivec2(floor(at)), 0);
}`;

const kubelkaMunk = `
uniform mat4x3 absorb[3];
uniform mat4x3 scatter[3];
vec3 layerOver(vec4 a, vec4 b, vec4 c, vec3 below) {
  vec3 k = absorb[0] * a + absorb[1] * b + absorb[2] * c;
  vec3 s = max(scatter[0] * a + scatter[1] * b + scatter[2] * c, vec3(1e-5));
  vec3 p = 1.0 + k / s;
  vec3 q = sqrt(max(p * p - 1.0, vec3(1e-6)));
  vec3 e = exp(-2.0 * min(q * s, vec3(20.0)));  // the sinh and cosh form overflows
  vec3 d = p * (1.0 - e) + q * (1.0 + e);
  vec3 reflected = (1.0 - e) / d;
  vec3 through = 2.0 * q * sqrt(e) / d;
  return reflected + through * through * below / (1.0 - reflected * below);
}`;

const grain = `
uniform vec4 grains[3];
uniform float grainStrength;
// More paint shows in the dips. Only multiplies, so a wash can be made
// permanent piece by piece without a seam.
vec4 settled(vec4 amount, int i, float grainHeight) {
  return amount * max(vec4(0.1), 1.0 + grains[i] * grainStrength * (0.5 - grainHeight) * 2.0);
}`;

/** Soft random bumps that repeat with the paper. */
const bumps = `
uniform float period;   // units before the texture repeats
uniform float pixels;
vec2 lattice(ivec2 p, int n) {
  p = (p % n + n) % n;
  uvec2 q = uvec2(p) * uvec2(1597334673u, 3812015801u);
  uint h = (q.x ^ q.y ^ uint(n)) * 1597334673u;
  h ^= h >> 15; h *= 2246822519u; h ^= h >> 13;
  float angle = float(h & 65535u) / 65536.0 * 6.2831853;
  return vec2(cos(angle), sin(angle));
}
float bumps(vec2 uv, int n) {
  vec2 p = uv * float(n);
  ivec2 i = ivec2(floor(p));
  vec2 f = fract(p);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float a = dot(lattice(i, n), f);
  float b = dot(lattice(i + ivec2(1, 0), n), f - vec2(1, 0));
  float c = dot(lattice(i + ivec2(0, 1), n), f - vec2(0, 1));
  float d = dot(lattice(i + ivec2(1, 1), n), f - vec2(1, 1));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}`;

/** Fills a repeating paper texture: height, its slope, and how the grain of the paint lies. */
export const paperFragment = `${head}
uniform vec4 weights;   // broad, middle and fine bumps, then contrast
out vec4 result;
${bumps}
float height(vec2 uv) {
  float h = weights.x * bumps(uv, int(period / 5.0))
          + weights.y * bumps(uv + 0.37, int(period / 2.4))
          + weights.z * bumps(uv + 0.71, int(period / 1.2));
  return 0.5 + 0.5 * tanh(h * weights.w);
}
// Finer than the bumps, with a little unevenness, so it never looks like spots.
float fine(vec2 uv) {
  vec2 bend = vec2(bumps(uv + 0.11, int(period / 6.0)), bumps(uv + 0.53, int(period / 6.0))) * 1.6 / period;
  float h = 0.8 * bumps(uv + bend, int(period / 3.1)) + bumps(uv + bend + 0.29, int(period / 1.7))
          + 0.9 * bumps(uv + 0.67, int(period / 1.1)) + 0.7 * bumps(uv + 0.83, int(period / 9.0));
  return tanh(h * 1.1);
}
void main() {
  vec2 uv = gl_FragCoord.xy / pixels;
  float e = 1.0 / pixels;
  // Stronger in some places than in others, as on real paper.
  float strong = clamp(1.0 + 1.5 * bumps(uv + 0.19, int(period / 30.0)) + 0.8 * bumps(uv + 0.61, int(period / 11.0)), 0.3, 1.8);
  vec2 slope = vec2(height(uv + vec2(e, 0)) - height(uv - vec2(e, 0)),
                    height(uv + vec2(0, e)) - height(uv - vec2(0, e)));
  result = vec4(height(uv), slope * strong, 0.5 + 0.5 * fine(uv) * strong / 1.8);
}`;

/**
 * How easily water and paint pass from a cell to the one on its right and the one
 * above it. Real paper soaks unevenly, which is what makes clouds and ragged fronts.
 */
export const waysFragment = `${head}
out vec4 result;
${bumps}
float easy(vec2 uv) {
  float h = 0.8 * bumps(uv, int(period / 34.0)) + bumps(uv + 0.23, int(period / 13.0))
          + 1.1 * bumps(uv + 0.47, int(period / 6.0)) + bumps(uv + 0.77, int(period / 2.7));
  return smoothstep(-0.25, 0.5, h);
}
void main() {
  vec2 uv = gl_FragCoord.xy / pixels;
  result = vec4(easy(uv + vec2(0.5 / pixels, 0)), easy(uv + vec2(0, 0.5 / pixels)), 0.0, 1.0);
}`;

/** An empty, dry page that knows how high the paper is. */
export const blankFragment = `${head}
uniform sampler2D paper;
uniform float period;
uniform float cell;
uniform vec2 origin;
out vec4 result;
void main() {
  result = vec4(0.0, 0.0, 0.0, textureLod(paper, (gl_FragCoord.xy * cell - origin) / period, 1.0).x);
}`;

/**
 * Pieces of brush mark, as a line whose width changes along the way.
 * All corners of a piece carry the same values. Never mark those `flat`: on
 * iPhones that sends every draw through a faulty part of Safari.
 */
export const brushVertex = `${head}
layout(location=0) in vec3 from;
layout(location=1) in vec3 to;
layout(location=2) in vec3 fromLoad;
layout(location=3) in vec3 toLoad;
uniform vec2 size;
out vec2 at;
out vec3 a; out vec3 b; out vec3 loadA; out vec3 loadB;
void main() {
  float reach = max(from.z, to.z) * 1.6 + 4.0;
  vec2 low = min(from.xy, to.xy) - reach, high = max(from.xy, to.xy) + reach;
  at = mix(low, high, vec2(gl_VertexID & 1, gl_VertexID >> 1));
  a = from; b = to; loadA = fromLoad; loadB = toLoad;
  gl_Position = vec4(at / size * 2.0 - 1.0, 0.0, 1.0);
}`;

export const brushFragment = `${head}
in vec2 at;
in vec3 a; in vec3 b; in vec3 loadA; in vec3 loadB;
uniform sampler2D W;
uniform float seed;
uniform float soft;     // 1 for lifting, which has no crisp edge
uniform float ragged;   // 1 for clean water, whose drops never land as neat circles
uniform vec2 origin;    // here in cells
out vec4 result;
float hash(vec2 p) {
  uvec2 q = uvec2(ivec2(p) + 32768) * uvec2(1597334673u, 3812015801u);
  uint h = (q.x ^ q.y ^ uint(seed)) * 1597334673u;
  h ^= h >> 15;
  return float((h * 2246822519u) >> 16) / 65535.0;
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),
             mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y) - 0.5;
}
void main() {
  vec2 along = b.xy - a.xy;
  float far = length(along), way = dot(at - a.xy, along);
  float t = clamp(way / max(far * far, 1e-4), 0.0, 1.0);
  float radius = mix(a.z, b.z, t);
  vec3 load = mix(loadA, loadB, t);           // water, paint, dryness
  // Hand-made edges: a broad wobble and a small one.
  vec2 spot = at - origin;
  float broad = noise(spot / 19.0) * min(radius * 0.3, 8.0);
  float small = noise(spot / 7.0) * min(radius * 0.25, 3.5) + noise(spot / 2.7) * min(radius * 0.12, 1.6);
  // Calmer past the end of the line, or a round end now and then turns out with a square corner.
  float past = far > 0.01 ? max(-way, way - far * far) / far : distance(at, a.xy);
  float calm = clamp(1.4 * past / radius, 0.0, 1.0) * smoothstep(6.0, 12.0, radius);
  float wobble = broad * (1.0 - 0.8 * calm) + small * (1.0 - 0.3 * calm);
  wobble += ragged * radius * (0.45 * noise(spot / 13.0) + 0.3 * noise(spot / 5.5));
  float inside = smoothstep(-0.6 - soft * radius * 0.5, 0.8 + soft * radius * 0.3, radius + wobble - distance(at, a.xy + along * t));
  float height = texelFetch(W, ivec2(at), 0).w;
  float skip = mix(-0.4, 0.46, load.z);
  inside *= smoothstep(skip, skip + 0.08, height);
  // A brush never lays paint perfectly evenly.
  load.y *= max(0.15, 1.0 + 1.1 * noise(spot / 47.0) + 0.6 * noise(spot / 21.0));
  result = vec4(load.xy * inside, 0.0, 0.0);
}`;

/**
 * One sixtieth of a second for every wet cell. Every value is worked out from
 * the state before the step, so what leaves a cell is exactly what arrives next
 * door and no paint is made or lost.
 */
const step = (outputs: string) => `${head}
uniform sampler2D W, P0, P1, P2, D0, D1, D2;
uniform sampler2D ways;
uniform sampler2D before, now;    // the current stroke, up to the last step and up to this one
uniform vec4 mixture[3];
uniform vec4 grains[3];
uniform vec4 stains[3];
uniform float evaporate, dampening, edge, soak;
uniform uint stepNumber;
uniform bool lifting;
uniform ivec2 origin;             // here in cells
${outputs}

uint seed;
vec4 random4(uint salt) {
  uvec4 h = (seed + salt * 2654435769u) * uvec4(1597334673u, 3812015801u, 2798796415u, 1979697957u) + uvec4(1u, 2u, 3u, 4u);
  h ^= h >> 15; h *= 2246822519u; h ^= h >> 13;
  return vec4(h >> 8) / 16777216.0;
}
// The textures keep only eleven bits. Drying changes less than that in one
// step, so round up or down by chance: right on average, instead of stuck.
// The salt gives each texture its own chances, however the work is split.
vec4 keep(vec4 v, uint salt) {
  v = max(v, vec4(0.0));
  vec4 unit = exp2(floor(log2(max(v, vec4(6.2e-5)))) - 10.0);
  return min(floor(v / unit + random4(salt)) * unit, vec4(100.0));
}

// Part of the water in a that runs to b during this step.
float flow(vec4 a, vec4 b) {
  float drop = (a.x + 0.035 * a.w) - (b.x + 0.035 * b.w);
  // Dry and nearly dry paper holds water back until it piles up.
  float open = max(smoothstep(0.1, 0.6, b.y), 0.25 * smoothstep(1.7, 2.6, a.x + 0.5 * (0.5 - b.w)));
  // Deep water must not slosh back and forth between cells.
  return clamp(0.18 * drop / max(1.0, a.x), 0.0, 0.15) * open;
}
// Part of the paint in a that wanders to b, even in still water.
float wander(vec4 a, vec4 b) {
  return 0.06 * min(a.x, b.x) / max(a.x, 1e-3) * smoothstep(0.05, 0.5, min(a.x, b.x));
}

void main() {
  ivec2 c = ivec2(gl_FragCoord.xy), last = textureSize(W, 0) - 1;
  uvec2 place = uvec2(c - origin);
  seed = (place.x * 73856093u) ^ (place.y * 19349663u) ^ (stepNumber * 83492791u);
  ivec2 n[4] = ivec2[4](min(c + ivec2(1, 0), last), max(c - ivec2(1, 0), ivec2(0)),
                        min(c + ivec2(0, 1), last), max(c - ivec2(0, 1), ivec2(0)));
  n[0].y = c.y; n[1].y = c.y; n[2].x = c.x; n[3].x = c.x;

  vec4 me = texelFetch(W, c, 0);
  vec4 p0 = texelFetch(P0, c, 0), p1 = texelFetch(P1, c, 0), p2 = texelFetch(P2, c, 0);
  float leaving = 0.0, paintLeaving = 0.0, arriving = 0.0, around = 0.0;
  vec4 in0 = vec4(0.0), in1 = vec4(0.0), in2 = vec4(0.0);
  ivec2 round = textureSize(ways, 0), ahead = 64 * round - origin;  // never below 0
  vec2 mine = texelFetch(ways, (c + ahead) % round, 0).xy;
  float easy[4] = float[4](mine.x, texelFetch(ways, (n[1] + ahead) % round, 0).x,
                           mine.y, texelFetch(ways, (n[3] + ahead) % round, 0).y);
  for (int i = 0; i < 4; i++) {
    vec4 other = texelFetch(W, n[i], 0);
    around += other.z * 0.25;
    if (me.y <= 0.0 && other.y <= 0.0) continue;
    float ease = mix(0.4, 1.0, easy[i]), stray = mix(0.02, 1.55, easy[i]);
    float away = flow(me, other) * ease, back = flow(other, me) * ease;
    leaving += away;
    arriving += back * other.x;
    paintLeaving += away + wander(me, other) * stray;
    float share = back + wander(other, me) * stray;
    in0 += share * texelFetch(P0, n[i], 0);
    in1 += share * texelFetch(P1, n[i], 0);
    in2 += share * texelFetch(P2, n[i], 0);
  }
  p0 = p0 * (1.0 - paintLeaving) + in0;
  p1 = p1 * (1.0 - paintLeaving) + in1;
  p2 = p2 * (1.0 - paintLeaving) + in2;

  vec4 d0 = texelFetch(D0, c, 0), d1 = texelFetch(D1, c, 0), d2 = texelFetch(D2, c, 0);
  vec2 fresh = max(texelFetch(now, c, 0).xy - texelFetch(before, c, 0).xy, vec2(0.0));
  float water = me.x * (1.0 - leaving) + arriving;
  // A wet page takes less from the brush.
  if (lifting) {
    // A thirsty brush: most of what floats, some of what has settled.
    vec2 pressed = 1.0 - 0.9 * vec2(texelFetch(now, c, 0).x, texelFetch(before, c, 0).x);
    float left = pressed.x / pressed.y;
    water *= left; p0 *= left; p1 *= left; p2 *= left;
    d0 *= mix(vec4(left), vec4(1.0), stains[0] * 0.6);
    d1 *= mix(vec4(left), vec4(1.0), stains[1] * 0.6);
    d2 *= mix(vec4(left), vec4(1.0), stains[2] * 0.6);
  } else {
    water = min(water + fresh.x * mix(1.0, soak, min(water, 1.0)), 4.0);
  }
  p0 += fresh.y * mixture[0]; p1 += fresh.y * mixture[1]; p2 += fresh.y * mixture[2];

  // The rim dries first, so water keeps flowing there and leaves its paint.
  float rim = 1.0 - me.z;
  water = max(0.0, water - evaporate * (1.0 + edge * rim * rim));
  float damp = water > 0.005 ? 1.0 : max(0.0, me.y - dampening);

  float shallow = 1.0 - smoothstep(0.0, 0.2, water);
  float dip = 0.5 - me.w;
  float settle = 0.0004 + 0.03 * shallow * shallow;
  float lift = 0.0045 * smoothstep(0.25, 0.9, water);
  vec4 down0 = p0 * clamp(settle * (1.0 + grains[0] * dip), 0.0, 1.0);
  vec4 down1 = p1 * clamp(settle * (1.0 + grains[1] * dip), 0.0, 1.0);
  vec4 down2 = p2 * clamp(settle * (1.0 + grains[2] * dip), 0.0, 1.0);
  if (damp <= 0.0) { down0 = p0; down1 = p1; down2 = p2; }
  vec4 up0 = d0 * lift * (1.0 - stains[0] * 0.8);
  vec4 up1 = d1 * lift * (1.0 - stains[1] * 0.8);
  vec4 up2 = d2 * lift * (1.0 - stains[2] * 0.8);

  float middle = mix(damp > 0.0 ? 1.0 : 0.0, around, 0.975);
  if (damp <= 0.0 && middle < 0.02) middle = 0.0;
  vec4 water4 = keep(vec4(water, damp, middle, 0.0), 0u);
  water4.w = me.w;
  bool wet = damp > 0.0 || me.y > 0.0 || lifting;
  #define STORE(x, old, salt) (wet ? keep(x, salt) : old)
  RESULTS
}`;

const values = [
  'water4',
  'damp > 0.0 ? keep(p0 - down0 + up0, 1u) : vec4(0.0)',
  'damp > 0.0 ? keep(p1 - down1 + up1, 2u) : vec4(0.0)',
  'damp > 0.0 ? keep(p2 - down2 + up2, 3u) : vec4(0.0)',
  'STORE(d0 + down0 - up0, d0, 4u)',
  'STORE(d1 + down1 - up1, d1, 5u)',
  'STORE(d2 + down2 - up2, d2, 6u)',
];

/** The step, writing only textures `first` up to `end` of W, P0-2, D0-2. */
export function stepFragment(first: number, end: number): string {
  const used = values.slice(first, end);
  return step(
    used.map((_, i) => `layout(location=${i}) out vec4 result${i};`).join('\n'),
  ).replace('RESULTS', used.map((value, i) => `result${i} = ${value};`).join('\n  '));
}

/** Adds dry paint in one block to the finished picture. */
export const finishFragment = `${head}
uniform sampler2D W, D0, D1, D2, paper;
uniform sampler2D below;     // a copy of the finished picture here
uniform vec2 corner;         // where that copy starts
uniform vec4 block;          // cells: x, y, end x, end y
uniform float detail, cell, period;
uniform vec2 origin;
out vec4 result;
${kubelkaMunk}
${grain}
void main() {
  vec3 under = texelFetch(below, ivec2(gl_FragCoord.xy - corner), 0).rgb;
  vec2 page = gl_FragCoord.xy / detail;
  vec4 bump = textureLod(paper, (page - origin) / period, 0.0);
  // The same smoothing as \`smoothed\` in the view, written out so wet cells can be left out.
  ivec2 base = ivec2(floor(page / cell));
  vec2 f = page / cell - vec2(base) - 0.5;
  vec2 share[3] = vec2[3](0.5 * (0.5 - f) * (0.5 - f), 0.75 - f * f, 0.5 * (0.5 + f) * (0.5 + f));
  ivec2 last = textureSize(W, 0) - 1;
  vec4 a = vec4(0.0), b = vec4(0.0), c = vec4(0.0);
  for (int y = 0; y < 3; y++) for (int x = 0; x < 3; x++) {
    ivec2 o = clamp(base + ivec2(x, y) - 1, ivec2(0), last);
    if (o.x < int(block.x) || o.y < int(block.y) || o.x >= int(block.z) || o.y >= int(block.w)) continue;
    if (texelFetch(W, o, 0).y > 0.0) continue;
    float part = share[x].x * share[y].y;
    a += part * texelFetch(D0, o, 0); b += part * texelFetch(D1, o, 0); c += part * texelFetch(D2, o, 0);
  }
  result = vec4(layerOver(settled(a, 0, bump.w), settled(b, 1, bump.w), settled(c, 2, bump.w), under), 1.0);
}`;

/** Then takes that paint off the wet layer. */
export const liftOffFragment = `${head}
uniform sampler2D W;
layout(location=0) out vec4 a; layout(location=1) out vec4 b; layout(location=2) out vec4 c;
void main() {
  if (texelFetch(W, ivec2(gl_FragCoord.xy), 0).y > 0.0) discard;
  a = vec4(0.0); b = vec4(0.0); c = vec4(0.0);
}`;

/** The Lift brush on dry, finished paint: thins it, which keeps its hue. */
export const fadeFragment = `${head}
uniform sampler2D before, now;
uniform sampler2D below;   // a copy of the finished picture here
uniform vec2 corner;       // where that copy starts
uniform vec3 paperColor;
uniform float detail, cell;
out vec4 result;
void main() {
  vec2 uv = gl_FragCoord.xy / detail / cell / vec2(textureSize(now, 0));
  vec2 pressed = 1.0 - 0.7 * vec2(texture(now, uv).x, texture(before, uv).x);
  vec3 color = texelFetch(below, ivec2(gl_FragCoord.xy - corner), 0).rgb;
  vec3 thinned = paperColor * pow(max(color / paperColor, vec3(1e-4)), vec3(pressed.x / pressed.y));
  result = vec4(thinned, 1.0);
}`;

export const viewFragment = `${head}
uniform sampler2D W, P0, P1, P2, D0, D1, D2, paper, finished;
uniform vec2 canvas, middle, pageSize, origin;
uniform float scale, cell, period;     // canvas pixels per page unit
uniform vec3 desk;
uniform float relief;
uniform float wetShows;
uniform bool wetMap;
out vec4 result;
${kubelkaMunk}
${grain}
// Plain smoothing shows the grid along edges. This blends three cells each way.
vec4 smoothed(sampler2D image, vec2 at) {
  vec2 size = vec2(textureSize(image, 0)), q = fract(at);
  vec2 reach = q * (q - 1.0) + 0.5;
  vec4 box = vec4(at - reach, at + reach) / size.xyxy;
  return 0.25 * (texture(image, box.xy) + texture(image, box.zy) + texture(image, box.xw) + texture(image, box.zw));
}
// Three bands: shiny, damp, nearly dry. The limits match what the paint does there.
vec3 bands(vec3 color, vec4 w) {
  color = mix(vec3(0.97), mix(color, vec3(dot(color, vec3(0.21, 0.72, 0.07))), 0.85), 0.55);
  float wet = w.x + w.y, line = fwidth(wet) * 1.2 + 1e-4;
  vec4 tint = wet > 1.25 ? vec4(0.078, 0.329, 0.839, 0.92)
    : wet > 0.5 ? vec4(0.357, 0.549, 0.922, 0.8)
    : wet > 0.03 ? vec4(0.706, 0.796, 0.969, 0.75) : vec4(0.0);
  color = mix(color, tint.rgb, tint.a);
  float edge = min(min(abs(wet - 1.25), abs(wet - 0.5)), abs(wet - 0.03));
  return mix(color, vec3(1.0), 0.8 * (1.0 - smoothstep(0.0, line, edge)));
}
void main() {
  vec2 screen = vec2(gl_FragCoord.x, canvas.y - gl_FragCoord.y);
  vec2 page = (screen - canvas * 0.5) / scale + middle + pageSize * 0.5;
  if (any(lessThan(page, vec2(0.0))) || any(greaterThan(page, pageSize))) { result = vec4(desk, 1.0); return; }
  vec4 bump = texture(paper, (page - origin) / period);
  vec2 cells = page / cell;
  vec4 w = smoothed(W, cells);
  vec3 color = texture(finished, page / pageSize).rgb;
  vec4 a = smoothed(P0, cells) + settled(smoothed(D0, cells), 0, bump.w);
  vec4 b = smoothed(P1, cells) + settled(smoothed(D1, cells), 1, bump.w);
  vec4 c = smoothed(P2, cells) + settled(smoothed(D2, cells), 2, bump.w);
  color = layerOver(a, b, c, color);
  // Light from the top left. Standing water hides the texture and shines a little.
  float film = smoothstep(0.05, 0.7, w.x);
  // Paint brings the paper out. Bare paper stays quiet.
  float tint = 1.0 - min(color.r, min(color.g, color.b));
  float painted = smoothstep(0.0, 0.7, tint);
  float bare = 1.0 - smoothstep(0.06, 0.36, tint);  // 1 on paper, 0 on a pale wash, soft in between
  color *= 1.0 + dot(bump.yz, vec2(relief)) * mix(0.4, 1.8, painted) * (1.0 - 0.6 * film);
  // Wet bare paper looks darker and cooler, most along its rim, until it is dry.
  // Never on paint: water must not change the color that was chosen.
  float damp = smoothstep(0.0, 0.8, w.y);
  float rim = damp * (1.0 - smoothstep(0.0, 0.85, w.z));
  vec3 wetTone = vec3(0.17, 0.1, 0.055) * (0.45 * damp + 0.55 * film) + vec3(0.09, 0.055, 0.032) * rim;
  color *= 1.0 - wetTone * wetShows * bare;
  color = clamp(color, 0.0, 1.0);
  color = mix(color * 12.92, 1.055 * pow(color, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, color));
  result = vec4(wetMap ? bands(color, w) : color, 1.0);
}`;

/** How far around a pixel `smoothFragment` looks, in cells. */
export const smoothReach = 2.4;

/**
 * The last thing before the screen. Outlines follow the grid in small steps, so this finds
 * which way an edge runs, and blends the colors along it, never across. Edges stay as sharp
 * and as dark as they were. Away from edges nothing changes, and the speckle of a dry brush
 * stays: there the colors vary a lot, but not from one side to the other.
 */
export const smoothFragment = `${head}
uniform sampler2D sketch;   // the painting as \`viewFragment\` drew it
uniform vec2 start;         // where this picture begins in the sketch, in pixels
uniform vec2 filled;        // how much of the sketch is in use
uniform float cellPixels;
out vec4 result;
vec3 look(vec2 at) {
  return textureLod(sketch, clamp(at, vec2(0.5), filled - 0.5) / vec2(textureSize(sketch, 0)), 0.0).rgb;
}
const vec2 near[8] = vec2[8](vec2(1, 0), vec2(0.7071, 0.7071), vec2(0, 1), vec2(-0.7071, 0.7071),
                             vec2(-1, 0), vec2(-0.7071, -0.7071), vec2(0, -1), vec2(0.7071, -0.7071));
void main() {
  vec2 at = gl_FragCoord.xy + start;
  vec3 here = look(at);
  // How much each color changes to the right and upwards, seen over a few cells.
  vec3 right = vec3(0.0), up = vec3(0.0), sum = vec3(0.0);
  float squares = 0.0;
  for (int i = 0; i < 8; i++) {
    vec2 far = (near[i] + near[(i + 1) & 7]) * 0.5412;   // in between
    vec3 inner = look(at + near[i] * 1.2 * cellPixels), outer = look(at + far * ${smoothReach.toFixed(1)} * cellPixels);
    right += inner * near[i].x + outer * far.x;
    up += inner * near[i].y + outer * far.y;
    sum += inner + outer;
    squares += dot(inner, inner) + dot(outer, outer);
  }
  float across = dot(right, right), along = dot(up, up), both = dot(right, up);
  // The bumps of the paper stay below this, and the edges of very pale washes above.
  float edge = smoothstep(0.015, 0.04, sqrt((across + along) / 3.0) / 8.0);
  // How much of all that variety is one side against the other.
  float variety = max(squares / 16.0 - dot(sum, sum) / 256.0, 1e-6);
  edge *= smoothstep(0.55, 0.75, (across + along) / 128.0 / variety);
  if (edge <= 0.0) { result = vec4(here, 1.0); return; }
  float angle = 0.5 * atan(2.0 * both, across - along);
  vec2 way = vec2(-sin(angle), cos(angle)) * cellPixels * 2.0 / 3.0;
  vec3 blend = here + 0.8007 * (look(at + way) + look(at - way)) + 0.4111 * (look(at + 2.0 * way) + look(at - 2.0 * way))
             + 0.1353 * (look(at + 3.0 * way) + look(at - 3.0 * way));
  result = vec4(mix(here, blend / 3.6942, edge), 1.0);
}`;
