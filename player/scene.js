// Escena de un disco: una imagen fija que cobra vida en un solo dibujo de WebGL.
// El agua ondula, la luz va del atardecer a la noche y al amanecer, los faroles
// laten con los graves y abajo va el espectro. Todo se calcula en la placa de video,
// sin video que descargar ni decodificar.
//
// mascara.webp: rojo = agua, verde = luces (faroles, ventanas, reflejos), azul = halo.
export const BARS = 48;

const VERT = `attribute vec2 p; varying vec2 v;
void main() { v = vec2(p.x, 1. - p.y); gl_Position = vec4(p * 2. - 1., 0., 1.); }`;

const FRAG = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 v;
uniform sampler2D img, mask;
uniform vec3 tint;      // color del ambiente según el momento
uniform float t, lamp;  // segundos, brillo de los faroles
uniform vec4 b[${BARS / 4}];
float bar(float i) {
  float k = floor(i / 4.), m = i - k * 4.;
  vec4 q = vec4(0.);
  for (int j = 0; j < ${BARS / 4}; j++) if (float(j) == k) q = b[j];
  return m < .5 ? q.x : m < 1.5 ? q.y : m < 2.5 ? q.z : q.w;
}
void main() {
  // Agua: olas más chicas y juntas a lo lejos, más grandes cerca.
  float near = clamp((v.y - .42) / .58, 0., 1.);
  float f = 1. / (near + .16);
  float a = sin(v.y * 95. * f + t * 1.5 + sin(v.x * 14. + t * .5) * 1.6);
  float c = sin(v.y * 160. * f - t * 1.1 + v.x * 34.);
  vec2 d = vec2(a * .6 + c * .4, c * .5) * vec2(.0016 + .0050 * near, .0014 + .0045 * near);
  // Con la máscara en origen y destino, ni la góndola ni los edificios se deforman.
  float w = texture2D(mask, v).r;
  w *= smoothstep(.6, 1., texture2D(mask, v + d).r);
  vec2 uv = v + d * w;
  vec3 m = texture2D(mask, uv).rgb;
  vec3 s = texture2D(img, uv).rgb;
  float glint = 1. + w * a * c * .22;
  vec3 o = s * tint * glint * (1. - m.g) + s * m.g * lamp * glint;
  o += vec3(1., .62, .28) * m.b * (lamp - .75) * .55;
  // Espectro: barras finas con un brillo suave detrás.
  float x = (v.x - .04) / .92 * ${BARS}.;
  if (v.y > .68 && x > 0. && x < ${BARS}.) {
    float h = .006 + bar(floor(x)) * .24, y = .965 - v.y;
    float inside = smoothstep(.22, .28, fract(x)) * smoothstep(.78, .72, fract(x));
    inside *= step(0., y) * smoothstep(h, h - .004, y);
    o = mix(o, mix(vec3(1., .80, .45), vec3(1., .55, .75), clamp(y / .24, 0., 1.)), inside * .88);
  }
  gl_FragColor = vec4(o, 1.);
}`;

// Un recorrido por canción: atardecer, noche cerrada, luna y amanecer.
const LIGHT = [
  [0, [1, 1, 1], 1],
  [.18, [.92, .74, .82], 1.08],
  [.38, [.36, .42, .74], 1.2],
  [.62, [.46, .60, .92], 1.12],
  [.82, [.80, .70, .86], 1.05],
  [1, [1.12, .98, .90], .95],
];
export function lightAt(p) {
  p = Math.min(1, Math.max(0, p));
  const i = Math.max(1, LIGHT.findIndex(k => k[0] >= p));
  const [p0, a, la] = LIGHT[i - 1], [p1, z, lz] = LIGHT[i];
  const k = (p - p0) / (p1 - p0), mix = (x, y) => x + (y - x) * k;
  return { tint: a.map((x, j) => mix(x, z[j])), lamp: mix(la, lz) };
}

const loadImage = src => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });

// Devuelve { draw, destroy }, o null si no hay WebGL (queda la imagen fija).
export async function createScene(canvas, imageSrc, maskSrc) {
  const gl = canvas.getContext("webgl", { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: "low-power" });
  if (!gl) return null;
  const pics = await Promise.all([loadImage(imageSrc), loadImage(maskSrc)]);
  const prog = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(prog, s);
  }
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
  gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 2, 0, 0, 2]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, "p");
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  pics.forEach((pic, i) => {
    gl.activeTexture(gl.TEXTURE0 + i);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    for (const [k, val] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, val);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, pic);
  });
  const u = n => gl.getUniformLocation(prog, n);
  gl.uniform1i(u("img"), 0); gl.uniform1i(u("mask"), 1);
  const U = { tint: u("tint"), t: u("t"), lamp: u("lamp"), b: u("b") };
  return {
    draw({ time, progress, bass, bars }) {
      const l = lightAt(progress);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform3fv(U.tint, l.tint);
      gl.uniform1f(U.lamp, l.lamp + bass * .5);
      gl.uniform1f(U.t, time);
      gl.uniform4fv(U.b, bars);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    destroy() { gl.getExtension("WEBGL_lose_context")?.loseContext(); },
  };
}
