/**
 * The retouch pass, on WebGL2: reshapes faces and bodies by moving where each pixel is read from, then works on the
 * skin, eyes and teeth. Faces come in as points (see FACE_POINTS) in the picture's own shares; without faces the
 * skin tools work on all skin-coloured parts of the picture. One small GL canvas is shared and must be used at once.
 */
import { BODY_POINT_NAMES, BODY_SEEN, FACE_POINT_NAMES, MAKEUP_PARTS, makeupRgb, MAX_FACES, MAX_PEOPLE, type ClipMakeup, type ClipRetouch } from '@clipora/core';

const N_POINTS = FACE_POINT_NAMES.length;
const P = Object.fromEntries(FACE_POINT_NAMES.map((n, i) => [n, i])) as Record<(typeof FACE_POINT_NAMES)[number], number>;

const VERT = `#version 300 es
in vec2 a_pos;
out vec2 v_uv;
void main() {
  v_uv = vec2(a_pos.x * 0.5 + 0.5, 0.5 - a_pos.y * 0.5);
  gl_Position = vec4(a_pos, 0.0, 1.0);
}`;

const N_BODY = BODY_POINT_NAMES.length;
const B = Object.fromEntries(BODY_POINT_NAMES.map((n, i) => [n, i])) as Record<(typeof BODY_POINT_NAMES)[number], number>;

const pt = (name: keyof typeof P) => `u_pts[i * ${N_POINTS} + ${P[name]}] * u_res`;

