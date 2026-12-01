export const TOTAL = 600, VOLUME = .5, MOUTH = 2.65, RADIUS = .51;
export const stages = ['ならし', '本番', '鬼', 'ラスト'];
export const ranks = [[0,'ゆかがのんだ'],[100,'ひとくち見習い'],[150,'はんぶんバリスタ'],[200,'うけとめ上手'],[240,'そそがれ名人'],[270,'雲の上のマスター'],[290,'一滴ものがさない伝説']];
export const clamp = (v,a,b) => Math.max(a,Math.min(b,v));
// Thick/thin seconds and breaks; the last six seconds carry 84ml. Exactly 600 drops.
export const schedule = Array.from({length:30},(_,s) => {
  const n=s<24?(s%2===0?24:12):28;
  return Array.from({length:n},(_,i)=>s+(i+.5)/n*.82);
}).flat();

// 注ぎ方は3パターン。0=椅子タワー（ふらふら→暴走）／1=ぐるぐる回転椅子／2=連射ポット（ドドド…と撃ち込む）
export const PATTERNS = [
  {name:'椅子タワー部長', note:'ふらふら、のち暴走'},
  {name:'回転椅子ぐるぐる部長', note:'円を描きながら注ぐ'},
  {name:'連射ポット部長', note:'ドドドッと撃ち込む'}
];
const burstSchedule = Array.from({length:30},(_,s)=>Array.from({length:20},(_,i)=>s+(i+.5)/20*.42)).flat();
export const schedules = [schedule, schedule, burstSchedule];
// 連射ポット：1秒ごとに次の撃ち込み先へ素早く移動する。移動中は注がない。
const SPOTS = [[-2.3,.2],[-1.1,1.6],[.1,.1],[1.2,1.9],[2.4,.4],[-.3,2.3],[1.7,-.6],[-2,1.8],[.8,.9],[2.2,2.1]];
function spotFor(s){const i=((s*7+3)*(s%3+2))%SPOTS.length;return SPOTS[i];}
function ease(u){u=clamp(u,0,1);return u*u*(3-2*u);}
let thetaCache={t:0,v:0};
function theta(t){
  // 角度を積分。15秒と22.5秒で回る向きが急に変わる。
  const w=u=>(.8+1.0*clamp((u-6)/18,0,1))*(u<15?1:u<22.5?-1:1);
  let v=0;const step=.05;for(let u=0;u<t;u+=step){const h=Math.min(step,t-u);v+=w(u+h/2)*h;}return v;
}
export function crossing(p, old, mug, previousMug=mug) {
  if(old.y<=MOUTH || p.y>MOUTH)return false;
  const u=(old.y-MOUTH)/(old.y-p.y);
  const x=old.x+(p.x-old.x)*u, z=old.z+(p.z-old.z)*u;
  const mx=previousMug.x+(mug.x-previousMug.x)*u, mz=previousMug.z+(mug.z-previousMug.z)*u;
  return (x-mx)**2+(z-mz)**2<RADIUS**2;
}
export class Game {
  constructor(){this.reset();this.state='title';}
  reset(){this.pattern=this.pattern||0;this.sched=schedules[this.pattern];this.waiting=false;this.state='countdown';this.endingTime=0;this.countdown=3;this.time=0;this.emitted=0;this.caught=0;this.spilled=0;this.mug={x:0,z:1};this.target={x:0,z:1};this.velocity={x:0,z:0};this.source={x:0,y:7.1,z:0};this.wind={x:0,z:0};this.particles=Array.from({length:250},()=>({active:false}));this.cursor=0;this.onSplash=()=>{};this.onCatch=()=>{};}
  get stage(){return Math.min(3,Math.floor(this.time/7.5));}
  get sea(){return .06+this.spilled*VOLUME*.0025;}
  getScore(){return {ml:this.caught*VOLUME,spill:this.spilled*VOLUME,emitted:this.emitted*VOLUME,seaCm:this.spilled*VOLUME*.25};}
  move(dt){for(const k of ['x','z']){const force=(this.target[k]-this.mug[k])*34-this.velocity[k]*10;this.velocity[k]+=force*dt;this.mug[k]=clamp(this.mug[k]+this.velocity[k]*dt,k==='x'?-3:-1.8,k==='x'?3:2.8);}}
  step(dt){
    if(this.state==='ending'){this.endingTime+=dt;if(this.endingTime>=7){this.endingTime=7;this.waiting=true;}return;}
    if(!['countdown','play','drain'].includes(this.state))return;
    const previousMug={...this.mug};this.move(dt);
    if(this.state==='countdown'){this.countdown-=dt;if(this.countdown<=0)this.state='play';return;}
    if(this.state==='play'){
      this.time=Math.min(30,this.time+dt);
      const t=this.time,d=this.stage;
      const motion=choreography(t,this.pattern);this.source.x=motion.x;this.source.z=motion.z;
      this.wind.x=d===0?.12:Math.sin(t*1.1)*(.4+d*.35);
      this.wind.z=d===0?0:Math.cos(t*.8)*d*.19;
      while(this.emitted<TOTAL&&this.sched[this.emitted]<=t){
        const p=this.particles[this.cursor];
        if(p.active)throw new Error('粒子プールが不足しています');
        Object.assign(p,{active:true,x:this.source.x,y:this.source.y,z:this.source.z,vx:0,vy:-.9,vz:0,seq:this.emitted});
        this.cursor=(this.cursor+1)%250;this.emitted++;
      }
      if(this.time>=30)this.state='drain';
    }
    for(const p of this.particles){
      if(!p.active)continue;
      const old={x:p.x,y:p.y,z:p.z};p.vy-=9.8*dt;p.vx+=this.wind.x*dt;p.vz+=this.wind.z*dt;
      p.x+=p.vx*dt;p.y+=p.vy*dt;p.z+=p.vz*dt;
      if(crossing(p,old,this.mug,previousMug)){p.active=false;this.caught++;this.onCatch();}
      else if(p.y<=this.sea){p.active=false;this.spilled++;this.onSplash(p.x,p.z);}
    }
    if(this.state==='drain'&&!this.particles.some(p=>p.active))this.state='ending';
  }
}

