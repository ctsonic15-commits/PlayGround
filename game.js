import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.161.0/build/three.module.js';

const canvas = document.querySelector('#game');
const renderer = new THREE.WebGLRenderer({canvas, antialias:true, powerPreference:'high-performance'});
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.7));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.02;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0b1110);
scene.fog = new THREE.FogExp2(0x0d1513, .013);

// Cinematic abandoned-mall atmosphere.
renderer.outputEncoding = THREE.SRGBColorSpace;
renderer.shadowMap.autoUpdate = true;

const camera = new THREE.PerspectiveCamera(76, innerWidth/innerHeight, .08, 100);
camera.rotation.order = 'YXZ';
const player = new THREE.Group();
player.position.set(0, 0, 27);
scene.add(player);
player.add(camera);
camera.position.set(0, 1.65, 0);
const clock = new THREE.Clock();
const raycaster = new THREE.Raycaster();
const colliders = [];
const targets = [];
const gates = [];
const hidingSpots = [];
const lamps = [];
let yaw = 0, pitch = 0, started = false, paused = false, dead = false;
let velocityY = 0, grounded = true, crouching = false, sprinting = false;
let flashlightOn = true, battery = 100, noise = 0, monsterAlert = false, alertTimer = 0;
let footsteps = 0, toastTimer = 0, threatLevel = 0, elapsed = 0;
const keys = Object.create(null);
const mobile = matchMedia('(pointer: coarse)').matches;
const progress = {key:false, fuse:false, cutters:false, exitKey:false};

const mat = (color, roughness=.8, metalness=0) => new THREE.MeshStandardMaterial({color, roughness, metalness});
const mats = {
  wall:mat(0x454744), dark:mat(0x252b29), concrete:mat(0x4b4d49), tile:mat(0x686963,.68), grout:mat(0x313633), brass:mat(0xb09a69,.3,.65), glass:mat(0x243432,.18,.45), black:mat(0x111413), rust:mat(0x59463a), sign:mat(0xa89b7b,.7), cloth:mat(0x262d2b), skin:mat(0x807e70)
};
function box(parent, x,y,z, sx,sy,sz, material, cast=true, receive=true){
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(sx,sy,sz), material);
  mesh.position.set(x,y,z); mesh.castShadow=cast; mesh.receiveShadow=receive; parent.add(mesh); return mesh;
}
function cylinder(parent,x,y,z,rTop,rBottom,h,material,segments=12){
  const mesh=new THREE.Mesh(new THREE.CylinderGeometry(rTop,rBottom,h,segments),material);
  mesh.position.set(x,y,z); mesh.castShadow=true; mesh.receiveShadow=true; parent.add(mesh); return mesh;
}
function makeCanvasTexture(draw,w=512,h=512,repeatX=1,repeatY=1){
  const c=document.createElement('canvas');c.width=w;c.height=h;const ctx=c.getContext('2d');draw(ctx,w,h);
  const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;t.wrapS=t.wrapT=THREE.RepeatWrapping;t.repeat.set(repeatX,repeatY);t.anisotropy=4;return t;
}
const tileTexture=makeCanvasTexture((c,w,h)=>{
  c.fillStyle='#656661';c.fillRect(0,0,w,h);
  for(let i=0;i<22000;i++){const v=55+Math.random()*75;c.fillStyle=`rgba(${v},${v},${v-5},${Math.random()*.16})`;c.fillRect(Math.random()*w,Math.random()*h,Math.random()*7+1,Math.random()*7+1)}
  // Mineral stains and damp tracked paths.
  for(let i=0;i<34;i++){const x=Math.random()*w,y=Math.random()*h,r=12+Math.random()*80;const g=c.createRadialGradient(x,y,2,x,y,r);g.addColorStop(0,'rgba(29,34,31,.28)');g.addColorStop(.5,'rgba(49,53,47,.13)');g.addColorStop(1,'rgba(49,53,47,0)');c.fillStyle=g;c.fillRect(x-r,y-r,r*2,r*2)}
  c.strokeStyle='#303632';c.lineWidth=4;
  for(let x=0;x<=w;x+=64){c.beginPath();c.moveTo(x,0);c.lineTo(x,h);c.stroke()}
  for(let y=0;y<=h;y+=64){c.beginPath();c.moveTo(0,y);c.lineTo(w,y);c.stroke()}
  c.strokeStyle='#99998d';c.lineWidth=1;for(let y=3;y<h;y+=64){c.beginPath();c.moveTo(0,y);c.lineTo(w,y);c.stroke()}
},512,512,5,13);
const tileMat=new THREE.MeshStandardMaterial({map:tileTexture,roughness:.28,metalness:.08});
const wetPatchMat=new THREE.MeshStandardMaterial({color:0x6a7069,roughness:.12,metalness:.12,transparent:true,opacity:.55});
const ceilingMat=mat(0x373c39,.91);
const shadowMat=new THREE.MeshStandardMaterial({color:0x282c29,roughness:.95});

scene.add(new THREE.HemisphereLight(0x7e948c,0x1d1813,.44));
const ambient=new THREE.AmbientLight(0xaeb6ac,.14);scene.add(ambient);
const moon=new THREE.DirectionalLight(0xbad1ca,.38);moon.position.set(-12,18,24);moon.castShadow=true;moon.shadow.mapSize.set(2048,2048);moon.shadow.camera.left=-32;moon.shadow.camera.right=32;moon.shadow.camera.top=40;moon.shadow.camera.bottom=-40;moon.shadow.bias=-.0002;scene.add(moon);

// Dust particles catch the flashlight and fluorescents.
const dustCount=mobile?350:850;
const dustPositions=new Float32Array(dustCount*3);
for(let i=0;i<dustCount;i++){dustPositions[i*3]=(Math.random()-.5)*27;dustPositions[i*3+1]=.25+Math.random()*4.7;dustPositions[i*3+2]=(Math.random()-.5)*67}
const dustGeo=new THREE.BufferGeometry();dustGeo.setAttribute('position',new THREE.BufferAttribute(dustPositions,3));
const dust=new THREE.Points(dustGeo,new THREE.PointsMaterial({color:0xd8d2b7,size:.018,transparent:true,opacity:.36,depthWrite:false,sizeAttenuation:true}));scene.add(dust);

