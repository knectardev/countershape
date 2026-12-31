// Draws every shape of a drawing as a creature of its own, from the bottom one to the top one.
// The heavy outlines and the borders keep their width. The filling bends along, or stays as it is when only the outline moves.
import { outlines, poseOf, unpack } from './lib/crowd.js';
const HEAD = '#version 300 es\nprecision highp float;';
const TINT = (color) => [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16) / 255);

export function makeCrowdView(canvas, height, size = 0) { // `size` is the width in pixels where the canvas is not on the page
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, stencil: true });
  if (!gl) return null;
  const program = (vs, fs) => {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) { const s = gl.createShader(type); gl.shaderSource(s, HEAD + src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); gl.attachShader(p, s); }
    gl.linkProgram(p);
    return { p, u: Object.fromEntries(['page', 'art', 'plain', 'size', 'width', 'ink', 'fade'].map((n) => [n, gl.getUniformLocation(p, n)])) };
  };
  const skin = program('layout(location=0) in vec2 at; layout(location=1) in vec2 to; uniform vec2 page; out vec2 uv; void main(){ uv = to; vec2 p = at / page; gl_Position = vec4(p.x * 2. - 1., 1. - p.y * 2., 0., 1.); }',
    'uniform sampler2D art; uniform vec3 plain; in vec2 uv; out vec4 c; void main(){ vec2 o = abs(uv - .5); vec4 t = max(o.x, o.y) > .5 ? vec4(0) : texture(art, uv); c = vec4(t.rgb + plain * (1. - t.a), 1); }');
  // A reusable alpha mask for the current silhouette, including its holes.
  const shade = program('layout(location=0) in vec2 at; layout(location=1) in vec2 to; uniform vec2 page; out vec2 uv; void main(){uv=to; gl_Position=vec4(at/page*vec2(2.,-2.)+vec2(-1.,1.),0.,1.);}',
    'uniform sampler2D art; uniform float fade; uniform vec3 ink; in vec2 uv; out vec4 c; void main(){c=vec4(ink,fade*texture(art,uv).a);}');
  const mask = document.createElement('canvas'), ctx = mask.getContext('2d'), fog = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, fog);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  for (const axis of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, axis, gl.CLAMP_TO_EDGE);
  // A line with round ends, or a dot where both ends meet.
  const pen = program(`layout(location=2) in vec2 a; layout(location=3) in vec2 b; uniform vec2 page; uniform vec2 size; uniform float width; out vec2 at; flat out vec2 p; flat out vec2 q;
    void main(){ vec2 s = size / page; p = a * s; q = b * s; vec2 d = q - p; float m = length(d); d = m > 1e-4 ? d / m : vec2(1, 0); float e = width * s.x / 2. + 1.; at = (gl_VertexID & 1) == 0 ? p - d * e : q + d * e; at += vec2(-d.y, d.x) * (gl_VertexID < 2 ? -e : e); vec2 o = at / size; gl_Position = vec4(o.x * 2. - 1., 1. - o.y * 2., 0., 1.); }`,
    'uniform vec2 page; uniform vec2 size; uniform float width; uniform vec3 ink; uniform float fade; in vec2 at; flat in vec2 p; flat in vec2 q; out vec4 c; void main(){ vec2 d = q - p, o = at - p; float t = clamp(dot(o, d) / max(dot(d, d), 1e-6), 0., 1.); c = vec4(ink, fade * clamp(width * size.x / page.x / 2. + .5 - length(o - d * t), 0., 1.)); }');
  const [net, seat, rim, box, squares] = [0, 1, 2, 3, 4].map(() => gl.createBuffer()), [mesh, quad, line, dot] = [0, 1, 2, 3].map(() => gl.createVertexArray());
  const feed = (vao, at, buffer, stride = 0, from = 0) => { gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, buffer); gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, 2, gl.FLOAT, false, stride, from); };
  feed(mesh, 0, net); feed(mesh, 1, seat); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, squares);
  feed(quad, 0, box, 16, 0); feed(quad, 1, box, 16, 8);
  const loop = gl.createVertexArray(); feed(loop, 0, rim);
  feed(line, 2, rim); feed(line, 3, rim); gl.vertexAttribDivisor(2, 1); gl.vertexAttribDivisor(3, 1);
  gl.bindVertexArray(null);
  let crowd = null, looks = [], art = [], ground = [1, 1, 1], x, y, px, py, ring, rounds;

  return {
    close: () => gl.getExtension('WEBGL_lose_context')?.loseContext(),
    limit: Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE), 4096),
    // `pictures` holds a canvas for each shape, and `units` tells what else belongs to it.
    load(next, { units, dark, ground: page }, pictures) {
      crowd = next; ground = TINT(page);
      for (const t of art) gl.deleteTexture(t);
      const sharp = gl.getExtension('EXT_texture_filter_anisotropic');
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      art = pictures.map((picture) => {
        const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, picture.sheet); gl.generateMipmap(gl.TEXTURE_2D);
        for (const [key, value] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, key, value);
        if (sharp) gl.texParameterf(gl.TEXTURE_2D, sharp.TEXTURE_MAX_ANISOTROPY_EXT, 8);
        return t;
      });
      const count = crowd.x.length, uv = new Float32Array(count * 2), cells = crowd.corners.length / 4, index = new Uint32Array(cells * 6);
      looks = crowd.bodies.map((b) => {
        const unit = units[b.u], [x0, y0, w, h] = unit.box;
        for (let k = b.node0; k < b.node1; k++) { uv[k * 2] = (crowd.x[k] - x0) / w; uv[k * 2 + 1] = (crowd.y[k] - y0) / h; }
        return { ...unit, plain: unit.alone ? pictures[b.u].plain : TINT(dark), dark: TINT(dark), bands: unit.bands.map(([wide, color]) => [wide, TINT(color)]), loops: [], dots: [] };
      });
      units.forEach((unit) => unit.dots.forEach((d) => looks[d.on.body]?.dots.push({ ...d, ink: TINT(d.color) })));
      for (let c = 0; c < cells; c++) { const [a, b, d, e] = crowd.corners.subarray(c * 4, c * 4 + 4); index.set([a, b, d, b, e, d], c * 6); }
      rounds = []; let at = 0;
      for (const { body, from, n } of crowd.rims.loops) { const l = { from, n, at }; rounds.push(l); looks[body].loops.push(l); at += n + 1; }
      gl.bindVertexArray(null);
      gl.bindBuffer(gl.ARRAY_BUFFER, seat); gl.bufferData(gl.ARRAY_BUFFER, uv, gl.STATIC_DRAW);
      gl.bindVertexArray(mesh); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW); gl.bindVertexArray(null);
      x = new Float32Array(count); y = new Float32Array(count); px = new Float32Array(crowd.rims.cell.length); py = new Float32Array(px.length); ring = new Float32Array(at * 2);
    },
    draw(frame) { // x, y of each point of the nets, as `pack` makes them
      const wide = size || Math.round(canvas.clientWidth * Math.min(3, devicePixelRatio || 1)) || 600, high = Math.round((wide * height) / 1000), spots = new Float32Array(frame.length);
      if (canvas.width !== wide || canvas.height !== high) Object.assign(canvas, { width: wide, height: high });
      for (let k = 0; k < x.length; k++) { const [a, b] = unpack(frame[k * 2], frame[k * 2 + 1], height); spots[k * 2] = x[k] = a; spots[k * 2 + 1] = y[k] = b; }
      outlines(crowd, x, y, px, py);
      for (const { from, n, at } of rounds) for (let k = 0; k <= n; k++) { ring[(at + k) * 2] = px[from + (k % n)]; ring[(at + k) * 2 + 1] = py[from + (k % n)]; }
      gl.bindBuffer(gl.ARRAY_BUFFER, net); gl.bufferData(gl.ARRAY_BUFFER, spots, gl.DYNAMIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, rim); gl.bufferData(gl.ARRAY_BUFFER, ring, gl.DYNAMIC_DRAW);
      gl.viewport(0, 0, wide, high);
      gl.colorMask(true, true, true, true); gl.clearColor(...ground, 1); gl.clearStencil(0); gl.clear(gl.COLOR_BUFFER_BIT);
      gl.enable(gl.STENCIL_TEST); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.activeTexture(gl.TEXTURE0);
      const use = ({ p, u }) => { gl.useProgram(p); gl.uniform2f(u.page, 1000, height); if (u.size) gl.uniform2f(u.size, wide, high); return u; };
      const stroke = (u, loops, width, ink) => {
        gl.uniform1f(u.width, width); gl.uniform3fv(u.ink, ink); gl.bindVertexArray(line); gl.bindBuffer(gl.ARRAY_BUFFER, rim);
        for (const { at, n } of loops) { gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 8, at * 8); gl.vertexAttribPointer(3, 2, gl.FLOAT, false, 8, at * 8 + 8); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n); }
      };
      function cast(look) {
        const s = look.shadow, angle = s.angle * Math.PI / 180;
        const dx = Math.round(s.distance * Math.cos(angle)), dy = Math.round(s.distance * Math.sin(angle));
        // Soft masks need fewer pixels. Crop the upload to this body's bounds.
        const scale = Math.min(wide / 1000, s.blur ? Math.max(.35, 3 / s.blur) : 1.5);
        const pad = 3 * s.blur + 4;
        let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
        ctx.beginPath();
        for (const { at, n } of look.loops) {
          for (let k = at; k < at + n; k++) {
            const X = ring[2*k] + dx, Y = ring[2*k+1] + dy;
            l = Math.min(l,X); r = Math.max(r,X); t = Math.min(t,Y); b = Math.max(b,Y);
          }
        }
        if (l > r) return;
        l = Math.floor(l-pad); t = Math.floor(t-pad);
        const w = Math.ceil((r+pad-l)*scale), h = Math.ceil((b+pad-t)*scale);
        if (mask.width < w) mask.width = Math.ceil(w/64)*64;
        if (mask.height < h) mask.height = Math.ceil(h/64)*64;
        ctx.clearRect(0,0,mask.width,mask.height);
        // Keep the solid source off the mask when blurring.
        const shift = s.blur ? mask.width + 8 : 0;
        ctx.shadowColor = 'black'; ctx.shadowOffsetX = shift; ctx.shadowBlur = 2*s.blur*scale;
        ctx.beginPath();
        for (const { at, n } of look.loops) {
          for (let k = at; k < at+n; k++) {
            const X = (ring[2*k]+dx-l)*scale-shift, Y = (ring[2*k+1]+dy-t)*scale;
            if (k === at) ctx.moveTo(X,Y); else ctx.lineTo(X,Y);
          }
          ctx.closePath();
        }
        ctx.fill('evenodd');
        gl.disable(gl.STENCIL_TEST); gl.enable(gl.BLEND);
        const u = use(shade);
        gl.uniform1f(u.fade, look.alpha*s.strength/100);
        gl.uniform3f(u.ink,s.light,s.light,s.light);
        gl.bindTexture(gl.TEXTURE_2D,fog);
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,mask);
        gl.bindVertexArray(quad); gl.bindBuffer(gl.ARRAY_BUFFER,box);
        r = l + mask.width/scale; b = t + mask.height/scale;
        gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([l,t,0,0,r,t,1,0,l,b,0,1,r,b,1,1]),gl.DYNAMIC_DRAW);
        gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
        gl.enable(gl.STENCIL_TEST);
      }
      looks.forEach((look, i) => {
        if (look.shadow) cast(look);
        const body = crowd.bodies[i], turn = look.alone ? poseOf(crowd, i, x, y) : null;
        // The area inside the outline first, then the picture in it.
        gl.disable(gl.BLEND); gl.clear(gl.STENCIL_BUFFER_BIT);
        let u = use(skin);
        gl.colorMask(false, false, false, false); gl.stencilFunc(gl.ALWAYS, 0, 1); gl.stencilOp(gl.KEEP, gl.KEEP, gl.INVERT);
        gl.bindVertexArray(loop);
        for (const { at, n } of look.loops) gl.drawArrays(gl.TRIANGLE_FAN, at, n);
        gl.colorMask(true, true, true, true); gl.stencilFunc(gl.EQUAL, 1, 1); gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
        gl.bindTexture(gl.TEXTURE_2D, art[body.u]); gl.uniform3fv(u.plain, look.plain);
        if (look.alpha < 1) {
          gl.enable(gl.BLEND);
          gl.blendColor(0, 0, 0, look.alpha);
          gl.blendFunc(gl.CONSTANT_ALPHA, gl.ONE_MINUS_CONSTANT_ALPHA);
        }
        if (turn) {
          let [l, t, r, b] = [1e9, 1e9, -1e9, -1e9];
          for (let k = body.rim0; k < body.rim1; k++) { l = Math.min(l, px[k]); r = Math.max(r, px[k]); t = Math.min(t, py[k]); b = Math.max(b, py[k]); }
          const [x0, y0, w, h] = look.box, { cx, cy, cos, sin } = turn;
          gl.bindVertexArray(quad); gl.bindBuffer(gl.ARRAY_BUFFER, box);
          gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([[l, t], [r, t], [l, b], [r, b]].flatMap(([X, Y]) => { const a = X - cx, c = Y - cy; return [X, Y, (body.cx + cos * a + sin * c - x0) / w, (body.cy - sin * a + cos * c - y0) / h]; })), gl.DYNAMIC_DRAW);
          gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        } else { gl.bindVertexArray(mesh); gl.drawElements(gl.TRIANGLES, (body.cell1 - body.cell0) * 6, gl.UNSIGNED_INT, body.cell0 * 24); }
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        u = use(pen);
        gl.uniform1f(u.fade, look.alpha ?? 1);
        for (const [width, ink] of look.bands) stroke(u, look.loops, width, ink);
        gl.stencilFunc(gl.ALWAYS, 0, 1);
        if (look.line) stroke(u, look.loops, look.line, look.dark);
        gl.bindVertexArray(dot);
        for (const { x: X, y: Y, r, ink, on } of look.dots) {
          let spot;
          if (turn) { const a = X - body.cx, c = Y - body.cy; spot = [turn.cx + turn.cos * a - turn.sin * c, turn.cy + turn.sin * a + turn.cos * c]; }
          else { const [a, b, d, e] = crowd.corners.subarray(on.cell * 4, on.cell * 4 + 4), at = (v) => (v[a] * (1 - on.u) + v[b] * on.u) * (1 - on.v) + (v[d] * (1 - on.u) + v[e] * on.u) * on.v; spot = [at(x), at(y)]; }
          gl.vertexAttrib2f(2, ...spot); gl.vertexAttrib2f(3, ...spot);
          for (const [width, color] of [[2 * r + 2, look.dark], [2 * r - 2, ink]]) { gl.uniform1f(u.width, width); gl.uniform3fv(u.ink, color); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); }
        }
      });
      gl.disable(gl.STENCIL_TEST);
    },
  };
}
