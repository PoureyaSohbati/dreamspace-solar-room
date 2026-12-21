// One fixed floor frame for each portal. The observatory is already Y-up
// and measured in metres, so the mapping only needs a turn and a translation.
window.createSolarWalk = function(T, room, entry, shared) {
  const {camera,scene,bodies,renderer,trim}=room;
  const {sin,cos,atan2,hypot,PI}=Math;
  const {clamp}=T.MathUtils;
  const vec=(x=0,y=0,z=0)=>new T.Vector3(x,y,z);
  const yaw=entry==="saturn" ? .68 : 0;
  const target=bodies.find(body=>body.name===entry).position;
  const origin=vec(target.x,0,target.z).addScaledVector(vec(sin(yaw),0,cos(yaw)),entry==="saturn"?7.02:8.65);
  const entrance=new T.Matrix4().makeRotationY(yaw).setPosition(origin);
  const apply=RiftView.three(T,entrance);
  const gate=new T.Plane(vec(0,0,-1),0).applyMatrix4(entrance);
  const bodyClip=gate.clone(), rimClip=gate.clone();
  renderer.localClippingEnabled=true;
  const displays=[];
  for (const [body,parts] of room.exhibits) {
    // Each stand shares its brass with the railings. Isolate only those
    // materials so clearing the camera's view never dims the whole dome.
    const copies=new Map(), materials=new Set([body.material]);
    for (const part of parts) part.traverse(node=>{
      const mat=node.material;
      if (!mat) return;
      if (!mat.isShaderMaterial && !mat.isSpriteMaterial) {
        if (!copies.has(mat)) copies.set(mat,mat.clone());
        node.material=copies.get(mat);
      }
      materials.add(node.material);
    });
    const stand=body.position.clone().setY(1.05);
    const radius=body.geometry.parameters.radius + (body.name==="saturn" ? .48 : 0);
    const pedestal=body.name==="sun" ? .44 : .11;
    const surfaces=[...materials].map(mat=>({mat,blend:mat.transparent,write:mat.depthWrite}));
    displays.push({body,stand,radius,pedestal,surfaces,opacity:1});
  }
  // The outside eye looks past the near balustrade. Keep the distant wall,
  // brass rails and the rest of the dome intact.
  for (const material of trim) material.clippingPlanes=[rimClip];

  // The shared GLB arrives before warm-up. Older hosts keep the existing
  // local factory or the built-in guide for the entire visit.
  const manager=new T.LoadingManager();
  const assets=new Promise((resolve,reject)=>{
    manager.onLoad=resolve;
    manager.onError=()=>reject(Error("Traveller artwork failed to load."));
  });
  const custom=!!shared || typeof window.createRiftTraveller==="function";
  const hero=shared || (custom ? window.createRiftTraveller(T,manager) : makeGuide(T));
  const feet=hero.root.position;
  const stage=new T.Group();
  stage.add(hero.root);
  scene.add(stage);
  stage.visible=false;
  const gradient=document.createElement("canvas");
  gradient.width=gradient.height=64;
  const ctx=gradient.getContext("2d"),shade=ctx.createRadialGradient(32,32,0,32,32,32);
  shade.addColorStop(0,"#fff"); shade.addColorStop(.32,"#ffffff9e"); shade.addColorStop(1,"#ffffff00");
  ctx.fillStyle=shade; ctx.fillRect(0,0,64,64);
  const map=new T.CanvasTexture(gradient);
  const shadow=new T.Mesh(new T.PlaneGeometry(1.18,1.44),new T.MeshBasicMaterial({
    map,color:0x01030b,transparent:true,depthWrite:false,opacity:.85,
  }));
  shadow.rotation.x=-PI/2;
  stage.add(shadow);
  const light=hero.rig?.gun || hero.lamp;
  let pool;
  if (light) {
    const halo=new T.Sprite(new T.SpriteMaterial({map,color:0xffb85a,opacity:.48,transparent:true,
      depthWrite:false,blending:T.AdditiveBlending}));
    halo.scale.setScalar(.67);
    if (hero.rig?.gun) halo.position.z=.15;
    light.add(halo);
    pool=new T.Mesh(new T.PlaneGeometry(1.25,1.25),new T.MeshBasicMaterial({map,color:0xffad4e,
      transparent:true,depthWrite:false,blending:T.AdditiveBlending,opacity:.2}));
    pool.rotation.x=-PI/2;
    stage.add(pool);
  }
  stage.traverse(obj=>{
    if (!obj.material) return;
    for (const mat of [obj.material].flat()) mat.clippingPlanes=[bodyClip];
  });
  const angles=new T.Euler(0,0,0,"YXZ"),delta=vec();
  let returning=null, speed=0, boom=4.6, shoulder=1.05, height=1.7;
  function ground() {
    shadow.position.copy(feet).y=.015;
    shadow.rotation.z=-hero.root.rotation.y;
    if (pool) light.getWorldPosition(pool.position).y=.019;
  }
  // Fade only objects on the finite segment between the eye and the
  // traveller. The boom, projection and all doorway poses remain untouched.
  const sight=new T.Line3(camera.position,vec()), nearest=vec();
  function distance(point,h) {
    sight.end.copy(feet).y=h;
    return sight.closestPointToPoint(point,true,nearest).distanceTo(point);
  }
  function clearSightline() {
    for (const item of displays) {
      let opacity=1;
      if (stage.visible) {
        const gap=Math.min(distance(item.body.position,1.72)-item.radius,distance(item.stand,1.05)-item.pedestal);
        opacity=.09+.91*T.MathUtils.smoothstep(gap,.11,.55);
      }
      if (item.opacity===opacity) continue;
      item.opacity=opacity;
      for (const {mat,blend,write} of item.surfaces) {
        if (mat.isShaderMaterial) mat.uniforms.fade.value=opacity;
        else mat.opacity=opacity;
        const transparent=blend || opacity<1;
        if (mat.transparent!==transparent) {
          mat.transparent=transparent;
          mat.depthWrite=write && !transparent;
          mat.needsUpdate=true;
        }
      }
    }
  }
  function reset() {
    stage.visible=false;
    returning=null;
    rimClip.constant=bodyClip.constant=100;
  }
  reset();

  function adopt(heading,pitch) {
    // Decompose the actual last camera offset, including an angled approach.
    // Rebuilding it without any input reproduces the same position and lens.
    delta.subVectors(camera.position,feet);
    const d=delta.x*sin(heading)+delta.z*cos(heading);
    boom=d/Math.max(.01,cos(pitch));
    shoulder=delta.x*cos(heading)-delta.z*sin(heading);
    height=delta.y+boom*sin(pitch);
  }
  function track(space,mode,player) {
    if (mode==="leave" && !returning) {
      returning={eye:camera.position.clone(),rotation:camera.quaternion.clone(),feet:feet.clone(),
        yaw:hero.root.rotation.y,speed,...hero.motion};
    }
    const sample=apply(camera,space);
    rimClip.copy(gate);
    stage.visible=!!sample;
    if (!sample) { returning=null; return; }
    bodyClip.constant=gate.constant+(mode==="play" ? 100 : 0);
    feet.set(sample.x,0,sample.z).applyMatrix4(entrance);
    hero.root.rotation.y=yaw+sample.yaw;
    speed=sample.speed;
    let {cycle,time}=sample;
    if (mode==="leave" && space.rejoin<1) {
      const k=1-space.rejoin;
      camera.position.lerp(returning.eye,k);
      camera.quaternion.slerp(returning.rotation,k);
      camera.updateMatrixWorld();
      feet.lerp(returning.feet,k);
      const a=returning.yaw-hero.root.rotation.y;
      hero.root.rotation.y+=atan2(sin(a),cos(a))*k;
      speed+=(returning.speed-speed)*k;
      cycle=(1+cycle+((returning.cycle-cycle+1.5)%1-.5)*k)%1;
      time+=(returning.time-time)*k;
      bodyClip.constant+=12*k;
    }
    // Player coordinates are in the observatory's frame even while the
    // host owns movement. Keep view direction separate from body facing.
    angles.setFromQuaternion(camera.quaternion,"YXZ");
    Object.assign(player,{x:feet.x,z:feet.z,yaw:angles.y,pitch:angles.x});
    hero.update(0,speed,0,cycle,time);
    ground();
    if (mode==="play") {
      returning=null;
      adopt(player.yaw,player.pitch);
    }
  }
  function follow(player,dt,exhibit) {
    const {x,z,yaw:heading,pitch}=player;
    const dx=x-feet.x,dz=z-feet.z;
    const pace=dt ? Math.min(6.51,hypot(dx,dz)/dt) : 0;
    if (pace>.01 || exhibit) {
      const angle=(exhibit ? heading+PI : atan2(dx,dz))-hero.root.rotation.y;
      hero.root.rotation.y+=atan2(sin(angle),cos(angle))*Math.min(1,dt*10);
    }
    speed+=(pace-speed)*Math.min(1,dt*8);
    feet.set(x,0,z);
    hero.update(dt,speed,0);
    ground();
    const back=boom*cos(pitch);
    camera.position.set(x+back*sin(heading)+shoulder*cos(heading), Math.max(.78,height-boom*sin(pitch)),
      z+back*cos(heading)-shoulder*sin(heading));
    camera.rotation.set(pitch,heading,0,"YXZ");
    camera.updateMatrixWorld();
    // Also keep the shoulder camera clear of the near wall when circling
    // another exhibit, even if it has swung outside the dome.
    const eye=camera.position;
    rimClip.normal.set(-eye.x,0,-eye.z).normalize();
    rimClip.constant=hypot(eye.x,eye.z)>9.5 ? 9.48 : 100;
  }
  function viewpoint(name) {
    const {position}=bodies.find(body=>body.name===name);
    const [angle,distance,pitch]={
      sun:[0,3.65,.075], earth:[-.31,2.48,.025],
      saturn:[.68,2.75,.085], mars:[.3,2.15,.13],
    }[name];
    return {x:position.x+distance*sin(angle)-shoulder*cos(angle),
      z:position.z+distance*cos(angle)+shoulder*sin(angle),yaw:angle,pitch};
  }
  function zoom(factor) {
    const old=boom;
    boom=clamp(old*factor,2,7.4);
    shoulder*=boom/old;
  }
  return {
    entrance,stage,hero,custom,track,follow,reset,viewpoint,zoom,clearSightline,
    async prepare() {
      if (!shared && custom) await assets;
      // Compile the skin before announcing the first usable frame.
      const visible=stage.visible;
      stage.visible=true;
      const warm=renderer.compileAsync(scene,camera);
      stage.visible=visible;
      await warm;
    },
  };
};