// Soft low fog banks add depth without hiding the route.
for(let i=0;i<10;i++){const z=-31+i*7;const fogBank=new THREE.Mesh(new THREE.PlaneGeometry(18,1.4),new THREE.MeshBasicMaterial({color:0x8fa29b,transparent:true,opacity:.035,depthWrite:false,side:THREE.DoubleSide}));fogBank.position.set((i%2?-1:1)*2,.72,z);fogBank.rotation.x=-Math.PI/2;scene.add(fogBank)}

// Long, abandoned department-store concourse.
box(scene,0,-.28,-1,29,.55,72,tileMat,false,true);
box(scene,0,5.35,-1,29,.35,72,ceilingMat,false,false);
box(scene,-14.35,2.55,-1,.65,5.4,72,mats.wall);
box(scene,14.35,2.55,-1,.65,5.4,72,mats.wall);
box(scene,0,2.6,34,29,5.5,.6,mats.wall);
box(scene,0,2.6,-37,29,5.5,.6,mats.wall);
// Low kickplates, grimy wall bands and broken ceiling coffers.
for(const side of [-1,1]){
  box(scene,side*13.99,.2,-1,.08,.38,69,mat(0x242826));
  box(scene,side*13.98,4.65,-1,.08,.14,69,mat(0x262a27));
  for(let z=-32;z<=29;z+=8){
    box(scene,side*13.94,2.8,z,.14,4.6,.17,mat(0x5a5c55));
    box(scene,side*13.82,2.78,z,.11,4.45,.22,mat(0x343936));
  }
}
// Cracked, faded ceiling panels and intermittent cold fluorescent strips.
for(let z=-33;z<33;z+=4){
  for(let x=-12;x<=12;x+=4){
    box(scene,x,5.12,z,3.82,.09,3.82,mat((Math.random()>.18)?0x494d49:0x252b29,.9),false);
    if(Math.random()>.3){const light=new THREE.PointLight(Math.random()>.78?0xb8caca:0xd1cdb5,Math.random()>.78?1.1:.72,12,2);light.position.set(x,4.83,z);scene.add(light);lamps.push({light,base:light.intensity,seed:Math.random()*10});box(scene,x,4.98,z,2.1,.035,.3,mat(0xb4b6a9,.3),false,false);}
  }
}
// Storefronts line the concourse, their shutters half down and glass clouded.
const shopNames=['MERCY PHARMACY','VANTA / CLOTHING','PHOTO PLANET','FOOD COURT','NORTHSTAR BOOKS','GOLDEN HOUR','ARCADE 88','HOLLOW HOME'];
for(let side of [-1,1]){
  for(let i=0;i<4;i++){
    const z=25-i*16;
    box(scene,side*11.6,2.5,z,4.6,5,11.5,mat(i%2?0x343735:0x3b3d38));
    box(scene,side*11.48,2.23,z,4.25,2.65,8.7,mats.glass,false);
    // tarnished storefront framing
    for(let zz of [z-4.55,z+4.55])box(scene,side*11.48,2.15,zz,4.35,2.85,.16,mat(0x797568,.45,.35));
    box(scene,side*11.48,3.7,z,4.35,.25,9.25,mat(0x77766b,.45,.25));
    box(scene,side*11.47,3.97,z,4.45,.56,.16,mat(0x201f1a));
    const signCanvas=makeCanvasTexture((c,w,h)=>{c.fillStyle='#282a25';c.fillRect(0,0,w,h);c.fillStyle='#b6a783';c.font='bold 33px Arial';c.textAlign='center';c.textBaseline='middle';c.fillText(shopNames[i+(side<0?4:0)],w/2,h/2);},512,80);
    const sign=new THREE.Mesh(new THREE.PlaneGeometry(4.25,.52),new THREE.MeshStandardMaterial({map:signCanvas,emissive:0x181711,emissiveIntensity:.15,roughness:.7}));sign.position.set(side*11.46,3.96,z);sign.rotation.y=side<0?Math.PI:0;scene.add(sign);
    // shadowy shop interiors, shelves, mannequin remnants
    for(let j=0;j<3;j++){
      box(scene,side*11.45+(side<0?1:-1)*(j-1)*1.05,.8,z+(j%2?2:-2),.28,1.65,.4,mat(j===1?0x777367:0x343936));
      cylinder(scene,side*11.45+(side<0?1:-1)*(j-1)*1.05,1.95,z+(j%2?2:-2),.17,.18,.28,mat(0x56564c));
    }
    for(let s=-1;s<=1;s+=2)box(scene,side*11.46,1.2,z+s*3.4,4.25,.07,.07,mat(0x8d8a78,.3,.3));
    if(i%2===0){box(scene,side*11.25,.035,z,3.2,.04,5.5,mat(0x121615),false);}
  }
}
// Structural columns and a handful of readable wayfinding signs.
for(let z=-29;z<=27;z+=14){
 for(let x of [-8.4,8.4]){
  box(scene,x,2.62,z,.65,5.15,.78,mat(0x65665d));box(scene,x,4.8,z,.86,.18,.98,mat(0x292e2b));box(scene,x,.2,z,.82,.28,.96,mat(0x77766b));
 }
}

