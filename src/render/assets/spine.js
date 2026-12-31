/**
 * The grainy bands of colour on the page margin.
 *
 * One small fragment shader: a slow wave is turned into a signed distance, and
 * the distance picks a colour from a seven-stop ramp. Moving to another section
 * blends one ramp into the next. Without WebGL the CSS poster stays in place.
 */
function createSpine(canvas, options) {
  const settings = Object.assign({ scale: 1, still: false, fps: 24 }, options);
  const gl = canvas.getContext('webgl', { antialias: false, alpha: false, powerPreference: 'low-power' });
  if (!gl) return null;

  const RAMPS = [
    [0, 0, 0, 34, 36, 0, 150, 176, 14, 222, 178, 128, 112, 86, 246, 42, 16, 158, 24, 6, 96],
    [10, 10, 14, 26, 24, 52, 74, 58, 190, 196, 84, 74, 244, 120, 34, 246, 176, 30, 250, 214, 60],
    [2, 4, 12, 4, 20, 74, 18, 78, 226, 128, 184, 250, 244, 226, 178, 70, 128, 236, 10, 40, 150]
  ];

  const compile = (type, source) => {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    return shader;
  };
  const program = gl.createProgram();
  gl.attachShader(program, compile(gl.VERTEX_SHADER, 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}'));
  gl.attachShader(program, compile(gl.FRAGMENT_SHADER, `
    precision highp float;
    uniform vec2 size; uniform float time; uniform vec3 ramp[7];
    float hash(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
    vec3 pick(float d){
      vec3 c=mix(ramp[0],ramp[1],smoothstep(-.95,-.42,d));
      c=mix(c,ramp[2],smoothstep(-.42,-.07,d));
      c=mix(c,ramp[3],smoothstep(-.07,.03,d));
      c=mix(c,ramp[4],smoothstep(.03,.17,d));
      c=mix(c,ramp[5],smoothstep(.17,.52,d));
      return mix(c,ramp[6],smoothstep(.52,1.,d));
    }
    void main(){
      vec2 uv=gl_FragCoord.xy/max(size.y,size.x); float t=time*.05;
      float bend=.13*sin(uv.x*7.+t*2.1+uv.y*2.)+.07*sin(uv.x*13.-t*1.7+uv.y*5.)+.05*sin(uv.y*9.+t*1.3);
      float d=sin(6.2832*(uv.y*1.05+bend+t*.35)+.6);
      d=d*.86+.14*sin(uv.x*5.-uv.y*3.+t);
      float grain=hash(gl_FragCoord.xy)-.5;
      vec3 c=pick(d+grain*.13);
      c*=1.+grain*.34;
      gl_FragColor=vec4(c,1.);
    }`));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const corner = gl.getAttribLocation(program, 'p');
  gl.enableVertexAttribArray(corner);
  gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
  const at = (name) => gl.getUniformLocation(program, name);
  const uniforms = { size: at('size'), time: at('time'), ramp: at('ramp') };

  let from = RAMPS[0].slice();
  let to = RAMPS[0];
  let blendStart = -1e9;
  let last = -1e9;
  let clock = 14;
  let frame = 0;
  let visible = true;
  let restAt = 0;

  function draw(now) {
    const width = Math.max(1, Math.round(canvas.clientWidth * settings.scale));
    const height = Math.max(1, Math.round(canvas.clientHeight * settings.scale));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
      gl.viewport(0, 0, width, height);
    }
    gl.uniform2f(uniforms.size, width, height);
    gl.uniform1f(uniforms.time, clock);
    gl.uniform3fv(uniforms.ramp, current(now).map((value) => value / 255));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  function current(now) {
    const linear = settings.still ? 1 : Math.min(1, Math.max(0, (now - blendStart) / 1400));
    const eased = linear * linear * (3 - 2 * linear);
    return from.map((value, index) => value + (to[index] - value) * eased);
  }

  function loop(now) {
    frame = 0;
    if (!visible || settings.still) return;
    if (now - last >= 1000 / settings.fps) {
      // Slows to a stop over the last second and a half.
      const pace = Math.min(1, Math.max(0, (restAt - now) / 1500));
      clock += Math.min(0.1, (now - last) / 1000) * pace;
      last = now;
      draw(now);
    }
    if (now < restAt || now - blendStart < 1500) frame = requestAnimationFrame(loop);
  }

  function wake() {
    if (settings.still) draw(performance.now());
    else if (!frame) {
      last = performance.now() - 1000 / settings.fps;
      frame = requestAnimationFrame(loop);
    }
  }

  // Drawn at once, or the old picture would show stretched for a frame.
  new ResizeObserver(() => {
    draw(performance.now());
    wake();
  }).observe(canvas);
  new IntersectionObserver((entries) => {
    visible = entries[entries.length - 1].isIntersecting;
    if (visible) wake();
  }).observe(canvas);
  draw(performance.now());
  wake();
  canvas.dataset.ready = '';

  return {
    show(index) {
      const now = performance.now();
      const next = RAMPS[index % RAMPS.length];
      if (next === to) return;
      from = current(now);
      to = next;
      blendStart = now;
      wake();
    },
    /** Moves for a few seconds, then rests. */
    stir() {
      restAt = performance.now() + 4800;
      wake();
    },
    setStill(value) {
      settings.still = value;
      wake();
    }
  };
}