// Self-contained low-poly guide for hosts that supply no character art.
function makeGuide(T) {
  const root=new T.Group(), suit=new T.Group();
  root.add(suit);
  const material=color=>new T.MeshStandardMaterial({color,roughness:.72});
  const coat=material(0x1e555e), pants=material(0x57382d), boots=material(0x281c19);
  const visor=material(0x332733), trim=material(0xffba6d), sash=material(0xcb3d2b);
  const ball=new T.SphereGeometry(1,16,12);
  function part(parent,mat,x,y,z,w,h,d) {
    const m=new T.Mesh(ball,mat);
    m.position.set(x,y,z); m.scale.set(w,h,d); parent.add(m);
    return m;
  }
  part(suit,coat,0,1.22,0,.265,.392,.168);
  part(suit,pants,0,.92,0,.206,.146,.145);
  part(suit,sash,0,1.003,0,.234,.071,.164);
  part(suit,trim,0,1.515,0,.168,.048,.146);
  part(suit,coat,0,1.688,0,.188,.201,.187);
  part(suit,visor,0,1.70,.073,.18,.125,.155);
  const limbs=[];
  for (const side of [-1,1]) {
    const leg=new T.Group(), arm=new T.Group();
    leg.position.set(side*.112,.89,0); arm.position.set(side*.248,1.42,0);
    suit.add(leg,arm);
    part(leg,pants,0,-.2,0,.11,.272,.105);
    part(leg,boots,0,-.596,0,.085,.232,.087);
    part(leg,boots,0,-.805,.041,.1,.084,.168);
    part(arm,coat,side*.041,-.155,0,.093,.243,.09);
    part(arm,boots,side*.068,-.424,.065,.074,.163,.087);
    limbs.push({leg,arm,side});
  }
  const lamp=part(limbs[1].arm,new T.MeshBasicMaterial({color:0xffdc92}),.082,-.7,.1,.074,.106,.074);
  let cycle=0,time=0;
  return {root,lamp,get motion(){return {cycle,time};},
    update(dt,speed,aim,step,clock) {
      cycle=step ?? (cycle+dt*(speed>4?2.36:1.77))%1;
      time=clock ?? time+dt;
      const amount=Math.min(1,speed/3.1), wave=amount*Math.cos(2*Math.PI*cycle);
      for (const {leg,arm,side} of limbs) {
        leg.rotation.x=side*wave*.54;
        arm.rotation.x=-side*wave*.45;
      }
      suit.position.y=.025*wave*wave;
    },
  };
}
