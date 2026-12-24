import { KEYS, packParams } from './filters';
import { sceneGain } from './engine-math';
import { flat, raster, settle, type Parts } from './nearness';
import { ASPECTS, closeUp, placeSubject, presetById, type Bg, type Look, type Rect } from './look';

export interface Mask { data: Uint8Array; w: number; h: number }
/** One person's picture: the full camera frame plus the cut-out mask (null until it is known). */
export interface Layer { src: TexImageSource; w: number; h: number; mask: Mask | null; near?: Parts | null }
export type BgSource = { img: TexImageSource; w: number; h: number; mean: [number, number, number] };

const VS = `#version 300 es
in vec2 p; uniform vec4 rect; out vec2 uv; out vec2 q;
void main(){ q=p; uv=rect.xy+p*rect.zw; gl_Position=vec4(uv.x*2.-1.,1.-uv.y*2.,0,1); }`;
const HEAD = `#version 300 es
precision highp float; in vec2 uv; in vec2 q; out vec4 o;
float hash(vec2 p){ vec3 a=fract(vec3(p.xyx)*.1031); a+=dot(a,a.yzx+33.33); return fract((a.x+a.y)*a.z); }
const vec2 D[12]=vec2[](vec2(-.326,-.406),vec2(-.84,-.074),vec2(-.696,.457),vec2(-.203,.621),vec2(.962,-.195),vec2(.473,-.48),vec2(.519,.767),vec2(.185,-.893),vec2(.507,.064),vec2(.896,.412),vec2(-.322,-.933),vec2(-.792,-.598));
`;
const GRADE = `uniform float P[${KEYS.length}];
${KEYS.map((k, i) => `#define ${k}_ P[${i}]`).join('\n')}
vec3 grade(vec3 c){
  c*=exp2(exposure_); c+=brightness_*.3;
  c*=vec3(1.+.2*temperature_,1.+.03*temperature_-.08*tint_,1.-.22*temperature_);
  c=(c-.5)*(1.+contrast_)+.5;
  float l=dot(c,vec3(.2126,.7152,.0722));
  c=mix(vec3(l),c,max(0.,1.+saturation_)); c=mix(c,vec3(l),clamp(mono_,0.,1.));
  float hi=smoothstep(.0,1.,l);
  c+=vec3(shR_,shG_,shB_)*(1.-hi)+vec3(hiR_,hiG_,hiB_)*hi;
  return mix(c,c*.78+.14,clamp(fade_,0.,1.));
}
`;
const BG_FS = HEAD + `uniform sampler2D a,b; uniform vec4 fa,fb; uniform vec2 lod,rad; uniform float split; uniform float asp;
vec3 s(sampler2D t,vec4 f,float l,float r){ vec2 c=f.xy+uv*f.zw; if(l<=0.) return texture(t,c).rgb; vec3 a=vec3(0);
 
  for(int i=0;i<12;i++) a+=textureLod(t,clamp(c+D[i]*r*f.zw*vec2(1./asp,1),.001,.999),l).rgb; return a/12.; }
void main(){ vec3 c=s(a,fa,lod.x,rad.x); if(split>.5) c=mix(c,s(b,fb,lod.y,rad.y),smoothstep(.46,.54,uv.x)); o=vec4(c,1); }`;
const SHADOW_FS = HEAD + `uniform sampler2D mask; uniform float flip,amount,spread; uniform vec4 feet;
void main(){ vec2 m=(q-.5)*1.3+.5; if(flip>.5)m.x=1.-m.x; float a=0.;
  for(int i=0;i<12;i++){ vec2 c=m+D[i]*spread; if(c.x>=0.&&c.x<=1.&&c.y>=0.) a+=textureLod(mask,vec2(c.x,min(c.y,1.)),3.).r; }
  a=a/12.*amount*.55; 
  if(feet.w>0.){ vec2 d=(uv-feet.xy)/feet.zw; a=max(a,amount*.8*exp(-dot(d,d)*2.2)); }
  o=vec4(0,0,0,a); }`;
const SUBJECT_FS = HEAD + GRADE + `uniform sampler2D src,mask,bg; uniform float flip,edge,wrap,light,cut,feather; uniform vec2 px,mpx; uniform vec3 gain; uniform vec4 clipr; uniform int taps;
float refined(vec2 m,vec3 c){ float s=0.,w=0.;
  for(int i=0;i<taps;i++){ vec2 d=D[i%12]*(i<12?1.6:.8)*mpx; vec3 n=texture(src,m+d).rgb-c; float k=exp(-dot(n,n)*38.)+.004; s+=k*texture(mask,m+d).r; w+=k; }
  return s/w; }