const FRAG = `#version 300 es
precision highp float;
#define MAX_FACES ${MAX_FACES}
#define NP ${N_POINTS}
uniform sampler2D u_tex;
uniform vec2 u_res;
uniform int u_faces;
uniform vec2 u_pts[${MAX_FACES * N_POINTS}];
uniform float u_smooth, u_even, u_shine, u_circles, u_teeth, u_eyes, u_slim, u_jaw, u_big, u_nose, u_body, u_legs;
uniform float u_bodyX, u_bodyW, u_legY;
uniform float u_waist, u_shoulders, u_head, u_arms;
#define MAX_PEOPLE ${MAX_PEOPLE}
#define NB ${N_BODY}
// People's bodies: how many, each one's points in pixels with whether each is seen (1) or not (0), its guide (middle,
// half width, hip line, in pixels) and its amounts: body, legs, waist, shoulders; head, arms.
uniform int u_bodies;
uniform vec3 u_bp[${MAX_PEOPLE * N_BODY}];
uniform vec3 u_bg[MAX_PEOPLE];
uniform vec4 u_ba[${MAX_PEOPLE * 2}];
// Each face's own amounts: smooth, even, shine, circles; teeth, eyes, slim, jaw; bigger eyes, nose.
uniform vec4 u_fa[${MAX_FACES * 3}];
uniform float u_radius;
uniform float u_mk[5];
uniform vec3 u_mkc[5];
in vec2 v_uv;
out vec4 outColor;

float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }

int g_b = 0;
vec2 bp(int i) { return u_bp[g_b * NB + i].xy; }
bool seen(int i) { return u_bp[g_b * NB + i].z > 0.5; }
// Thinner across the segment a-b: what lies within R of it is read from further out, so it draws closer to the
// line. Fades at the segment's ends so the joints carry on smoothly into what's next. amt stays below 0.5.
vec2 thin(vec2 p, vec2 a, vec2 b, float R, float amt) {
  vec2 ab = b - a;
  float L2 = max(dot(ab, ab), 1e-4);
  float tt = dot(p - a, ab) / L2;
  float t = clamp(tt, 0.0, 1.0);
  vec2 c = a + ab * t;
  vec2 d = p - c;
  float dd = dot(d, d);
  if (dd >= R * R) return p;
  float ends = smoothstep(-0.15, 0.12, tt) * (1.0 - smoothstep(0.88, 1.15, tt));
  return c + d * (1.0 + amt * ends * (1.0 - dd / (R * R)));
}
// Across the body at centre c, along the body's axis u (unit, head to feet) and its length T: pixels within R
// across are read from further out (amt > 0, narrower) or nearer in (amt < 0, wider), weighted by w.
vec2 across(vec2 p, vec2 c, vec2 u, float R, float amt, float w) {
  vec2 v = vec2(-u.y, u.x);
  vec2 d = p - c;
  float a = dot(d, u);
  float x = dot(d, v);
  if (abs(x) >= R || w <= 0.0) return p;
  float x2 = x * (1.0 + amt * w * (1.0 - (x * x) / (R * R)));
  return c + u * a + v * x2;
}

// Content at c shows at m; pixels within R of c move with it, fading out at R.
vec2 shift(vec2 p, vec2 c, vec2 m, float R) {
  vec2 d = p - c;
  float dd = dot(d, d);
  float R2 = R * R;
  if (dd >= R2) return p;
  vec2 mc = m - c;
  float k = (R2 - dd) / (R2 - dd + dot(mc, mc));
  return p - k * k * mc;
}
// Grows (a > 0) or shrinks (a < 0) what lies within R of c.
vec2 lens(vec2 p, vec2 c, float R, float a) {
  vec2 d = p - c;
  float dd = dot(d, d);
  float R2 = R * R;
  if (dd >= R2) return p;
  return c + d * (1.0 - a * (1.0 - dd / R2));
}
// 1 inside an ellipse at c with half-axes ax (along dir) and ay, fading over the outer part.
float ellipse(vec2 p, vec2 c, vec2 dir, float ax, float ay, float soft) {
  vec2 d = p - c;
  vec2 q = vec2(dot(d, dir), dot(d, vec2(-dir.y, dir.x))) / vec2(max(ax, 1.0), max(ay, 1.0));
  return 1.0 - smoothstep(1.0 - soft, 1.0, length(q));
}
float skin(vec3 c) {
  float cb = 0.5 - 0.1687 * c.r - 0.3313 * c.g + 0.5 * c.b;
  float cr = 0.5 + 0.5 * c.r - 0.4187 * c.g - 0.0813 * c.b;
  float a = smoothstep(0.27, 0.31, cb) * (1.0 - smoothstep(0.50, 0.54, cb));
  float b = smoothstep(0.50, 0.53, cr) * (1.0 - smoothstep(0.68, 0.72, cr));
  return a * b * smoothstep(0.08, 0.16, luma(c));
}
vec3 at(vec2 p) { return texture(u_tex, p / u_res).rgb; }
// Distance from p to the segment a-b.
float seg(vec2 p, vec2 a, vec2 b) {
  vec2 ab = b - a;
  float t = clamp(dot(p - a, ab) / max(dot(ab, ab), 1e-4), 0.0, 1.0);
  return length(p - a - ab * t);
}
// A makeup colour laid over the pixel's own light and shade (see tintPixel in the core package).
vec3 tint(vec3 c, vec3 col, float w) {
  float l = luma(c);
  vec3 t = clamp(col * (0.4 + 1.35 * l), 0.0, 1.0);
  t = mix(t, vec3(1.0), smoothstep(0.78, 0.98, l) * 0.35);
  return mix(c, t, clamp(w, 0.0, 1.0));
}

void main() {
  vec2 p = v_uv * u_res;
  vec2 q = p;
  if (u_bodies == 0) {
    // Nobody found: the body tools follow the guide worked out from the picture.
    if (u_body > 0.0 && u_bodyW > 1.0) {
      float dx = q.x - u_bodyX;
      float t = dx / u_bodyW;
      if (abs(t) < 1.0) q.x = u_bodyX + dx * (1.0 + u_body * 0.2 * (1.0 - t * t));
    }
    if (u_legs > 0.0 && q.y > u_legY) q.y = u_legY + (q.y - u_legY) * (1.0 - u_legs * 0.16);
  }
  for (int b = 0; b < MAX_PEOPLE; b++) {
    if (b >= u_bodies) break;
    g_b = b;
    vec4 A = u_ba[b * 2];
    vec4 A2 = u_ba[b * 2 + 1];
    float aBody = A.x, aLegs = A.y, aWaist = A.z, aShoulders = A.w, aHead = A2.x, aArms = A2.y;
    vec3 g = u_bg[b];
    // Body: narrower around the person's middle, legs stretched below the hips.
    if (aBody > 0.0 && g.y > 1.0) {
      float dx = q.x - g.x;
      float t = dx / g.y;
      if (abs(t) < 1.0) q.x = g.x + dx * (1.0 + aBody * 0.2 * (1.0 - t * t));
    }
    if (aLegs > 0.0 && q.y > g.z) {
      // With several people, only the space round this person stretches.
      float wx = u_bodies > 1 ? 1.0 - smoothstep(1.3, 2.2, abs(q.x - g.x) / max(g.y, 1.0)) : 1.0;
      q.y = g.z + (q.y - g.z) * (1.0 - aLegs * 0.16 * wx);
    }
  {
    bool shoulders = seen(${B.shoulderLeft}) && seen(${B.shoulderRight});
    bool hips = seen(${B.hipLeft}) && seen(${B.hipRight});
    vec2 sl = bp(${B.shoulderLeft}), sr = bp(${B.shoulderRight});
    float sw = max(length(sr - sl), 4.0);
    vec2 S = mix(sl, sr, 0.5);
    if (aWaist > 0.0 && shoulders && hips) {
      vec2 H = mix(bp(${B.hipLeft}), bp(${B.hipRight}), 0.5);
      float T = max(length(H - S), 4.0);
      vec2 u = (H - S) / T;
      vec2 W = S + (H - S) * 0.72;
      float a = dot(q - W, u) / T;
      float hw = max(length(bp(${B.hipRight}) - bp(${B.hipLeft})), sw * 0.5);
      q = across(q, W, u, max(hw * 1.5, sw * 0.9), aWaist * 0.3, exp(-(a * a) / (0.3 * 0.3)));
    }
    if (aShoulders > 0.0 && shoulders) {
      // Down the body from the shoulders; with no hips seen, straight down the picture.
      vec2 H = hips ? mix(bp(${B.hipLeft}), bp(${B.hipRight}), 0.5) : S + vec2(0.0, sw * 1.4);
      float T = max(length(H - S), 4.0);
      vec2 u = (H - S) / T;
      float a = dot(q - S, u) / T;
      float w = exp(-(a * a) / (0.28 * 0.28)) * smoothstep(-0.2, -0.03, a);
      q = across(q, S, u, sw * 1.05, -aShoulders * 0.16, w);
    }
    if (aArms > 0.0) {
      // An arm is about a third of the shoulder width across; the reach goes a little past its edges.
      float R = sw * 0.36;
      for (int k = 0; k < 2; k++) {
        int s0 = k == 0 ? ${B.shoulderLeft} : ${B.shoulderRight};
        int e0 = k == 0 ? ${B.elbowLeft} : ${B.elbowRight};
        int w0 = k == 0 ? ${B.wristLeft} : ${B.wristRight};
        if (seen(s0) && seen(e0)) q = thin(q, mix(bp(s0), bp(e0), 0.12), bp(e0), R, aArms * 0.3);
        if (seen(e0) && seen(w0)) q = thin(q, bp(e0), bp(w0), R * 0.85, aArms * 0.3);
      }
    }
    if (aHead > 0.0 && (seen(${B.nose}) || (seen(${B.earLeft}) && seen(${B.earRight})))) {
      bool ears = seen(${B.earLeft}) && seen(${B.earRight});
      vec2 c = ears ? mix(bp(${B.earLeft}), bp(${B.earRight}), 0.5) : bp(${B.nose});
      float ew = ears ? length(bp(${B.earRight}) - bp(${B.earLeft})) : 0.0;
      // From the ears' middle the reach takes in the crown and the chin.
      float R = max(ew * 2.0, shoulders ? sw * 0.7 : 20.0);
      q = lens(q, c, R, -aHead * 0.26);
    }
  }
  }
  // Faces: slimmer cheeks, a narrower jaw, bigger eyes and a smaller nose.
  for (int i = 0; i < MAX_FACES; i++) {
    if (i >= u_faces) break;
    float a_slim = u_fa[i * 3 + 1].z, a_jaw = u_fa[i * 3 + 1].w, a_big = u_fa[i * 3 + 2].x, a_nose = u_fa[i * 3 + 2].y;
    vec2 cl = ${pt('cheekLeft')}, cr = ${pt('cheekRight')};
    vec2 jl = ${pt('jawLeft')}, jr = ${pt('jawRight')};
    vec2 nose = ${pt('noseTip')}, chin = ${pt('chin')};
    float fw = max(length(cr - cl), 4.0);
    if (a_slim > 0.0) {
      vec2 a = mix(cl, jl, 0.5), b = mix(cr, jr, 0.5);
      // The contour moves in; the reach stops short of the mouth so it keeps its shape.
      q = shift(q, a, a + normalize(nose - a) * fw * a_slim * 0.07, fw * 0.3);
      q = shift(q, b, b + normalize(nose - b) * fw * a_slim * 0.07, fw * 0.3);
    }
    if (a_jaw > 0.0) {
      q = shift(q, jl, jl + normalize(chin - jl) * fw * a_jaw * 0.07, fw * 0.24);
      q = shift(q, jr, jr + normalize(chin - jr) * fw * a_jaw * 0.07, fw * 0.24);
    }
    if (a_big > 0.0) {
      vec2 a1 = ${pt('eyeAInner')}, a2 = ${pt('eyeAOuter')};
      vec2 b1 = ${pt('eyeBInner')}, b2 = ${pt('eyeBOuter')};
      q = lens(q, mix(a1, a2, 0.5), length(a2 - a1) * 1.35, a_big * 0.32);
      q = lens(q, mix(b1, b2, 0.5), length(b2 - b1) * 1.35, a_big * 0.32);
    }
    if (a_nose > 0.0) {
      vec2 n1 = ${pt('noseLeft')}, n2 = ${pt('noseRight')};
      q = lens(q, mix(nose, mix(n1, n2, 0.5), 0.5), length(n2 - n1) * 1.15, -a_nose * 0.28);
    }
  }
  vec4 src = texture(u_tex, q / u_res);
  vec3 c = src.rgb;

  // Where the face tools may work: the face (or, with no faces known, the whole picture), minus eyes and mouth.
  float face = u_faces > 0 ? 0.0 : 1.0;
  float features = 0.0;
  float circles = 0.0, teeth = 0.0, eyes = 0.0;
  // Each tool's strength here: the amount of the face it's on, fading with that face's area. With no faces known,
  // the skin tools work on the whole picture at the clip's amounts.
  float w_smooth = u_faces > 0 ? 0.0 : u_smooth, w_even = u_faces > 0 ? 0.0 : u_even, w_shine = u_faces > 0 ? 0.0 : u_shine;
  float lips = 0.0, blush = 0.0, brows = 0.0, shadow = 0.0, liner = 0.0;
  bool mk = u_mk[0] + u_mk[1] + u_mk[2] + u_mk[3] + u_mk[4] > 0.0;
  for (int i = 0; i < MAX_FACES; i++) {
    if (i >= u_faces) break;
    vec2 cl = ${pt('cheekLeft')}, cr = ${pt('cheekRight')};
    vec2 top = ${pt('forehead')}, chin = ${pt('chin')};
    vec2 dir = normalize(cr - cl + vec2(1e-4, 0.0));
    float fw = length(cr - cl);
    vec2 fc = mix(mix(cl, cr, 0.5), mix(top, chin, 0.5), 0.5);
    float fe = ellipse(q, fc, dir, fw * 0.56, length(chin - top) * 0.62, 0.35);
    face = max(face, fe);
    vec4 F0 = u_fa[i * 3], F1 = u_fa[i * 3 + 1];
    w_smooth = max(w_smooth, fe * F0.x);
    w_even = max(w_even, fe * F0.y);
    w_shine = max(w_shine, fe * F0.z);
    vec2 down = vec2(-dir.y, dir.x);
    if (dot(down, chin - top) < 0.0) down = -down;
    for (int e = 0; e < 2; e++) {
      vec2 i1 = e == 0 ? ${pt('eyeAInner')} : ${pt('eyeBInner')};
      vec2 o1 = e == 0 ? ${pt('eyeAOuter')} : ${pt('eyeBOuter')};
      vec2 t1 = e == 0 ? ${pt('eyeATop')} : ${pt('eyeBTop')};
      vec2 b1 = e == 0 ? ${pt('eyeABottom')} : ${pt('eyeBBottom')};
      vec2 ec = mix(i1, o1, 0.5);
      float ew = length(o1 - i1);
      vec2 ed = normalize(o1 - i1 + vec2(1e-4, 0.0));
      float eh = max(length(b1 - t1) * 0.65, ew * 0.18);
      float eye = ellipse(q, ec, ed, ew * 0.58, eh, 0.4);
      eyes = max(eyes, eye * F1.y);
      features = max(features, ellipse(q, ec, ed, ew * 0.7, eh * 1.6, 0.5));
      circles = max(circles, ellipse(q, ec + down * ew * 0.6, ed, ew * 0.72, ew * 0.36, 0.6) * F0.w);
      if (mk) {
        vec2 bi = e == 0 ? ${pt('browAInner')} : ${pt('browBInner')};
        vec2 bm = e == 0 ? ${pt('browAMid')} : ${pt('browBMid')};
        vec2 bo = e == 0 ? ${pt('browAOuter')} : ${pt('browBOuter')};
        // Brows: a band along the three brow points, thicker towards the inner end.
        // The brow points run along its top edge, so the band sits a little towards the eye.
        float bw = ew * 0.12;
        vec2 toEye = normalize(ec - bm + vec2(0.0, 1e-4)) * bw * 0.7;
        vec2 b1 = bi + toEye, b2 = bm + toEye, b3 = bo + toEye * 0.8;
        float db = min(seg(q, b1, b2) - bw * 0.2, seg(q, b2, b3) + bw * 0.15 * clamp(dot(q - b2, b3 - b2) / max(dot(b3 - b2, b3 - b2), 1.0), 0.0, 1.0));
        brows = max(brows, 1.0 - smoothstep(bw * 0.35, bw * 1.05, db));
        // Eye shadow: the lid between the eye and the brow, not the eye itself.
        float lidH = max(length(bm - t1) * 0.5, ew * 0.12);
        float sh = ellipse(q, mix(t1, bm, 0.36), ed, ew * 0.74, lidH, 0.85);
        shadow = max(shadow, sh * (1.0 - smoothstep(0.0, 0.6, eye)));
        // Eyeliner: along the upper lash line, from the inner corner over the lid to a small wing past the outer one.
        vec2 lift = -down * ew * 0.025;
        vec2 wing = o1 + (o1 - i1) * 0.14 - down * ew * 0.08;
        float dl = min(min(seg(q, i1 + lift, t1 + lift), seg(q, t1 + lift, o1 + lift)), seg(q, o1 + lift, wing));
        float along = clamp(dot(q - i1, ed) / max(ew, 1.0), 0.0, 1.15);
        float th = ew * mix(0.025, 0.06, along);
        liner = max(liner, 1.0 - smoothstep(th * 0.55, th, dl));
      }
    }
    vec2 ml = ${pt('mouthLeft')}, mr = ${pt('mouthRight')};
    vec2 mt = ${pt('mouthTop')}, mb = ${pt('mouthBottom')};
    vec2 md = normalize(mr - ml + vec2(1e-4, 0.0));
    float mh = length(mb - mt) * 0.55;
    teeth = max(teeth, ellipse(q, mix(mix(ml, mr, 0.5), mix(mt, mb, 0.5), 0.5), md, length(mr - ml) * 0.5, mh, 0.3) * F1.x);
    features = max(features, ellipse(q, mix(ml, mr, 0.5), md, length(mr - ml) * 0.7, max(mh, fw * 0.05) * 2.2, 0.5));
    if (mk) {
      // Lips: the outer lip line as two half ellipses (upper and lower), minus the open mouth.
      vec2 ol = ${pt('lipOuterLeft')}, orr = ${pt('lipOuterRight')};
      vec2 ot = ${pt('lipOuterTop')}, ob = ${pt('lipOuterBottom')};
      vec2 lc = mix(ol, orr, 0.5);
      vec2 ld = normalize(orr - ol + vec2(1e-4, 0.0));
      vec2 ln = vec2(-ld.y, ld.x);
      if (dot(ln, ob - ot) < 0.0) ln = -ln;
      float la = max(length(orr - ol) * 0.5, 1.0);
      float up = max(dot(lc - ot, ln), 1.0);
      float dn = max(dot(ob - lc, ln), 1.0);
      vec2 dd = q - lc;
      float u = dot(dd, ld) / la;
      float v = dot(dd, ln);
      float outer = 1.0 - smoothstep(0.8, 1.06, length(vec2(u, v < 0.0 ? -v / up : v / dn)));
      float ih = length(mb - mt) * 0.5;
      float inner = ih > 1.0 ? ellipse(q, mix(mt, mb, 0.5), md, length(mr - ml) * 0.5, ih, 0.45) : 0.0;
      lips = max(lips, outer * (1.0 - inner));
      // Blush: a soft patch on each cheek, below the outer eye corner and out from the mouth.
      for (int e = 0; e < 2; e++) {
        vec2 eo = e == 0 ? ${pt('eyeAOuter')} : ${pt('eyeBOuter')};
        vec2 corner = e == 0 ? orr : ol;
        vec2 ch = e == 0 ? cr : cl;
        vec2 bc = mix(mix(eo, corner, 0.42), ch, 0.28);
        blush = max(blush, ellipse(q, bc, dir, fw * 0.15, fw * 0.11, 0.95));
      }
    }
  }
  float sk = skin(c);
  float area = sk * (1.0 - features);

  if (w_smooth > 0.0 && area > 0.0) {
    // Edge-keeping blur: neighbours that differ a lot (edges, freckles' outlines) count for less.
    vec3 sum = c;
    float wsum = 1.0;
    for (int r = 1; r <= 4; r++) {
      float rad = u_radius * float(r) / 4.0;
      for (int k = 0; k < 8; k++) {
        float a = float(k) * 0.785398 + float(r) * 0.4;
        vec3 n = at(q + vec2(cos(a), sin(a)) * rad);
        vec3 d = n - c;
        float w = exp(-dot(d, d) * 30.0);
        sum += n * w;
        wsum += w;
      }
    }
    c = mix(c, sum / wsum, min(1.0, w_smooth * area * 1.05));
  }
  if (w_even > 0.0 && area > 0.0) {
    vec3 wide = vec3(0.0);
    for (int k = 0; k < 12; k++) {
      float a = float(k) * 0.5236;
      wide += at(q + vec2(cos(a), sin(a)) * u_radius * 3.0);
    }
    wide /= 12.0;
    vec3 even = wide - luma(wide) + luma(c);
    c = mix(c, clamp(even, 0.0, 1.0), w_even * area * 0.75);
  }
  if (w_shine > 0.0) {
    float hl = smoothstep(0.6, 0.95, luma(c)) * max(sk, smoothstep(0.75, 1.0, luma(c)) * face * 0.6);
    c = mix(c, c * 0.8 + vec3(0.04, 0.02, 0.0), hl * w_shine);
  }
  if (circles > 0.0) {
    float w = circles;
    vec3 lifted = c + (1.0 - c) * 0.22 + 0.03;
    c = mix(c, mix(lifted, vec3(luma(lifted)), 0.15), w * 0.85);
  }
  if (teeth > 0.0) {
    float bright = smoothstep(0.22, 0.5, luma(c));
    float notLips = 1.0 - smoothstep(0.1, 0.22, c.r - c.g);
    float w = teeth * bright * notLips;
    vec3 white = vec3(min(1.0, luma(c) * 1.18 + 0.06)) * vec3(0.98, 1.0, 1.03);
    c = mix(c, clamp(white, 0.0, 1.0), w * 0.8);
  }
  if (eyes > 0.0) {
    vec3 pop = clamp((c - 0.5) * 1.3 + 0.5 + 0.05, 0.0, 1.0);
    c = mix(c, pop, eyes * 0.8);
  }
  // Makeup, from the cheeks out to the finest lines, so the liner sits over the shadow.
  if (u_mk[1] > 0.0 && blush > 0.0) c = mix(c, clamp(c * (0.5 + 0.75 * u_mkc[1]), 0.0, 1.0), blush * u_mk[1] * 0.7);
  if (u_mk[0] > 0.0 && lips > 0.0) {
    // Teeth and the bright inside of an open mouth stay as they are: light, and not red like lips.
    float teethLike = smoothstep(0.42, 0.62, luma(c)) * (1.0 - smoothstep(0.08, 0.2, c.r - c.g));
    c = tint(c, u_mkc[0], lips * (1.0 - teethLike) * u_mk[0] * 0.85);
  }
  if (u_mk[3] > 0.0 && shadow > 0.0) c = mix(c, clamp(c * (0.4 + 0.75 * u_mkc[3]), 0.0, 1.0), shadow * u_mk[3] * 0.85);
  if (u_mk[2] > 0.0 && brows > 0.0) {
    // Fills in the brow: stronger where there is already hair (darker), lighter on bare skin.
    float hair = mix(0.55, 1.0, 1.0 - smoothstep(0.4, 0.75, luma(c)));
    vec3 b = min(c, u_mkc[2] * (0.6 + 0.55 * luma(c)));
    c = mix(c, b, brows * hair * u_mk[2] * 0.75);
  }
  if (u_mk[4] > 0.0 && liner > 0.0) c = mix(c, u_mkc[4], liner * u_mk[4] * 0.9);
  outColor = vec4(c * src.a, src.a);
}`;

