/* ==========================================================================
   RSI 2027 Project Hive — Neon v9.0.0 Full-Spectrum Fluid Dynamics Engine
   1. Full-Viewport WebGL Domain-Warped Hydrodynamic Liquid Shader (#neonFluidWebGLCanvas)
      - 20-point viscous pointer/touch wake vortices + 4 expanding pressure shockwave rings
      - Scroll-velocity hydrodynamic advection + smooth Milan Warm Amber <-> Deep Obsidian transition
      - Cross-platform precision guard, preserveDrawingBuffer:true, adaptive FPS/resolution scaling
   2. Coupled 2D Hydrodynamic Curl-Flow Streamlines & Shockwave Ripples (#neonFluidAmbientCanvas)
      - Transparent trail-ribbon overlay (<= 30 desktop / 16 mobile, ~30fps, zero shadowBlur)
   3. Interactive Executive Fluid Control Dock (#rsiFluidDock) + Pure Fullscreen Fluid Canvas Mode
   4. Liquid Glass 3D Spring Tilt + Specular Cursor Highlight on Executive Cards
   5. Magnetic Fluid Buttons + Viscous Click Ripples
   6. Interactive Wave Canvas Coupling + Scroll-Velocity Progress & Staggered Reveal
   7. Interactive WBS Row Click -> Fluid Slide-Over Executive Detail Drawer
   ========================================================================== */
