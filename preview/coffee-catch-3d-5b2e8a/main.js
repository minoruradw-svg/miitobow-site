import * as THREE from './three.module.min.js';
import {Game,clamp,MOUTH,RADIUS,ranks,stages,choreography,PATTERNS} from './game-core.mjs';
const $=id=>document.getElementById(id), game=new Game();
const read=(k,d)=>{try{const v=JSON.parse(localStorage.getItem(k));return typeof v===typeof d&&Number.isFinite(v)?v:d;}catch{return d;}};
const bestKey=i=>i?`coffee3d-best-${i}`:'coffee3d-best';const bests=[0,1,2].map(i=>clamp(read(bestKey(i),0),0,300));let pat=clamp(read('coffee3d-pattern',0),0,2)|0;let best=bests[pat],sound=false,audio=null,paused=false,lastScreen='',lastTone=0,ambient=0;
$('best').textContent=`${best} ml`;
const scene=new THREE.Scene();scene.background=new THREE.Color('#c9d9cf');
const camera=new THREE.OrthographicCamera(-8,8,7,-7,.1,100);
camera.position.set(4,10,21);camera.lookAt(0,3.9,0);
let renderer;
try{renderer=new THREE.WebGLRenderer({canvas:$('scene'),antialias:true});}catch(e){$('fatal').hidden=false;throw e;}
renderer.setPixelRatio(Math.min(devicePixelRatio,1.5));renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.setClearColor('#c9d9cf');
scene.add(new THREE.HemisphereLight(0xfff7df,0x6c877a,2.6));
const sun=new THREE.DirectionalLight(0xffe3b3,3.1);sun.position.set(-7,13,7);scene.add(sun);
const materials=new Map();
function mat(color){if(!materials.has(color))materials.set(color,new THREE.MeshStandardMaterial({color,roughness:.88,flatShading:true}));return materials.get(color);}
function mesh(geo,color,parent,x=0,y=0,z=0){const m=new THREE.Mesh(geo,mat(color));m.position.set(x,y,z);parent.add(m);return m;}
function box(parent,x,y,z,w,h,d,c){return mesh(new THREE.BoxGeometry(w,h,d),c,parent,x,y,z);}
function cyl(parent,x,y,z,r,h,c,n=10){return mesh(new THREE.CylinderGeometry(r,r,h,n),c,parent,x,y,z);}
function ball(parent,x,y,z,r,c){return mesh(new THREE.IcosahedronGeometry(r,0),c,parent,x,y,z);}
function group(parent,x=0,y=0,z=0){const g=new THREE.Group();g.position.set(x,y,z);parent.add(g);return g;}
function rod(parent,a,b,r,c){const av=new THREE.Vector3(...a),bv=new THREE.Vector3(...b),v=bv.clone().sub(av);const m=mesh(new THREE.CylinderGeometry(r,r,v.length(),7),c,parent);m.position.copy(av.add(bv).multiplyScalar(.5));m.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),v.normalize());return m;}
function sign(parent,text,x,y,z,w=2,h=.8,bg='#f6ecd2',ink='#3f5949'){
  const cv=document.createElement('canvas');cv.width=768;cv.height=Math.round(768*h/w);const c=cv.getContext('2d');c.fillStyle=bg;c.fillRect(0,0,cv.width,cv.height);c.fillStyle=ink;c.textAlign='center';c.textBaseline='middle';c.font=`bold ${Math.floor(cv.height*.28)}px Meiryo,sans-serif`;text.split('\n').forEach((s,i,a)=>c.fillText(s,384,cv.height*(i+1)/(a.length+1),700));
  const tex=new THREE.CanvasTexture(cv);tex.colorSpace=THREE.SRGBColorSpace;const m=new THREE.Mesh(new THREE.PlaneGeometry(w,h),new THREE.MeshBasicMaterial({map:tex}));m.position.set(x,y,z);parent.add(m);return m;
}
// The room is open toward the camera, like a tiny office diorama.
box(scene,0,-.16,0,16,.3,12,'#76877b');
for(let x=-7;x<8;x++)for(let z=-5;z<6;z++)box(scene,x,.005,z,.98,.015,.98,(x+z)%2?'#aeb6a1':'#bac0ac');
box(scene,0,4.7,-5.9,16,9.5,.25,'#c3c9b4');
box(scene,-7.9,4.7,0,.2,9.5,12,'#b4bfaa');
box(scene,0,.5,-5.7,16,1,.1,'#728f7c');
box(scene,-7.7,.5,0,.1,1,12,'#728f7c');
// Back windows and the city, entirely built from primitives.
box(scene,2.9,5.3,-5.65,7,5,.16,'#506a5c');box(scene,2.9,5.3,-5.53,6.7,4.7,.1,'#b2d6ce');
for(let i=0;i<8;i++){
  const h=1.1+(Math.sin(i*8)+1)*.9;
  box(scene,.05+i*.8,3.1+h/2,-5.43,.65,h,.08,i%2?'#71988e':'#8ba99a');
  for(let j=0;j<3;j++)box(scene,.05+i*.8,3.4+j*.5,-5.37,.28,.15,.02,'#c0d4b4');
}
for(const x of [-.55,1.7,3.95,6.2])box(scene,x,5.3,-5.2,.09,4.8,.13,'#e4e5cc');box(scene,2.8,5.3,-5.18,6.9,.08,.12,'#e4e5cc');
sign(scene,'本日の目標\n一滴も、残業しない。',-4.25,5.4,-5.72,2.9,1.8);
sign(scene,'安全第一\n椅子は、積まない。',-4.25,3.65,-5.72,2.1,.85,'#efe0a3');
sign(scene,'第三会議室',-.8,8.3,-5.72,2,.55);
for(const x of [-4,3]){box(scene,x,9.25,-.8,3.4,.13,.55,'#7c8c7b');box(scene,x,9.15,-.8,3.15,.05,.38,'#fff5c8');rod(scene,[x,9.3,-.8],[x,10,-.8],.025,'#6e8272');}
function desk(x,z){const g=group(scene,x,0,z);box(g,0,1.25,0,2.65,.15,1.3,'#ccad79');for(const a of [-1.12,1.12])for(const b of [-.48,.48])box(g,a,.6,b,.09,1.2,.09,'#566d61');box(g,.1,1.8,-.2,1.05,.7,.13,'#3e5149');box(g,.1,1.8,-.12,.88,.52,.02,'#91bdb0');box(g,.1,1.38,-.2,.1,.3,.1,'#3e5149');box(g,.1,1.36,.3,.9,.04,.3,'#d9d6bd');for(let i=0;i<4;i++)box(g,-.85,1.37+i*.04,.1,.52,.035,.65,i%2?'#f3ead3':'#e3d5b7');return g;}
desk(-4.8,-1.9);desk(4.8,-2.5);desk(5,2.5);
const shelf=group(scene,-6.5,0,-4.8);box(shelf,0,1.8,0,1.7,3.6,.6,'#5b7566');
for(let r=0;r<3;r++){box(shelf,0,.3+r*1.1,.35,1.6,.07,.7,'#b2bda3');for(let j=0;j<5;j++){box(shelf,-.6+j*.3,.77+r*1.1,.19,.23,.83,.45,['#d8bb81','#b2c8b2','#d27a4d'][j%3]);box(shelf,-.6+j*.3,.8+r*1.1,.43,.12,.18,.01,'#f2e7cc');}}
function plant(x,z){const g=group(scene,x,0,z);cyl(g,0,.3,0,.34,.6,'#b57a51');rod(g,[0,.4,0],[0,2.3,0],.045,'#607b4d');for(let i=0;i<7;i++){const a=i*2.4;const leaf=ball(g,Math.cos(a)*.35,1+i*.19,Math.sin(a)*.3,.48,i%2?'#667c44':'#829754');leaf.scale.set(.6,1.1,.38);leaf.rotation.z=Math.cos(a)*.8;}return g;}
plant(-6.6,2.6);plant(6.7,-4.4);
function chair(parent,x=0,y=0,z=0){const g=group(parent,x,y,z);cyl(g,0,.35,0,.09,.55,'#647b70');for(let i=0;i<5;i++){const a=i*Math.PI*2/5;rod(g,[0,.2,0],[Math.cos(a)*.52,.13,Math.sin(a)*.52],.045,'#5a7067');const wheel=cyl(g,Math.cos(a)*.52,.11,Math.sin(a)*.52,.105,.1,'#364b43',8);wheel.rotation.z=Math.PI/2;}
  box(g,0,.68,0,1,.2,.9,'#3f7069');box(g,0,1.23,-.38,1,.9,.16,'#3f7069');for(const s of [-1,1]){rod(g,[s*.57,.65,0],[s*.57,.98,0],.035,'#53665b');box(g,s*.57,1,0,.13,.08,.6,'#344b43');}return g;
}
function man(parent,seated){const g=group(parent);const base=seated?.55:0;const jacket=seated?'#8b967c':'#435952';
  box(g,0,base+.5,0,.69,.92,.42,jacket);box(g,0,base+.76,.225,.24,.39,.03,'#eee3c9');const tie=box(g,0,base+.54,.25,.085,.45,.04,seated?'#90633d':'#c77748');tie.rotation.z=-.1;
  cyl(g,0,base+1.12,0,.13,.2,'#c99771');box(g,0,base+1.4,0,.47,.52,.42,'#c49a79');box(g,0,base+1.65,-.03,.49,.1,.41,'#687267');box(g,-.23,base+1.49,-.06,.06,.25,.34,'#687267');box(g,.23,base+1.49,-.06,.06,.25,.34,'#687267');
  for(const s of [-1,1]){const brow=box(g,s*.115,base+1.48,.218,.14,.035,.035,'#485046');brow.rotation.z=s*.1;box(g,s*.11,base+1.43,.23,.04,.035,.02,'#243b33');}
  box(g,0,base+1.34,.27,.1,.15,.12,'#b98b65');box(g,0,base+1.23,.219,.24,.035,.035,'#75614e');
  if(seated){for(const s of [-1,1]){rod(g,[s*.21,.85,0],[s*.24,.65,.55],.16,'#535f53');rod(g,[s*.24,.65,.55],[s*.24,.22,.6],.13,'#535f53');box(g,s*.24,.16,.72,.29,.18,.48,'#35443b');rod(g,[s*.4,1.5,.02],[s*.68,1.85,.15],.13,jacket);rod(g,[s*.68,1.85,.15],[s*.48,2.39,.13],.11,jacket);ball(g,s*.48,2.4,.13,.13,'#c49a79');}}
  else{for(const s of [-1,1]){rod(g,[s*.21,.2,0],[s*.23,-.6,.05],.14,'#394d46');box(g,s*.23,-.69,.14,.3,.18,.48,'#30423a');rod(g,[s*.37,.8,0],[s*.58,.7,.35],.13,jacket);rod(g,[s*.58,.7,.35],[s*.42,.75,.7],.11,jacket);ball(g,s*.42,.75,.7,.12,'#c49a79');}}
  return g;
}
const receiver=group(scene,0,0,1);chair(receiver);man(receiver,true);
const mug=group(receiver,0,2.4,.13);
const mugBody=mesh(new THREE.CylinderGeometry(.55,.48,.48,16,1,true),'#f6eaca',mug);
const rim=mesh(new THREE.TorusGeometry(RADIUS,.045,5,24),'#fff1ce',mug,0,.25,0);rim.rotation.x=Math.PI/2;
cyl(mug,0,-.21,0,.48,.06,'#f6eaca',16);
const liquid=cyl(mug,0,-.15,0,.46,.025,'#6b371b',16);
/* 入ったときに光らせる：マグ専用の材質（他の家具と共有しない）＋ふち輪＋やわらかい光 */
const glowMats=[mugBody,rim,liquid].map(m=>{m.material=m.material.clone();m.material.emissive=new THREE.Color('#ffb21f');m.material.emissiveIntensity=0;return m.material;});
const mugLight=new THREE.PointLight('#ffc247',0,5,1.6);mugLight.position.set(0,.45,0);mug.add(mugLight);
const halo=new THREE.Mesh(new THREE.RingGeometry(.5,1.05,32),new THREE.MeshBasicMaterial({color:'#ffd35a',transparent:true,opacity:0,depthWrite:false,blending:THREE.AdditiveBlending,side:THREE.DoubleSide}));halo.position.set(0,.27,0);halo.rotation.x=-Math.PI/2;mug.add(halo);
const halo2=new THREE.Mesh(new THREE.SphereGeometry(1.05,16,10),new THREE.MeshBasicMaterial({color:'#ffd24a',transparent:true,opacity:0,depthWrite:false,blending:THREE.AdditiveBlending}));halo2.position.set(0,.1,0);mug.add(halo2);
let mugGlow=0;
const handle=mesh(new THREE.TorusGeometry(.2,.065,6,12),'#f6eaca',mug,.62,0,0);
sign(mug,'平常心',0,0,.51,.55,.2,'#f6eaca','#486352');