type GLCanvas = OffscreenCanvas | HTMLCanvasElement;
interface GLState {
  canvas: GLCanvas;
  gl: WebGL2RenderingContext;
  tex: WebGLTexture;
  loc: Record<string, WebGLUniformLocation | null>;
}

let state: GLState | null | undefined;

function compile(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
  const s = gl.createShader(type)!;
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('retouch shader: ' + gl.getShaderInfoLog(s));
  return s;
}

const AMOUNTS = {
  smooth: 'u_smooth',
  even: 'u_even',
  shine: 'u_shine',
  circles: 'u_circles',
  teeth: 'u_teeth',
  eyes: 'u_eyes',
  slim: 'u_slim',
  jaw: 'u_jaw',
  bigEyes: 'u_big',
  nose: 'u_nose',
  body: 'u_body',
  legs: 'u_legs',
  waist: 'u_waist',
  shoulders: 'u_shoulders',
  head: 'u_head',
  arms: 'u_arms',
} as const;

function init(): GLState | null {
  try {
    const canvas: GLCanvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(2, 2) : document.createElement('canvas');
    const gl = canvas.getContext('webgl2', { premultipliedAlpha: true, preserveDrawingBuffer: true, antialias: false }) as WebGL2RenderingContext | null;
    if (!gl) return null;
    const prog = gl.createProgram()!;
    gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, FRAG));
    gl.bindAttribLocation(prog, 0, 'a_pos');
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error('retouch program: ' + gl.getProgramInfoLog(prog));
    gl.useProgram(prog);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    const loc: Record<string, WebGLUniformLocation | null> = {};
    for (const n of ['u_tex', 'u_res', 'u_faces', 'u_pts', 'u_bodyX', 'u_bodyW', 'u_legY', 'u_bodies', 'u_bp', 'u_bg', 'u_ba', 'u_fa', 'u_radius', 'u_mk', 'u_mkc', ...Object.values(AMOUNTS)]) loc[n] = gl.getUniformLocation(prog, n);
    gl.uniform1i(loc.u_tex!, 0);
    return { canvas, gl, tex, loc };
  } catch (e) {
    console.warn('Retouch is not available here:', e);
    return null;
  }
}

