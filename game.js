import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js';

const canvas = document.querySelector('#world');
const renderer = new THREE.WebGLRenderer({canvas, antialias:true, powerPreference:'high-performance'});
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.7));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.18;
const scene = new THREE.Scene();
scene.background = new THREE.Color('#080b0d');
scene.fog = new THREE.FogExp2('#111719', .027);
const camera = new THREE.PerspectiveCamera(76, innerWidth/innerHeight, .08, 100);
const player = new THREE.Group(); scene.add(player);
player.position.set(0,0,24);
let yaw=0, pitch=0, gameStarted=false, paused=false, ended=false, hidden=false;
let flashlightOn=true, battery=82, stamina=100, isCrouching=false, isSprinting=false, verticalVelocity=0, onGround=true;
let threatLevel=0, monsterMode='roam', lastNotice=0, gameSeconds=0, timeOfDay=0;
const keys={}, interactables=[], colliders=[], hideSpots=[], lights=[], doors={}, inventory={key:false,fuse:false,pass:false};
let activeTarget=null, monster=null;
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const mat=(color,roughness=.8,metalness=0)=>new THREE.MeshStandardMaterial({color,roughness,metalness});
const darkConcrete=mat('#262b2b'), creamWall=mat('#5b5b50'), paleWall=mat('#77776b'), blackMetal=mat('#171d1e',.46,.45), brass=mat('#927750',.36,.72), tileMat=mat('#555a56',.31,.12), dirtyTile=mat('#3d4441',.4,.08), wood=mat('#46392d',.62), glass=new THREE.MeshPhysicalMaterial({color:'#81928c',roughness:.13,metalness:.12,transparent:true,opacity:.3}), redMat=mat('#8f3328',.38), cloth=mat('#292e31',.9), skin=mat('#8a796b',.8), coat=mat('#232726',.88);
function addBox(parent,x,y,z,w,h,d,material,cast=true,receive=true){const m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),material);m.position.set(x,y,z);m.castShadow=cast;m.receiveShadow=receive;parent.add(m);return m;}
function addCylinder(parent,x,y,z,r1,r2,h,material,segments=12){const m=new THREE.Mesh(new THREE.CylinderGeometry(r1,r2,h,segments),material);m.position.set(x,y,z);m.castShadow=true;parent.add(m);return m;}
function addLight(x,y,z,color,intensity,distance,angle=Math.PI/3){const l=new THREE.PointLight(color,intensity,distance,2);l.position.set(x,y,z);scene.add(l);lights.push(l);return l;}
function makeFloorTexture(){const c=document.createElement('canvas');c.width=c.height=512;const ctx=c.getContext('2d');ctx.fillStyle='#656963';ctx.fillRect(0,0,512,512);for(let y=0;y<512;y+=64)for(let x=0;x<512;x+=64){ctx.fillStyle=((x+y)/64)%2?'#666b65':'#5d625d';ctx.fillRect(x+1,y+1,62,62);ctx.strokeStyle='rgba(18,24,22,.52)';ctx.lineWidth=2;ctx.strokeRect(x+1,y+1,62,62);ctx.fillStyle='rgba(218,210,185,.035)';ctx.fillRect(x+5,y+5,54,2);}for(let i=0;i<650;i++){ctx.fillStyle=`rgba(22,25,22,${Math.random()*.2})`;ctx.fillRect(Math.random()*512,Math.random()*512,Math.random()*12+1,Math.random()*2+1);}const t=new THREE.CanvasTexture(c);t.wrapS=t.wrapT=THREE.RepeatWrapping;t.repeat.set(4,10);t.colorSpace=THREE.SRGBColorSpace;return t;}
const floorMaterial=new THREE.MeshStandardMaterial({map:makeFloorTexture(),roughness:.28,metalness:.16});
function addRect(parent,x,y,z,w,h,d,m){return addBox(parent,x,y,z,w,h,d,m);}
function buildMall(){
  // Vast, low-ceilinged concourse
  addBox(scene,0,-.25,-7,34,.5,78,floorMaterial,false,true);
  addBox(scene,0,6.45,-7,34,.4,78,darkConcrete,false,true);
  addBox(scene,-17,3.15,-7,.55,6.3,78,creamWall,false,true);
  addBox(scene,17,3.15,-7,.55,6.3,78,creamWall,false,true);
  // upper wall bands and grimy pilasters
  for(let z=-44;z<31;z+=8){for(const x of [-16.6,16.6]){addBox(scene,x,3.2,z,.8,6.3,1.2,paleWall);addBox(scene,x,6.48,z,.95,.28,1.45,blackMetal);} }
  // Storefronts with recessed dark windows, signage and display plinths
  const shops=[['LUCENT JEWELRY',-13,5,-2],['MIRROR & MOSS',13,5,-10],['NORTHSTAR BOOKS',-13,5,-15],['HOLLOWAY',13,5,-25],['KITE / CO.',-13,5,-33],['FOOD HALL',13,5,-40],['SECURITY',-10,4,-20],['MAINTENANCE',10,4,-31]];
  shops.forEach(([label,x,h,z],idx)=>{
    const side=x<0?-1:1, cx=x;
    addBox(scene,cx,2.15,z,5.2,4.3,.45,blackMetal);
    addBox(scene,cx,2.05,z+(side*.27),4.65,3.15,.11,glass,false,true);
    addBox(scene,cx,4.68,z,5.5,.6,.75,idx%3===0?redMat:mat('#25302d'));
    addBox(scene,cx,4.68,z+side*.42,4.95,.04,.04,mat('#b5a277',.34,.15));
    const signCanvas=document.createElement('canvas');signCanvas.width=512;signCanvas.height=96;const sx=signCanvas.getContext('2d');sx.fillStyle='#1d2523';sx.fillRect(0,0,512,96);sx.fillStyle=idx%3===0?'#d9c8a5':'#c3c5b9';sx.font='600 42px sans-serif';sx.textAlign='center';sx.fillText(label,256,62);const st=new THREE.CanvasTexture(signCanvas);st.colorSpace=THREE.SRGBColorSpace;const sign=addBox(scene,cx,4.67,z+side*.4,4.6,.45,.035,new THREE.MeshBasicMaterial({map:st}));sign.castShadow=false;
    addBox(scene,cx,1.25,z+side*.72,3.8,.22,.7,wood);for(let i=0;i<3;i++)addBox(scene,cx-1.2+i*1.2,.7,z+side*.7,.12,1,.12,blackMetal);
    // mannequin silhouettes inside dead storefronts
    if(idx<6){for(let n=0;n<2;n++){const mx=cx+(n-.5)*1.35;addCylinder(scene,mx,.8,z,.25,.32,1.5,cloth);addCylinder(scene,mx,1.72,z,.19,.19,.38,skin,10);addBox(scene,mx,2.4,z,.72,.11,.3,cloth);}}
  });
  // Structural columns and dirty ceiling light troughs
  for(let z=29;z>-45;z-=9){for(const x of [-8.4,8.4]){addBox(scene,x,3.05,z,.85,6.1,.9,creamWall);addBox(scene,x,6.14,z,.98,.16,1.05,mat('#323936'));addBox(scene,x,5.95,z,.36,.04,.42,mat('#837f69'));}}
  for(let z=27;z>-47;z-=8){for(const x of [-4.2,4.2]){const housing=addBox(scene,x,6.13,z,2.7,.16,1.1,blackMetal);const lamp=addBox(scene,x,6.035,z,2.2,.025,.74,new THREE.MeshBasicMaterial({color:'#c5c4a9'}));lamp.castShadow=false;const l=addLight(x,5.75,z,0xc5c3a6,2.1,12);l.position.y=5.7;}}
  // Mall directory kiosk and central benches/planters
  addBox(scene,-4.2,1.55,13,.22,3.1,.28,blackMetal);addBox(scene,-4.2,3.1,13,.75,.92,.16,mat('#26302e',.4));addBox(scene,-4.2,3.1,12.88,.6,.76,.025,mat('#8f9c8e',.28));
  for(const z of [9,-1,-12,-24]){addBox(scene,4.2,.52,z,3.8,.85,.85,wood);addBox(scene,4.2,.98,z,4,.09,1.04,brass);for(const x of [2.7,5.7])addBox(scene,x,.23,z,.13,.48,.13,blackMetal);}
  for(const z of [5,-6,-18,-30]){addBox(scene,-5,.38,z,1.3,.7,1.4,mat('#343b34'));for(let i=0;i<5;i++){const b=addCylinder(scene,-5+(Math.random()-.5)*.8,.8+Math.random()*.55,z+(Math.random()-.5)*.8,.1,.18,.9,mat(i%2?'#29362c':'#3a4536'),7);b.rotation.z=(Math.random()-.5)*.5;}}
  // scattered debris / signs / ceiling wires
  for(let i=0;i<24;i++){const x=(Math.random()-.5)*13,z=22-Math.random()*64;const paper=addBox(scene,x,.017,z,.25+Math.random()*.35,.012,.2+Math.random()*.3,mat(i%2?'#777266':'#333a36'));paper.rotation.y=Math.random()*Math.PI;}
  addBox(scene,0,5.95,-4,5,.22,.13,mat('#262b29'));addBox(scene,0,5.82,-4,4.5,.04,.08,mat('#a04337'));
  // Closed stores and corridor ending wall
  addBox(scene,0,3.2,-46,34,6.4,.7,creamWall);
  addEmergencyExit(-39);
  buildSecureDoors();
  buildDecor();
}
function addEmergencyExit(z){
 const frame=addBox(scene,0,2.55,z,5.6,5.1,.55,blackMetal);addBox(scene,0,2.45,z-.33,4.45,4.65,.16,mat('#26302d'));addBox(scene,0,4.9,z-.44,2.5,.4,.12,mat('#8d2920'));addBox(scene,0,4.9,z-.52,2.1,.16,.025,new THREE.MeshBasicMaterial({color:'#df604b'}));
 addBox(scene,-9.05,3.1,z,13.9,6.2,.65,creamWall);addBox(scene,9.05,3.1,z,13.9,6.2,.65,creamWall);
 const d=addBox(scene,0,3.05,z-.47,5.25,5.9,.22,mat('#303936',.42));d.userData.kind='exitdoor';doors.exit={mesh:d,open:false,z,x:0,needs:'pass'};
 addBox(scene,-2.75,3.1,z-.45,.18,6.1,.2,brass);addBox(scene,2.75,3.1,z-.45,.18,6.1,.2,brass);
 const txt=addSign('EMERGENCY EXIT',0,5.27,z-.4);txt.scale.set(2.6,.37,1);
}
function addSign(text,x,y,z){const c=document.createElement('canvas');c.width=512;c.height=96;let ctx=c.getContext('2d');ctx.fillStyle='#1d2523';ctx.fillRect(0,0,512,96);ctx.fillStyle='#d0c9ad';ctx.font='600 38px sans-serif';ctx.textAlign='center';ctx.fillText(text,256,62);const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;let m=addBox(scene,x,y,z,3,.5,.04,new THREE.MeshBasicMaterial({map:t}));m.castShadow=false;return m;}
function buildSecureDoors(){
 const specs=[{id:'security',z:-8.7,x:0,need:'key',w:3.6},{id:'maintenance',z:-23.4,x:0,need:'fuse',w:3.6}];
 for(const s of specs){
  addBox(scene,-9.05,3.1,s.z,13.9,6.2,.65,creamWall);addBox(scene,9.05,3.1,s.z,13.9,6.2,.65,creamWall);
  const door=addBox(scene,s.x,3.05,s.z,s.w,5.9,.28,mat('#323a37',.38,.25));door.userData.kind='door';door.userData.id=s.id;
  addBox(scene,s.x-s.w/2-.14,3.1,s.z,.24,6.1,.42,brass);addBox(scene,s.x+s.w/2+.14,3.1,s.z,.24,6.1,.42,brass);
  addBox(scene,s.x,5.9,s.z,.34,.17,.15,redMat);addBox(scene,s.x+s.w/2-.36,3.1,s.z-.19,.12,.48,.12,brass);
  const sign=addSign(s.id==='security'?'SECURITY OFFICE':'MAINTENANCE',s.x,5.55,s.z-.25);sign.scale.set(2.2,.34,1);
  doors[s.id]={mesh:door,open:false,z:s.z,x:s.x,need:s.need,baseX:s.x};
 }
}
function buildDecor(){
 // Ticket kiosk / counter where the first key is waiting
 addBox(scene,-9,.9,1.7,4,.18,1.3,wood);for(const x of [-10.6,-7.4])addBox(scene,x,.46,1.7,.13,.9,.13,blackMetal);
 addBox(scene,-9,1.8,1.05,3.2,1.55,.18,mat('#303a36'));addBox(scene,-9,1.82,.94,2.9,1.25,.02,mat('#67756a',.35));
 addSign('INFORMATION',-9,2.9,.85).scale.set(1.6,.28,1);
 // Security office interior - desks, monitors, CCTV wall
 addBox(scene,-13.8,.72,-13.1,3.8,.18,1.3,wood);for(const x of [-15.2,-12.4])addBox(scene,x,.36,-13.1,.13,.72,.13,blackMetal);
 for(let i=0;i<3;i++){addBox(scene,-14.8+i*1.05,1.2,-13.3,.75,.62,.08,blackMetal);addBox(scene,-14.8+i*1.05,1.22,-13.245,.62,.45,.02,new THREE.MeshBasicMaterial({color:i===1?'#565a4b':'#202a27'}));}
 addBox(scene,-14.5,2.5,-16.25,3.4,1.7,.12,blackMetal);for(let i=0;i<4;i++)addBox(scene,-15.65+(i%2)*1.2,2.58-Math.floor(i/2)*.7,-16.17,1.03,.55,.025,mat(i===2?'#45584d':'#192320'));
 // Maintenance room crates, breaker cabinet and wires
 addBox(scene,13.3,1.1,-27.3,2.8,2.2,1.4,mat('#4a4537'));for(let i=0;i<3;i++)addBox(scene,12.4+i*.7,2.6,-29.2,.62,1.4,.08,mat('#303a36'));
 addBox(scene,15.2,2.2,-33,1.1,3.8,.4,blackMetal);for(let i=0;i<4;i++){addBox(scene,15.2,3.45-i*.7,-32.76,.75,.04,.035,brass);addBox(scene,15.2,3.25-i*.7,-32.75,.12,.12,.035,mat(i===1?'#c44632':'#a99466'));}
 // A few dropped shopping carts
 for(const [x,z] of [[2,17],[-2,-3],[1,-19]]){const cart=addBox(scene,x,.65,z,.8,.55,1,blackMetal);cart.rotation.y=.2;for(const dx of [-.4,.4])for(const dz of [-.38,.38])addCylinder(scene,x+dx,.12,z+dz,.09,.09,.06,mat('#111514'),10);}
}
function addPropItem(type,x,y,z){const group=new THREE.Group();group.position.set(x,y,z);scene.add(group);let core;if(type==='key'){core=addCylinder(group,0,0,0,.16,.16,.045,brass,16);core.rotation.x=Math.PI/2;addBox(group,.21,0,0,.36,.06,.06,brass);addBox(group,.34,-.07,0,.06,.14,.06,brass);addBox(group,.42,.035,0,.07,.07,.06,brass);}else if(type==='fuse'){core=addCylinder(group,0,0,0,.09,.09,.48,mat('#e0d6b6',.3,.4),12);core.rotation.z=Math.PI/2;addCylinder(group,-.25,0,0,.11,.11,.06,brass,12).rotation.z=Math.PI/2;addCylinder(group,.25,0,0,.11,.11,.06,brass,12).rotation.z=Math.PI/2;}else{addBox(group,0,0,0,.42,.06,.3,mat('#c4b892',.46));addBox(group,0,.04,0,.27,.012,.18,redMat);}
 const halo=new THREE.PointLight(type==='pass'?0xd8c181:0xb98d54,.72,3);halo.position.y=.18;group.add(halo);const item={type,group,baseY:y,phase:Math.random()*6,active:true};interactables.push(item);return item;}