// Water damage, peeled paint, overgrowth, and damp utility decals.
for(let i=0;i<16;i++){const patch=new THREE.Mesh(new THREE.CircleGeometry(.45+Math.random()*1.15,16),wetPatchMat);patch.rotation.x=-Math.PI/2;patch.position.set((Math.random()-.5)*20,.018,(Math.random()-.5)*54);patch.scale.y=.35+Math.random()*1.1;scene.add(patch)}
for(const side of [-1,1]){for(let i=0;i<12;i++){const z=-30+i*5.2;const stainMat=new THREE.MeshBasicMaterial({color:i%3===0?0x182019:0x29281f,transparent:true,opacity:.23,depthWrite:false});const stain=new THREE.Mesh(new THREE.PlaneGeometry(.75+Math.random()*1.2,1.4+Math.random()*3),stainMat);stain.position.set(side*13.68,1+Math.random()*2.2,z+(Math.random()-.5)*2);stain.rotation.y=side<0?Math.PI/2:-Math.PI/2;scene.add(stain)}}
for(let i=0;i<38;i++){const side=i%2?-13.55:13.55;const vine=new THREE.Mesh(new THREE.CylinderGeometry(.012,.022,.35+Math.random()*1.0,5),new THREE.MeshStandardMaterial({color:0x263629,roughness:.95}));vine.position.set(side+(Math.random()-.5)*.35,4.85-Math.random()*2.5,-31+i*1.7);vine.rotation.z=(side>0?-1:1)*(.05+Math.random()*.12);scene.add(vine)}
function sign(text,x,y,z,rotation=0){
 const tex=makeCanvasTexture((c,w,h)=>{c.fillStyle='#25312e';c.fillRect(0,0,w,h);c.fillStyle='#c7b58c';c.font='bold 27px Arial';c.textAlign='center';c.textBaseline='middle';c.fillText(text,w/2,h/2);},256,64);
 const m=new THREE.Mesh(new THREE.PlaneGeometry(2.5,.58),new THREE.MeshStandardMaterial({map:tex,roughness:.5,emissive:0x17201c,emissiveIntensity:.3}));m.position.set(x,y,z);m.rotation.y=rotation;scene.add(m);
}
sign('EXIT  ←',-4,4.2,5,0);sign('FOOD  ·  ARCADE',4,4.2,5,0);sign('SERVICE CORRIDOR',0,4.4,-17,Math.PI);

// Debris, abandoned seating and store displays make useful dark hiding places.
const benchMat=mat(0x493b30,.9),metalMat=mat(0x393d39,.45,.65);
function addBench(x,z){
  box(scene,x,.58,z,2.2,.16,.58,benchMat);box(scene,x,.86,z,2.2,.13,.12,benchMat);
  for(let dx of [-.82,.82]){box(scene,x+dx,.28,z,.12,.58,.15,metalMat);box(scene,x+dx,.48,z,.17,.09,.75,metalMat)}
  hidingSpots.push({x,z,r:1.25});
}
for(let z of [22,7,-8,-23]){addBench(-5.7,z);addBench(5.7,z+4)}
function addCart(x,z){
 const g=new THREE.Group();g.position.set(x,0,z);scene.add(g);
 for(let dx of [-.55,.55])for(let dz of [-.42,.42]){const w=cylinder(g,dx,.18,dz,.11,.11,.08,metalMat,10);w.rotation.z=Math.PI/2}
 for(let y of [.35,.9]){box(g,0,y,0,1.25,.08,.9,metalMat);box(g,-.62,y+.12,0,.08,.34,.9,metalMat);box(g,.62,y+.12,0,.08,.34,.9,metalMat);box(g,0,y+.12,-.42,1.25,.34,.08,metalMat);box(g,0,y+.12,.42,1.25,.34,.08,metalMat)}
 box(g,0,1.02,0,.5,.24,.48,mat(0x4d5145));hidingSpots.push({x,z,r:1.2});
}
addCart(-9.3,19);addCart(9.2,-3);
for(let i=0;i<18;i++){
 const x=(Math.random()-.5)*20,z=(Math.random()-.5)*58;
 if(Math.abs(x)<7&&Math.random()<.7)continue;
 const paper=new THREE.Mesh(new THREE.PlaneGeometry(.35+Math.random()*.5,.25+Math.random()*.35),mat(0x9a9585));paper.rotation.x=-Math.PI/2;paper.rotation.z=Math.random()*Math.PI;paper.position.set(x,.012,z);scene.add(paper);
}