(function () {
  'use strict';

  const FLUID_MODE_KEY = 'rsi_neon_fluid_mode_v9'; // 'standard' | 'turbo' | 'calm'
  const REDUCED_MOTION = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const IS_TOUCH = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;

  // Default to live 'standard' fluid dynamics unless reduced-motion is preferred or user chose calm
  let fluidMode = REDUCED_MOTION ? 'calm' : 'standard';
  if (!REDUCED_MOTION) {
    try {
      const saved = localStorage.getItem(FLUID_MODE_KEY);
      if (saved === 'standard' || saved === 'turbo' || saved === 'calm') {
        fluidMode = saved;
      }
    } catch (e) {}
  }

  let isShowcaseMode = false;

  /* ------------------------------------------------------------------------
     1. Full-Viewport WebGL Domain-Warped Hydrodynamic Fluid Shader
     ------------------------------------------------------------------------ */
  class WebGLFluidBackdrop {
    constructor() {
      this.MAX_TRAIL = 20;
      this.MAX_RIPPLES = 4;

      // Static multi-layer CSS fallback backdrop (always mounted behind WebGL)
      this.fallbackBg = document.createElement('div');
      this.fallbackBg.className = 'rsi-fluid-fallback-bg';
      this.fallbackBg.setAttribute('aria-hidden', 'true');
      document.body.prepend(this.fallbackBg);

      this.canvas = document.createElement('canvas');
      this.canvas.id = 'neonFluidWebGLCanvas';
      this.canvas.setAttribute('aria-hidden', 'true');
      this.fallbackBg.after(this.canvas);

      this.gl = null;
      this.program = null;
      this.uniforms = {};
      this.webglActive = false;

      this.width = window.innerWidth || 1280;
      this.height = window.innerHeight || 800;
      this.isMobile = this.width < 768;

      this.rafId = null;
      this.lastFrameTs = 0;
      this.elapsedTime = 0;

      this.mouseX = 0.5;
      this.mouseY = 0.5;
      this.targetMouseX = 0.5;
      this.targetMouseY = 0.5;
      this.mouseEnergy = 0.0;
      this.targetMouseEnergy = 0.0;

      this.scrollFlow = 0.0;
      this.lastScrollY = window.scrollY || 0;

      this.darkMix = this.isDarkTheme() ? 1.0 : 0.0;
      this.energyMix = fluidMode === 'turbo' ? 1.65 : 1.0;

      // Trail points: { x, y, strength }
      this.trail = [];
      for (let i = 0; i < this.MAX_TRAIL; i++) {
        this.trail.push({ x: 0.5, y: 0.5, s: 0.0 });
      }
      this.trailCursor = 0;
      this.trailData = new Float32Array(this.MAX_TRAIL * 4);

      // Shockwave ripples: { x, y, startTime, strength }
      this.ripples = [];
      for (let i = 0; i < this.MAX_RIPPLES; i++) {
        this.ripples.push({ x: 0.5, y: 0.5, age: 9.0, strength: 0.0 });
      }
      this.rippleCursor = 0;
      this.rippleData = new Float32Array(this.MAX_RIPPLES * 4);

      this.initWebGL();
      this.bindEvents();
      if (this.webglActive) {
        this.resize();
        this.drawSingleFrame();
        if (fluidMode !== 'calm') {
          this.start();
        }
      }
    }

    isDarkTheme() {
      return document.documentElement.getAttribute('data-theme') === 'obsidian';
    }

    enableFallback() {
      this.webglActive = false;
      document.documentElement.classList.add('rsi-webgl-fallback');
    }

    initWebGL() {
      if (window.__FORCE_NO_WEBGL) {
        this.enableFallback();
        return;
      }

      let gl = null;
      try {
        gl = this.canvas.getContext('webgl', {
          alpha: false,
          antialias: false,
          depth: false,
          stencil: false,
          preserveDrawingBuffer: true,
          powerPreference: this.isMobile ? 'low-power' : 'high-performance'
        }) || this.canvas.getContext('experimental-webgl', { preserveDrawingBuffer: true });
      } catch (e) {
        gl = null;
      }

      if (!gl) {
        this.enableFallback();
        return;
      }

      const vsSrc = `
        attribute vec2 a_pos;
        varying vec2 v_uv;
        void main() {
          v_uv = a_pos * 0.5 + 0.5;
          gl_Position = vec4(a_pos, 0.0, 1.0);
        }
      `;

      const fsSrc = `
        #ifdef GL_FRAGMENT_PRECISION_HIGH
        precision highp float;
        #else
        precision mediump float;
        #endif

        varying vec2 v_uv;
        uniform vec2 u_res;
        uniform float u_time;
        uniform float u_mobile;
        uniform float u_dark;
        uniform float u_energy;
        uniform float u_scrollFlow;
        uniform vec2 u_mouse;
        uniform float u_mouseEnergy;
        uniform vec4 u_trail[${this.MAX_TRAIL}];
        uniform vec4 u_ripples[${this.MAX_RIPPLES}];

        // Sine-free fractional hash (safe under 16-bit mediump on Metal/WebKit)
        float hash(vec2 p) {
          vec3 p3 = fract(vec3(p.xyx) * 0.1031);
          p3 += dot(p3, p3.yzx + 33.33);
          return fract((p3.x + p3.y) * p3.z);
        }

        float noise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
            mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }

        float fbm(vec2 p) {
          float v = 0.0;
          float a = 0.5;
          mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
          for (int i = 0; i < 4; i++) {
            if (u_mobile > 0.5 && i >= 3) break;
            v += a * noise(p);
            p = rot * p * 2.03 + vec2(13.7, 29.3);
            a *= 0.5;
          }
          return v;
        }

        void main() {
          vec2 uv = v_uv;
          float aspect = u_res.x / max(u_res.y, 1.0);
          vec2 p = (uv - 0.5) * vec2(aspect, 1.0);

          // 1. Pointer viscous vortex & trail advection
          vec2 distort = vec2(0.0);
          float wakeGlow = 0.0;
          for (int i = 0; i < ${this.MAX_TRAIL}; i++) {
            vec4 tp = u_trail[i];
            float str = tp.w;
            if (str > 0.006) {
              vec2 d = (uv - tp.xy) * vec2(aspect, 1.0);
              float dist2 = dot(d, d);
              float inf = exp(-dist2 * 16.0) * str;
              vec2 swirl = vec2(-d.y, d.x) * 0.42;
              distort += (d * 0.30 + swirl) * inf;
              wakeGlow += exp(-dist2 * 24.0) * str;
            }
          }

          // 2. Expanding hydrodynamic pressure shockwave rings
          float rippleCrest = 0.0;
          for (int i = 0; i < ${this.MAX_RIPPLES}; i++) {
            vec4 rp = u_ripples[i];
            float age = rp.z;
            float str = rp.w;
            if (str > 0.005 && age < 3.6) {
              vec2 rd = (uv - rp.xy) * vec2(aspect, 1.0);
              float dist = length(rd);
              float radius = age * 0.44;
              float band = exp(-pow((dist - radius) * 14.0, 2.0)) * exp(-age * 1.15) * str;
              vec2 dir = rd / max(dist, 0.001);
              distort += dir * band * 0.16;
              rippleCrest += band;
            }
          }

          // 3. Live cursor energy aura
          vec2 md = (uv - u_mouse) * vec2(aspect, 1.0);
          float mGlow = exp(-dot(md, md) * 13.0) * u_mouseEnergy;

          // 4. Multi-octave domain-warped hydrodynamic field
          float t = u_time * 0.145 * u_energy;
          vec2 flowPos = p * 1.28 - distort * 1.75 + vec2(0.0, u_scrollFlow * 0.22);

          float q1 = fbm(flowPos + vec2(t * 0.9, -t * 0.65));
          float q2 = fbm(flowPos + vec2(q1 * 1.55 - t * 0.45, q1 * 1.25 + t * 0.55));
          float liquid = fbm(flowPos * 1.18 + vec2(q2 * 1.72, -q1 * 1.15) + vec2(t * 0.38, -t * 0.22));

          // Caustic specular ridges
          float ridge = pow(clamp(1.0 - abs(liquid - 0.50) * 2.9, 0.0, 1.0), 1.75);
          float microRidge = pow(clamp(1.0 - abs(q2 - 0.48) * 3.2, 0.0, 1.0), 2.1);

          // --- Palette A: Milan Warm Amber (Light Executive Silk Fluid) ---
          vec3 milanBase   = vec3(0.985, 0.968, 0.942); // Alabaster Parchment
          vec3 milanSand   = vec3(0.962, 0.910, 0.835); // Warm Champagne Sand
          vec3 milanAmber  = vec3(0.935, 0.725, 0.505); // Silky Apricot Amber
          vec3 milanCopper = vec3(0.885, 0.495, 0.215); // Molten Terracotta Copper
          vec3 milanGold   = vec3(0.975, 0.745, 0.290); // Sunlit Gold Caustic

          vec3 colLight = mix(milanBase, milanSand, smoothstep(0.18, 0.68, liquid));
          colLight = mix(colLight, milanAmber, smoothstep(0.34, 0.80, q2) * 0.52);
          colLight = mix(colLight, milanCopper, smoothstep(0.50, 0.90, q1 * 0.58 + liquid * 0.46) * 0.34);
          colLight = mix(colLight, milanGold, ridge * 0.28 + microRidge * 0.14);
          colLight = mix(colLight, milanCopper, clamp(wakeGlow * 0.28 + mGlow * 0.16 + rippleCrest * 0.38, 0.0, 0.52));

          // --- Palette B: Deep Obsidian War Room (Dark Molten Gold & Telemetry Cyan) ---
          vec3 obsVoid   = vec3(0.048, 0.044, 0.040); // Deep Obsidian
          vec3 obsBronze = vec3(0.145, 0.095, 0.062); // Smoked Bronze
          vec3 obsCopper = vec3(0.460, 0.210, 0.070); // Molten Copper
          vec3 obsAmber  = vec3(0.865, 0.470, 0.145); // Luminous Amber
          vec3 obsGold   = vec3(0.985, 0.735, 0.240); // Liquid Gold Crest
          vec3 obsCyan   = vec3(0.180, 0.690, 0.920); // Subtle Telemetry Cyan

          vec3 colDark = mix(obsVoid, obsBronze, smoothstep(0.16, 0.62, liquid));
          colDark = mix(colDark, obsCopper, smoothstep(0.30, 0.76, q2) * 0.82);
          colDark = mix(colDark, obsAmber, smoothstep(0.46, 0.88, q1 * 0.60 + liquid * 0.45) * 0.68);
          colDark += mix(obsGold, obsCyan, smoothstep(0.45, 0.85, q1)) * (ridge * 0.32 + microRidge * 0.14);
          colDark += mix(obsGold, obsCyan, clamp(q2, 0.0, 1.0)) * clamp(wakeGlow * 0.42 + mGlow * 0.24 + rippleCrest * 0.55, 0.0, 0.72);

          vec3 col = mix(colLight, colDark, clamp(u_dark, 0.0, 1.0));

          // Anti-banding micro-dither (0..1 UV coords, safe on mediump)
          float grain = (hash(uv * 256.0 + fract(u_time)) - 0.5) * 0.011;
          col += grain;

          gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
        }
      `;

      const compile = (type, src) => {
        const s = gl.createShader(type);
        gl.shaderSource(s, src);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
          gl.deleteShader(s);
          return null;
        }
        return s;
      };

      const vs = compile(gl.VERTEX_SHADER, vsSrc);
      const fs = compile(gl.FRAGMENT_SHADER, fsSrc);
      if (!vs || !fs) {
        this.enableFallback();
        return;
      }

      const program = gl.createProgram();
      gl.attachShader(program, vs);
      gl.attachShader(program, fs);
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        this.enableFallback();
        return;
      }

      gl.useProgram(program);
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(
        gl.ARRAY_BUFFER,
        new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
        gl.STATIC_DRAW
      );

      const posLoc = gl.getAttribLocation(program, 'a_pos');
      gl.enableVertexAttribArray(posLoc);
      gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

      this.gl = gl;
      this.program = program;
      this.uniforms = {
        res: gl.getUniformLocation(program, 'u_res'),
        time: gl.getUniformLocation(program, 'u_time'),
        mobile: gl.getUniformLocation(program, 'u_mobile'),
        dark: gl.getUniformLocation(program, 'u_dark'),
        energy: gl.getUniformLocation(program, 'u_energy'),
        scrollFlow: gl.getUniformLocation(program, 'u_scrollFlow'),
        mouse: gl.getUniformLocation(program, 'u_mouse'),
        mouseEnergy: gl.getUniformLocation(program, 'u_mouseEnergy'),
        trail: gl.getUniformLocation(program, 'u_trail'),
        ripples: gl.getUniformLocation(program, 'u_ripples')
      };

      this.canvas.addEventListener('webglcontextlost', (e) => {
        e.preventDefault();
        this.enableFallback();
      }, false);

      this.webglActive = true;
    }

    resize() {
      if (!this.gl) return;
      const vw = window.innerWidth || 1280;
      const vh = window.innerHeight || 800;
      this.width = vw;
      this.height = vh;
      this.isMobile = vw < 768;

      const scale = this.isMobile ? 0.45 : 0.60;
      const targetW = Math.max(160, Math.floor(vw * scale));
      const targetH = Math.max(120, Math.floor(vh * scale));
      if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
        this.canvas.width = targetW;
        this.canvas.height = targetH;
        this.gl.viewport(0, 0, targetW, targetH);
        this.lastFrameTs = 0;
        this.drawSingleFrame();
      }
    }

    pushTrail(clientX, clientY, strength) {
      const nx = Math.max(0, Math.min(1, clientX / Math.max(this.width, 1)));
      const ny = Math.max(0, Math.min(1, 1.0 - clientY / Math.max(this.height, 1)));
      this.targetMouseX = nx;
      this.targetMouseY = ny;
      this.targetMouseEnergy = Math.min(1.0, strength || 0.85);

      const slot = this.trail[this.trailCursor];
      slot.x = nx;
      slot.y = ny;
      slot.s = Math.min(1.2, (strength || 0.85) * (fluidMode === 'turbo' ? 1.25 : 0.95));
      this.trailCursor = (this.trailCursor + 1) % this.MAX_TRAIL;
    }

    triggerRipple(clientX, clientY, strength) {
      const nx = Math.max(0, Math.min(1, clientX / Math.max(this.width, 1)));
      const ny = Math.max(0, Math.min(1, 1.0 - clientY / Math.max(this.height, 1)));
      const rp = this.ripples[this.rippleCursor];
      rp.x = nx;
      rp.y = ny;
      rp.age = 0.0;
      rp.strength = strength || 1.0;
      this.rippleCursor = (this.rippleCursor + 1) % this.MAX_RIPPLES;
    }

    triggerImpulseBurst() {
      const cx = this.width * 0.5;
      const cy = this.height * 0.46;
      this.triggerRipple(cx, cy, 1.35);
      setTimeout(() => this.triggerRipple(cx - this.width * 0.18, cy + this.height * 0.08, 1.05), 140);
      setTimeout(() => this.triggerRipple(cx + this.width * 0.18, cy - this.height * 0.06, 1.05), 280);
      for (let i = 0; i < 6; i++) {
        const ang = (i / 6) * Math.PI * 2;
        this.pushTrail(cx + Math.cos(ang) * 140, cy + Math.sin(ang) * 100, 1.15);
      }
    }

    bindEvents() {
      let lastPointerPush = 0;
      window.addEventListener('pointermove', (e) => {
        if (fluidMode === 'calm') return;
        const now = performance.now();
        if (now - lastPointerPush < 24) return;
        lastPointerPush = now;
        this.pushTrail(e.clientX, e.clientY, 0.9);
      }, { passive: true });

      window.addEventListener('pointerdown', (e) => {
        if (fluidMode === 'calm') return;
        this.pushTrail(e.clientX, e.clientY, 1.15);
        this.triggerRipple(e.clientX, e.clientY, isShowcaseMode ? 1.35 : 0.95);
      }, { passive: true });

      window.addEventListener('scroll', () => {
        const y = window.scrollY || 0;
        const dy = y - this.lastScrollY;
        this.lastScrollY = y;
        this.scrollFlow = Math.max(-4.0, Math.min(4.0, this.scrollFlow + dy * 0.0045));
      }, { passive: true });

      // Observe theme changes on <html> so palette updates immediately on frame 0
      const mo = new MutationObserver(() => {
        this.darkMix = this.isDarkTheme() ? 1.0 : 0.0;
        this.drawSingleFrame();
      });
      mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

      window.addEventListener('resize', () => this.resize(), { passive: true });
    }

    drawSingleFrame() {
      if (!this.webglActive || !this.gl) return;
      const gl = this.gl;

      for (let i = 0; i < this.MAX_TRAIL; i++) {
        const tp = this.trail[i];
        const o = i * 4;
        this.trailData[o] = tp.x;
        this.trailData[o + 1] = tp.y;
        this.trailData[o + 2] = 0.0;
        this.trailData[o + 3] = tp.s;
      }

      for (let i = 0; i < this.MAX_RIPPLES; i++) {
        const rp = this.ripples[i];
        const o = i * 4;
        this.rippleData[o] = rp.x;
        this.rippleData[o + 1] = rp.y;
        this.rippleData[o + 2] = rp.age;
        this.rippleData[o + 3] = rp.strength;
      }

      gl.useProgram(this.program);
      gl.uniform2f(this.uniforms.res, this.canvas.width, this.canvas.height);
      gl.uniform1f(this.uniforms.time, this.elapsedTime);
      gl.uniform1f(this.uniforms.mobile, this.isMobile ? 1.0 : 0.0);
      gl.uniform1f(this.uniforms.dark, this.darkMix);
      gl.uniform1f(this.uniforms.energy, this.energyMix);
      gl.uniform1f(this.uniforms.scrollFlow, this.scrollFlow);
      gl.uniform2f(this.uniforms.mouse, this.mouseX, this.mouseY);
      gl.uniform1f(this.uniforms.mouseEnergy, this.mouseEnergy);
      gl.uniform4fv(this.uniforms.trail, this.trailData);
      gl.uniform4fv(this.uniforms.ripples, this.rippleData);

      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }

    frame(now) {
      if (!this.webglActive || document.hidden || fluidMode === 'calm') {
        this.rafId = null;
        return;
      }

      const vw = window.innerWidth || 1280;
      const vh = window.innerHeight || 800;
      if (vw !== this.width || vh !== this.height) {
        this.resize();
      }

      const minDelta = this.isMobile ? 45 : 30;
      if (this.lastFrameTs && (now - this.lastFrameTs) < minDelta) {
        this.rafId = requestAnimationFrame((ts) => this.frame(ts));
        return;
      }

      const dt = this.lastFrameTs ? Math.min(0.08, (now - this.lastFrameTs) / 1000) : 0.033;
      this.lastFrameTs = now;
      this.elapsedTime += dt;

      // Smoothly interpolate theme, energy, pointer, trail decay & ripples
      const targetDark = this.isDarkTheme() ? 1.0 : 0.0;
      this.darkMix += (targetDark - this.darkMix) * Math.min(1, dt * 5.0);

      const targetEnergy = fluidMode === 'turbo' ? 1.65 : (isShowcaseMode ? 1.35 : 1.0);
      this.energyMix += (targetEnergy - this.energyMix) * Math.min(1, dt * 4.0);

      this.mouseX += (this.targetMouseX - this.mouseX) * Math.min(1, dt * 8.0);
      this.mouseY += (this.targetMouseY - this.mouseY) * Math.min(1, dt * 8.0);
      this.mouseEnergy += (this.targetMouseEnergy - this.mouseEnergy) * Math.min(1, dt * 6.0);
      this.targetMouseEnergy *= Math.pow(0.28, dt);

      // Gentle decay on trail & scroll advection
      const decay = Math.pow(0.26, dt);
      for (let i = 0; i < this.MAX_TRAIL; i++) {
        this.trail[i].s *= decay;
      }
      for (let i = 0; i < this.MAX_RIPPLES; i++) {
        if (this.ripples[i].age < 4.5) {
          this.ripples[i].age += dt * (fluidMode === 'turbo' ? 1.25 : 0.95);
        }
      }
      this.scrollFlow *= Math.pow(0.45, dt);

      this.drawSingleFrame();
      this.rafId = requestAnimationFrame((ts) => this.frame(ts));
    }

    start() {
      if (!this.webglActive || fluidMode === 'calm') return;
      if (!this.rafId) {
        this.lastFrameTs = 0;
        this.rafId = requestAnimationFrame((ts) => this.frame(ts));
      }
    }

    syncMode() {
      if (fluidMode === 'calm') {
        if (this.rafId) cancelAnimationFrame(this.rafId);
        this.rafId = null;
        this.darkMix = this.isDarkTheme() ? 1.0 : 0.0;
        this.drawSingleFrame();
      } else {
        this.start();
      }
    }
  }

  /* ------------------------------------------------------------------------
     2. Coupled 2D Hydrodynamic Curl-Flow Streamlines & Shockwave Ripples
     ------------------------------------------------------------------------ */
  class AmbientFluidField {
    constructor() {
      this.canvas = document.createElement('canvas');
      this.canvas.id = 'neonFluidAmbientCanvas';
      this.canvas.setAttribute('aria-hidden', 'true');
      const webglEl = document.getElementById('neonFluidWebGLCanvas');
      if (webglEl) {
        webglEl.after(this.canvas);
      } else {
        document.body.prepend(this.canvas);
      }
      this.ctx = this.canvas.getContext('2d');

      this.dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      this.width = 0;
      this.height = 0;
      this.particles = [];
      this.ripples = [];
      this.pointer = { x: -9999, y: -9999, vx: 0, vy: 0, active: false };
      this.lastScrollY = window.scrollY || 0;
      this.scrollVel = 0;
      this.time = 0;
      this.lastTs = 0;
      this.rafId = null;

      this.resize();
      this.initParticles();
      this.bindEvents();
      this.start();
    }

    getPalette() {
      const isDark = document.documentElement.getAttribute('data-theme') === 'obsidian';
      if (isDark) {
        return {
          dark: true,
          streams: [
            'rgba(252, 211, 77, 0.52)',
            'rgba(245, 158, 11, 0.48)',
            'rgba(232, 117, 36, 0.42)',
            'rgba(56, 189, 248, 0.36)'
          ],
          halo: 'rgba(245, 158, 11, 0.18)',
          ripple: 'rgba(252, 211, 77, 0.55)',
          glow: 'rgba(245, 158, 11, 0.14)'
        };
      }
      return {
        dark: false,
        streams: [
          'rgba(194, 65, 12, 0.32)',
          'rgba(232, 117, 36, 0.34)',
          'rgba(217, 119, 6, 0.28)',
          'rgba(180, 83, 9, 0.24)'
        ],
        halo: 'rgba(232, 117, 36, 0.14)',
        ripple: 'rgba(194, 65, 12, 0.36)',
        glow: 'rgba(232, 117, 36, 0.11)'
      };
    }

    resize() {
      this.width = window.innerWidth || 1280;
      this.height = window.innerHeight || 800;
      this.dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      this.canvas.width = Math.floor(this.width * this.dpr);
      this.canvas.height = Math.floor(this.height * this.dpr);
      this.canvas.style.width = this.width + 'px';
      this.canvas.style.height = this.height + 'px';
      this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    }

    initParticles() {
      // Capped <= 30 desktop / 16 mobile per performance guardrail
      const baseCount = this.width < 768 ? 14 : 24;
      const count = fluidMode === 'turbo' ? Math.min(32, Math.round(baseCount * 1.3)) : baseCount;
      this.particles = [];
      for (let i = 0; i < count; i++) {
        this.particles.push(this.spawnParticle(true));
      }
    }

    spawnParticle(randomPos) {
      const x = randomPos ? Math.random() * this.width : (Math.random() < 0.5 ? 0 : Math.random() * this.width);
      const y = randomPos ? Math.random() * this.height : (Math.random() < 0.5 ? Math.random() * this.height : this.height);
      return {
        x, y,
        vx: (Math.random() - 0.5) * 0.8,
        vy: (Math.random() - 0.5) * 0.8,
        history: [{ x, y }],
        maxHistory: fluidMode === 'turbo' ? 18 : 13,
        life: 80 + Math.random() * 160,
        radius: 1.2 + Math.random() * 1.6,
        colorIdx: Math.floor(Math.random() * 4),
        phase: Math.random() * Math.PI * 2
      };
    }

    addRipple(x, y, strength) {
      if (fluidMode === 'calm') return;
      this.ripples.push({
        x, y,
        r: 8,
        maxR: (strength || 1) * (fluidMode === 'turbo' || isShowcaseMode ? 240 : 165),
        alpha: 0.62,
        lineWidth: 2.0
      });
      if (this.ripples.length > 8) this.ripples.shift();
    }

    injectBurst() {
      const cx = this.width * 0.5;
      const cy = this.height * 0.46;
      this.addRipple(cx, cy, 1.55);
      setTimeout(() => this.addRipple(cx, cy, 1.15), 160);
      for (let i = 0; i < this.particles.length; i++) {
        const p = this.particles[i];
        const dx = p.x - cx;
        const dy = p.y - cy;
        const dist = Math.max(30, Math.sqrt(dx * dx + dy * dy));
        p.vx += (dx / dist) * 4.2 + (-dy / dist) * 2.4;
        p.vy += (dy / dist) * 4.2 + (dx / dist) * 2.4;
      }
    }

    bindEvents() {
      window.addEventListener('pointermove', (e) => {
        if (fluidMode === 'calm') return;
        const nx = e.clientX;
        const ny = e.clientY;
        if (this.pointer.active) {
          this.pointer.vx = (nx - this.pointer.x) * 0.35;
          this.pointer.vy = (ny - this.pointer.y) * 0.35;
        }
        this.pointer.x = nx;
        this.pointer.y = ny;
        this.pointer.active = true;
      }, { passive: true });

      window.addEventListener('pointerleave', () => {
        this.pointer.active = false;
      }, { passive: true });

      window.addEventListener('pointerdown', (e) => {
        this.addRipple(e.clientX, e.clientY, isShowcaseMode ? 1.35 : 1.0);
      }, { passive: true });

      window.addEventListener('scroll', () => {
        const y = window.scrollY || 0;
        const delta = y - this.lastScrollY;
        this.lastScrollY = y;
        this.scrollVel = Math.max(-32, Math.min(32, this.scrollVel * 0.5 + delta * 0.24));
      }, { passive: true });
    }

    fieldAngle(x, y, t) {
      const s = 0.0023;
      const a = Math.sin(x * s + t * 0.58) + Math.cos(y * s - t * 0.44);
      const b = Math.sin((x + y) * s * 0.72 - t * 0.33);
      return (a + b) * Math.PI * 0.85;
    }

    step(now) {
      if (document.hidden || fluidMode === 'calm') {
        this.ctx.clearRect(0, 0, this.width, this.height);
        this.rafId = null;
        return;
      }

      // Sync programmatic viewport changes (CDP resize, split-pane, orientation)
      if (this.width !== window.innerWidth || this.height !== window.innerHeight) {
        this.resize();
      }

      // Throttle to ~30fps
      if (now - this.lastTs < 32) {
        this.rafId = requestAnimationFrame((ts) => this.step(ts));
        return;
      }
      this.lastTs = now;

      const pal = this.getPalette();
      const ctx = this.ctx;
      const energy = fluidMode === 'turbo' ? 1.55 : (isShowcaseMode ? 1.25 : 1.0);

      this.time += 0.016 * energy;
      this.scrollVel *= 0.88;
      this.pointer.vx *= 0.86;
      this.pointer.vy *= 0.86;

      // Clear transparently so WebGL liquid backdrop shines through cleanly
      ctx.clearRect(0, 0, this.width, this.height);

      // Soft hydrodynamic aura following pointer
      if (this.pointer.active) {
        const auraR = fluidMode === 'turbo' || isShowcaseMode ? 180 : 135;
        const grad = ctx.createRadialGradient(this.pointer.x, this.pointer.y, 4, this.pointer.x, this.pointer.y, auraR);
        grad.addColorStop(0, pal.glow);
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(this.pointer.x, this.pointer.y, auraR, 0, Math.PI * 2);
        ctx.fill();
      }

      // Update & draw smooth curl-flow ribbon streamlines (dual-stroke halo, zero shadowBlur)
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      for (let i = 0; i < this.particles.length; i++) {
        const p = this.particles[i];
        const angle = this.fieldAngle(p.x, p.y, this.time + p.phase * 0.14);
        const speed = (0.95 + 0.35 * Math.sin(this.time + p.phase)) * energy;

        p.vx = p.vx * 0.85 + Math.cos(angle) * speed * 0.32;
        p.vy = p.vy * 0.85 + Math.sin(angle) * speed * 0.32 - this.scrollVel * 0.06;

        if (this.pointer.active) {
          const dx = p.x - this.pointer.x;
          const dy = p.y - this.pointer.y;
          const distSq = dx * dx + dy * dy;
          const influenceR = fluidMode === 'turbo' || isShowcaseMode ? 230 : 175;
          if (distSq > 9 && distSq < influenceR * influenceR) {
            const dist = Math.sqrt(distSq);
            const force = (1 - dist / influenceR) * 0.72 * energy;
            p.vx += (-dy / dist) * force * 1.05 + this.pointer.vx * force * 0.18;
            p.vy += (dx / dist) * force * 1.05 + this.pointer.vy * force * 0.18;
          }
        }

        p.x += p.vx * 2.5;
        p.y += p.vy * 2.5;
        p.life -= 1;

        p.history.push({ x: p.x, y: p.y });
        if (p.history.length > p.maxHistory) p.history.shift();

        const outOfBounds = p.x < -40 || p.x > this.width + 40 || p.y < -40 || p.y > this.height + 40;
        if (p.life <= 0 || outOfBounds) {
          const np = this.spawnParticle(true);
          p.x = np.x;
          p.y = np.y;
          p.vx = np.vx;
          p.vy = np.vy;
          p.life = np.life;
          p.history = [{ x: p.x, y: p.y }];
          continue;
        }

        if (p.history.length >= 2) {
          // Outer soft halo pass
          ctx.strokeStyle = pal.halo;
          ctx.lineWidth = p.radius * 3.1;
          ctx.beginPath();
          ctx.moveTo(p.history[0].x, p.history[0].y);
          for (let j = 1; j < p.history.length; j++) {
            ctx.lineTo(p.history[j].x, p.history[j].y);
          }
          ctx.stroke();

          // Crisp core streamline pass
          ctx.strokeStyle = pal.streams[p.colorIdx];
          ctx.lineWidth = p.radius;
          ctx.stroke();
        }
      }

      // Draw expanding pressure shockwave rings
      for (let i = this.ripples.length - 1; i >= 0; i--) {
        const rp = this.ripples[i];
        rp.r += (rp.maxR - rp.r) * 0.11 + 1.8;
        rp.alpha *= 0.90;
        if (rp.alpha < 0.02 || rp.r >= rp.maxR) {
          this.ripples.splice(i, 1);
          continue;
        }
        ctx.save();
        ctx.globalAlpha = rp.alpha * 0.38;
        ctx.strokeStyle = pal.halo;
        ctx.lineWidth = rp.lineWidth * 3.2;
        ctx.beginPath();
        ctx.arc(rp.x, rp.y, rp.r, 0, Math.PI * 2);
        ctx.stroke();

        ctx.globalAlpha = rp.alpha;
        ctx.strokeStyle = pal.ripple;
        ctx.lineWidth = rp.lineWidth;
        ctx.stroke();
        ctx.restore();
      }

      this.rafId = requestAnimationFrame((ts) => this.step(ts));
    }

    start() {
      if (fluidMode === 'calm') {
        this.ctx.clearRect(0, 0, this.width, this.height);
        return;
      }
      if (!this.rafId) {
        this.lastTs = 0;
        this.rafId = requestAnimationFrame((ts) => this.step(ts));
      }
    }

    syncMode() {
      if (fluidMode === 'calm') {
        if (this.rafId) cancelAnimationFrame(this.rafId);
        this.rafId = null;
        this.ctx.clearRect(0, 0, this.width, this.height);
      } else {
        this.initParticles();
        this.start();
      }
    }
  }

  /* ------------------------------------------------------------------------
     3. Liquid Glass 3D Spring Tilt & Specular Cursor Glow
     ------------------------------------------------------------------------ */
  function initLiquidGlassCards() {
    if (IS_TOUCH) return;
    const selector = [
      '.hero-bento-grid .bento-card',
      '.pillar-card',
      '.chart-card',
      '.doc-card',
      '.rec-card',
      '.author-dossier-card',
      '.finops-kpi-card',
      '.sim-gate-card'
    ].join(', ');

    const cards = document.querySelectorAll(selector);
    cards.forEach((card) => {
      if (card.dataset.fluidTiltBound) return;
      card.dataset.fluidTiltBound = '1';
      card.classList.add('fluid-glass-card');

      let raf = null;
      let targetRx = 0, targetRy = 0;

      card.addEventListener('pointermove', (e) => {
        if (fluidMode === 'calm') return;
        const rect = card.getBoundingClientRect();
        const px = (e.clientX - rect.left) / rect.width;
        const py = (e.clientY - rect.top) / rect.height;

        card.style.setProperty('--mx', (px * 100).toFixed(1) + '%');
        card.style.setProperty('--my', (py * 100).toFixed(1) + '%');

        const maxTilt = fluidMode === 'turbo' ? 6.2 : 3.6;
        targetRy = (px - 0.5) * maxTilt * 2;
        targetRx = (0.5 - py) * maxTilt * 2;

        if (!raf) {
          raf = requestAnimationFrame(() => {
            card.style.transform = `perspective(950px) rotateX(${targetRx.toFixed(2)}deg) rotateY(${targetRy.toFixed(2)}deg) translateY(-3px)`;
            raf = null;
          });
        }
      }, { passive: true });

      card.addEventListener('pointerleave', () => {
        if (raf) { cancelAnimationFrame(raf); raf = null; }
        card.style.transform = '';
      }, { passive: true });
    });
  }

  /* ------------------------------------------------------------------------
     4. Magnetic Fluid Buttons & Viscous Click Ripples
     ------------------------------------------------------------------------ */
  function initMagneticButtonsAndRipples() {
    const magneticSelectors = [
      '.neon-fab-btn',
      '.hero-cta-strip a',
      '.finops-scope-btn',
      '.wbs-csv-btn',
      '.neon-theme-btn',
      '.neon-util-cta',
      '.wbs-filter-btn'
    ].join(', ');

    const bindMagnetic = (el) => {
      if (el.dataset.fluidMagBound) return;
      el.dataset.fluidMagBound = '1';
      el.classList.add('fluid-magnetic');

      if (!IS_TOUCH) {
        el.addEventListener('pointermove', (e) => {
          if (fluidMode === 'calm') return;
          const r = el.getBoundingClientRect();
          const dx = (e.clientX - (r.left + r.width / 2)) / (r.width / 2);
          const dy = (e.clientY - (r.top + r.height / 2)) / (r.height / 2);
          const pull = fluidMode === 'turbo' ? 7 : 4.2;
          el.style.transform = `translate3d(${(dx * pull).toFixed(1)}px, ${(dy * pull).toFixed(1)}px, 0)`;
        }, { passive: true });

        el.addEventListener('pointerleave', () => {
          el.style.transform = '';
        }, { passive: true });
      }

      el.addEventListener('pointerdown', (e) => {
        if (fluidMode === 'calm') return;
        const r = el.getBoundingClientRect();
        const ripple = document.createElement('span');
        ripple.className = 'fluid-btn-ripple';
        const size = Math.max(r.width, r.height) * 1.9;
        ripple.style.width = ripple.style.height = size + 'px';
        ripple.style.left = (e.clientX - r.left - size / 2) + 'px';
        ripple.style.top = (e.clientY - r.top - size / 2) + 'px';
        el.appendChild(ripple);
        setTimeout(() => ripple.remove(), 620);
      }, { passive: true });
    };

    document.querySelectorAll(magneticSelectors).forEach(bindMagnetic);

    const mo = new MutationObserver(() => {
      document.querySelectorAll(magneticSelectors).forEach(bindMagnetic);
    });
    mo.observe(document.body, { childList: true, subtree: true });
    setTimeout(() => mo.disconnect(), 8000);
  }

  /* ------------------------------------------------------------------------
     5. Interactive Coupling on Existing Fluid Wave Canvases
     ------------------------------------------------------------------------ */
  function initWaveCanvasInteraction() {
    document.querySelectorAll('.fluid-wave-canvas-wrap').forEach((wrap) => {
      wrap.classList.add('fluid-wave-interactive');
      wrap.addEventListener('pointermove', (e) => {
        if (fluidMode === 'calm') return;
        const r = wrap.getBoundingClientRect();
        const pct = ((e.clientX - r.left) / r.width) * 100;
        wrap.style.setProperty('--wave-x', pct.toFixed(1) + '%');
      }, { passive: true });

      wrap.addEventListener('pointerenter', () => {
        if (fluidMode === 'calm') return;
        if (window.valueChainWave && typeof window.valueChainWave.surge === 'function') {
          window.valueChainWave.surge();
        }
        if (window.gateWave && typeof window.gateWave.surge === 'function') {
          window.gateWave.surge();
        }
      }, { passive: true });
    });
  }

  /* ------------------------------------------------------------------------
     6. Scroll-Velocity Liquid Progress & Staggered Fluid Reveal
     ------------------------------------------------------------------------ */
  function initFluidScrollEffects() {
    const progressBar = document.querySelector('.neon-read-progress');
    let lastY = window.scrollY || 0;
    let decayTimer = null;

    if (progressBar) {
      window.addEventListener('scroll', () => {
        const y = window.scrollY || 0;
        const speed = Math.min(1, Math.abs(y - lastY) / 90);
        lastY = y;
        progressBar.style.setProperty('--scroll-glow', (0.35 + speed * 0.65).toFixed(2));
        progressBar.classList.add('is-flowing');
        clearTimeout(decayTimer);
        decayTimer = setTimeout(() => progressBar.classList.remove('is-flowing'), 240);
      }, { passive: true });
    }

    if (!('IntersectionObserver' in window) || REDUCED_MOTION) return;

    const revealTargets = document.querySelectorAll(
      'section[id], .chart-card, .pillar-card, .doc-card, .rec-card, .wbs-container, .dynamic-simulator-box'
    );
    const io = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add('fluid-revealed');
          io.unobserve(entry.target);
        }
      });
    }, { threshold: 0, rootMargin: '120px 0px 120px 0px' });

    const revealVisibleNow = () => {
      revealTargets.forEach((el) => {
        if (el.classList.contains('fluid-reveal-pending') && !el.classList.contains('fluid-revealed')) {
          const rect = el.getBoundingClientRect();
          if (rect.top < window.innerHeight + 120 && rect.bottom > -120) {
            el.classList.add('fluid-revealed');
          }
        }
      });
    };

    revealTargets.forEach((el) => {
      const rect = el.getBoundingClientRect();
      if (rect.top > window.innerHeight * 1.05) {
        el.classList.add('fluid-reveal-pending');
        io.observe(el);
      }
    });

    window.addEventListener('scroll', revealVisibleNow, { passive: true });
    window.addEventListener('hashchange', () => setTimeout(revealVisibleNow, 50));
    setTimeout(revealVisibleNow, 250);
  }

  /* ------------------------------------------------------------------------
     7. Interactive WBS Slide-Over Executive Detail Drawer
     ------------------------------------------------------------------------ */
  function initWbsInteractiveDrawer() {
    const rows = document.querySelectorAll('.wbs-row');
    if (!rows.length) return;

    const backdrop = document.createElement('div');
    backdrop.id = 'neonWbsDrawerBackdrop';
    backdrop.className = 'fluid-drawer-backdrop';
    backdrop.setAttribute('aria-hidden', 'true');
    backdrop.innerHTML = `
      <aside class="fluid-drawer-panel" role="dialog" aria-modal="true" aria-labelledby="fluidDrawerTitle">
        <div class="fluid-drawer-head">
          <div>
            <div class="fluid-drawer-eyebrow" id="fluidDrawerCode">WBS DETAIL</div>
            <h3 class="fluid-drawer-title" id="fluidDrawerTitle">專案明細</h3>
          </div>
          <button type="button" class="fluid-drawer-close" id="fluidDrawerClose" aria-label="關閉">✕</button>
        </div>
        <div class="fluid-drawer-body" id="fluidDrawerBody"></div>
        <div class="fluid-drawer-foot">
          <button type="button" class="fluid-drawer-btn primary" id="fluidDrawerCopyBtn">📋 複製此項摘要</button>
          <a href="#invest-framework" class="fluid-drawer-btn" id="fluidDrawerFinOpsLink">💵 模擬 FinOps ROI</a>
        </div>
      </aside>
    `;
    document.body.appendChild(backdrop);

    let activeSummaryText = '';
    let lastFocusedBeforeDrawer = null;

    const closeDrawer = () => {
      backdrop.classList.remove('open');
      backdrop.setAttribute('aria-hidden', 'true');
      document.body.classList.remove('fluid-drawer-open');
      if (lastFocusedBeforeDrawer && typeof lastFocusedBeforeDrawer.focus === 'function') {
        lastFocusedBeforeDrawer.focus();
      }
    };

    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) closeDrawer();
    });
    document.getElementById('fluidDrawerClose')?.addEventListener('click', closeDrawer);
    document.getElementById('fluidDrawerFinOpsLink')?.addEventListener('click', closeDrawer);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && backdrop.classList.contains('open')) closeDrawer();
    });

    document.getElementById('fluidDrawerCopyBtn')?.addEventListener('click', () => {
      if (navigator.clipboard && navigator.clipboard.writeText && activeSummaryText) {
        navigator.clipboard.writeText(activeSummaryText).then(() => {
          const btn = document.getElementById('fluidDrawerCopyBtn');
          if (btn) {
            const orig = btn.textContent;
            btn.textContent = '✅ 已複製到剪貼簿';
            setTimeout(() => { btn.textContent = orig; }, 1800);
          }
        });
      }
    });

    rows.forEach((row) => {
      row.classList.add('fluid-wbs-clickable');
      row.setAttribute('title', '點擊展開 WBS 專案戰情詳情抽屜');

      row.addEventListener('click', () => {
        const tds = Array.from(row.querySelectorAll('td'));
        const cells = tds.map((td) => td.innerText.trim().replace(/\s+/g, ' '));
        const code = cells[0] || row.dataset.id || 'WBS';
        const titleEl = tds[1] ? tds[1].querySelector('div') : null;
        const title = titleEl ? titleEl.innerText.trim() : (cells[1] || '專案工作包');
        const pillar = row.dataset.pillar || '2027 戰略主軸';
        const rawCat = (row.dataset.cat || cells[2] || 'run').toLowerCase();
        const startDate = cells[3] || '—';
        const endDate = cells[4] || '—';
        const duration = cells[5] || '—';
        const owner = cells[6] || 'RSI IT PMO';
        const milestone = cells[7] || '依 4-Gate 雙簽與季度里程碑交付';
        const budgetRaw = cells[8] || cells.find((c) => /\$|USD/i.test(c)) || '—';
        const usdMatch = budgetRaw.replace(/,/g, '').match(/(\d+(?:\.\d+)?)/);
        const usdVal = usdMatch ? parseFloat(usdMatch[1]) : 0;
        const ntdWan = usdVal > 0 ? Math.round((usdVal * 31.5) / 10000) : 0;
        const sharePct = usdVal > 0 ? ((usdVal / 1390000) * 100).toFixed(1) : '0.0';
        const schedule = `${startDate} → ${endDate}（${duration}）`;

        const isGrow = rawCat.includes('grow');
        const isTrans = rawCat.includes('trans');
        const catClass = isGrow ? 'cat-grow' : (isTrans ? 'cat-trans' : 'cat-run');
        const catLabel = isGrow ? 'Grow 成長擴張' : (isTrans ? 'Transform 轉型創新' : 'Run 穩健營運');

        document.getElementById('fluidDrawerCode').textContent = `${code} · ${pillar}`;
        document.getElementById('fluidDrawerTitle').textContent = title;
        document.getElementById('fluidDrawerBody').innerHTML = `
          <div class="fluid-drawer-badges">
            <span class="cat-badge ${catClass}">${catLabel}</span>
            <span class="fluid-drawer-pill">📅 ${schedule}</span>
          </div>
          <div class="fluid-drawer-metrics">
            <div class="fd-metric">
              <div class="fd-label">核定預算 (USD)</div>
              <div class="fd-val">${usdVal > 0 ? '$' + usdVal.toLocaleString() : budgetRaw}</div>
            </div>
            <div class="fd-metric">
              <div class="fd-label">約當台幣 (NT$ 萬)</div>
              <div class="fd-val">${ntdWan > 0 ? 'NT$ ' + ntdWan.toLocaleString() + ' 萬' : '—'}</div>
            </div>
          </div>
          <div class="fluid-drawer-share">
            <div class="fd-share-head">
              <span>佔 2027 全年 IT 總預算 ($1,390K) 比重</span>
              <strong>${sharePct}%</strong>
            </div>
            <div class="fd-share-track"><div class="fd-share-fill" style="width:${Math.min(100, parseFloat(sharePct) * 3.5)}%"></div></div>
          </div>
          <div class="fluid-drawer-kv">
            <div><span>主責單位</span><strong>${owner}</strong></div>
            <div><span>關鍵里程碑與交付物</span><strong>${milestone}</strong></div>
            <div><span>治理口徑</span><strong>${isTrans ? 'AI 決策賦能 / 商業模式升級' : (isGrow ? '產能擴張 / 跨廠資料貫通' : '零中斷防禦 / SLA 99.95%')}</strong></div>
            <div><span>門禁稽核狀態</span><strong>納入 4-Gate 雙簽與季度 FinOps 覆核</strong></div>
          </div>
        `;

        activeSummaryText = `[RSI 2027 WBS] ${code} ${title} (${pillar}) | 分類: ${catLabel} | 主責: ${owner} | 預算: $${usdVal.toLocaleString()} USD (約 NT$ ${ntdWan} 萬, 佔總額 ${sharePct}%) | 時程: ${schedule} | 里程碑: ${milestone}`;
        lastFocusedBeforeDrawer = document.activeElement;
        backdrop.setAttribute('aria-hidden', 'false');
        backdrop.classList.add('open');
        document.body.classList.add('fluid-drawer-open');
        setTimeout(() => { document.getElementById('fluidDrawerClose')?.focus(); }, 60);
      });
    });
  }

  /* ------------------------------------------------------------------------
     8. Executive Fluid Control Dock + Pure Fullscreen Fluid Canvas HUD + FAB Sync
     ------------------------------------------------------------------------ */
  function initFluidControls(webgl, ambient) {
    const showToast = (msg) => {
      const t = document.getElementById('neonToast');
      if (!t) return;
      t.textContent = msg;
      t.classList.add('show');
      clearTimeout(t._timer);
      t._timer = setTimeout(() => t.classList.remove('show'), 2500);
    };

    const setShowcaseMode = (enable) => {
      isShowcaseMode = !!enable;
      if (isShowcaseMode && fluidMode === 'calm') {
        applyMode('standard', false);
      }
      document.body.classList.toggle('rsi-fluid-showcase', isShowcaseMode);
      const hud = document.getElementById('rsiFluidShowcaseHud');
      if (hud) hud.setAttribute('aria-hidden', isShowcaseMode ? 'false' : 'true');
      const fullBtn = document.getElementById('rsiFluidFullBtn');
      if (fullBtn) fullBtn.setAttribute('aria-pressed', isShowcaseMode ? 'true' : 'false');
      if (isShowcaseMode) {
        if (webgl) webgl.triggerImpulseBurst();
        if (ambient) ambient.injectBurst();
      }
    };

    const applyMode = (mode, announce) => {
      fluidMode = mode;
      document.documentElement.setAttribute('data-fluid', mode);
      try { localStorage.setItem(FLUID_MODE_KEY, mode); } catch (e) {}
      if (webgl) webgl.syncMode();
      if (ambient) ambient.syncMode();

      const icon = mode === 'turbo' ? '🌀' : (mode === 'calm' ? '🧊' : '🌊');
      const shortText = mode === 'turbo' ? '高能渦流' : (mode === 'calm' ? '靜態簡報' : '標準流體');

      const fabBtn = document.getElementById('neonFabFluid');
      if (fabBtn) {
        fabBtn.textContent = icon;
        fabBtn.title = mode === 'turbo'
          ? '流體力學模式：高動能渦流（點擊切換靜態簡報）'
          : (mode === 'calm' ? '流體力學模式：靜態簡報（點擊開啟標準流體）' : '流體力學模式：標準流體（點擊開啟高動能渦流）');
      }

      const dockModeBtn = document.getElementById('rsiFluidModeBtn');
      if (dockModeBtn) {
        dockModeBtn.innerHTML = `<span class="rfd-ico" aria-hidden="true">${icon}</span><span class="rfd-lbl">${shortText}</span>`;
        dockModeBtn.setAttribute('data-mode', mode);
      }

      const hudModeBtn = document.getElementById('rsiHudModeBtn');
      if (hudModeBtn) {
        hudModeBtn.textContent = `${icon} ${shortText}`;
      }

      if (announce) {
        const msg = mode === 'turbo'
          ? '🌀 流體動力：高動能渦流模式（強化 WebGL 流場與 3D 液態阻尼）'
          : (mode === 'calm' ? '🧊 流體動力：靜態簡報模式（低耗電模式）' : '🌊 流體動力：標準 WebGL 流體動能模式');
        showToast(msg);
      }
    };

    const cycleMode = () => {
      const next = fluidMode === 'standard' ? 'turbo' : (fluidMode === 'turbo' ? 'calm' : 'standard');
      applyMode(next, true);
    };

    const fireImpulse = () => {
      if (fluidMode === 'calm') applyMode('standard', false);
      if (webgl) webgl.triggerImpulseBurst();
      if (ambient) ambient.injectBurst();
      if (window.valueChainWave && typeof window.valueChainWave.surge === 'function') window.valueChainWave.surge();
      if (window.gateWave && typeof window.gateWave.surge === 'function') window.gateWave.surge();
      showToast('⚡ 已釋放全域流體動力脈衝波');
    };

    // Mount bottom-left Executive Fluid Control Dock
    if (!document.getElementById('rsiFluidDock')) {
      const dock = document.createElement('div');
      dock.id = 'rsiFluidDock';
      dock.className = 'rsi-fluid-dock';
      dock.setAttribute('role', 'region');
      dock.setAttribute('aria-label', '流體動力畫布控制列');
      dock.innerHTML = `
        <button type="button" id="rsiFluidModeBtn" class="rfd-btn" title="切換流體動力模式（標準 / 高能渦流 / 靜態）"></button>
        <button type="button" id="rsiFluidImpulseBtn" class="rfd-btn" title="釋放全域流體壓力脈衝波"><span class="rfd-ico" aria-hidden="true">⚡</span><span class="rfd-lbl">脈衝</span></button>
        <button type="button" id="rsiFluidFullBtn" class="rfd-btn rfd-btn-accent" aria-pressed="false" title="切換純粹全螢幕流體動力互動畫布"><span class="rfd-ico" aria-hidden="true">🖥️</span><span class="rfd-lbl">全螢幕流體</span></button>
      `;
      document.body.appendChild(dock);

      document.getElementById('rsiFluidModeBtn').addEventListener('click', cycleMode);
      document.getElementById('rsiFluidImpulseBtn').addEventListener('click', fireImpulse);
      document.getElementById('rsiFluidFullBtn').addEventListener('click', () => setShowcaseMode(!isShowcaseMode));
    }

    // Mount Pure Fullscreen Fluid Canvas HUD (shown only in showcase mode)
    if (!document.getElementById('rsiFluidShowcaseHud')) {
      const hud = document.createElement('div');
      hud.id = 'rsiFluidShowcaseHud';
      hud.className = 'rsi-fluid-showcase-hud';
      hud.setAttribute('aria-hidden', 'true');
      hud.innerHTML = `
        <div class="rfh-title">
          <span class="rfh-dot"></span>
          <strong>RSI 2027 · 即時流體動力互動畫布</strong>
          <span class="rfh-hint">拖曳游標激發渦流 · 點擊釋放壓力震波</span>
        </div>
        <div class="rfh-actions">
          <button type="button" id="rsiHudModeBtn" class="rfh-btn">🌊 標準流體</button>
          <button type="button" id="rsiHudThemeBtn" class="rfh-btn">🌓 切換主題</button>
          <button type="button" id="rsiHudImpulseBtn" class="rfh-btn">⚡ 脈衝波</button>
          <button type="button" id="rsiHudExitBtn" class="rfh-btn rfh-exit">✕ 返回藍圖 (ESC)</button>
        </div>
      `;
      document.body.appendChild(hud);

      document.getElementById('rsiHudModeBtn').addEventListener('click', cycleMode);
      document.getElementById('rsiHudThemeBtn').addEventListener('click', () => {
        if (typeof window.__neonToggleTheme === 'function') window.__neonToggleTheme();
      });
      document.getElementById('rsiHudImpulseBtn').addEventListener('click', fireImpulse);
      document.getElementById('rsiHudExitBtn').addEventListener('click', () => setShowcaseMode(false));
    }

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && isShowcaseMode) {
        setShowcaseMode(false);
      }
    });

    // Mount & sync FAB Fluid button
    const mountFab = () => {
      const fab = document.querySelector('.neon-fab-group');
      if (!fab || document.getElementById('neonFabFluid')) return;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = 'neonFabFluid';
      btn.className = 'neon-fab-btn fab-fluid';
      btn.setAttribute('aria-label', '切換流體力學動效強度');
      btn.addEventListener('click', cycleMode);
      fab.insertBefore(btn, fab.children[1] || null);
      applyMode(fluidMode, false);
    };

    mountFab();
    setTimeout(mountFab, 300);
    applyMode(fluidMode, false);

    window.__neonSetFluidMode = (m) => applyMode(m, true);
    window.__rsiFluidEngine = {
      getMode: () => fluidMode,
      isWebGLActive: () => !!(webgl && webgl.webglActive),
      isShowcase: () => isShowcaseMode,
      setMode: (m) => applyMode(m, false),
      setShowcase: setShowcaseMode,
      impulse: fireImpulse
    };

    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && fluidMode !== 'calm') {
        if (webgl) webgl.start();
        if (ambient) ambient.start();
      }
    });
  }

  /* ------------------------------------------------------------------------
     Bootstrap
     ------------------------------------------------------------------------ */
  function bootstrapFluidEngine() {
    document.documentElement.setAttribute('data-fluid', fluidMode);
    const webgl = new WebGLFluidBackdrop();
    const ambient = new AmbientFluidField();
    initLiquidGlassCards();
    initMagneticButtonsAndRipples();
    initWaveCanvasInteraction();
    initFluidScrollEffects();
    initWbsInteractiveDrawer();
    initFluidControls(webgl, ambient);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootstrapFluidEngine);
  } else {
    bootstrapFluidEngine();
  }
})();
