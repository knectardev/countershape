// Draws the picture bent by a moving mesh, with the heavy outlines on top at an even thickness.
import { Q, V, downFor } from './lib/flow.js';
const HEAD = '#version 300 es\nprecision highp float;';
const map = (down) => `uniform highp sampler2D mesh; vec2 place(vec2 p){ vec2 q = clamp(p, 0., 1.) * vec2(${Q}., ${down}.); ivec2 i = ivec2(min(floor(q), vec2(${Q - 1}., ${down - 1}.))); vec2 f = q - vec2(i);
  return mix(mix(texelFetch(mesh, i, 0).xy, texelFetch(mesh, i + ivec2(1, 0), 0).xy, f.x), mix(texelFetch(mesh, i + ivec2(0, 1), 0).xy, texelFetch(mesh, i + ivec2(1, 1), 0).xy, f.x), f.y); }`;

// `clear` keeps the page around the shapes see-through. `size` is the width in pixels where the canvas is not on the page.
export function makeView(canvas, height = 1000, clear = false, size = 0) {
  const { QY } = downFor(height), points = V * (QY + 1), MAP = map(QY);
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: clear });
  if (!gl) return null;
  const program = (vs, fs) => {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) { const s = gl.createShader(type); gl.shaderSource(s, HEAD + src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); gl.attachShader(p, s); }
    gl.linkProgram(p);
    return { p, u: (n) => gl.getUniformLocation(p, n) };
  };
  const ALONG = `a = place(ends.xy) * size; b = place(ends.zw) * size; r = width * size.x / 2000.; vec2 d = b - a; float m = length(d); d = m > 1e-4 ? d / m : vec2(1, 0); vec2 n = vec2(-d.y, d.x);
    float e = r + 1.; at = (gl_VertexID & 1) == 0 ? a - d * e : b + d * e; at += n * (gl_VertexID < 2 ? -e : e); vec2 p = at / size; gl_Position = vec4(p.x * 2. - 1., 1. - p.y * 2., 0., 1.);`;
  const sheet = program(`${MAP} layout(location=0) in vec2 at; out vec2 uv; void main(){ uv = at; vec2 p = place(at); gl_Position = vec4(p.x * 2. - 1., 1. - p.y * 2., 0., 1.); }`,
    `uniform sampler2D art; in vec2 uv; out vec4 c; void main(){ c = texture(art, uv); }`);
  // With a map of the shapes, only their outlines move. Where a spot inside a shape meets another spot inside it, the picture stays, and what the shape gains is one plain color. The borders then follow the outlines at their own width.
  // They need to know which shape is where after the smear, so that comes first, on a sheet of its own.
  let calm = null;
  const settled = () => ({ where: program(`${MAP} layout(location=0) in vec2 at; out vec2 uv; void main(){ uv = at; vec2 p = place(at); gl_Position = vec4(p * 2. - 1., 0., 1.); }`,
    `uniform sampler2D shapes; in vec2 uv; out vec4 c; void main(){ c = vec4(texture(shapes, uv).rgb, 1); }`),
  border: program(`${MAP} layout(location=1) in vec4 ends; layout(location=2) in float width; layout(location=3) in vec4 look; uniform vec2 size; out vec2 at; flat out vec2 a; flat out vec2 b; flat out float r; flat out vec4 l;
    void main(){ l = look; ${ALONG} }`,
    `uniform sampler2D seat; uniform vec2 size; in vec2 at; flat in vec2 a; flat in vec2 b; flat in float r; flat in vec4 l; out vec4 c; void main(){ if (abs(texture(seat, at / size).r - l.a) > .006) discard; vec2 d = b - a, p = at - a; float t = clamp(dot(p, d) / max(dot(d, d), 1e-6), 0., 1.); c = vec4(l.rgb, clamp(r + .5 - length(p - d * t), 0., 1.)); }`),
  page: program(`${MAP} layout(location=0) in vec2 at; out vec2 uv; out vec2 to; void main(){ uv = at; to = place(at); gl_Position = vec4(to.x * 2. - 1., 1. - to.y * 2., 0., 1.); }`,
    `uniform sampler2D art; uniform sampler2D shapes; uniform vec3 plain[52]; in vec2 uv; in vec2 to; out vec4 c; void main(){ vec4 moved = texture(art, uv), kept = texture(art, to); vec3 a = texture(shapes, uv).rgb, b = texture(shapes, to).rgb; c = a.r < .006 ? moved : b.g > .5 && abs(a.r - b.r) < .006 ? kept : vec4(plain[int(a.r * 51. + .5)], 1); }`) });
  const lines = program(`${MAP} layout(location=1) in vec4 ends; layout(location=2) in float width; uniform vec2 size; out vec2 at; flat out vec2 a; flat out vec2 b; flat out float r;
    void main(){ ${ALONG} }`,
    `uniform vec3 ink; in vec2 at; flat in vec2 a; flat in vec2 b; flat in float r; out vec4 c; void main(){ vec2 d = b - a, p = at - a; float t = clamp(dot(p, d) / max(dot(d, d), 1e-6), 0., 1.); c = vec4(ink, clamp(r + .5 - length(p - d * t), 0., 1.)); }`);
  const grid = new Float32Array(points * 2), index = new Uint32Array(Q * QY * 6);
  for (let k = 0; k < points; k++) { grid[k * 2] = (k % V) / Q; grid[k * 2 + 1] = Math.floor(k / V) / QY; }
  for (let j = 0, n = 0; j < QY; j++) for (let i = 0; i < Q; i++) { const a = j * V + i; index.set([a, a + 1, a + V, a + 1, a + V + 1, a + V], n); n += 6; }
  const sheetShape = gl.createVertexArray(), lineShape = gl.createVertexArray(), lineData = gl.createBuffer(), borderShape = gl.createVertexArray(), borderData = gl.createBuffer();
  gl.bindVertexArray(sheetShape);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, grid, gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW);
  gl.bindVertexArray(lineShape); gl.bindBuffer(gl.ARRAY_BUFFER, lineData);
  gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 20, 0); gl.vertexAttribDivisor(1, 1);
  gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 20, 16); gl.vertexAttribDivisor(2, 1);
  const mesh = gl.createTexture(), art = gl.createTexture();
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, mesh);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, art);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, clear);
  let count = 0, ink = [0, 0, 0], fills = null, edges = 0;
  return {
    close: () => gl.getExtension('WEBGL_lose_context')?.loseContext(),
    limit: Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE), 4096),
    load(picture, segments, dark, shapes) {
      if (shapes) {
        calm ??= Object.assign(settled(), { seat: gl.createTexture(), frame: gl.createFramebuffer(), wide: 0, high: 0 }); fills = shapes.plain; edges = shapes.borders.length / 9;
        gl.bindVertexArray(borderShape); gl.bindBuffer(gl.ARRAY_BUFFER, borderData); gl.bufferData(gl.ARRAY_BUFFER, shapes.borders.map((v, i) => (i % 9 > 3 ? v : v / (i % 9 & 1 ? height : 1000))), gl.STATIC_DRAW);
        [[1, 4, 0], [2, 1, 16], [3, 4, 20]].forEach(([at, n, from]) => { gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, n, gl.FLOAT, false, 36, from); gl.vertexAttribDivisor(at, 1); });
        gl.bindVertexArray(null);
        gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, gl.createTexture()); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, shapes.map);
        for (const [key, value] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, key, value);
      }
      gl.activeTexture(gl.TEXTURE0); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, picture); gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      const sharp = gl.getExtension('EXT_texture_filter_anisotropic'); if (sharp) gl.texParameterf(gl.TEXTURE_2D, sharp.TEXTURE_MAX_ANISOTROPY_EXT, 8);
      const scaled = Float32Array.from(segments, (v, i) => (i % 5 === 4 ? v : v / (i % 5 & 1 ? height : 1000)));
      gl.bindBuffer(gl.ARRAY_BUFFER, lineData); gl.bufferData(gl.ARRAY_BUFFER, scaled, gl.STATIC_DRAW); count = segments.length / 5;
      ink = [1, 3, 5].map((i) => parseInt(dark.slice(i, i + 2), 16) / 255);
    },
    draw(at, edge = false) { // at: x, y of each mesh point, 0 to 1. `edge` moves only the outlines
      const wide = size || Math.round(canvas.clientWidth * Math.min(3, devicePixelRatio || 1)) || 600, high = Math.round((wide * height) / 1000);
      if (canvas.width !== wide || canvas.height !== high) Object.assign(canvas, { width: wide, height: high });
      gl.viewport(0, 0, wide, high);
      gl.activeTexture(gl.TEXTURE1); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG32F, V, QY + 1, 0, gl.RG, gl.FLOAT, at);
      const still = edge && calm, page = still ? calm.page : sheet;
      const spread = ({ p, u }) => { gl.useProgram(p); gl.uniform1i(u('mesh'), 1); gl.uniform1i(u('art'), 0); gl.uniform1i(u('shapes'), 2); if (still) gl.uniform3fv(u('plain'), fills); gl.bindVertexArray(sheetShape); gl.drawElements(gl.TRIANGLES, index.length, gl.UNSIGNED_INT, 0); };
      gl.disable(gl.BLEND);
      if (still) {
        gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, calm.seat); gl.bindFramebuffer(gl.FRAMEBUFFER, calm.frame);
        if (calm.wide !== wide || calm.high !== high) {
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, calm.wide = wide, calm.high = high, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
          for (const key of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, key, gl.NEAREST);
          gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, calm.seat, 0);
        }
        gl.bindTexture(gl.TEXTURE_2D, null);
        spread(calm.where);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.bindTexture(gl.TEXTURE_2D, calm.seat);
      }
      spread(page);
      gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      if (still) {
        const { p, u } = calm.border;
        gl.useProgram(p); gl.uniform1i(u('mesh'), 1); gl.uniform1i(u('seat'), 3); gl.uniform2f(u('size'), wide, high);
        gl.bindVertexArray(borderShape); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, edges);
      }
      gl.useProgram(lines.p);
      gl.uniform1i(lines.u('mesh'), 1); gl.uniform2f(lines.u('size'), wide, high); gl.uniform3fv(lines.u('ink'), ink);
      gl.bindVertexArray(lineShape); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
    },
  };
}