/* 机の社員：椅子に座って、ひたすらキーボードを叩く（3台ぶん） */
const typists=[];
function typist(x,z,jacket,hair,phase,fast){
  const g=group(scene,x,0,z);g.rotation.y=Math.PI;
  const ch=chair(g,0,0,0);ch.rotation.y=(phase*7)%1*.6-.3;
  const body=group(g);
  box(body,0,1.05,0,.69,.92,.42,jacket);box(body,0,1.3,.225,.24,.39,.03,'#eee3c9');box(body,0,1.08,.25,.085,.45,.04,'#b5513a');
  const head=group(body,0,1.7,0);
  cyl(head,0,-.1,0,.13,.2,'#c99771');box(head,0,.3,0,.47,.52,.42,'#c49a79');box(head,0,.58,-.03,.49,.1,.41,hair);box(head,-.23,.38,-.06,.06,.25,.34,hair);box(head,.23,.38,-.06,.06,.25,.34,hair);
  for(const k of [-1,1]){box(head,k*.115,.37,.218,.14,.035,.035,'#485046').rotation.z=k*.1;box(head,k*.11,.32,.23,.04,.035,.02,'#243b33');}
  box(head,0,.23,.27,.1,.15,.12,'#b98b65');box(head,0,.12,.219,.2,.03,.03,'#75614e');
  for(const k of [-1,1]){rod(g,[k*.21,.85,0],[k*.24,.65,.55],.16,'#535f53');rod(g,[k*.24,.65,.55],[k*.24,.22,.6],.13,'#535f53');box(g,k*.24,.16,.72,.29,.18,.48,'#35443b');}
  const arms=[];
  for(const k of [-1,1]){
    const sh=group(body,k*.4,1.45,0);rod(sh,[0,0,0],[k*.02,-.3,.45],.13,jacket);
    const el=group(sh,k*.02,-.3,.45);rod(el,[0,0,0],[-k*.14,.02,.55],.11,jacket);ball(el,-k*.14,.02,.58,.13,'#c49a79');
    arms.push({sh,el,k});
  }
  typists.push({g,body,head,arms,phase,fast});
}
typist(-4.7,-.4,'#6f7f8f','#3e3a36',0.0,1);
typist(4.9,-1.0,'#8a7a6a','#2e2c2a',0.37,1.5);
typist(5.1,4.0,'#5f7a63','#55483c',0.71,2.2);
function updateTypists(t){
  for(const w of typists){
    const f=14*w.fast,a=t*f+w.phase*6.28;
    for(const arm of w.arms){const ph=arm.k>0?0:Math.PI;
      arm.sh.rotation.x=-.18+Math.sin(a+ph)*.08;arm.el.rotation.x=.12+Math.sin(a*1.3+ph)*.22;arm.el.rotation.y=Math.sin(a*.7+ph)*.06;}
    w.head.rotation.x=.12+Math.sin(t*3.2*w.fast+w.phase*9)*.05;w.head.rotation.z=Math.sin(t*1.1+w.phase*5)*.04;
    w.body.rotation.x=.06+Math.sin(t*6*w.fast+w.phase)*.015;w.body.position.y=Math.sin(a*.5)*.01;
  }
}
// Moving tower is an obviously absurd caster-powered construction.
const tower=group(scene);for(let i=0;i<5;i++){const c=chair(tower,0,i*1.25,0);c.rotation.y=i%2?.25:-.1;}
const bossRig=group(tower);const boss=man(bossRig,false);boss.position.set(0,6.47,0);
const pot=group(bossRig,0,7.25,.74);cyl(pot,0,0,0,.29,.55,'#bdc3af',10);cyl(pot,0,.3,0,.32,.06,'#58695d');ball(pot,0,.37,0,.07,'#465b50');rod(pot,[0,0,.1],[0,-.15,.62],.105,'#bdc3af');const ph=mesh(new THREE.TorusGeometry(.22,.05,5,10),'#4d6255',pot,.33,0,0);ph.rotation.y=Math.PI/2;
sign(tower,'高所で、ひといき。',0,2.7,.48,1.7,.5,'#e6cd83');
const seaGeo=new THREE.CircleGeometry(1,48);seaGeo.rotateX(-Math.PI/2);
const sea=mesh(seaGeo,'#714829',scene);
let poolView={rx:0,rz:1,cx:0,cz:0};let poolRc=0,poolCx=0,poolCz=.8,poolTx=0,poolTz=.8,poolSeen=false;
const seaBox=mesh(new THREE.CylinderGeometry(1,1,1,48),'#5e3a20',scene);const seaBase=seaGeo.attributes.position.array.slice();
const floats=[];for(let i=0;i<9;i++){const g=group(scene,-6+(i*2.37)%12,.2,-4+(i*3.1)%8);box(g,0,0,0,.65,.035,.8,'#e8dfbf');for(let j=0;j<3;j++)box(g,0,.025,-.2+j*.14,.38,.009,.025,'#9da08b');g.rotation.y=i*1.7;floats.push(g);}
const stamp=group(scene,2,.3,3.5);box(stamp,0,0,0,.42,.15,.35,'#8f4a32');cyl(stamp,0,.22,0,.1,.3,'#d2b07b');floats.push(stamp);
const fish=group(scene,-3,.3,3);const body=ball(fish,0,0,0,.26,'#df9855');body.scale.set(1.8,.65,.7);const tail=mesh(new THREE.ConeGeometry(.19,.3,3),'#e6ae66',fish,-.48,0,0);tail.rotation.z=Math.PI/2;ball(fish,.28,.08,.12,.04,'#263e31');floats.push(fish);
const giant=group(scene,3,6.5,-5.32);cyl(giant,0,0,0,.6,.8,'#e7dfbd');const gh=mesh(new THREE.TorusGeometry(.3,.09,5,12),'#e7dfbd',giant,.7,0,0);sign(giant,'有給',0,0,.61,.75,.4);giant.scale.setScalar(.9);
// Air conditioner and its animated paper streamer make wind readable, without a target marker.
box(scene,-1.8,7.7,-5.3,2,.6,.5,'#e2e3cc');for(let i=0;i<5;i++)box(scene,-1.8,7.5+i*.05,-5.01,1.7,.02,.02,'#819784');const ribbon=box(scene,-1.1,7.15,-4.98,.08,.65,.025,'#e7bd70');
const blobMat=new THREE.MeshBasicMaterial({color:'#243f33',transparent:true,opacity:.17,depthWrite:false});
for(const parent of [receiver,tower]){const b=new THREE.Mesh(new THREE.CircleGeometry(.85,20),blobMat);b.rotation.x=-Math.PI/2;b.position.y=.04;parent.add(b);}
const dropMesh=new THREE.InstancedMesh(new THREE.CylinderGeometry(.045,.055,1,6),mat('#713814'),250);dropMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);dropMesh.frustumCulled=false;scene.add(dropMesh);
const dummy=new THREE.Object3D(),up=new THREE.Vector3(0,1,0),v=new THREE.Vector3(),mid=new THREE.Vector3();
const ripples=Array.from({length:24},()=>{const m=new THREE.Mesh(new THREE.RingGeometry(.12,.15,16),new THREE.MeshBasicMaterial({color:'#d5a56b',transparent:true,opacity:0,side:THREE.DoubleSide,depthWrite:false}));m.rotation.x=-Math.PI/2;scene.add(m);return{m,age:9};});let rippleCursor=0;
function tone(f=650){if(!sound||!audio||performance.now()-lastTone<100)return;lastTone=performance.now();const o=audio.createOscillator(),g=audio.createGain();o.type='sine';o.frequency.setValueAtTime(f,audio.currentTime);o.frequency.exponentialRampToValueAtTime(f*.65,audio.currentTime+.08);g.gain.setValueAtTime(.045,audio.currentTime);g.gain.exponentialRampToValueAtTime(.001,audio.currentTime+.12);o.connect(g).connect(audio.destination);o.start();o.stop(audio.currentTime+.13);}
/* ---- 全量キャッチ限定：部長が飲む演出（画像3枚＋光・ゆれ・音） ---- */
const DRINK_IMGS=['drink1.jpg','drink2.jpg','drink3.jpg'];DRINK_IMGS.forEach(src=>{const i=new Image();i.src=src;});
const drink={on:false,done:false,t:0,phase:-1,gulp:0};
/* 合格ライン：8割（300mlのうち240ml）以上キャッチ＝こぼし60ml以内（粒の数では120）。100%は厳しいため。 */
const CLEAR_DROPS=120;const cleared=()=>game.spilled<=CLEAR_DROPS;
const DRINK_LEN=6.2;
function startDrink(){drink.on=true;drink.t=0;drink.phase=-1;drink.gulp=0;$('drink').hidden=false;$('dk-word').textContent='';$('dk-sub').textContent='';}
function endDrink(){drink.on=false;drink.done=true;$('drink').hidden=true;$('dk-img').className='';}
function chime(){if(!sound||!audio)return;[523,659,784,1047].forEach((f,i)=>{const o=audio.createOscillator(),g=audio.createGain(),t0=audio.currentTime+i*.09;o.type='triangle';o.frequency.value=f;g.gain.setValueAtTime(.0001,t0);g.gain.exponentialRampToValueAtTime(.06,t0+.02);g.gain.exponentialRampToValueAtTime(.001,t0+.7);o.connect(g).connect(audio.destination);o.start(t0);o.stop(t0+.72);});}
function drinkTick(dt){
  drink.t+=dt;const t=drink.t,img=$('dk-img');
  const ph=t<1.8?0:t<4.0?1:2;
  if(ph!==drink.phase){drink.phase=ph;img.src=DRINK_IMGS[ph];img.className='show s'+(ph+1);
    if(ph===0){$('dk-word').textContent='…';$('dk-sub').textContent='部長｜…。';}
    if(ph===1){$('dk-sub').textContent='';$('dk-word').textContent='ごくっ';}
    if(ph===2){$('dk-word').textContent='ぷはーっ！';$('dk-word').classList.remove('bump');void $('dk-word').offsetWidth;$('dk-word').classList.add('bump');const f=$('dk-flash');f.classList.remove('go');void f.offsetWidth;f.classList.add('go');$('dk-sub').textContent='部長｜…うまい。';chime();}}
  if(ph===1){const n=Math.floor((t-1.8)/.55);if(n>drink.gulp){drink.gulp=n;tone(180+n*25);const w=$('dk-word');w.textContent='ごくっ'+(n>1?' ごくっ':'')+(n>2?' ごくっ':'');w.classList.remove('bump');void w.offsetWidth;w.classList.add('bump');}}
  if(t>=DRINK_LEN)endDrink();
}
$('drink').addEventListener('pointerdown',e=>{e.stopPropagation();if(drink.on&&drink.t>1)endDrink();});
function unlock(){try{audio??=new(window.AudioContext||window.webkitAudioContext)();audio.resume().catch(()=>{});}catch{sound=false;}}
const dialogue={
 start:['部長|君のマグに、社運を託した。','係員|部長、その高さは必要ですか。','部長|目線を上げろ。椅子も上げろ。'],
 calm:['部長|いいぞ。まだ床は飲んでいない。','係員|これが平穏な労働ですか。','部長|一杯ずつ、信用を積もう。','係員|椅子は積まないでください。'],
 work:['部長|少し視野を広げてみよう。','係員|手元まで広げないでください。','部長|揺れているのは経営方針だ。','係員|福利厚生に風が吹いています。'],
 wild:['部長|この旋回も会議の一環だ。','係員|マグ、ここにあります。','部長|背中で仕事を語るタイプでね。','係員|福利厚生に旋回が含まれてます。'],
 last:['部長|会議は踊る。コーヒーも踊る。','係員|この会社、床だけ潤ってる。','部長|最後にまとめて任せたぞ！','係員|経費で、受けます。'],
 catch:['係員|今の一滴は、経費で受けました。','部長|その調子で赤字も受け止めろ。','係員|マグの中だけ景気がいい。'],
 spill:['部長|それ、来週のボーナスだぞ。','係員|すみません、床に…','部長|こぼれた分は議事録に残そう。','係員|すみません、床のほうが待遇いいです。'],
 sea:['係員|床が海に。通勤は船ですか。','部長|これが社内の流動性だ。','係員|書類だけは沈まないんですね。'],
 ending:['部長|お前なんでこぼしてるんだ！','係員|すみません！','係員|すみません…来期は一滴も…'],
 perfect:['部長|一滴もない！握手をしよう。','係員|拍手より、椅子を片づけましょう。'],
 good:['部長|だいたい合格だ。握手をしよう。','係員|床が少し、飲みました。']
};
const startLines=[dialogue.start,['部長|座れば回れる。回れば注げる。','係員|論理が回ってます。','部長|ぐるぐるは、成長だ。'],['部長|撃つぞ。','係員|注いでください。','部長|これは連射型の福利厚生だ。']];
let dialogueAt=-10,dialogueStage=-1,dialogueCaught=0,dialogueSpilled=0,dialogueSea=0,lineNumber=0;
let endCount=0;
function say(kind){const lines=dialogue[kind],ix=(kind==='ending'||kind==='perfect')?endCount++:lineNumber++;const [who,line]=lines[ix%lines.length].split('|');$('speaker').textContent=who;$('dialogue').textContent=line;dialogueAt=ambient;}
function resetDialogue(){endCount=0;dialogueStage=-1;dialogueCaught=0;dialogueSpilled=0;dialogueSea=0;lineNumber=0;say('start');}
function subtitles(){
 if(game.state==='title'||game.state==='result')return;
 if(ambient-dialogueAt<3.1)return;
 if(game.state==='ending'){say(cleared()?(game.spilled?'good':'perfect'):'ending');return;}
 let kind=['calm','work','wild','last'][game.stage];
 if(dialogueStage===game.stage){if(game.spilled-dialogueSea>=100){kind='sea';dialogueSea=game.spilled;}else if(game.caught-dialogueCaught>=8)kind='catch';else if(game.spilled-dialogueSpilled>=25)kind='spill';}
 dialogueStage=game.stage;dialogueCaught=game.caught;dialogueSpilled=game.spilled;say(kind);
}
const endingBoss=man(scene,false);endingBoss.visible=false;
const punchArm=group(endingBoss,.38,.85,.25);rod(punchArm,[0,0,0],[.55,0,0],.14,'#435952');ball(punchArm,.65,0,0,.19,'#c99771');
const clapHands=group(endingBoss,0,1,.65);for(const side of [-1,1])ball(clapHands,side*.2,0,0,.14,'#c99771');
const greeting=group(scene);greeting.visible=false;
rod(greeting,[-.55,0,0],[0,.1,0],.12,'#435952');rod(greeting,[.55,0,0],[0,.1,0],.12,'#8b967c');ball(greeting,0,.1,0,.19,'#c99771');
const stars=Array.from({length:9},(_,i)=>{const shape=new THREE.Shape();for(let j=0;j<10;j++){const a=j*Math.PI/5,r=j%2?.09:.21;const x=Math.sin(a)*r,y=Math.cos(a)*r;j?shape.lineTo(x,y):shape.moveTo(x,y);}shape.closePath();const star=new THREE.Mesh(new THREE.ShapeGeometry(shape),new THREE.MeshBasicMaterial({color:0xffd268,side:THREE.DoubleSide}));scene.add(star);return star;});
let impactPlayed=false;
function endingVisual(){
 const active=game.state==='ending'||game.state==='result',e=game.endingTime,spilled=!cleared();
 endingBoss.visible=active;boss.visible=!active;pot.visible=!active;greeting.visible=active&&!spilled&&e>=3;
 receiver.rotation.set(0,0,0);punchArm.visible=active&&spilled&&e>=2.7&&e<3.5;clapHands.visible=active&&!spilled&&e>=4;clapHands.scale.x=.35+Math.abs(Math.sin(e*10));punchArm.scale.x=.4+Math.sin(clamp((e-2.7)/.6,0,1)*Math.PI)*1.1;$('impact').hidden=true;
 stars.forEach(star=>star.visible=false);
 if(!active)return;
 const approach=clamp((e-1)/1.7,0,1),start=new THREE.Vector3();boss.getWorldPosition(start);
 endingBoss.position.set(THREE.MathUtils.lerp(start.x,game.mug.x-.85,approach),e<1?THREE.MathUtils.lerp(start.y,.75,e)+Math.sin(e*Math.PI)*.8:.75+Math.sin(approach*Math.PI*10)*.06,THREE.MathUtils.lerp(start.z,game.mug.z+.1,approach));
 endingBoss.rotation.z=e>2.7&&e<3.2?-.45*Math.sin((e-2.7)/.5*Math.PI):0;
 const hit=clamp((e-3)/1.2,0,1),power=game.spilled<60?.25:game.spilled<300?.7:1.15;
 if(spilled&&e>=3){
  receiver.position.x+=hit*power*1.1;receiver.position.y=Math.sin(hit*Math.PI)*power-(game.spilled>=300?hit*.55:0);receiver.rotation.z=-hit*power;
  $('impact').hidden=e>3.85;$('impact').textContent=game.spilled<60?'peti.':game.spilled<300?'POKO!':'BOCO!!';
  if(!impactPlayed){tone(150);impactPlayed=true;}
 }else if(!spilled){greeting.position.set(game.mug.x-.4,1.65+Math.sin(e*12)*.07,game.mug.z+.65);if(e>4)endingBoss.rotation.z=Math.sin(e*12)*.06;}
 stars.forEach((star,i)=>{star.visible=e>=3&&e<5.5;const a=i*Math.PI*2/9+e*2;star.position.set(game.mug.x+Math.cos(a)*( .7+hit),2.6+Math.sin(a)*.6,game.mug.z+.5);star.rotation.z=a;});
}
function mission(){
 const start=game.state==='countdown',end=game.state==='ending'&&game.endingTime>=4.5;
 $('mission').hidden=!start&&!end;
 $('mission').dataset.kind=end&&!cleared()?'failed':'clear';
 $('mission-label').textContent=start?`業務指令 0${game.pattern+1} / ${PATTERNS[game.pattern].name}`:'本日の業務、終了';
 $('mission-title').textContent=start?'コーヒーをうけとれ':!cleared()?'始末書、確定。':game.spilled?'ほぼ、逃さず。':'一滴も、逃さず。';
 $('mission-next').hidden=!(game.state==='ending'&&game.waiting);
 $('mission-note').textContent=start?'30秒。300ml。床には飲ませるな。':!cleared()?'注いだ責任は、問われない。':game.spilled?'ミッション達成 / 8割キャッチ':'ミッション達成 / 全量キャッチ';
}
function proceed(){if(game.state==='ending'&&game.waiting){game.waiting=false;game.state='result';syncScreen();}}
for(const ev of ['pointerdown','click','touchend'])$('mission-next').addEventListener(ev,e=>{e.stopPropagation();proceed();});
addEventListener('keydown',e=>{if((e.key==='Enter'||e.key===' ')&&game.state==='ending'&&game.waiting){e.preventDefault();proceed();}});
function callbacks(){game.onCatch=()=>{mugGlow=Math.min(1,mugGlow+.45);tone();};game.onSplash=(x,z)=>{const r=ripples[rippleCursor++%24];r.m.position.set(x,game.sea+.025,z);r.age=0;};}
callbacks();
function resize(){const r=$('world').getBoundingClientRect();renderer.setSize(r.width,r.height,false);const aspect=r.width/r.height;const mobile=innerWidth<=700;let h=mobile?16.7:12.7;const w=mobile?clamp(r.width/37,9.7,11):Math.max(9,h*aspect);h=w/aspect;camera.left=-w/2;camera.right=w/2;camera.top=h/2;camera.bottom=-h/2;
  const focusY=mobile&&game.state==='title'?2.5:4+(mobile?Math.max(0,(780-innerHeight)/140)*1.4:0);
  camera.position.set(3.4,mobile?10.5:10,21);camera.lookAt(0,focusY,0);camera.updateProjectionMatrix();}