function buildHideSpots(){
 for(const [x,z,rot] of [[-14,10,0],[14,1,Math.PI],[14,-15,Math.PI],[-14,-29,0]]){
  const cabinet=new THREE.Group();cabinet.position.set(x,0,z);cabinet.rotation.y=rot;scene.add(cabinet);
  addBox(cabinet,0,1.28,0,1.9,2.56,.9,mat('#252b29',.42,.3));
  for(const dx of [-.45,.45]){const door=addBox(cabinet,dx,1.3,.49,.84,2.38,.08,mat('#343c38',.43,.26));addBox(cabinet,dx+.3,1.3,.55,.035,.3,.045,brass);}
  addBox(cabinet,0,2.62,0,2,.12,1,blackMetal);
  hideSpots.push({position:new THREE.Vector3(x,0,z),group:cabinet});
 }
}

function buildPlayer(){
 // First-person body is deliberately visible when looking down
 const body=new THREE.Group();player.add(body);body.position.y=0;
 addBox(body,0,1.05,0,.53,.83,.3,coat);
 addBox(body,0,.79,-.012,.52,.22,.31,mat('#24282a'));
 for(const side of [-1,1]){const leg=addBox(body,side*.16,.37,0,.21,.72,.25,mat('#242629'));leg.position.z=.015;addBox(body,side*.16,.075,-.13,.22,.13,.44,mat('#15191a'));}
 const neck=addCylinder(body,0,1.57,0,.11,.11,.2,skin,10);neck.rotation.x=Math.PI/2;
 // sleeves and hands live in view space, framing the flashlight
 const viewArms=new THREE.Group();camera.add(viewArms);viewArms.position.set(0,0,0);
 for(const side of [-1,1]){const sleeve=addBox(viewArms,side*.31,-.37,-.57,.19,.58,.21,coat);sleeve.rotation.z=side*.22;sleeve.rotation.x=-.2;const cuff=addBox(viewArms,side*.31,-.58,-.61,.2,.1,.22,mat('#4d4941'));cuff.rotation.z=side*.22;const hand=addBox(viewArms,side*.31,-.69,-.65,.16,.18,.17,skin);hand.rotation.z=side*.18;}
 const flashlight=addCylinder(viewArms,.32,-.54,-.77,.055,.075,.37,blackMetal,12);flashlight.rotation.x=Math.PI/2;flashlight.rotation.z=-.12;
 const flashlightEnd=addCylinder(viewArms,.32,-.54,-.96,.09,.09,.08,brass,12);flashlightEnd.rotation.x=Math.PI/2;
 const spot=new THREE.SpotLight(0xe6dfc6,38,26,Math.PI/7,.48,1.25);camera.add(spot);spot.position.set(.3,-.48,-.78);spot.target.position.set(.1,-.4,-8);camera.add(spot.target);spot.castShadow=true;const fill=new THREE.PointLight(0xe2dec7,.25,4);camera.add(fill);fill.position.set(.28,-.48,-.95);player.userData={spot,fill,viewArms};
}