function addGate(z,label,requires){
 box(scene,-8.35,2.1,z,10.3,4.2,.36,mat(0x454843));box(scene,8.35,2.1,z,10.3,4.2,.36,mat(0x454843));box(scene,0,4.28,z,6.35,.42,.44,mat(0x55584e));
 const group=new THREE.Group();group.position.set(0,0,z);scene.add(group);const shutter=box(group,0,2.05,0,5.35,4.08,.3,mat(0x4f514a));
 for(let y=.3;y<4;y+=.29)box(group,0,y,.17,5.28,.035,.025,mat(0x77766c,.6,.2),false);
 box(group,0,.18,.22,5.25,.25,.2,mat(0x292c29));box(group,3.4,1.05,.12,.48,.72,.18,mat(0x292d29));box(group,3.4,1.05,.23,.19,.35,.03,mat(0x8f8060,.4,.4));
 const indicator=new THREE.PointLight(0xb23427,.6,2);indicator.position.set(3.4,1.35,.5);scene.add(indicator);
 const gate={z,label,requires,group,shutter,indicator,open:false};gates.push(gate);colliders.push({minX:-2.8,maxX:2.8,minZ:z-.24,maxZ:z+.24,gate});targets.push({type:'gate',object:group,x:0,z,gate});sign(label.toUpperCase(),0,4.68,z-.7);return gate;
}
const gate1=addGate(14,'Maintenance access','key'),gate2=addGate(0,'Security office','fuse'),gate3=addGate(-14,'Emergency corridor','cutters');
box(scene,-8,2.5,-30.8,12.4,5,.45,mat(0x3b403b));box(scene,8,2.5,-30.8,12.4,5,.45,mat(0x3b403b));box(scene,0,4.8,-30.8,4,.35,.5,mat(0x55584e));
const exitDoor=box(scene,0,2.25,-30.8,3.85,4.5,.34,mat(0x3e473f));for(let y=.4;y<4.25;y+=.38)box(scene,0,y,-30.59,3.76,.035,.025,mat(0x686c61),false);
box(scene,0,3.2,-30.54,.18,.26,.08,mats.brass);box(scene,2.65,1.2,-30.55,.38,.78,.22,mat(0x343936));box(scene,2.65,1.2,-30.4,.14,.32,.04,mat(0x8e7752,.35,.5));
colliders.push({minX:-1.98,maxX:1.98,minZ:-31.1,maxZ:-30.5,exit:true});targets.push({type:'exit',object:exitDoor,x:0,z:-30.7});sign('EMERGENCY EXIT',0,4.7,-29.95,Math.PI);
const itemDefinitions=[{id:'key',name:'maintenance key',label:'BRASS KEY',x:4.5,z:24,color:0xd5b46e,shape:'key'},{id:'fuse',name:'power fuse',label:'CERAMIC FUSE',x:-8,z:8,color:0x95c6b1,shape:'fuse'},{id:'cutters',name:'bolt cutters',label:'BOLT CUTTERS',x:7.1,z:-6.5,color:0xc47754,shape:'cutters'},{id:'exitKey',name:'exit key',label:'EXIT KEY',x:-7.2,z:-22.5,color:0xdfc47c,shape:'key'}];
const itemMeshes={};
function addItem(d){
 const g=new THREE.Group();g.position.set(d.x,.66,d.z);scene.add(g);const glow=new THREE.PointLight(d.color,.7,3);glow.position.y=.3;g.add(glow);
 if(d.shape==='key'){const ring=new THREE.Mesh(new THREE.TorusGeometry(.18,.045,8,20),new THREE.MeshStandardMaterial({color:d.color,metalness:.85,roughness:.25,emissive:d.color,emissiveIntensity:.15}));ring.rotation.x=Math.PI/2;g.add(ring);box(g,.25,0,0,.48,.06,.07,new THREE.MeshStandardMaterial({color:d.color,metalness:.85,roughness:.25}));for(let i=0;i<2;i++)box(g,.42+i*.13,-.08,0,.05,.14,.07,new THREE.MeshStandardMaterial({color:d.color,metalness:.8,roughness:.25}));}
 else if(d.shape==='fuse'){cylinder(g,0,0,0,.12,.12,.54,new THREE.MeshStandardMaterial({color:0xb6c8b6,metalness:.35,roughness:.27,emissive:0x34483d}));for(let y of [-.21,.21])cylinder(g,0,y,0,.15,.15,.07,mats.brass);}
 else{box(g,-.17,.04,0,.45,.08,.09,new THREE.MeshStandardMaterial({color:d.color,metalness:.65,roughness:.3}));for(let s of [-1,1]){const arm=box(g,s*.18,.18,0,.07,.37,.07,new THREE.MeshStandardMaterial({color:d.color,metalness:.65,roughness:.3}));arm.rotation.z=s*.32}cylinder(g,0,-.12,0,.12,.12,.1,mats.black);}
 targets.push({type:'item',object:g,x:d.x,z:d.z,item:d});itemMeshes[d.id]=g;
}
itemDefinitions.forEach(addItem);function setItemVisible(id,visible){itemMeshes[id].visible=visible}setItemVisible('fuse',false);setItemVisible('cutters',false);setItemVisible('exitKey',false);

// Your sleeves, hands and legs stay in frame so the survivor feels physically present.
const body=new THREE.Group();player.add(body);
box(body,0,-.68,-.16,.48,.68,.3,mat(0x343a37));
box(body,0,-1.03,-.2,.57,.3,.34,mat(0x282c29));
for(const side of [-1,1]){
 const leg=box(body,side*.16,-1.37,-.08,.19,.58,.24,mat(0x262a27));
 box(body,side*.16,-1.67,-.18,.22,.12,.4,mat(0x171a19));
 const sleeve=box(body,side*.43,-.55,-.43,.19,.53,.2,mat(0x4b4b40));sleeve.rotation.z=side*.18;
 const hand=box(body,side*.45,-.83,-.5,.13,.2,.13,mat(0x8d897b));
}
// Hand-held torch, always positioned at the right edge of view.
const torch=new THREE.Group();camera.add(torch);torch.position.set(.31,-.28,-.47);torch.rotation.set(-.12,-.25,-.18);
cylinder(torch,0,0,0,.045,.055,.33,mat(0x202522,.35,.65),12).rotation.x=Math.PI/2;
cylinder(torch,0,0,-.18,.075,.075,.08,mat(0x827d6a,.3,.5),12).rotation.x=Math.PI/2;
const spot=new THREE.SpotLight(0xe3dfc9,52,25,Math.PI/7,.48,1.4);spot.position.set(0,0,-.18);spot.target.position.set(0,-.05,-1);camera.add(spot,spot.target);spot.castShadow=true;spot.shadow.mapSize.set(512,512);
const fill=new THREE.PointLight(0xe5ddc7,.16,2);fill.position.set(0,-.02,-.32);camera.add(fill);