new ResizeObserver(resize).observe($('world'));
function syncScreen(){const screen=game.state==='title'?'title':game.state==='result'?'result':'game';if(lastScreen===screen)return;lastScreen=screen;$('app').dataset.screen=screen;for(const id of ['title','playing','result'])$(id).hidden=id!==(screen==='game'?'playing':screen);if(screen==='result')showResult();resize();}
function selectPattern(i){pat=clamp(i|0,0,2);best=bests[pat];try{localStorage.setItem('coffee3d-pattern',JSON.stringify(pat));}catch{}document.querySelectorAll('#patterns button').forEach(b=>b.setAttribute('aria-checked',String(+b.dataset.p===pat)));$('best').textContent=`${best} ml`;}
document.querySelectorAll('#patterns button').forEach(b=>b.addEventListener('click',()=>selectPattern(+b.dataset.p)));selectPattern(pat);
function start(){drag=null;drink.on=false;drink.done=false;$('drink').hidden=true;game.pattern=pat;dialogue.start=startLines[pat];poolRc=0;poolSeen=false;poolTx=0;poolTz=.8;poolCx=0;poolCz=.8;unlock();keys.clear();pointerId=null;paused=false;game.reset();resetDialogue();impactPlayed=false;callbacks();for(const r of ripples)r.age=9;$('paused').hidden=true;syncScreen();}
function home(){game.state='title';paused=false;keys.clear();$('paused').hidden=true;$('countdown').hidden=true;$('best').textContent=`${best} ml`;syncScreen();}
function pause(value){if(!['countdown','play','drain','ending'].includes(game.state))return;paused=value;keys.clear();$('paused').hidden=!value;}
let shareText='';
const PUBLIC_URL='https://miitobow.com/preview/coffee-catch-3d-5b2e8a/';
const gameUrl=()=>/(^|\.)miitobow\.com$/.test(location.hostname)?location.origin+location.pathname:PUBLIC_URL;
function openShare(kind){const url=gameUrl();let target;if(kind==='x')target='https://twitter.com/intent/tweet?text='+encodeURIComponent(shareText)+'&url='+encodeURIComponent(url);else target='https://www.threads.net/intent/post?text='+encodeURIComponent(shareText)+'&url='+encodeURIComponent(url);const w=window.open(target,'_blank');if(w){try{w.opener=null;}catch{}}else{const a=document.createElement('a');a.href=target;a.target='_blank';a.rel='noopener noreferrer';document.body.appendChild(a);a.click();a.remove();}}
$('share-x').onclick=()=>openShare('x');$('share-threads').onclick=()=>openShare('threads');
function showResult(){const {ml,spill,seaCm}=game.getScore();const rank=ranks.filter(([n])=>ml>=n).at(-1)[1];const bi=game.pattern|0;const isBest=ml>bests[bi];bests[bi]=Math.max(bests[bi],ml);best=bests[bi];$('share-fallback')?.remove();try{localStorage.setItem(bestKey(bi),JSON.stringify(best));}catch{}
  $('rank').textContent=rank;$('result-score').textContent=ml;$('result-detail').textContent=`ゆかが ${spill}ml 飲みました。\n海が ${seaCm.toFixed(1)}cm 上がりました。`;$('result-best').textContent=`${isBest?'最高のしごと、更新！':'最高のしごと'}　${best} ml`;$('copy-status').textContent='';shareText=`そそいで！コーヒーキャッチ 3D（${PATTERNS[game.pattern|0].name}）で ${ml}ml 入った！
称号は ${rank}。ゆかが ${spill}ml のみました。
#コーヒーキャッチ`;tone(430);
}
$('start').onclick=start;$('again').onclick=start;$('home').onclick=home;$('quit').onclick=home;$('pause').onclick=()=>pause(true);$('resume').onclick=()=>pause(false);
$('sound').onclick=()=>{sound=!sound;unlock();$('sound').textContent=sound?'音 ON':'音 OFF';$('sound').setAttribute('aria-pressed',String(sound));if(sound)tone(700);};
$('share').onclick=async()=>{try{await navigator.clipboard.writeText(shareText);$('copy-status').textContent='結果の文をコピーしました。';}catch{$('copy-status').textContent='コピーできませんでした。下の文を選択してください。';let field=$('share-fallback');if(!field){field=document.createElement('textarea');field.id='share-fallback';field.setAttribute('aria-label','コピーする結果の文');$('copy-status').after(field);}field.value=shareText;field.select();}};
const keys=new Set(),moveKeys=['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','KeyW','KeyA','KeyS','KeyD'];
addEventListener('keydown',e=>{if(moveKeys.includes(e.code)&&['play','countdown','drain'].includes(game.state)){e.preventDefault();keys.add(e.code);}if(e.code==='Escape'&&!e.repeat)pause(!paused);});addEventListener('keyup',e=>keys.delete(e.code));addEventListener('blur',()=>pause(true));document.addEventListener('visibilitychange',()=>{if(document.hidden)pause(true);});
const ray=new THREE.Raycaster(),plane=new THREE.Plane(new THREE.Vector3(0,1,0),-MOUTH),point=new THREE.Vector3();let pointerId=null;
function pointer(e){if(paused||!['play','countdown','drain'].includes(game.state))return;const r=$('scene').getBoundingClientRect();ray.setFromCamera(new THREE.Vector2((e.clientX-r.left)/r.width*2-1,-(e.clientY-r.top)/r.height*2+1),camera);if(ray.ray.intersectPlane(plane,point)){game.target.x=clamp(point.x,-3,3);game.target.z=clamp(point.z,-1.8,2.8);}}
let drag=null;const relMode=e=>e.pointerType!=='mouse'&&innerWidth<=700;const KREL=.04;
$('scene').addEventListener('pointerdown',e=>{if(e.target.closest&&e.target.closest('#mission-next'))return;
  if(relMode(e)){if(e.clientX<20||e.clientX>innerWidth-20)return;pointerId=e.pointerId;drag={x:e.clientX,y:e.clientY};try{$('scene').setPointerCapture(e.pointerId);}catch{}unlock();return;}
  if(pointerId!==null)return;pointerId=e.pointerId;$('scene').setPointerCapture(e.pointerId);pointer(e);unlock();});