function buildMonster(){
 const root=new THREE.Group();scene.add(root);root.position.set(0,0,-18);
 const flesh=new THREE.MeshStandardMaterial({color:'#101514',roughness:.97});const robe=mat('#151a19',.95);const bone=mat('#777265',.75);const eye=new THREE.MeshStandardMaterial({color:'#d34631',emissive:'#ab190d',emissiveIntensity:4,roughness:.2});
 const torso=addBox(root,0,2.05,0,.9,1.9,.52,robe);torso.rotation.z=.04;
 const chest=addBox(root,0,2.22,-.26,.56,1.3,.16,flesh);chest.rotation.z=-.03;
 const head=addBox(root,.03,3.35,-.02,.47,.67,.48,flesh);head.rotation.z=-.1;
 const jaw=addBox(root,.04,3.04,-.29,.34,.19,.12,bone);jaw.rotation.z=.08;
 for(const side of [-1,1]){const socket=addBox(root,side*.13,3.43,-.269,.09,.075,.035,eye);socket.rotation.z=-.12;
  const arm=addBox(root,side*.61,1.95,-.03,.25,1.75,.28,robe);arm.rotation.z=side*.21;
  const elbow=addBox(root,side*.78,1.15,-.09,.21,.85,.2,flesh);elbow.rotation.z=side*.25;
  for(let f=0;f<3;f++){const claw=addBox(root,side*.8+(f-1)*.09,.69,-.15,.045,.38,.055,bone);claw.rotation.z=.18;}
  const thigh=addBox(root,side*.22,.77,.015,.3,1.02,.34,robe);thigh.rotation.z=-side*.04;
  addBox(root,side*.24,.13,-.13,.32,.24,.6,blackMetal);
 }
 // torn strips trail behind its legs
 for(let i=0;i<4;i++){const strip=addBox(root,(i-1.5)*.14,1.5,.28,.12,1.6,.07,robe);strip.rotation.z=(i-1.5)*.16;}
 root.userData={roamPoints:[new THREE.Vector3(0,0,-18),new THREE.Vector3(5,0,-3),new THREE.Vector3(-4,0,-19),new THREE.Vector3(0,0,-34)],roamIndex:0,phase:0};return root;
}