// A too-tall figure in an old uniform, assembled from scuffed, non-reflective shapes.
const monster=new THREE.Group();scene.add(monster);
const monsterMat=new THREE.MeshStandardMaterial({color:0x191d1b,roughness:.97});
const coatMat=new THREE.MeshStandardMaterial({color:0x252825,roughness:1});
const faceMat=new THREE.MeshStandardMaterial({color:0x736d60,roughness:.87});
const eyeMat=new THREE.MeshStandardMaterial({color:0xe1c9a0,emissive:0xffbd72,emissiveIntensity:1.4,roughness:.2});
const mTorso=new THREE.Mesh(new THREE.CapsuleGeometry(.38,1.23,5,8),coatMat);mTorso.position.y=1.8;mTorso.scale.set(.88,1.2,.7);monster.add(mTorso);
const mHead=new THREE.Mesh(new THREE.SphereGeometry(.35,12,10),faceMat);mHead.position.set(0,2.95,0);mHead.scale.set(.8,1.18,.65);monster.add(mHead);
const jaw=new THREE.Mesh(new THREE.BoxGeometry(.29,.23,.25),monsterMat);jaw.position.set(0,2.66,-.12);monster.add(jaw);
for(let s of [-1,1]){
 const eye=new THREE.Mesh(new THREE.SphereGeometry(.052,8,8),eyeMat);eye.position.set(s*.12,3,-.225);monster.add(eye);
 const arm=new THREE.Mesh(new THREE.CapsuleGeometry(.105,.95,4,6),coatMat);arm.position.set(s*.46,1.79,-.02);arm.rotation.z=s*.13;monster.add(arm);
 const hand=new THREE.Mesh(new THREE.SphereGeometry(.12,8,6),faceMat);hand.position.set(s*.52,1.14,-.08);monster.add(hand);
 const leg=new THREE.Mesh(new THREE.CapsuleGeometry(.16,.88,4,6),monsterMat);leg.position.set(s*.19,.58,0);monster.add(leg);
 for(let f=0;f<3;f++){const claw=new THREE.Mesh(new THREE.ConeGeometry(.025,.22,5),mat(0x82765d));claw.position.set(s*.52+(f-1)*.06,1.03,-.12);claw.rotation.x=-Math.PI/2;monster.add(claw)}
}
const collar=box(monster,0,2.39,0,.8,.16,.5,mat(0x454338));
const monsterLight=new THREE.PointLight(0xc3a978,.28,5);monsterLight.position.set(0,2.8,-.35);monster.add(monsterLight);
monster.position.set(8,0,-23);
const roamPoints=[new THREE.Vector3(-9,0,-25),new THREE.Vector3(0,0,-19),new THREE.Vector3(9,0,-12),new THREE.Vector3(0,0,-4),new THREE.Vector3(-9,0,5),new THREE.Vector3(7,0,19),new THREE.Vector3(0,0,27)];
let roamIndex=0, monsterMode='roam', lastKnown=new THREE.Vector3();

