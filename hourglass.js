/* FUTURE ME. hourglass — WebGL with a Canvas 2D fallback. No dependencies. */
(function () {
  'use strict';
  const H = 1.38, TAU = Math.PI * 2;
  const UP = [[0,.05],[.08,.09],[.2,.32],[.38,.61],[.58,.74],[.76,.74],[.9,.62],[1,.40]];
  const LO = [[0,.05],[.08,.085],[.22,.27],[.42,.52],[.62,.70],[.8,.76],[.92,.67],[1,.42]];
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;

  function spline(p, s) {
    let i = 0; while (i < p.length - 2 && s > p[i + 1][0]) i++;
    const a = p[Math.max(0, i - 1)], b = p[i], c = p[i + 1], d = p[Math.min(p.length - 1, i + 2)];
    const t = clamp((s - b[0]) / (c[0] - b[0]), 0, 1), m1 = (c[1] - a[1]) / 2, m2 = (d[1] - b[1]) / 2;
    const t2 = t * t, t3 = t2 * t;
    return (2*t3 - 3*t2 + 1) * b[1] + (t3 - 2*t2 + t) * m1 + (-2*t3 + 3*t2) * c[1] + (t3 - t2) * m2;
  }
  // morph: 0 = round top / teardrop bottom, 1 = swapped (used while turning over)
  function radius(y, morph) {
    const s = clamp(Math.abs(y) / H, 0, 1), u = spline(UP, s), l = spline(LO, s);
    return y >= 0 ? u + (l - u) * morph : l + (u - l) * morph;
  }
  const inner = y => Math.max(.028, radius(y, 0) * .945 - .006);

  /* ---- sand volume: chamber floor per radius, then solve surface height ---- */
  const N = 70;
  function chamber(sign, slope) {
    const y0 = sign > 0 ? 0 : -H, ys = [], rs = [];
    for (let i = 0; i <= 140; i++) { const y = y0 + H * i / 140; ys.push(y); rs.push(inner(y)); }
    const rmax = Math.max(...rs), cols = [];
    for (let j = 0; j < N; j++) {
      const r = rmax * (j + .5) / N;
      let lo = null, hi = null;
      for (let i = 0; i < ys.length; i++) if (rs[i] >= r) { if (lo === null) lo = ys[i]; hi = ys[i]; }
      cols.push([r, lo, hi]);
    }
    const volume = c => cols.reduce((v, [r, lo, hi]) => v + r * (clamp(c + sign * slope * r, lo, hi) - lo), 0) * TAU * rmax / N;
    const solve = v => { let a = y0 - 1, b = y0 + H + 1; for (let i = 0; i < 30; i++) { const m = (a + b) / 2; volume(m) < v ? a = m : b = m; } return (a + b) / 2; };
    // closed outline [r, y] of the sand body
    const outline = c => {
      const top = r => c + sign * slope * r, pts = [[0, y0]];
      let last = 0;
      for (let i = 0; i < ys.length; i++) {
        if (ys[i] <= top(rs[i])) { pts.push([rs[i], ys[i]]); last = rs[i]; }
        else { if (i) { const y = clamp(top(rs[i]), ys[i-1], ys[i]); last = inner(y); pts.push([last, y]); } break; }
      }
      const end = pts[pts.length - 1][1];
      for (let k = 1; k <= 10; k++) {
        const r = last * (1 - k / 10);
        pts.push([r, clamp(top(r), y0, Math.max(end, y0))]);
      }
      return pts;
    };
    return { volume, solve, outline, full: volume(y0 + H + 1) };
  }
  const upper = chamber(1, .42), lower = chamber(-1, .62);
  const TOTAL = Math.min(upper.full * .7, lower.full * .8);
  function sandState(frac) {
    const top = frac > .002 ? upper.solve(TOTAL * frac) : null;
    const bottom = frac < .998 ? lower.solve(TOTAL * (1 - frac)) : null;
    return {
      top: top === null ? null : upper.outline(top),
      bottom: bottom === null ? null : lower.outline(bottom),
      apex: bottom === null ? -H : clamp(bottom, -H, -.03)
    };
  }

  /* ---- mesh ---- */
  function lathe(pts, seg, smooth, ox, oz) {
    const v = [], idx = [];
    const nrm = (a, b) => { const dr = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dr, dy) || 1; return [dy / l, -dr / l]; };
    const rings = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const n = nrm(pts[i], pts[i + 1]);
      if (smooth) {
        const p = i ? nrm(pts[i - 1], pts[i]) : n, q = i < pts.length - 2 ? nrm(pts[i + 1], pts[i + 2]) : n;
        rings.push([pts[i], [(p[0] + n[0]) / 2, (p[1] + n[1]) / 2]], [pts[i + 1], [(q[0] + n[0]) / 2, (q[1] + n[1]) / 2]]);
      } else rings.push([pts[i], n], [pts[i + 1], n]);
    }
    rings.forEach(([[r, y], [nr, ny]]) => {
      for (let j = 0; j <= seg; j++) {
        const a = j / seg * TAU, c = Math.cos(a), s = Math.sin(a);
        v.push(ox + r * c, y, oz + r * s, nr * c, ny, nr * s);
      }
    });
    for (let i = 0; i < rings.length; i += 2) for (let j = 0; j < seg; j++) {
      const a = i * (seg + 1) + j, b = a + seg + 1;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
    return { v, idx };
  }
  const merge = list => list.reduce((m, g) => { const o = m.v.length / 6; m.v.push(...g.v); g.idx.forEach(i => m.idx.push(i + o)); return m; }, { v: [], idx: [] });

  function woodMesh() {
    // plump cushion-like caps with generously rounded edges
    const R = 1.07, c = .16, cap = [[0, 1.37]];
    for (let i = 0; i <= 16; i++) { const a = -Math.PI / 2 + Math.PI * i / 16; cap.push([R - c + c * Math.cos(a), 1.54 + .17 * Math.sin(a)]); }
    cap.push([0, 1.71]);
    const parts = [lathe(cap, 64, true, 0, 0), lathe(cap.map(([r, y]) => [r, -y]).reverse(), 64, true, 0, 0)];
    // chunky pillars with a soft swelling in the middle
    const half = [[.135,1.39],[.14,1.34],[.125,1.29],[.092,1.2],[.087,.95],[.094,.65],[.112,.35],[.124,0]];
    const prof = half.map(([r, y]) => [r, -y]).concat(half.slice(0, -1).reverse());
    [-90, 24, 156].forEach(d => { const a = d * Math.PI / 180; parts.push(lathe(prof, 24, true, .89 * Math.cos(a), .89 * Math.sin(a))); });
    return merge(parts);
  }
  function glassMesh(morph) {
    const p = [];
    for (let i = 0; i <= 120; i++) { const y = -H + 2 * H * i / 120; p.push([radius(y, morph), y]); }
    const collar = [[0,-1.383],[.43,-1.383],[.45,-1.36],[.44,-1.335],[.4,-1.325]];
    return { glass: lathe(p, 56, true, 0, 0), collar: merge([lathe(collar, 40, false, 0, 0), lathe(collar.map(([r, y]) => [r, -y]).reverse(), 40, false, 0, 0)]) };
  }

  const VS = `attribute vec3 p,n;uniform mat4 pv,m;varying vec3 W,N,O;void main(){O=p;vec4 w=m*vec4(p,1.);W=w.xyz;N=mat3(m)*n;gl_Position=pv*w;}`;
  const FS = `precision mediump float;varying vec3 W,N,O;uniform vec3 eye;uniform int kind;uniform float time;
  float hash(vec3 p){p=fract(p*.3183+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
  float noise(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);
   return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
              mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z);}
  vec3 env(vec3 d){vec3 c=mix(vec3(.34,.29,.25),vec3(.97,.97,.96),smoothstep(-.35,.5,d.y));
   float win=smoothstep(.10,.02,abs(d.x+.62))*smoothstep(-.25,.0,d.y)*smoothstep(.75,.55,d.y)*step(0.,d.z+.3);
   float strip=smoothstep(.05,.01,abs(d.x-.78))*smoothstep(-.4,-.1,d.y)*smoothstep(.6,.3,d.y);
   float dark=smoothstep(.22,.05,abs(d.x-.45))*.35+smoothstep(.12,.02,abs(d.x+.9))*.45;
   return c*(1.-dark)+vec3(1.)*(win*1.2+strip*.7);}
  void main(){
   if(kind==3){vec2 q=O.xz-vec2(.22,-.05);float a=.2*exp(-dot(q,q)*1.1)+.22*exp(-pow(max(length(O.xz)-.9,0.)*6.,2.));
     gl_FragColor=vec4(0.,0.,0.,a*smoothstep(2.1,1.2,length(O.xz)));return;}
   vec3 n=normalize(N),v=normalize(eye-W),L=normalize(vec3(-.55,.7,.6));
   if(dot(n,v)<0.)n=-n;
   float dif=max(dot(n,L),0.),fr=pow(1.-max(dot(n,v),0.),3.);vec3 r=reflect(-v,n),h=normalize(L+v);
   if(kind==0){
     float g=noise(O*vec3(3.,1.5,3.))*2.2+O.y*(abs(O.y)>1.37?1.:.4)+length(O.xz)*(abs(O.y)>1.37?3.:1.);
     float ring=smoothstep(.0,1.,abs(fract(g*1.7)-.5)*2.);
     float fine=noise(O*vec3(60.,9.,60.));
     vec3 base=mix(vec3(.74,.57,.39),vec3(.85,.70,.51),ring*.55+fine*.45);
     float wrap=max(dot(n,L)*.6+.4,0.);vec3 c=base*(.56+.52*wrap+.06*max(n.y,0.))+vec3(1.,.9,.74)*(fr*.1+pow(max(dot(n,h),0.),14.)*.09);
     gl_FragColor=vec4(c,1.);return;}
   if(kind==1||kind==4){
     float g=hash(floor((O+(kind==4?vec3(0,time*1.7,0):vec3(0)))*95.));
     if(kind==4&&g<.16)discard;
     vec3 c=vec3(.52,.36,.21)*(.78+.44*g)*(.6+.55*dif)+vec3(.3,.25,.18)*step(.985,g)*dif;
     gl_FragColor=vec4(c,1.);return;}
   // glass: fresnel reflection, darkened refracting rim, sharp highlights (premultiplied)
   float a=clamp(.035+.55*fr,0.,.8);
   float spec=pow(max(dot(n,h),0.),140.)+.5*pow(max(dot(n,normalize(normalize(vec3(.8,.15,.55))+v)),0.),60.);
   vec3 refl=env(r);float lum=max(refl.r-.98,0.);
   vec3 c=mix(vec3(.36,.44,.47),refl,.45+.4*(1.-fr))*a+vec3(spec*.95+lum*.55);
   if(!gl_FrontFacing){c*=.55;a*=.55;}
   gl_FragColor=vec4(c,clamp(a+spec*.6,0.,1.));
  }`;

  /* column-major 4x4 */
  const mul = (a, b) => { const o = new Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c*4+r] = a[r]*b[c*4] + a[4+r]*b[c*4+1] + a[8+r]*b[c*4+2] + a[12+r]*b[c*4+3]; return o; };
  const rx = t => [1,0,0,0, 0,Math.cos(t),Math.sin(t),0, 0,-Math.sin(t),Math.cos(t),0, 0,0,0,1];
  const ry = t => [Math.cos(t),0,-Math.sin(t),0, 0,1,0,0, Math.sin(t),0,Math.cos(t),0, 0,0,0,1];
  const rz = t => [Math.cos(t),Math.sin(t),0,0, -Math.sin(t),Math.cos(t),0,0, 0,0,1,0, 0,0,0,1];
  const persp = (fov, asp, n, f) => { const t = 1 / Math.tan(fov / 2); return [t/asp,0,0,0, 0,t,0,0, 0,0,(f+n)/(n-f),-1, 0,0,2*f*n/(n-f),0]; };

  function create(host) {
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    let canvas, gl, ctx, loc, buf = {}, frac = 1, shown = 1, running = false, visible = false;
    let raf = 0, last = 0, flipStart = 0, drop = 0, yawDrag = 0, dragX = null, slow = 0, frames = 0, sandKey = '', apex = -H;

    function makeCanvas() {
      if (canvas) canvas.remove();
      canvas = document.createElement('canvas');
      canvas.setAttribute('role', 'img');
      canvas.setAttribute('aria-label', '砂時計');
      host.appendChild(canvas);
      canvas.addEventListener('pointerdown', e => { dragX = e.clientX - yawDrag * 90; try { canvas.setPointerCapture(e.pointerId); } catch (_) {} });
      canvas.addEventListener('pointermove', e => { if (dragX !== null) { yawDrag = clamp((e.clientX - dragX) / 90, -1.4, 1.4); kick(); } });
      ['pointerup', 'pointercancel'].forEach(t => canvas.addEventListener(t, () => dragX = null));
    }
    function upload(name, mesh) {
      const b = buf[name] || (buf[name] = { v: gl.createBuffer(), i: gl.createBuffer(), n: 0 });
      gl.bindBuffer(gl.ARRAY_BUFFER, b.v); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(mesh.v), gl.DYNAMIC_DRAW);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, b.i); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(mesh.idx), gl.DYNAMIC_DRAW);
      b.n = mesh.idx.length;
    }
    function initGL() {
      gl = canvas.getContext('webgl', { alpha: true, antialias: true, premultipliedAlpha: true, powerPreference: 'low-power' });
      if (!gl) return false;
      const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s)); return s; };
      const pr = gl.createProgram();
      gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(pr);
      if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw Error('link');
      gl.useProgram(pr);
      loc = { p: gl.getAttribLocation(pr, 'p'), n: gl.getAttribLocation(pr, 'n') };
      ['pv', 'm', 'eye', 'kind', 'time'].forEach(k => loc[k] = gl.getUniformLocation(pr, k));
      gl.enableVertexAttribArray(loc.p); gl.enableVertexAttribArray(loc.n);
      buf = {}; sandKey = '';
      upload('wood', woodMesh());
      const g = glassMesh(0); upload('glass', g.glass); upload('collar', g.collar);
      const s = 2.2, y = -1.712;
      upload('shadow', { v: [-s,y,-s,0,1,0, s,y,-s,0,1,0, s,y,s,0,1,0, -s,y,s,0,1,0], idx: [0,2,1,0,3,2] });
      canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); useLite(); });
      return true;
    }
    function useLite() {
      cancelAnimationFrame(raf); raf = 0; gl = null;
      makeCanvas(); ctx = canvas.getContext('2d'); host.dataset.renderer = 'lite'; kick();
    }
    function draw(name, kind, model) {
      const b = buf[name]; if (!b || !b.n) return;
      gl.uniform1i(loc.kind, kind); gl.uniformMatrix4fv(loc.m, false, model);
      gl.bindBuffer(gl.ARRAY_BUFFER, b.v);
      gl.vertexAttribPointer(loc.p, 3, gl.FLOAT, false, 24, 0); gl.vertexAttribPointer(loc.n, 3, gl.FLOAT, false, 24, 12);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, b.i); gl.drawElements(gl.TRIANGLES, b.n, gl.UNSIGNED_SHORT, 0);
    }
    function resize() {
      const dpr = Math.min(devicePixelRatio || 1, 2), w = Math.round(canvas.clientWidth * dpr), h = Math.round(canvas.clientHeight * dpr);
      if (w && h && (canvas.width !== w || canvas.height !== h)) { canvas.width = w; canvas.height = h; }
      return w && h;
    }
    function renderGL(t, flip, morph) {
      const asp = canvas.width / canvas.height, dist = 9.4, pitch = .2;
      gl.viewport(0, 0, canvas.width, canvas.height); gl.clearColor(0, 0, 0, 0); gl.depthMask(true); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      const view = mul([1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,-dist,1], rx(pitch));
      gl.uniformMatrix4fv(loc.pv, false, mul(persp(.435, asp, 1, 30), view));
      gl.uniform3f(loc.eye, 0, Math.sin(pitch) * dist, Math.cos(pitch) * dist);
      gl.uniform1f(loc.time, t / 1000);
      const yaw = (reduced.matches ? 0 : Math.sin(t / 4200) * .22) + yawDrag;
      const k = 1 - .16 * Math.sin(flip);
      const model = mul(rz(flip), mul(ry(yaw), [k,0,0,0, 0,k,0,0, 0,0,k,0, 0,0,0,1]));
      const still = ry(yaw);
      if (morph !== draw.morph) { upload('glass', glassMesh(morph).glass); draw.morph = morph; }

      gl.enable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false); draw('shadow', 3, still); gl.depthMask(true);
      gl.disable(gl.BLEND);
      draw('wood', 0, model); draw('collar', 0, model);
      // after turning over, the sand starts against the ceiling and settles onto the neck
      const lift = drop > 0 ? drop * drop * .55 : 0;
      draw('sandTop', 1, lift ? mul(model, [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,lift,0,1]) : model);
      draw('sandBottom', 1, model);
      if (running && !flipStart && shown > .002 && shown < .999) draw('stream', 4, model);
      gl.enable(gl.BLEND); gl.depthMask(false); gl.enable(gl.CULL_FACE);
      gl.cullFace(gl.FRONT); draw('glass', 2, model);
      gl.cullFace(gl.BACK); draw('glass', 2, model);
      gl.depthMask(true);
    }
    function updateSand() {
      const key = shown.toFixed(4); if (key === sandKey) return; sandKey = key;
      const s = sandState(shown); apex = s.apex;
      if (!gl) return;
      upload('sandTop', s.top ? lathe(s.top, 48, false, 0, 0) : { v: [], idx: [] });
      upload('sandBottom', s.bottom ? lathe(s.bottom, 48, false, 0, 0) : { v: [], idx: [] });
      upload('stream', lathe([[.014, apex], [.017, .03]], 8, true, 0, 0));
    }
    function renderLite(t, flip) {
      const W = canvas.width, Hh = canvas.height, u = Math.min(W / 2.5, Hh / 3.85), g = ctx, s = sandState(shown);
      g.setTransform(1,0,0,1,0,0); g.clearRect(0, 0, W, Hh);
      g.translate(W / 2, Hh / 2);
      g.fillStyle = 'rgba(0,0,0,.13)'; g.beginPath(); g.ellipse(u*.12, u*1.73, u*1.05, u*.14, 0, 0, TAU); g.fill();
      g.rotate(-flip); g.scale(u, -u);
      const wood = g.createLinearGradient(-1, 0, 1, 0);
      wood.addColorStop(0, '#b8946b'); wood.addColorStop(.35, '#e6cda8'); wood.addColorStop(1, '#a9845c');
      const mirrored = pts => { g.beginPath(); pts.forEach(([r, y], i) => g[i ? 'lineTo' : 'moveTo'](r, y)); for (let i = pts.length - 1; i >= 0; i--) g.lineTo(-pts[i][0], pts[i][1]); g.closePath(); g.fill(); };
      g.fillStyle = '#8a6238';
      if (s.top) mirrored(s.top);
      if (s.bottom) mirrored(s.bottom);
      if (running && shown > .002 && shown < .999) g.fillRect(-.012, apex, .024, -apex);
      g.beginPath();
      for (let i = 0; i <= 80; i++) { const y = -H + 2*H*i/80; g[i ? 'lineTo' : 'moveTo'](radius(y, 0), y); }
      for (let i = 80; i >= 0; i--) { const y = -H + 2*H*i/80; g.lineTo(-radius(y, 0), y); }
      g.closePath(); g.fillStyle = 'rgba(170,195,205,.14)'; g.fill(); g.lineWidth = .018; g.strokeStyle = 'rgba(60,80,90,.45)'; g.stroke();
      g.strokeStyle = 'rgba(255,255,255,.85)'; g.lineWidth = .06; g.lineCap = 'round';
      [1, -1].forEach(d => { g.beginPath(); g.moveTo(-radius(d*.6, 0) + .11, d*.55); g.lineTo(-radius(d*1.05, 0) + .11, d*1.05); g.stroke(); });
      g.fillStyle = wood;
      const round = (x, y, w, h, r) => { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.fill(); };
      [-.9, .9].forEach(x => round(x - .1, -1.42, .2, 2.84, .09));
      [1.37, -1.71].forEach(y => round(-1.08, y, 2.16, .34, .16));
    }

    function frame(t) {
      raf = 0;
      if (!visible || document.hidden) return;
      const moving = running || flipStart || drop > 0 || Math.abs(shown - frac) > .0005;
      if (last && t - last < 30) { raf = requestAnimationFrame(frame); return; }
      const dt = last ? Math.min(100, t - last) : 16;
      // too slow for 3D: switch to the flat version
      if (gl && last && frames < 90 && t - last < 500) { frames++; slow += t - last; if (frames === 90 && slow / 90 > 70) { useLite(); return; } }
      last = t;
      let flip = 0, morph = 0;
      if (flipStart) {
        const p = clamp((t - flipStart) / 1300, 0, 1), e = p < .5 ? 4*p*p*p : 1 - Math.pow(-2*p + 2, 3) / 2;
        flip = e * Math.PI; morph = Math.round(e * 30) / 30;
        if (p >= 1) { flipStart = 0; flip = 0; morph = 0; shown = frac; drop = 1; }
      } else {
        shown += (frac - shown) * Math.min(1, dt / 220);
        if (Math.abs(shown - frac) < .0005) shown = frac;
        if (drop > 0) drop = Math.max(0, drop - dt / 420);
      }
      if (resize()) { updateSand(); gl ? renderGL(t, flip, morph) : renderLite(t, flip); }
      if (moving || (gl && !reduced.matches) || dragX !== null) raf = requestAnimationFrame(frame);
    }
    function kick() { if (!raf && visible) { last = 0; raf = requestAnimationFrame(frame); } }

    makeCanvas();
    try { if (!initGL()) throw Error('no webgl'); host.dataset.renderer = 'webgl'; } catch (e) { useLite(); }
    document.addEventListener('visibilitychange', kick);
    addEventListener('resize', kick);

    return {
      set(f, isRunning) { frac = clamp(f, 0, 1); running = isRunning; kick(); },
      /** turn over; the upper chamber ends up holding `f` */
      flip(f) {
        frac = clamp(f, 0, 1);
        if (reduced.matches || !gl || !visible || document.hidden) { shown = frac; flipStart = 0; }
        else flipStart = performance.now();
        kick();
      },
      setVisible(v) { visible = v; if (v) { if (!flipStart) shown = frac; kick(); } else { flipStart = 0; cancelAnimationFrame(raf); raf = 0; } }
    };
  }
  window.FMHourglass = { create, sandState };
})();