// A smooth wind-up, fast traverse, then a readable hold. No random teleporting.
export function choreography(t,pattern=0){
 if(pattern===1)return spin(t);
 if(pattern===2)return burst(t);
 const d=Math.min(3,Math.floor(t/7.5));
 const ramp=clamp((t-15)/1.5,0,1), cycle=(Math.min(t,22.5)-15)/3.2+Math.max(0,t-22.5)/2.1;
 const wave=Math.sin(cycle*Math.PI*2), dash=Math.tanh(wave*3);
 return {x:(1-ramp)*Math.sin(Math.min(t,7.5)*.45+Math.max(0,t-7.5)*.57)*1.3+ramp*dash*2.05,
 z:.45+(1-ramp)*Math.sin(t*.63)*.7+ramp*Math.sin(t*1.8)*1.05,
 lean:Math.sin(t*(d<2?1.6:3.5))*(.02+ramp*.19),
 turn:ramp*cycle*Math.PI*2,
 swing:ramp*Math.sin(t*4)*.65, cue:ramp>0&&Math.abs(wave)<.3};
}

function spin(t){
  const th=theta(t),k=clamp(t/20,0,1);
  const rx=.8+1.1*k, rz=.5+.55*k;
  const turn=th*1.0;
  return {x:Math.cos(th)*rx, z:.55+Math.sin(th)*rz, lean:Math.sin(th)*.1*(.5+k), turn, swing:Math.sin(t*5)*.25*k, cue:t>=14.2&&t<15.4||t>=21.7&&t<22.9};
}
function burst(t){
  const s=Math.floor(t), f=t-s, a=spotFor(s), b=spotFor(s+1);
  // 0.42秒だけ注ぎ、残りで次の位置へ素早く移動。最初の6秒は移動がゆっくり。
  const mv=ease((f-.45)/.45);
  const x=a[0]+(b[0]-a[0])*mv, z=a[1]+(b[1]-a[1])*mv;
  return {x, z, lean:(b[0]-a[0])*.04*(f>.4?mv:0)+Math.sin(t*9)*.02, turn:0, swing:f<.45?.7:-.1, cue:f>.7};
}