const titleScreen=document.querySelector('#title-screen'),pauseScreen=document.querySelector('#pause-screen'),deathScreen=document.querySelector('#death-screen');
const hud=document.querySelector('#hud'),mobileControls=document.querySelector('#mobile-controls');
const objectiveText=document.querySelector('#objective-text'),objectiveCount=document.querySelector('#objective-count'),objectiveProgress=document.querySelector('#objective-progress');
const prompt=document.querySelector('#interact-prompt'),promptText=document.querySelector('#prompt-text'),toast=document.querySelector('#toast');
const statusText=document.querySelector('#status-text'),noiseFill=document.querySelector('#noise-fill'),batteryText=document.querySelector('#battery'),batteryFill=document.querySelector('#battery-fill');
const loading=document.querySelector('#loading');
const objectiveByState=[
 'Find the maintenance key','Unlock maintenance access','Find a ceramic fuse','Unlock the security office','Find the bolt cutters','Cut through emergency access','Find the exit key','Run to the emergency exit'
];
let objectiveStage=0;
function refreshObjective(){
 objectiveText.textContent=objectiveByState[objectiveStage];
 const count=objectiveStage<2?1:objectiveStage<4?2:objectiveStage<6?3:4;
 objectiveCount.textContent=`0${count} / 04`;objectiveProgress.style.width=`${Math.min(100,((objectiveStage%2===0)?(count-1)*25+10:count*25))}%`;
}
refreshObjective();
function showToast(text){toast.textContent=text;toast.classList.add('show');toastTimer=2.5}
let audioContext=null,masterGain=null;
function initAudio(){
 if(audioContext)return;
 audioContext=new (window.AudioContext||window.webkitAudioContext)();masterGain=audioContext.createGain();masterGain.gain.value=.22;masterGain.connect(audioContext.destination);
 const buffer=audioContext.createBuffer(1,audioContext.sampleRate*2,audioContext.sampleRate),data=buffer.getChannelData(0);
 for(let i=0;i<data.length;i++)data[i]=(Math.random()*2-1)*.22;
 const noiseSource=audioContext.createBufferSource();noiseSource.buffer=buffer;noiseSource.loop=true;
 const low=audioContext.createBiquadFilter();low.type='lowpass';low.frequency.value=170;const ambience=audioContext.createGain();ambience.gain.value=.18;noiseSource.connect(low).connect(ambience).connect(masterGain);noiseSource.start();
 const hum=audioContext.createOscillator();hum.type='sine';hum.frequency.value=49;const humGain=audioContext.createGain();humGain.gain.value=.028;hum.connect(humGain).connect(masterGain);hum.start();
}
function beep(frequency=180,duration=.18,type='sine',volume=.08){
 if(!audioContext)return;const osc=audioContext.createOscillator(),gain=audioContext.createGain();osc.type=type;osc.frequency.value=frequency;gain.gain.setValueAtTime(volume,audioContext.currentTime);gain.gain.exponentialRampToValueAtTime(.001,audioContext.currentTime+duration);osc.connect(gain).connect(masterGain);osc.start();osc.stop(audioContext.currentTime+duration);
}
function noiseBurst(duration=.16,volume=.2){
 if(!audioContext)return;const n=audioContext.createBufferSource(),b=audioContext.createBuffer(1,audioContext.sampleRate*duration,audioContext.sampleRate);for(let i=0;i<b.length;i++)b.getChannelData(0)[i]=(Math.random()*2-1)*(1-i/b.length);n.buffer=b;const g=audioContext.createGain();g.gain.value=volume;n.connect(g).connect(masterGain);n.start();
}
function beginGame(){
 if(started&&!dead)return;
 initAudio();audioContext?.resume();started=true;paused=false;dead=false;titleScreen.classList.remove('active');pauseScreen.classList.remove('active');deathScreen.classList.remove('active');hud.classList.remove('hidden');
 if(mobile)mobileControls.classList.remove('hidden');else canvas.requestPointerLock?.();
 renderer.domElement.focus();showToast('THE GATES ARE LOCKED. FIND ANOTHER WAY OUT.');
}
function setPaused(value){if(!started||dead)return;paused=value;pauseScreen.classList.toggle('active',paused);if(paused&&document.pointerLockElement)document.exitPointerLock();else if(!paused&&!mobile)canvas.requestPointerLock?.();}
function resetGame(){
 player.position.set(0,0,27);yaw=0;pitch=0;velocityY=0;grounded=true;crouching=false;sprinting=false;flashlightOn=true;battery=100;noise=0;monsterAlert=false;alertTimer=0;threatLevel=0;objectiveStage=0;for(const k in progress)progress[k]=false;
 gates.forEach(g=>{g.open=false;g.group.position.y=0;g.indicator.color.set(0xb23427);});setItemVisible('key',true);setItemVisible('fuse',false);setItemVisible('cutters',false);setItemVisible('exitKey',false);exitDoor.visible=true;
 monster.position.set(8,0,-23);roamIndex=0;monsterMode='roam';refreshObjective();dead=false;started=false;hud.classList.add('hidden');mobileControls.classList.add('hidden');deathScreen.classList.remove('active');pauseScreen.classList.remove('active');titleScreen.classList.add('active');
}
function doJumpscare(){
 if(dead)return;dead=true;paused=false;noise=1;beep(48,.9,'sawtooth',.35);noiseBurst(.9,.4);if(document.pointerLockElement)document.exitPointerLock();
 monster.position.copy(player.position);monster.position.y=0;monster.position.x+=Math.sin(yaw)*.8;monster.position.z-=Math.cos(yaw)*.8;monster.rotation.y=yaw+Math.PI;
 const overlay=document.querySelector('.danger-flash');overlay.classList.add('active');setTimeout(()=>overlay.classList.remove('active'),1800);setTimeout(()=>{deathScreen.classList.add('active');hud.classList.add('hidden');mobileControls.classList.add('hidden')},650);
}
function collide(x,z){
 if(x<-13.5||x>13.5||z>33||z<-35)return true;
 for(const c of colliders){
  if(c.gate?.open)continue;if(c.exit&&progress.exitKey)continue;
  if(x>c.minX-.35&&x<c.maxX+.35&&z>c.minZ-.38&&z<c.maxZ+.38)return true;
 }
 // The paired storefront fronts leave an open central aisle.
 return false;
}
function nearHiding(x,z){return hidingSpots.some(h=>Math.hypot(x-h.x,z-h.z)<h.r)}
function currentTarget(){
 camera.getWorldDirection(raycaster.ray.direction);raycaster.ray.origin.copy(camera.getWorldPosition(new THREE.Vector3()));
 const valid=targets.filter(t=>t.type==='item'?t.object.visible:t.type==='gate'?!t.gate.open:t.type==='exit'&&!progress.exitKey);
 const meshes=valid.flatMap(t=>t.object.isMesh?[t.object]:t.object.children.filter(c=>c.isMesh));
 const hits=raycaster.intersectObjects(meshes,false);
 if(!hits.length)return null;
 const hit=hits[0];if(hit.distance>3.35)return null;
 for(const t of valid){if(hit.object===t.object||t.object===hit.object.parent||t.object.getObjectById(hit.object.id))return t;}
 return valid.find(t=>Math.hypot(t.x-player.position.x,t.z-player.position.z)<2.1)||null;
}
let aimTarget=null;
function interact(){
 if(!started||paused||dead)return;
 if(!aimTarget){showToast('NOTHING WITHIN REACH');return}
 if(aimTarget.type==='item'){
  const id=aimTarget.item.id;progress[id]=true;aimTarget.object.visible=false;beep(740,.12,'sine',.1);beep(980,.18,'sine',.06);
  if(id==='key'){objectiveStage=1;showToast('MAINTENANCE KEY ACQUIRED');}
  else if(id==='fuse'){objectiveStage=3;showToast('FUSE SECURED. SECURITY OFFICE NEXT.');}
  else if(id==='cutters'){objectiveStage=5;showToast('BOLT CUTTERS ACQUIRED');}
  else{objectiveStage=7;showToast('EXIT KEY FOUND. RUN!');monsterAlert=true;alertTimer=999;monsterMode='hunt';lastKnown.copy(player.position);}
  if(id==='key')gates[0].indicator.color.set(0xd1af62);
  refreshObjective();return;
 }
 if(aimTarget.type==='gate'){
  const gate=aimTarget.gate;
  if(!progress[gate.requires]){const needed={key:'A MAINTENANCE KEY IS REQUIRED',fuse:'THE SECURITY LOCK NEEDS A FUSE',cutters:'THE SHUTTER IS CHAINED'};showToast(needed[gate.requires]);beep(105,.2,'triangle',.08);return}
  gate.open=true;gate.indicator.color.set(0x72a885);gate.group.position.y=4.15;colliders.splice(colliders.indexOf(colliders.find(c=>c.gate===gate)),1);beep(72,.6,'sawtooth',.13);noise=Math.max(noise,.72);
  if(gate===gate1){objectiveStage=2;setItemVisible('fuse',true);showToast('SHUTTER RAISED. SOMETHING MOVED.');}
  if(gate===gate2){objectiveStage=4;setItemVisible('cutters',true);showToast('SECURITY OFFICE UNLOCKED');}
  if(gate===gate3){objectiveStage=6;setItemVisible('exitKey',true);showToast('CHAIN CUT. THE EXIT IS CLOSE.');}
  refreshObjective();monsterAlert=true;alertTimer=7;lastKnown.copy(player.position);return;
 }
 if(aimTarget.type==='exit'){
  if(!progress.exitKey){showToast('THE EXIT KEY IS STILL MISSING');return}
  beep(920,.5,'sine',.2);showToast('YOU MADE IT OUT');setTimeout(()=>{paused=true;pauseScreen.classList.add('active');document.querySelector('#pause-screen h2').textContent='YOU SURVIVED';document.querySelector('#pause-screen .modal-card>p:not(.eyebrow)').textContent='Dawn is still a long way off.'},1100);
 }
}
function toggleFlashlight(){if(!started||paused||dead)return;if(battery<=0){showToast('THE BATTERY IS DEAD');return}flashlightOn=!flashlightOn;spot.visible=flashlightOn;fill.visible=flashlightOn;torch.visible=flashlightOn;beep(flashlightOn?250:130,.07,'square',.035)}
function toggleCrouch(){if(!started||paused||dead)return;crouching=!crouching;camera.position.y=crouching?1.08:1.65;body.visible=!crouching;showToast(crouching?'CROUCHED — QUIETER, HARDER TO SEE':'STANDING');}
function jump(){if(!started||paused||dead||!grounded||crouching)return;velocityY=5.5;grounded=false;noise=Math.max(noise,.25);beep(95,.09,'triangle',.035)}
function tryMove(dx,dz){
 const nx=player.position.x+dx,nz=player.position.z+dz;
 if(!collide(nx,player.position.z))player.position.x=nx;
 if(!collide(player.position.x,nz))player.position.z=nz;
}
function updatePlayer(dt){
 const forward=(keys.KeyW||keys.ArrowUp?1:0)-(keys.KeyS||keys.ArrowDown?1:0)+(touchMove.y||0);
 const strafe=(keys.KeyD||keys.ArrowRight?1:0)-(keys.KeyA||keys.ArrowLeft?1:0)+(touchMove.x||0);
 const moving=Math.abs(forward)+Math.abs(strafe)>.1;sprinting=!!keys.ShiftLeft&&!crouching&&moving;
 const speed=crouching?1.8:sprinting?6.4:3.35;let dx=0,dz=0;
 if(moving){const len=Math.hypot(forward,strafe)||1;const f=forward/len,s=strafe/len;dx=(Math.sin(yaw)*f+Math.cos(yaw)*s)*speed*dt;dz=(-Math.cos(yaw)*f+Math.sin(yaw)*s)*speed*dt;tryMove(dx,dz);}
 if(!grounded){velocityY-=13*dt;player.position.y+=velocityY*dt;if(player.position.y<=0){player.position.y=0;velocityY=0;grounded=true}}
 const bob=moving&&grounded?Math.sin(elapsed*(sprinting?15:9))*(sprinting?.055:.025):0;
 body.position.y=bob;torch.position.y=-.28+bob*.65;
 const wantedNoise=moving?(crouching?.08:sprinting?.82:.3):0;noise=THREE.MathUtils.damp(noise,wantedNoise,1.8,dt);
 if(moving&&!crouching){footsteps+=dt*(sprinting?.42:.72);if(footsteps>1){footsteps=0;beep(sprinting?65:52,.07,'triangle',sprinting?.08:.035);}}
 if(flashlightOn){battery=Math.max(0,battery-dt*.085);if(battery===0){toggleFlashlight();showToast('FLASHLIGHT BATTERY EXHAUSTED')}}else battery=Math.min(100,battery+dt*.045);
 batteryText.textContent=`${Math.round(battery)}%`;batteryFill.style.width=`${battery}%`;
 noiseFill.style.width=`${Math.round(noise*100)}%`;statusText.textContent=crouching?'KEEP LOW. STAY QUIET':sprinting?'YOUR FOOTSTEPS ECHO':'THE AIR IS STILL';
}