export function retouchOnGpu(): boolean {
  if (state === undefined) state = init();
  return !!state;
}

/** Where the body is, as shares of the picture: its middle and half width across, and the hip line down. */
export interface BodyGuide {
  x: number;
  halfW: number;
  hipY: number;
}

const MAX_SIDE = 2048;
const bodyPts = new Float32Array(MAX_PEOPLE * N_BODY * 3);
const bodyGuides = new Float32Array(MAX_PEOPLE * 3);
const bodyAmounts = new Float32Array(MAX_PEOPLE * 8);
const faceAmounts = new Float32Array(MAX_FACES * 12);
const pts = new Float32Array(MAX_FACES * N_POINTS * 2);
const mkAmounts = new Float32Array(MAKEUP_PARTS.length);
const mkColors = new Float32Array(MAKEUP_PARTS.length * 3);
const FACE_KEYS = ['smooth', 'even', 'shine', 'circles', 'teeth', 'eyes', 'slim', 'jaw', 'bigEyes', 'nose'] as const;
const BODY_KEYS = ['body', 'legs', 'waist', 'shoulders', 'head', 'arms'] as const;

/** One person in the picture: their face and body points (in this picture's shares, when known), where their body
 * is, and the amounts they get. */
export interface RetouchPerson {
  face?: Float32Array;
  pose?: Float32Array | null;
  guide: BodyGuide;
  r: ClipRetouch;
}

