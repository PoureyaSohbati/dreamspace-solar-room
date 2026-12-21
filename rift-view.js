// Dreamspace spatial view v1. Copy this file into a static room and load it
// with a classic script tag. No imports, parent DOM access or shared origin.
(() => {
  const modes = new Set(["preview", "sleep", "enter", "play", "leave"]);
  const matrix = a => Array.isArray(a) && a.length === 16 && a.every(Number.isFinite);
  function valid(space) {
    if (space?.v !== 1 || !matrix(space.camera) || !matrix(space.projection)) return false;
    if (space.rejoin != null && !(Number.isFinite(space.rejoin) && space.rejoin >= 0 && space.rejoin <= 1)) return false;
    const p = space.player;
    return !p || [p.x, p.z, p.yaw, p.speed, p.cycle, p.time].every(Number.isFinite);
  }

  function connect(onView, { heap = false, onRelease, traveller = false } = {}) {
    const embedded = window !== parent && window.name === "dreamspace-portal";
    let mode = embedded ? "preview" : "play";
    let cancelModel, latest;
    function tell(rift, data = {}, ports = []) {
      if (embedded) parent.postMessage({ rift, ...data }, "*", ports);
    }
    function receive(event) {
      if (event.source !== parent) return;
      const data = event.data;
      if (data?.rift === "release" && mode === "play" && data.action === "touchForward") {
        onRelease?.(data.action);
        return;
      }
      if (heap && data?.rift === "readHeap" && mode === "preview") {
        try {
          const bytes = performance.memory?.usedJSHeapSize;
          if (Number.isFinite(bytes) && bytes > 0) tell("heap", { bytes });
        } catch { /* A sandbox may deny access to memory measurements. */ }
        return;
      }
      if (data?.rift !== "view" || !modes.has(data.mode)) return;
      if (data.space != null && !valid(data.space)) return;
      mode = data.mode;
      const amount = Number.isFinite(data.amount) ? Math.min(1, Math.max(0, data.amount)) : 0;
      latest = { mode, amount, space: data.space, movement: data.movement };
      onView(latest);
    }
    let model = null;
    if (embedded) {
      window.addEventListener("message", receive);
      if (traveller && typeof MessageChannel === "function") {
        // Only the parent has this reply port. Older hosts ignore it.
        const {port1,port2} = new MessageChannel();
        model = new Promise(resolve => {
          let pending = false;
          const finish = value => {
            clearTimeout(timeout);
            port1.close();
            cancelModel = null;
            resolve(value);
          };
          cancelModel = () => finish(null);
          let timeout = setTimeout(cancelModel, 900);
          port1.onmessageerror = cancelModel;
          port1.onmessage = ({data}) => {
            if (data?.rift !== "traveller" || data.v !== 1) return finish(null);
            if (data.pending === true && !pending) {
              pending = true;
              clearTimeout(timeout);
              timeout = setTimeout(cancelModel, 10000);
              return;
            }
            const blob = data.model;
            finish(blob instanceof Blob && blob.type === "model/gltf-binary" &&
              blob.size >= 28 && blob.size <= 5*1024*1024 ? blob : null);
          };
        });
        tell("loading", { spatial:1, traveller:1 }, [port2]);
      } else tell("loading", { spatial: 1 });
    }
    return {
      embedded, model,
      get latest() { return latest; },
      ready: () => tell("ready", { spatial: 1, heap }),
      leave: () => tell("leave"),
      error: message => tell("error", { message: String(message) }),
      dispose() {
        cancelModel?.();
        window.removeEventListener("message", receive);
      },
    };
  }

  // entrance is a rigid matrix from door metres (+X right, +Y up, -Z inward)
  // to room world coordinates. The camera must be unparented or at scene root.
  function three(THREE, entrance = new THREE.Matrix4()) {
    const pose = new THREE.Matrix4();
    return (camera, space) => {
      pose.fromArray(space.camera).premultiply(entrance);
      pose.decompose(camera.position, camera.quaternion, camera.scale);
      camera.projectionMatrix.fromArray(space.projection);
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
      camera.updateMatrixWorld();
      // Match Three's perspective fields so a later resize or control update
      // can rebuild a symmetric lens without resetting to the room's default.
      const p = space.projection;
      camera.fov = 360 / Math.PI * Math.atan(1 / p[5]);
      camera.aspect = p[5] / p[0];
      camera.near = p[14] / (p[10] - 1);
      camera.far = p[14] / (p[10] + 1);
      return space.player;
    };
  }
  // The built-in traveller profile contains one GLB with inline images.
  // Reject external references before the GLTFLoader gets any opportunity
  // to resolve them. No scripts, shader source or URLs come from the host.
  function inspect(bytes) {
    const bad = () => { throw Error("Unsupported traveller data"); };
    const header = new DataView(bytes);
    const n = header.getUint32(12,true);
    if (header.getUint32(0,true)!==0x46546c67 || header.getUint32(4,true)!==2 ||
        header.getUint32(8,true)!==bytes.byteLength || header.getUint32(16,true)!==0x4e4f534a ||
        n>256*1024 || n%4 || 28+n>bytes.byteLength ||
        header.getUint32(n+20,true)!==bytes.byteLength-n-28 || header.getUint32(n+24,true)!==0x004e4942) bad();
    const text = new TextDecoder().decode(new Uint8Array(bytes,20,n));
    const allowed = new Set(["EXT_texture_webp","KHR_materials_sheen","KHR_materials_emissive_strength"]);
    const gltf = JSON.parse(text,(key,value)=>{
      if (["uri","__proto__","prototype","constructor","sparse","targets"].includes(key)) bad();
      if (key==="extensions" && Object.keys(value).some(name=>!allowed.has(name))) bad();
      return value;
    });
    const size = bytes.byteLength-n-28;
    const list = (a,max) => Array.isArray(a) && a.length && a.length<=max;
    const {buffers,bufferViews,accessors,images,nodes,meshes,animations} = gltf;
    if (gltf.asset?.version!=="2.0" || gltf.extras?.traveller!==1 ||
        !["high","mobile","lite"].includes(gltf.extras.detail) ||
        !list(buffers,1) || buffers[0].byteLength!==size || !list(bufferViews,256) ||
        !list(accessors,256) || !list(nodes,128) || !list(meshes,32) ||
        meshes.some(m=>!list(m.primitives,8)) || !list(animations,3) || animations.length!==3 ||
        !list(images,3) || images.some(i=>i.mimeType!=="image/webp" ||
          !Number.isInteger(i.bufferView) || !bufferViews[i.bufferView])) bad();
    // The profile uses tightly packed, embedded attributes. Bound the ranges
    // before a loader allocates geometry from a malformed count or stride.
    for (const {buffer,byteOffset=0,byteLength,byteStride} of bufferViews) {
      if (buffer!==0 || byteStride!=null || !Number.isInteger(byteOffset) || byteOffset<0 ||
          !Number.isInteger(byteLength) || byteLength<1 || byteOffset+byteLength>size) bad();
    }
    for (const {bufferView,componentType,type,count,byteOffset=0} of accessors) {
      const width = {SCALAR:1,VEC2:2,VEC3:3,VEC4:4,MAT4:16}[type] * ({5123:2,5125:4,5126:4}[componentType]);
      if (!width || !Number.isInteger(bufferView) || !bufferViews[bufferView] ||
          !Number.isInteger(count) || count<1 || count>300000 || !Number.isInteger(byteOffset) ||
          byteOffset<0 || byteOffset+count*width>bufferViews[bufferView].byteLength) bad();
    }
    return gltf.extras.detail;
  }

  // Optional painted side view. Standard glTF renderers still have the base UVs.
  async function paint(THREE, gltf, mesh) {
    const mat = mesh.material;
    const {sideMap,tint} = mat.userData;
    if (!mesh.geometry.attributes._alternate || !mat.map) return;
    if (Array.isArray(tint) && tint.length===3 && tint.every(Number.isFinite)) mat.color.fromArray(tint);
    const side = sideMap===2 ? await gltf.parser.getDependency("texture",2) : mat.map;
    if (!side?.isTexture) throw Error("Missing traveller painting");
    side.colorSpace = THREE.SRGBColorSpace;
    side.anisotropy = mat.map.anisotropy = 4;
    mat.onBeforeCompile = shader => {
      shader.uniforms.riftProfile = {value:side};
      shader.vertexShader = "attribute vec3 _alternate; varying vec3 vSide;\n" +
        shader.vertexShader.replace("#include <uv_vertex>","#include <uv_vertex>\n vSide = _alternate;");
      shader.fragmentShader = "varying vec3 vSide; uniform sampler2D riftProfile;\n" +
        shader.fragmentShader.replace("#include <map_fragment>",
          "diffuseColor *= mix(texture2D(map,vMapUv),texture2D(riftProfile,vSide.xy),vSide.z);");
    };
    return side;
  }

  // Optional Three.js convenience. The room owns positioning and movement.
  // Local playback uses the same phase at the door and on the first play frame.
  async function traveller(THREE, GLTFLoader, link) {
    const blob = await link.model;
    if (!blob) return null;
    let root, mixer;
    const textures = new Set();
    let disposed = false;
    function dispose() {
      if (disposed) return;
      disposed = true;
      mixer?.stopAllAction();
      if (mixer) mixer.uncacheRoot(root);
      root?.removeFromParent();
      root?.traverse(o=>{
        if (!o.isMesh) return;
        o.geometry.dispose();
        o.skeleton?.dispose();
        o.material.dispose();
      });
      for (const t of textures) { t.dispose(); t.image?.close?.(); }
      textures.clear();
    }
    try {
      const bytes = await blob.arrayBuffer();
      const detail = inspect(bytes);
      const manager = new THREE.LoadingManager();
      manager.setURLModifier(url=>{
        if (!url.startsWith("blob:")) throw Error("Traveller images must be embedded");
        return url;
      });
      const gltf = await new GLTFLoader(manager).parseAsync(bytes,"");
      root = gltf.scene;
      const gun = root.getObjectByName("Lantern"), skin = [];
      root.traverse(o=>{
        if (!o.isMesh) return;
        if (o.material.map) textures.add(o.material.map);
        if (o.isSkinnedMesh) skin.push(o);
        if (o.material.transparent) o.material.depthWrite=false;
      });
      if (!gun || !skin.length || skin.some(m=>!m.material.map?.image)) throw Error("Incomplete traveller");
      for (const mesh of skin) {
        mesh.frustumCulled=false;
        const side = await paint(THREE,gltf,mesh);
        if (side) textures.add(side);
      }
      mixer = new THREE.AnimationMixer(root);
      const actions = ["Idle","Walk","Run"].map(name=>{
        const clip = gltf.animations.find(c=>c.name===name);
        if (!clip || !Number.isFinite(clip.duration) || clip.duration<=0) throw Error("Missing traveller motion");
        return mixer.clipAction(clip).play();
      });
      const [idle,walk,run] = actions.map(a=>a.getClip().duration);
      const smooth = THREE.MathUtils.smoothstep;
      let cycle=0, time=0;
      return {
        root, detail, rig:{gun}, dispose,
        get motion() { return {cycle,time}; },
        update(dt,speed,_aim,phase,clock) {
          const moving = smooth(speed,0,2.85), fast = smooth(speed,3,6.35);
          const rate = ((1-fast)/walk + fast/run) * Math.min(1,speed/1.6);
          time = clock ?? time+dt;
          cycle = phase ?? (cycle+dt*rate)%1;
          actions[0].time = time%idle;
          actions[1].time = cycle*walk;
          actions[2].time = cycle*run;
          actions[0].setEffectiveWeight(1-moving);
          actions[1].setEffectiveWeight(moving*(1-fast));
          actions[2].setEffectiveWeight(moving*fast);
          mixer.update(0);
        },
      };
    } catch (error) {
      dispose();
      console.warn("Using the room's local traveller.",error.message);
      return null;
    }
  }

  window.RiftView = Object.freeze({ connect, three, traveller });
})();