// Monster awareness and pursuit.
function monsterCanSeePlayer(){
  const dx=player.position.x-monster.position.x;
  const dz=player.position.z-monster.position.z;
  const dist=Math.hypot(dx,dz);
  if(dist>18)return false;
  if(nearHiding(player.position.x,player.position.z)&&crouching&&dist>3.2)return false;
  return true;
}
function updateMonster(dt){
  if(dead)return;
  const dx=player.position.x-monster.position.x;
  const dz=player.position.z-monster.position.z;
  const dist=Math.hypot(dx,dz);
  const seen=monsterCanSeePlayer();

  if(seen&&(noise>.18||dist<7||flashlightOn&&dist<4.5||monsterMode==='hunt')){
    monsterMode='hunt';monsterAlert=true;alertTimer=5;lastKnown.copy(player.position);
  }
  if(monsterMode==='hunt'&&dist<1.18){doJumpscare();return}

  let target;
  if(monsterMode==='hunt'){
    target=lastKnown;
  }else{
    target=roamPoints[roamIndex];
    if(Math.hypot(monster.position.x-target.x,monster.position.z-target.z)<.8){
      roamIndex=(roamIndex+1)%roamPoints.length;
      target=roamPoints[roamIndex];
    }
  }
  const tx=target.x-monster.position.x,tz=target.z-monster.position.z;
  const td=Math.hypot(tx,tz);
  if(td>.12){
    const speed=monsterMode==='hunt'? (dist<8?3.05:2.25):.62;
    const mx=(tx/td)*speed*dt,mz=(tz/td)*speed*dt;
    if(!collide(monster.position.x+mx,monster.position.z)&&Math.abs(monster.position.x+mx)<13.2)monster.position.x+=mx;
    if(!collide(monster.position.x,monster.position.z+mz)&&Math.abs(monster.position.z+mz)<34)monster.position.z+=mz;
    monster.rotation.y=Math.atan2(tx,tz);
  }
  if(monsterMode==='hunt'&&td<.55)alertTimer-=dt;
  alertTimer-=monsterMode==='hunt'?(dt*.15):dt;
  if(monsterMode==='hunt'&&alertTimer<=0&&!seen){monsterMode='roam';monsterAlert=false}
  threatLevel=THREE.MathUtils.damp(threatLevel,monsterMode==='hunt'?Math.max(.3,1-dist/12):dist<8?.25:0,3,dt);
  document.querySelector('.vignette').style.background=`radial-gradient(ellipse at center,transparent 32%,rgba(0,0,0,${.2+threatLevel*.18}) 66%,rgba(60,0,0,${.76+threatLevel*.15}) 125%)`;
}