$('scene').addEventListener('pointermove',e=>{
  if(drag&&e.pointerId===pointerId){const live=!paused&&['play','countdown','drain'].includes(game.state);const sx=(e.clientX-drag.x)*KREL,sz=(e.clientY-drag.y)*KREL;drag.x=e.clientX;drag.y=e.clientY;
    if(live){game.target.x=clamp(game.target.x+sx*.987+sz*.16,-3,3);game.target.z=clamp(game.target.z-sx*.16+sz*.987,-1.8,2.8);}return;}
  if(e.pointerType==='mouse'||e.pointerId===pointerId)pointer(e);});
for(const type of ['pointerup','pointercancel','lostpointercapture'])$('scene').addEventListener(type,e=>{if(e.pointerId===pointerId){pointerId=null;drag=null;}});
$('world').addEventListener('contextmenu',e=>e.preventDefault());$('world').addEventListener('touchstart',e=>{if(e.target===$('scene'))e.preventDefault();},{passive:false});
function update(dt){
  mugGlow=Math.max(0,mugGlow-dt*1.6);{const g=mugGlow*mugGlow*(3-2*mugGlow);for(const m of glowMats)m.emissiveIntensity=g*2.4;mugLight.intensity=g*40;halo.material.opacity=g;halo.scale.setScalar(1+(1-mugGlow)*.7);halo2.material.opacity=g*.55;}
  if(!paused){ambient+=dt;
    if(['play','countdown','drain'].includes(game.state)){
      let dx=Number(keys.has('KeyD')||keys.has('ArrowRight'))-Number(keys.has('KeyA')||keys.has('ArrowLeft'));
      let dz=Number(keys.has('KeyS')||keys.has('ArrowDown'))-Number(keys.has('KeyW')||keys.has('ArrowUp'));
      const len=Math.hypot(dx,dz)||1;
      // Directions follow the camera's projected floor axes.
      game.target.x=clamp(game.target.x+(dx*.987+dz*.16)/len*dt*4.5,-3,3);game.target.z=clamp(game.target.z+(-dx*.16+dz*.987)/len*dt*4.5,-1.8,2.8);
      game.step(dt);
    }else if(game.state==='ending'){if(game.endingTime===0)say(cleared()?(game.spilled?'good':'perfect'):'ending');if(cleared()&&!drink.done&&!drink.on&&game.endingTime>=4.2)startDrink();if(drink.on)drinkTick(dt);else game.step(dt);}
  }
  syncScreen();const t=ambient;const motion=choreography(game.time,game.pattern);bossRig.rotation.y=game.state==='title'?0:motion.turn;pot.rotation.z=game.state==='title'?0:motion.swing;
  if(game.state==='title'){receiver.position.set(Math.sin(t*.5)*.6,0,1.4);tower.position.set(-.7,0,-.8);tower.rotation.z=Math.sin(t)*.015;}
  else{receiver.position.set(game.mug.x,0,game.mug.z-.13);tower.rotation.z=motion.lean;boss.rotation.z=motion.cue?-.18:0;tower.position.set(game.source.x+Math.sin(t*1.6)*.04,0,game.source.z-1.36);}
  // The emitter is visually joined to the spout while the tower rocks.
  if(game.state!=='title'){tower.updateMatrixWorld(true);const spout=pot.localToWorld(new THREE.Vector3(0,-.15,.62));tower.position.x+=game.source.x-spout.x;tower.position.y+=game.source.y-spout.y;tower.position.z+=game.source.z-spout.z;}
  endingVisual();mission();subtitles();
  liquid.position.y=-.17+game.caught/600*.36;
  const pos=seaGeo.attributes.position;const seaY=game.state==='title'?.12:game.sea;for(let i=0;i<pos.count;i++)pos.setY(i,Math.sin(seaBase[i*3]*1.9+t)*Math.cos(seaBase[i*3+2]+t*.7)*.025);pos.needsUpdate=true;sea.position.y=seaY;
  {const frac=Math.min(1,game.spilled/600),shown=game.state!=='title'&&game.spilled>0;const tr=shown?Math.min(7.9,.4+7.5*Math.sqrt(frac)):0;poolRc+=(tr-poolRc)*Math.min(1,dt*3);if(!shown&&poolRc<.05)poolRc=0;
   const rx=poolRc,rz=poolRc*.74;poolCx=0;poolCz=.4;
   const cx=Math.max(-(7.95-rx),Math.min(7.95-rx,poolCx)),cz=Math.max(-(5.95-rz),Math.min(5.95-rz,poolCz));
   const vis=rx>.03;sea.visible=vis;seaBox.visible=vis;
   sea.scale.set(Math.max(rx,.001),1,Math.max(rz,.001));sea.position.x=cx;sea.position.z=cz;
   const h=Math.max(.02,seaY-.03+.005);seaBox.scale.set(Math.max(rx,.001),h,Math.max(rz,.001));seaBox.position.set(cx,-.005+h/2,cz);
   poolView={rx,rz,cx,cz};}
  updateTypists(t);
  floats.forEach((g,i)=>{const inside=poolView.rx>.05&&((g.position.x-poolView.cx)/poolView.rx)**2+((g.position.z-poolView.cz)/poolView.rz)**2<1;g.position.y=inside?seaY+.04+Math.sin(t+i)*.025:.03;g.rotation.z=inside?Math.sin(t+i)*.04:0;});giant.position.x=2.7+Math.sin(t*.16)*2.2;giant.position.y=6.6+Math.sin(t*.7)*.15;giant.rotation.z=Math.sin(t*.3)*.15;ribbon.rotation.z=game.wind.x*.4+Math.sin(t*4)*.05;
  let n=0;for(let i=0;i<250;i++){const p=game.particles[i];if(!p.active)continue;const next=game.particles[(i+1)%250];v.set(0,.19,0);mid.set(p.x,p.y,p.z);if(next.active&&next.seq===p.seq+1&&Math.abs(next.y-p.y)<.8){v.set(next.x-p.x,next.y-p.y,next.z-p.z);mid.add(new THREE.Vector3(next.x,next.y,next.z)).multiplyScalar(.5);}const len=v.length();dummy.position.copy(mid);dummy.quaternion.setFromUnitVectors(up,v.normalize());dummy.scale.set(1,Math.max(.06,len),1);dummy.updateMatrix();dropMesh.setMatrixAt(n++,dummy.matrix);}dropMesh.count=n;dropMesh.instanceMatrix.needsUpdate=true;
  for(const r of ripples){if(!paused)r.age+=dt;r.m.visible=r.age<.7;r.m.material.opacity=Math.max(0,.65*(1-r.age/.7));r.m.scale.setScalar(1+r.age*4);r.m.position.y=seaY+.035;}
  $('countdown').hidden=game.state!=='countdown';{const m=innerWidth<=700;$('thumb-hint').hidden=!(m&&(game.state==='countdown'||(game.state==='play'&&game.time<6)));$('countdown').querySelector('span').textContent=m?'画面の下をなぞると、マグがうごく':'マグをうごかして、うけとめて！';}$('countdown').querySelector('b').textContent=Math.max(1,Math.ceil(game.countdown));
  $('score').textContent=game.caught*.5;$('spill').textContent=`${game.spilled*.5} ml`;$('seabar').style.width=Math.min(100,game.spilled/600*100)+'%';$('pat-line').textContent=`${PATTERNS[game.pattern|0].name}　/　ベスト ${bests[game.pattern|0]} ml`;$('depth').textContent=`海面 +${(game.spilled*.125).toFixed(1)} cm`;$('time').textContent=Math.ceil(Math.max(0,30-game.time));$('timebar').style.width=`${(1-game.time/30)*100}%`;$('phase').textContent=game.state==='drain'?'最後のひとしずく':stages[game.stage];$('wind').textContent=`エアコン：${game.stage===0?'おだやか':game.wind.x>0?'右むきの風 →':'← 左むきの風'}`;
  $('caption').hidden=['title','result'].includes(game.state);
}
let last=performance.now(),acc=0;
function frame(now){const elapsed=Math.min((now-last)/1000,.1);last=now;acc+=elapsed;while(acc>=1/120){update(1/120);acc-=1/120;}renderer.render(scene,camera);requestAnimationFrame(frame);}
syncScreen();resize();requestAnimationFrame(frame);
if(new URLSearchParams(location.search).has('debug'))window.__dbg={get scene(){return scene;},get seaMesh(){return sea;},get cam(){return camera;},get state(){return {phase:game.state,paused,time:game.time,stage:game.stage,endingTime:game.endingTime,mug:{...game.mug},source:{...game.source},active:game.particles.filter(p=>p.active).length};},setInput(x,z){if(Number.isFinite(x)&&Number.isFinite(z)){game.target.x=clamp(x,-3,3);game.target.z=clamp(z,-1.8,2.8);}},skipToEnd(){if(!['play','countdown','drain'].includes(game.state))return;paused=false;let limit=5000;while(game.state!=='result'&&limit-->0){game.step(1/120);if(game.waiting)proceed();}syncScreen();},advance(seconds){for(let i=0;i<Math.min(45,seconds)*120;i++)update(1/120);},previewEnding(spill){game.reset();game.caught=600-clamp(spill*2,0,600);game.spilled=600-game.caught;game.emitted=600;game.time=30;game.state='ending';game.endingTime=0;paused=false;impactPlayed=false;resetDialogue();},getScore:()=>game.getScore(),start};