/**
 * Retouches a picture into the shared GL canvas at about outW x outH. Each person gets their own amounts on their
 * own face and body; with nobody found, `r` works on the whole picture, the body tools following `body`.
 * Returns null when WebGL2 isn't available or the picture can't be read.
 */
export function retouchPicture(
  src: CanvasImageSource,
  srcW: number,
  srcH: number,
  outW: number,
  outH: number,
  r: ClipRetouch,
  people: RetouchPerson[],
  body: BodyGuide,
  makeup?: ClipMakeup,
): GLCanvas | null {
  if (state === undefined) state = init();
  if (!state || !srcW || !srcH) return null;
  const s = state;
  const { gl, loc } = s;
  const f = Math.min(1, srcW / Math.max(1, outW), srcH / Math.max(1, outH));
  let w = Math.max(1, Math.round(outW * f));
  let h = Math.max(1, Math.round(outH * f));
  const cap = Math.min(1, MAX_SIDE / Math.max(w, h));
  w = Math.max(1, Math.round(w * cap));
  h = Math.max(1, Math.round(h * cap));
  if (s.canvas.width !== w) s.canvas.width = w;
  if (s.canvas.height !== h) s.canvas.height = h;
  try {
    gl.bindTexture(gl.TEXTURE_2D, s.tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src as TexImageSource);
  } catch {
    return null;
  }
  gl.viewport(0, 0, w, h);
  gl.uniform2f(loc.u_res!, w, h);
  const withFace = people.filter((x) => x.face).slice(0, MAX_FACES);
  const faces = withFace.map((x) => x.face!);
  const n = faces.length;
  pts.fill(0);
  faceAmounts.fill(0);
  for (let i = 0; i < n; i++) {
    pts.set(faces[i]!.subarray(0, N_POINTS * 2), i * N_POINTS * 2);
    FACE_KEYS.forEach((k, j) => (faceAmounts[i * 12 + j] = (withFace[i]!.r[k] ?? 0) / 100));
  }
  gl.uniform1i(loc.u_faces!, n);
  gl.uniform2fv(loc.u_pts!, pts);
  gl.uniform4fv(loc.u_fa!, faceAmounts);
  for (const [k, u] of Object.entries(AMOUNTS)) gl.uniform1f(loc[u]!, (r[k as keyof ClipRetouch] ?? 0) / 100);
  gl.uniform1f(loc.u_bodyX!, body.x * w);
  gl.uniform1f(loc.u_bodyW!, body.halfW * w);
  gl.uniform1f(loc.u_legY!, body.hipY * h);
  // Each person's body: its points, in this picture's shares, go in as pixels.
  const bodies = people.slice(0, MAX_PEOPLE);
  bodyPts.fill(0);
  bodyAmounts.fill(0);
  bodies.forEach((x, b) => {
    const pose = x.pose;
    if (pose) {
      for (let i = 0; i < N_BODY; i++) {
        const o = (b * N_BODY + i) * 3;
        bodyPts[o] = pose[i * 3]! * w;
        bodyPts[o + 1] = pose[i * 3 + 1]! * h;
        bodyPts[o + 2] = pose[i * 3 + 2]! >= BODY_SEEN ? 1 : 0;
      }
    }
    bodyGuides[b * 3] = x.guide.x * w;
    bodyGuides[b * 3 + 1] = x.guide.halfW * w;
    bodyGuides[b * 3 + 2] = x.guide.hipY * h;
    BODY_KEYS.forEach((k, j) => (bodyAmounts[b * 8 + j] = (x.r[k] ?? 0) / 100));
  });
  gl.uniform1i(loc.u_bodies!, bodies.length);
  gl.uniform3fv(loc.u_bp!, bodyPts);
  gl.uniform3fv(loc.u_bg!, bodyGuides);
  gl.uniform4fv(loc.u_ba!, bodyAmounts);
  // Makeup has nothing to go on without faces.
  for (let i = 0; i < MAKEUP_PARTS.length; i++) {
    const m = makeup?.[MAKEUP_PARTS[i]!];
    mkAmounts[i] = n && m ? m.amount / 100 : 0;
    mkColors.set(makeupRgb(m?.color ?? '#000000'), i * 3);
  }
  gl.uniform1fv(loc.u_mk!, mkAmounts);
  gl.uniform3fv(loc.u_mkc!, mkColors);
  // The blur reaches a set share of the face (or of the picture, with no faces), so it looks the same at any size.
  let radius = Math.min(w, h) * 0.012;
  if (n) {
    const c = P.cheekLeft * 2;
    const d = P.cheekRight * 2;
    let fw = 0;
    for (let i = 0; i < n; i++) {
      const fa = faces[i]!;
      fw = Math.max(fw, Math.hypot((fa[d]! - fa[c]!) * w, (fa[d + 1]! - fa[c + 1]!) * h));
    }
    radius = fw * 0.06;
  }
  gl.uniform1f(loc.u_radius!, Math.max(1, Math.min(radius, 24)));
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  return s.canvas;
}