void main(){ if(uv.x<clipr.x||uv.x>clipr.z) discard;
  vec2 m=q; if(flip>.5)m.x=1.-m.x; vec3 c=texture(src,m).rgb; float a=1.;
  if(cut>.5){
    a=refined(m,c); float t=mix(.3,.7,edge); a=smoothstep(t-.22,t+.22,a);
    if(a<.004) discard;
    vec2 g=vec2(textureLod(mask,m+vec2(mpx.x*2.,0),1.).r-textureLod(mask,m-vec2(mpx.x*2.,0),1.).r, textureLod(mask,m+vec2(0,mpx.y*2.),1.).r-textureLod(mask,m-vec2(0,mpx.y*2.),1.).r);
    // Replace the old room's colour bleeding into hair and shoulders with colour from further inside.
    if(length(g)>.02) c=mix(texture(src,m+normalize(g)*mpx*2.2).rgb,c,smoothstep(.35,1.,a));
    c*=gain; 
    float inner=textureLod(mask,m,3.5).r; vec3 env=textureLod(bg,vec2(uv.x,1.-uv.y),6.).rgb;
    c=mix(c,1.-(1.-c)*(1.-env*.6),wrap*(1.-smoothstep(.45,1.,inner)));
    a*=smoothstep(0.,feather,q.x)*smoothstep(0.,feather,1.-q.x);
  }
  c=grade(c*exp2(light)); o=vec4(clamp(c,0.,1.)*a,a); }`;
/** Two people into one scene. Where they overlap the nearer part wins, and it throws a soft shadow on what is behind it. */
const JOIN_FS = HEAD + `uniform sampler2D bg,a0,a1,n0,n1; uniform vec4 r0,r1; uniform vec2 fl; uniform float bias,asp,amount;
vec2 at(vec2 u,vec4 r,float f){ vec2 m=(u-r.xy)/r.zw; if(f>.5)m.x=1.-m.x; return clamp(m,0.,1.); }
float N0(vec2 u){ return texture(n0,at(u,r0,fl.x)).r; } float N1(vec2 u){ return texture(n1,at(u,r1,fl.y)).r+bias; }
vec2 Y(vec2 u){ return vec2(u.x,1.-u.y); }
void main(){ vec4 p0=texture(a0,Y(uv)),p1=texture(a1,Y(uv)); float d0=N0(uv),d1=N1(uv);
  float s0=0.,s1=0.;
  if(p0.a>.01&&p1.a<.99&&textureLod(a1,Y(uv),5.).a>.004||p1.a>.01&&p0.a<.99&&textureLod(a0,Y(uv),5.).a>.004||p0.a*p1.a>.01)
    for(int i=0;i<12;i++){ vec2 u=uv+vec2(0,-.011)+D[i]*.03*vec2(1./asp,1); s0+=textureLod(a1,Y(u),2.).a*smoothstep(0.,.04,N1(u)-d0); s1+=textureLod(a0,Y(u),2.).a*smoothstep(0.,.04,N0(u)-d1); }
  p0.rgb*=1.-s0/12.*amount; p1.rgb*=1.-s1/12.*amount;
  vec4 c=mix(p0+p1*(1.-p0.a),p1+p0*(1.-p1.a),smoothstep(-.025,.025,d1-d0));
  o=vec4(texture(bg,Y(uv)).rgb*(1.-c.a)+c.rgb,1); }`;
const FINAL_FS = HEAD + GRADE + `uniform sampler2D t; uniform vec2 res; uniform float seed;
vec3 S(vec2 p){ return texture(t,vec2(p.x,1.-p.y)).rgb; }
vec3 B(vec2 p,float l,float r){ vec3 a=vec3(0); for(int i=0;i<12;i++) a+=textureLod(t,vec2(p.x,1.-p.y)+D[i]*r*vec2(res.y/res.x,1),l).rgb; return a/12.; }
vec3 hue(vec3 c,float a){ const vec3 k=vec3(.57735); float s=cos(a); return c*s+cross(k,c)*sin(a)+k*dot(k,c)*(1.-s); }
void main(){
  vec2 p=uv; float asp=res.x/res.y; float base=log2(res.y/720.);
  if(mirror_>.5) p.x=p.x<.5?p.x:1.-p.x;
  if(fisheye_>0.){ vec2 d=(p-.5)*vec2(asp,1); float r=length(d)/.72; float k=mix(1.,mix(.5,1.25,r*r),fisheye_); p=.5+(p-.5)*k*mix(1.,.86,fisheye_); }
  if(distort_>0.) p+=distort_*.018*vec2(sin(p.y*17.+seed*6.),sin(p.x*13.+seed*4.));
  if(glitch_>0.){ float row=floor(p.y*28.+hash(vec2(seed,3.))*5.); float h=hash(vec2(row,seed*91.)); if(h>1.-.4*glitch_) p.x+=(hash(vec2(row,seed*17.))-.5)*.22*glitch_; }
  if(vhs_>0.) p.x+=vhs_*(.004*sin(p.y*90.+seed*50.)*hash(vec2(floor(p.y*240.),seed))+.03*smoothstep(.95,1.,p.y)*sin(p.y*400.));
  if(pixelate_>0.){ float n=mix(160.,28.,min(1.,pixelate_)); vec2 g=vec2(floor(n*asp),n); p=(floor(p*g)+.5)/g; }
  p=clamp(p,.001,.999);
  vec3 c;
  if(blur_>0.) c=B(p,base+blur_*3.2,blur_*.02); else c=S(p);
  if(motion_>0.){ c=vec3(0); for(int i=0;i<16;i++) c+=S(clamp(p+vec2((float(i)-7.5)/16.*.11*motion_,0),.001,.999)); c/=16.; }
  float sp=rgbSplit_*.014+vhs_*.004; if(sp>0.){ c.r=S(clamp(p+vec2(sp,0),.001,.999)).r; c.b=S(clamp(p-vec2(sp,0),.001,.999)).b; }
  if(soft_>0.) c=mix(c,B(p,base+2.6,.014),soft_*.62);
  if(bloom_>0.){ vec3 b=B(p,base+4.2,.05); b*=smoothstep(.25,.9,dot(b,vec3(.33))); c=1.-(1.-c)*(1.-clamp(b*bloom_*.75,0.,1.)); }
  if(haze_>0.) c=mix(c,B(p,base+6.,.08)*.4+.55,haze_*(.45+.25*uv.y));
  if(distort_>0.) c=hue(c,distort_*(1.4*sin(p.y*3.+seed)+1.2));
  vec2 d=(uv-.5)*vec2(min(asp,1.4),1.); float r=length(d);
  if(flash_>0.) c*=1.+flash_*(.5*exp(-r*r*7.)-.28*smoothstep(.3,.85,r));
  c=grade(c);
  if(vhs_>0.) c*=1.-vhs_*.14*step(.5,fract(uv.y*240.));
  if(leak_>0.){ float s=hash(vec2(seed,7.)); vec2 e=vec2(s>.5?1.05:-.05,.2+.6*hash(vec2(seed,9.))); float g=exp(-pow(length((uv-e)*vec2(1.6,.8)),2.)*7.); c=1.-(1.-c)*(1.-vec3(1.,.42,.12)*g*leak_); }
  vec2 fp=floor(uv*res*900./res.y);
  if(dust_>0.){ vec2 cell=floor(uv*vec2(asp,1)*26.); float h=hash(cell+seed*31.); vec2 o2=vec2(hash(cell+3.),hash(cell+5.)); float dd=length(fract(uv*vec2(asp,1)*26.)-o2); if(h>1.-.16*dust_) c+=.55*(1.-smoothstep(.02,.07,dd)); }
  if(scratches_>0.) for(int i=0;i<4;i++){ float x=hash(vec2(float(i),seed*13.)); float w=abs(uv.x-x-.002*sin(uv.y*9.+float(i))); c+=scratches_*.35*(1.-smoothstep(.0004,.0014,w))*step(.3,hash(vec2(floor(uv.y*60.),float(i)))); }
  if(grain_>0.){ float l=dot(c,vec3(.33)); c+=(hash(fp+seed*777.)-.5)*.24*grain_*(1.-.5*l); }
  c*=1.-clamp(vignette_,0.,1.)*smoothstep(.32,.95,r)*.85;
  o=vec4(clamp(c,0.,1.),1); }`;

type Prog = { p: WebGLProgram; u: (n: string) => WebGLUniformLocation | null };
type Target = 'bg' | 'scene' | 'p0' | 'p1' | 'joined';
type Tex = { t: WebGLTexture; w: number; h: number };

export class Engine {
  canvas = document.createElement('canvas'); onRestore = new Set<() => void>(); onLost = new Set<() => void>(); private lostAt = 0; private firstLost = 0;
  /** True once the browser has refused to give graphics back. Only reloading the page helps then. */
  get dead() { return this.firstLost > 0 && this.gl.isContextLost() && performance.now() - this.firstLost > 5000; }
  private gl!: WebGL2RenderingContext;
  private progs!: Record<'bg' | 'shadow' | 'subject' | 'join' | 'final', Prog>;
  private slots: { src: WebGLTexture; mask: WebGLTexture; near: WebGLTexture; cur: Mask | null; parts: Parts | null; key: string }[] = [];
  private bgs = new Map<string, Tex>();
  private fb: Partial<Record<Target, Tex & { f: WebGLFramebuffer }>> = {};
  private blank!: Tex; private last!: Tex;

  constructor() { this.setup(); }
  private setup() {
    this.init();
    this.canvas.addEventListener('webglcontextlost', e => { if (e.target !== this.canvas) return; e.preventDefault(); this.lostAt = performance.now(); this.firstLost ||= this.lostAt; console.warn('WebGL context lost'); this.onLost.forEach(f => f()); });
    this.canvas.addEventListener('webglcontextrestored', e => { if (e.target !== this.canvas) return; this.firstLost = 0; this.init(); this.onRestore.forEach(f => f()); });
  }

  /** Browsers do not always hand a lost context back. After a while, start over on a fresh canvas. */
  private revive() {
    if (!this.gl.isContextLost()) return true;
    if (performance.now() - this.lostAt < 1500) return false;
    this.lostAt = performance.now(); const old = this.canvas; this.canvas = document.createElement('canvas');
    const had = this.gl; try { this.setup(); } catch { this.canvas = old; this.gl = had; return false; }
    this.firstLost = 0;
    this.onRestore.forEach(f => f()); return true;
  }
  /** Phones and laptops sometimes take the GPU away for a moment. Wait for it before drawing a final picture. */
  async ready() { for (let i = 0; i < 80 && !this.revive(); i++) await new Promise(r => setTimeout(r, 100)); if (this.gl.isContextLost()) throw new Error('The graphics chip stopped responding.'); }
  private init() {
    const gl = this.canvas.getContext('webgl2', { preserveDrawingBuffer: true, antialias: false, alpha: false });
    if (!gl) throw new Error('This browser cannot run the photo effects (WebGL 2 is missing or turned off). If it worked before, restart the browser.');
    this.gl = gl; this.bgs.clear(); this.fb = {}; this.slots = [];
    const sh = (type: number, src: string) => { const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s); return s; };
    const mk = (fs: string): Prog => {
      const p = gl.createProgram()!;
      const v = sh(gl.VERTEX_SHADER, VS), fsh = sh(gl.FRAGMENT_SHADER, fs);
      gl.attachShader(p, v); gl.attachShader(p, fsh); gl.bindAttribLocation(p, 0, 'p'); gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error('Shader: ' + (gl.getShaderInfoLog(fsh) || gl.getProgramInfoLog(p)));
      const cache = new Map<string, WebGLUniformLocation | null>();
      return { p, u: n => { if (!cache.has(n)) cache.set(n, gl.getUniformLocation(p, n)); return cache.get(n)!; } };
    };
    this.progs = { bg: mk(BG_FS), shadow: mk(SHADOW_FS), subject: mk(SUBJECT_FS), join: mk(JOIN_FS), final: mk(FINAL_FS) };
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    const t = this.tex(); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([190, 184, 176, 255]));
    gl.generateMipmap(gl.TEXTURE_2D);
    this.last = this.blank = { t, w: 1, h: 1 };
  }

  private tex(mip = true) {
    const gl = this.gl, t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    return t;
  }
  private target(key: Target, w: number, h: number) {
    const gl = this.gl, old = this.fb[key];
    if (old && old.w === w && old.h === h) return old;
    if (old) { gl.deleteTexture(old.t); gl.deleteFramebuffer(old.f); }
    const t = this.tex(); gl.texStorage2D(gl.TEXTURE_2D, Math.floor(Math.log2(Math.max(w, h))) + 1, gl.RGBA8, w, h);
    const f = gl.createFramebuffer()!; gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    return (this.fb[key] = { t, w, h, f });
  }
  private bgTex(id: string, src: BgSource | undefined): Tex {
    const have = this.bgs.get(id); if (have) return have;
    if (!src) return this.last; // keep the previous scene until the new one has loaded
    const gl = this.gl;
    if (this.bgs.size > 10) { const [k, v] = [...this.bgs].find(([, x]) => x !== this.last)!; gl.deleteTexture(v.t); this.bgs.delete(k); }
    const t = this.tex(); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src.img); gl.generateMipmap(gl.TEXTURE_2D);
    const e = { t, w: src.w, h: src.h }; this.bgs.set(id, e); return (this.last = e);
  }
  private bind(p: Prog, name: string, unit: number, t: WebGLTexture) {
    const gl = this.gl; gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(p.u(name), unit);
  }
  private use(p: Prog, r: Rect) { this.gl.useProgram(p.p); this.gl.uniform4f(p.u('rect'), r.x, r.y, r.w, r.h); }
  private quad() { this.gl.drawArrays(this.gl.TRIANGLE_STRIP, 0, 4); }

  /** Draw a complete scene into `this.canvas`. */
  render(o: { look: Look; layers: (Layer | null)[]; w: number; h: number; seed: number; hq?: boolean; bg: (id: string) => BgSource | undefined }) {
    const { look, w, h } = o, gl = this.gl, full: Rect = { x: 0, y: 0, w: 1, h: 1 };
    if (gl.isContextLost()) { this.revive(); return this.canvas; }
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
    gl.viewport(0, 0, w, h); gl.disable(gl.BLEND);
    const raw = look.bg.id === 'camera', aspect = w / h;
    const src1 = raw ? undefined : o.bg(look.bg.id), src2 = look.bg2 ? o.bg(look.bg2.id) : undefined;

    // 1. Environment
    const B = this.target('bg', w, h), bp = this.progs.bg;
    gl.bindFramebuffer(gl.FRAMEBUFFER, B.f); this.use(bp, full);
    const t1 = raw ? this.blank : this.bgTex(look.bg.id, src1), t2 = look.bg2 ? this.bgTex(look.bg2.id, src2) : this.blank;
    this.bind(bp, 'a', 0, t1.t); this.bind(bp, 'b', 1, t2.t);
    gl.uniform4f(bp.u('fa'), ...cover(look.bg, t1, aspect)); gl.uniform4f(bp.u('fb'), ...cover(look.bg2 ?? look.bg, t2, aspect));
    const lod = (b: Bg | null, t: Tex) => !b?.blur ? 0 : Math.max(.01, Math.log2(t.h / 720) + b.blur * 5);
    gl.uniform2f(bp.u('lod'), lod(look.bg, t1), lod(look.bg2, t2)); gl.uniform2f(bp.u('rad'), look.bg.blur * .05, (look.bg2?.blur ?? 0) * .05);
    gl.uniform1f(bp.u('split'), look.bg2 && !raw ? 1 : 0); gl.uniform1f(bp.u('asp'), aspect); this.quad();
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, B.t); gl.generateMipmap(gl.TEXTURE_2D);
    const S = this.target('scene', w, h);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, B.f); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, S.f);
    gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, S.f);

    // 2. People, back to front
    const vas = [0, 1].map(i => o.layers[i]?.w ? o.layers[i]!.w / o.layers[i]!.h : 0) as [number, number];
    const two = o.layers.length > 1, joined = two && !raw, drawn: Rect[] = [], order = two && look.front === 0 ? [1, 0] : [0, 1];
    for (const i of order) {
      const L = o.layers[i]; if (!L || !L.w) continue;
      const s = i ? look.s1 : look.s0;
      // Without a mask we would paste a whole room into the scene, so wait for one.
      if (!raw && !L.mask) continue;
      const slot = (this.slots[i] ??= { src: this.tex(false), mask: this.tex(), near: this.tex(false), cur: null, parts: null, key: '' });
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, slot.src); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, L.src);
      if (L.mask && slot.cur !== L.mask) {
        gl.bindTexture(gl.TEXTURE_2D, slot.mask); gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, L.mask.w, L.mask.h, 0, gl.RED, gl.UNSIGNED_BYTE, L.mask.data); gl.generateMipmap(gl.TEXTURE_2D); slot.cur = L.mask;
      }
      const r = subjectRect(look, i, two, aspect, vas), mw = L.mask?.w ?? 256, mh = L.mask?.h ?? 256;
      gl.enable(gl.BLEND);
      if (!raw && look.shadow > 0) {
        const p = this.progs.shadow; gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        this.use(p, { x: r.x - r.w * .15 + .018 / aspect * (i && two ? 1 : -1), y: r.y - r.h * .15 + .012, w: r.w * 1.3, h: r.h * 1.3 }); this.bind(p, 'mask', 0, slot.mask);
        gl.uniform1f(p.u('flip'), s.flip ? 1 : 0); gl.uniform1f(p.u('amount'), look.shadow); gl.uniform1f(p.u('spread'), .035);
        const f = s.fit;
        if (f && !f.cropped) gl.uniform4f(p.u('feet'), r.x + (s.flip ? 1 - f.cx : f.cx) * r.w, r.y + f.bottom * r.h - .004, f.headW * r.w * 1.5, .022); else gl.uniform4f(p.u('feet'), 0, 0, 1, 0);
        this.quad();
      }
      if (joined) {
        // Draw each person on their own sheet first. They are put together below, part by part.
        const parts = L.near ?? flat, key = around(look, o.layers, i, aspect, vas);
        if (slot.parts !== parts || slot.key !== key.id) { const n = raster(settle(parts, key.past), L.w / L.h); slot.key = key.id; gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, slot.near); gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, n.w, n.h, 0, gl.RED, gl.UNSIGNED_BYTE, n.data); slot.parts = parts; }
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.target(i ? 'p1' : 'p0', w, h).f); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); drawn[i] = r;
      }
      const p = this.progs.subject; gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); this.use(p, r);
      this.bind(p, 'src', 0, slot.src); this.bind(p, 'mask', 1, slot.mask); this.bind(p, 'bg', 2, B.t);
      gl.uniform1f(p.u('flip'), s.flip ? 1 : 0); gl.uniform1f(p.u('cut'), raw ? 0 : 1); gl.uniform1f(p.u('edge'), look.edge); gl.uniform1f(p.u('wrap'), look.match * .7); gl.uniform1f(p.u('light'), s.light);
      gl.uniform1f(p.u('feather'), .012); gl.uniform1i(p.u('taps'), o.hq ? 24 : 12);
      gl.uniform2f(p.u('mpx'), 1 / mw, 1 / mh);
      const env = two && look.bg2 && i ? src2 : src1;
      gl.uniform3fv(p.u('gain'), raw ? [1, 1, 1] : harmonise(L, env?.mean, look.match));
      const half = two && raw; gl.uniform4f(p.u('clipr'), half && i ? .5 : -1, 0, half && !i ? .5 : 2, 0);
      gl.uniform1fv(p.u('P'), packParams(s.filter, 1)); this.quad();
      gl.disable(gl.BLEND); if (joined) gl.bindFramebuffer(gl.FRAMEBUFFER, S.f);
    }
    let out = S;
    if (joined && (drawn[0] || drawn[1])) {
      const p = this.progs.join, off: Rect = { x: 2, y: 2, w: 1, h: 1 }; out = this.target('joined', w, h);
      const sheets = ([0, 1] as const).map(i => { const k = i ? 'p1' : 'p0', t = this.target(k, w, h); if (!drawn[i]) { gl.bindFramebuffer(gl.FRAMEBUFFER, t.f); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); } gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t.t); gl.generateMipmap(gl.TEXTURE_2D); return t; });
      gl.bindFramebuffer(gl.FRAMEBUFFER, out.f); this.use(p, { x: 0, y: 0, w: 1, h: 1 }); this.bind(p, 'bg', 0, S.t);
      ([0, 1] as const).forEach(i => { const r = drawn[i] ?? off; this.bind(p, 'a' + i, 1 + i, sheets[i].t); this.bind(p, 'n' + i, 3 + i, drawn[i] ? this.slots[i].near : this.blank.t); gl.uniform4f(p.u('r' + i), r.x, r.y, r.w, r.h); });
      gl.uniform2f(p.u('fl'), look.s0.flip ? 1 : 0, look.s1.flip ? 1 : 0); gl.uniform1f(p.u('bias'), look.front ? .05 : -.05); gl.uniform1f(p.u('asp'), aspect); gl.uniform1f(p.u('amount'), Math.min(1, look.shadow * 1.3)); this.quad();
    }

    // 3. One treatment over the whole picture
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, out.t); gl.generateMipmap(gl.TEXTURE_2D);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); const p = this.progs.final; this.use(p, full); this.bind(p, 't', 0, out.t);
    gl.uniform2f(p.u('res'), w, h); gl.uniform1f(p.u('seed'), o.seed); gl.uniform1fv(p.u('P'), packParams(look.filter, look.amount, look.adjust)); this.quad();
    return this.canvas;
  }
}

/** Has this person's hand come round past the middle of the other one? */
function around(look: Look, layers: (Layer | null)[], i: number, aspect: number, vas: [number, number]) {
  const o = layers[1 - i], me = subjectRect(look, i, true, aspect, vas); if (!o) return { id: '', past: () => false };
  const them = subjectRect(look, 1 - i, true, aspect, vas), s = i ? look.s1 : look.s0, t = i ? look.s0 : look.s1, tx = o.near?.x ?? t.fit?.cx ?? .5;
  const mid = them.x + (t.flip ? 1 - tx : tx) * them.w, side = i ? -1 : 1, head = presetById(look.preset).slots[1 - i].head / aspect;
  const past = (x: number) => ((me.x + (s.flip ? 1 - x : x) * me.w) - mid) * side > head * .45;
  const hands = layers[i]?.near?.caps.filter(c => c[6] && c[5] > .9).map(c => +past((c[0] + c[2]) / 2)) ?? [];
  return { id: hands.join(), past };
}
/** Texture window (offset, size) that covers the picture without stretching. */
function cover(b: Bg, t: { w: number; h: number }, aspect: number): [number, number, number, number] {
  const ta = t.w / t.h, z = Math.max(1, b.zoom);
  const w = Math.min(1, aspect / ta) / z, h = Math.min(1, ta / aspect) / z;
  return [(1 - w) / 2 * (1 - b.x), (1 - h) / 2 * (1 - b.y), w, h];
}

export function subjectRect(look: Look, i: number, two: boolean, aspect: number, vas: [number, number]): Rect {
  const va = vas[i], slots = presetById(look.preset).slots, s = i ? look.s1 : look.s0;
  if (look.bg.id !== 'camera') return placeSubject(s, two ? closeUp(look, slots, aspect, vas)[i] : slots[0], aspect, va);
  // Plain camera: fill the picture, or half of it each.
  const aw = two ? .5 : 1, k = Math.max(1, s.scale), ca = aspect * aw;
  const h = Math.max(1, ca / va) * k, w = h * va / aspect;
  const lim = (v: number, m: number) => Math.min(m, Math.max(-m, v));
  return { x: (two ? .25 + i * .5 : .5) - w / 2 + lim(s.dx, (w - aw) / 2), y: .5 - h / 2 + lim(s.dy, (h - 1) / 2), w, h };
}

const probe = document.createElement('canvas'); probe.width = probe.height = 24;
const pctx = probe.getContext('2d', { willReadFrequently: true })!;
const gains = new WeakMap<Mask, [number, number, number]>();
const smooth = new WeakMap<object, [number, number, number]>();
/** Average colour of the person, used to bring exposure and colour cast towards the scene. */
function harmonise(L: Layer, env: [number, number, number] | undefined, k: number): [number, number, number] {
  if (!L.mask || !env) return [1, 1, 1];
  let m = gains.get(L.mask);
  if (!m) {
    pctx.drawImage(L.src as CanvasImageSource, 0, 0, 24, 24);
    const d = pctx.getImageData(0, 0, 24, 24).data; let r = 0, g = 0, b = 0, n = .001;
    for (let y = 0; y < 24; y++) for (let x = 0; x < 24; x++) {
      const a = L.mask.data[Math.floor((y + .5) / 24 * L.mask.h) * L.mask.w + Math.floor((x + .5) / 24 * L.mask.w)] / 255, i = (y * 24 + x) * 4;
      r += d[i] * a; g += d[i + 1] * a; b += d[i + 2] * a; n += a;
    }
    m = [r / n / 255, g / n / 255, b / n / 255];
    const old = smooth.get(L.src as object); // live video: ease, so exposure never flickers
    if (old) m = m.map((v, i) => old[i] * .9 + v * .1) as typeof m;
    smooth.set(L.src as object, m); gains.set(L.mask, m);
  }
  return sceneGain(m, env, k);
}
export const outDims = (aspect: string, long: number) => {
  const a = ASPECTS[aspect] ?? 4 / 3;
  return a >= 1 ? { w: long, h: Math.round(long / a) } : { w: Math.round(long * a), h: long };
};
let shared: Engine | null = null;
export const engine = () => (shared ??= new Engine());