// Desktop and pointer-lock input.
window.addEventListener('mousemove',e=>{
  if(document.pointerLockElement!==canvas||paused||dead)return;
  yaw-=e.movementX*.0022;pitch-=e.movementY*.0020;
  pitch=Math.max(-1.35,Math.min(1.35,pitch));
  player.rotation.y=yaw;camera.rotation.x=pitch;
});
window.addEventListener('keydown',e=>{
  keys[e.code]=true;
  if(e.code==='Escape'&&started&&!dead)setPaused(!paused);
  if(e.code==='KeyE')interact();
  if(e.code==='KeyC')toggleCrouch();
  if(e.code==='KeyF')toggleFlashlight();
  if(e.code==='Space'){e.preventDefault();jump()}
});
window.addEventListener('keyup',e=>{keys[e.code]=false});
canvas.addEventListener('click',()=>{if(started&&!paused&&!dead&&!mobile&&document.pointerLockElement!==canvas)canvas.requestPointerLock?.()});
document.addEventListener('pointerlockchange',()=>{
  if(started&&!dead&&!mobile&&!document.pointerLockElement&&!pauseScreen.classList.contains('active')&&!deathScreen.classList.contains('active'))setPaused(true);
});

// Buttons and title flow.
document.querySelector('#start-button').addEventListener('click',beginGame);
document.querySelector('#resume-button').addEventListener('click',()=>setPaused(false));
document.querySelector('#restart-button').addEventListener('click',()=>resetGame());
document.querySelector('#retry-button').addEventListener('click',()=>resetGame());
document.querySelector('#pause-button').addEventListener('click',()=>setPaused(true));

// Touch thumb movement and swipe looking.
const touchMove={x:0,y:0};
let movePointer=null,moveOrigin=null;
const movePad=document.querySelector('#move-pad'),padThumb=document.querySelector('#pad-thumb');
movePad.addEventListener('pointerdown',e=>{
  movePointer=e.pointerId;
  const r=movePad.querySelector('.pad-ring').getBoundingClientRect();
  moveOrigin={x:r.left+r.width/2,y:r.top+r.height/2};
  movePad.setPointerCapture(e.pointerId);
});
movePad.addEventListener('pointermove',e=>{
  if(e.pointerId!==movePointer||!moveOrigin)return;
  let dx=e.clientX-moveOrigin.x,dy=e.clientY-moveOrigin.y;
  const len=Math.hypot(dx,dy),max=34;if(len>max){dx*=max/len;dy*=max/len}
  padThumb.style.transform=`translate(${dx}px,${dy}px)`;
  touchMove.x=dx/max;touchMove.y=-dy/max;
});
function endMove(e){if(e.pointerId===movePointer){movePointer=null;touchMove.x=0;touchMove.y=0;padThumb.style.transform='translate(0,0)'}}
movePad.addEventListener('pointerup',endMove);movePad.addEventListener('pointercancel',endMove);

let lookPointer=null,lastLook={x:0,y:0};
const lookPad=document.querySelector('#look-pad');
lookPad.addEventListener('pointerdown',e=>{lookPointer=e.pointerId;lastLook={x:e.clientX,y:e.clientY};lookPad.setPointerCapture(e.pointerId)});
lookPad.addEventListener('pointermove',e=>{
  if(e.pointerId!==lookPointer)return;
  const dx=e.clientX-lastLook.x,dy=e.clientY-lastLook.y;lastLook={x:e.clientX,y:e.clientY};
  yaw-=dx*.004;pitch-=dy*.0035;pitch=Math.max(-1.35,Math.min(1.35,pitch));player.rotation.y=yaw;camera.rotation.x=pitch;
});
lookPad.addEventListener('pointerup',e=>{if(e.pointerId===lookPointer)lookPointer=null});lookPad.addEventListener('pointercancel',()=>{lookPointer=null});

document.querySelector('#mobile-use').addEventListener('pointerdown',e=>{e.preventDefault();interact()});
document.querySelector('#mobile-light').addEventListener('pointerdown',e=>{e.preventDefault();toggleFlashlight();e.currentTarget.classList.toggle('active',flashlightOn)});
document.querySelector('#mobile-crouch').addEventListener('pointerdown',e=>{e.preventDefault();toggleCrouch();e.currentTarget.classList.toggle('active',crouching)});
document.querySelector('#mobile-jump').addEventListener('pointerdown',e=>{e.preventDefault();jump()});
const sprintButton=document.querySelector('#mobile-sprint');
sprintButton.addEventListener('pointerdown',e=>{e.preventDefault();keys.ShiftLeft=true;sprintButton.classList.add('active')});
function endSprint(){keys.ShiftLeft=false;sprintButton.classList.remove('active')}
sprintButton.addEventListener('pointerup',endSprint);sprintButton.addEventListener('pointercancel',endSprint);

window.addEventListener('resize',()=>{
  renderer.setSize(innerWidth,innerHeight);camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();
});

function animate(){
  requestAnimationFrame(animate);
  const dt=Math.min(clock.getDelta(),.05);
  if(started&&!paused&&!dead){
    elapsed+=dt;
    updatePlayer(dt);
    updateMonster(dt);
    aimTarget=currentTarget();
    if(aimTarget){
      const label=aimTarget.type==='item'?`TAKE ${aimTarget.item.label}`:aimTarget.type==='gate'?`USE ${aimTarget.gate.requires.toUpperCase()}`:'USE EMERGENCY EXIT';
      promptText.textContent=label;prompt.classList.add('visible');
    }else prompt.classList.remove('visible');

    if(toastTimer>0){toastTimer-=dt;if(toastTimer<=0)toast.classList.remove('show')}
    const flicker=elapsed+Math.sin(elapsed*5)*.11;
    lamps.forEach(({light,base,seed})=>{light.intensity=Math.random()<.008?base*.12:base*(.92+.08*Math.sin(flicker*8+seed))});
    dust.rotation.y=elapsed*.008;
    const dustAttribute=dust.geometry.attributes.position;
    for(let i=0;i<dustAttribute.count;i+=7){dustAttribute.array[i*3+1]+=Math.sin(elapsed*.35+i)*.0007}
    dustAttribute.needsUpdate=true;
  }
  renderer.render(scene,camera);
}
loading.classList.add('hidden');
animate();