function setupWorld(){
 buildMall();buildHideSpots();buildPlayer();
 addPropItem('key',-9,1.18,1.7);
 addPropItem('fuse',-14.1,1.15,-13.1);
 addPropItem('pass',13.5,1.3,-27.3);
 monster=buildMonster();
 // Subtle red spill in dead retail corners and cold exit sign
 for(const [x,z] of [[-14,-3],[13,-12],[-14,-32],[13,-41]]){const l=addLight(x,3.8,z,0x943d2b,.46,8);}
 const exitGlow=new THREE.PointLight(0xd44930,1.4,9);exitGlow.position.set(0,4.6,-39);scene.add(exitGlow);
 scene.add(new THREE.HemisphereLight(0x88908b,0x171a18,.52));const ambient=new THREE.AmbientLight(0xa2a79d,.22);scene.add(ambient);
}
setupWorld();

const $=s=>document.querySelector(s);
const hud=$('#hud'),titleScreen=$('#title-screen'),pauseScreen=$('#pause-screen'),endScreen=$('#end-screen');
const noticeEl=$('#notice'),promptEl=$('#prompt'),promptText=$('#prompt-text');
function notify(text,duration=2500){noticeEl.textContent=text;noticeEl.classList.remove('hidden');lastNotice=performance.now()+duration;}
function updateObjective(){
 let text='';
 if(!inventory.key)text='Find the Security Office Key';
 else if(!doors.security.open)text='Unlock the Security Office';
 else if(!inventory.fuse)text='Find a replacement fuse';
 else if(!doors.maintenance.open)text='Restore access to Maintenance';
 else if(!inventory.pass)text='Find the Emergency Exit Pass';
 else if(!doors.exit.open)text='Unlock the emergency exit';
 else text='Get out. Now.';
 $('#objective').textContent=text;
 const count=Number(inventory.key)+Number(inventory.fuse)+Number(inventory.pass);
 $('#progress-label').textContent=`${count} / 3 ITEMS`;
 $('#progress-fill').style.width=`${count/3*100}%`;
 for(const item of ['key','fuse','pass'])$('#chip-'+item).classList.toggle('collected',inventory[item]);
}
function startGame(){if(ended)return;gameStarted=true;paused=false;titleScreen.classList.add('hidden');pauseScreen.classList.add('hidden');endScreen.classList.add('hidden');hud.classList.remove('hidden');$('#look-hint').classList.remove('hidden');canvas.requestPointerLock?.();updateObjective();initAudio();}
function pauseGame(){if(!gameStarted||ended)return;paused=true;pauseScreen.classList.remove('hidden');document.exitPointerLock?.();}
function resumeGame(){paused=false;pauseScreen.classList.add('hidden');canvas.requestPointerLock?.();}
function finishGame(won){ended=true;paused=true;document.exitPointerLock?.();hud.classList.add('hidden');$('#end-eyebrow').textContent=won?'CASE CLOSED':'CASE FILE 07—19';$('#end-title').textContent=won?'YOU MADE IT OUT.':'IT FOUND YOU.';$('#end-copy').textContent=won?'Somewhere behind you, something is still walking.':'The mall keeps what it catches. Try another way.';endScreen.classList.remove('hidden');}
$('#start-button').addEventListener('click',startGame);$('#resume-button').addEventListener('click',resumeGame);$('#restart-button').addEventListener('click',()=>location.reload());$('#pause-button').addEventListener('click',pauseGame);
document.addEventListener('pointerlockchange',()=>{if(document.pointerLockElement===canvas){$('#look-hint').classList.add('hidden');if(paused)resumeGame();}else if(gameStarted&&!paused&&!ended&&!('ontouchstart'in window)){pauseGame();}});
canvas.addEventListener('click',()=>{if(gameStarted&&!paused&&!ended&&!('ontouchstart'in window))canvas.requestPointerLock?.();});
document.addEventListener('mousemove',e=>{if(document.pointerLockElement!==canvas||paused)return;yaw-=e.movementX*.0021;pitch=clamp(pitch-e.movementY*.0018,-1.35,1.3);});
document.addEventListener('keydown',e=>{keys[e.code]=true;if(['Space','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.code))e.preventDefault();if(e.repeat)return;if(e.code==='KeyE'||e.code==='Enter')interact();if(e.code==='KeyF')toggleFlashlight();if(e.code==='Escape'&&gameStarted&&!paused)pauseGame();if(e.code==='ControlLeft'||e.code==='ControlRight')isCrouching=true;if(e.code==='Space'&&onGround&&!isCrouching){verticalVelocity=5.1;onGround=false;}});
document.addEventListener('keyup',e=>{keys[e.code]=false;if(e.code==='ControlLeft'||e.code==='ControlRight')isCrouching=false;});
function toggleFlashlight(){if(!gameStarted||paused)return;if(battery<=0){notify('FLASHLIGHT BATTERY IS DEAD');return;}flashlightOn=!flashlightOn;player.userData.spot.visible=flashlightOn;player.userData.fill.visible=flashlightOn;notify(flashlightOn?'FLASHLIGHT ON':'FLASHLIGHT OFF',1100);}
function getNearestInteraction(){let best=null,bestD=3.05;const p=player.position;
 for(const item of interactables){if(!item.active)continue;const d=p.distanceTo(item.group.position);if(d<bestD){best=item;bestD=d;}}
 for(const [id,door] of Object.entries(doors)){if(door.open)continue;const d=Math.hypot(p.x-door.x,p.z-door.z);if(d<bestD){best={kind:'door',id,data:door};bestD=d;}}
 for(const spot of hideSpots){const d=Math.hypot(p.x-spot.position.x,p.z-spot.position.z);if(d<bestD){best={kind:'hide',spot};bestD=d;}}
 return best;
}
function interact(){if(!gameStarted||paused||ended)return;const target=getNearestInteraction();if(!target){notify('NOTHING WITHIN REACH',900);return;}
 if(target.type){const kind=target.type;target.active=false;target.group.visible=false;inventory[kind]=true;updateObjective();const names={key:'SECURITY OFFICE KEY',fuse:'SPARE FUSE',pass:'EMERGENCY EXIT PASS'};notify(`${names[kind]} ACQUIRED`);return;}
 if(target.kind==='hide'){hidden=!hidden;$('#hide-indicator').classList.toggle('hidden',!hidden);if(hidden){player.position.set(target.spot.position.x+(target.spot.position.x>0?-.1:.1),0,target.spot.position.z);notify('YOU TUCK YOURSELF INTO THE CABINET',1300);}else{isCrouching=false;notify('YOU STEP BACK INTO THE DARK',1300);}return;}
 const d=target.data;
 if(target.id==='exit'){if(!inventory.pass){notify('EMERGENCY EXIT — PASS REQUIRED');return;}d.open=true;notify('EXIT RELEASED. MOVE!');updateObjective();return;}
 if(!inventory[d.need]){notify(target.id==='security'?'SECURITY OFFICE — KEY REQUIRED':'MAINTENANCE — POWER FUSE REQUIRED');return;}
 d.open=true;notify(target.id==='security'?'SECURITY OFFICE UNLOCKED':'MAINTENANCE DOOR UNLOCKED');updateObjective();
}
$('#touch-interact').addEventListener('pointerdown',e=>{e.preventDefault();interact();});
$('#touch-controls').querySelectorAll('[data-move]').forEach(btn=>{const code={forward:'KeyW',back:'KeyS',left:'KeyA',right:'KeyD'}[btn.dataset.move];btn.addEventListener('pointerdown',e=>{e.preventDefault();keys[code]=true;btn.setPointerCapture?.(e.pointerId);});for(const ev of ['pointerup','pointercancel','lostpointercapture'])btn.addEventListener(ev,()=>keys[code]=false);});
$('#touch-controls').querySelectorAll('[data-action]').forEach(btn=>{const action=btn.dataset.action;btn.addEventListener('pointerdown',e=>{e.preventDefault();if(action==='flashlight')toggleFlashlight();else if(action==='jump'){if(onGround){verticalVelocity=5.1;onGround=false;}}else if(action==='crouch'){isCrouching=!isCrouching;}else if(action==='sprint'){isSprinting=true;}});if(action==='sprint')for(const ev of ['pointerup','pointercancel','lostpointercapture'])btn.addEventListener(ev,()=>isSprinting=false);});
let touchLook=null;canvas.addEventListener('pointerdown',e=>{if(e.pointerType==='touch'&&gameStarted&&!paused){touchLook={id:e.pointerId,x:e.clientX,y:e.clientY};canvas.setPointerCapture(e.pointerId);}});canvas.addEventListener('pointermove',e=>{if(touchLook&&touchLook.id===e.pointerId){yaw-=(e.clientX-touchLook.x)*.008;pitch=clamp(pitch-(e.clientY-touchLook.y)*.006,-1.35,1.3);touchLook.x=e.clientX;touchLook.y=e.clientY;}});canvas.addEventListener('pointerup',()=>touchLook=null);canvas.addEventListener('pointercancel',()=>touchLook=null);
function initAudio(){if(window.audioStarted)return;window.audioStarted=true;try{const ctx=new AudioContext(),master=ctx.createGain();master.gain.value=.12;master.connect(ctx.destination);const osc=ctx.createOscillator(),low=ctx.createBiquadFilter(),gain=ctx.createGain();osc.type='sawtooth';osc.frequency.value=39;low.type='lowpass';low.frequency.value=120;gain.gain.value=.2;osc.connect(low);low.connect(gain);gain.connect(master);osc.start();window.audioCtx=ctx;window.ambience={master,osc,gain};}catch{}}
updateObjective();

