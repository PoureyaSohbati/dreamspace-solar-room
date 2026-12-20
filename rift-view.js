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

  function connect(onView, { heap = false, onRelease } = {}) {
    const embedded = window !== parent && window.name === "dreamspace-portal";
    let mode = embedded ? "preview" : "play";
    function tell(rift, data = {}) {
      if (embedded) parent.postMessage({ rift, ...data }, "*");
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
      onView({ mode, amount, space: data.space, movement: data.movement });
    }
    if (embedded) {
      window.addEventListener("message", receive);
      tell("loading", { spatial: 1 });
    }
    return {
      embedded,
      ready: () => tell("ready", { spatial: 1, heap }),
      leave: () => tell("leave"),
      error: message => tell("error", { message: String(message) }),
      dispose: () => window.removeEventListener("message", receive),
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
  window.RiftView = Object.freeze({ connect, three });
})();
