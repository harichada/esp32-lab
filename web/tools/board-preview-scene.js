/* First-party studio rendering of the simulator's canonical board mesh. */
(function (root) {
  root.captureBoardProduct = function (source, topView, thumbnail = false) {
    const width = thumbnail ? 360 : 1500;
    const T = root.THREE, board = source.clone(true);
    board.position.set(0, 0, 0); board.rotation.set(0, 0, 0);
    board.traverse(object => {
      const materials = object.material ? (Array.isArray(object.material) ? object.material : [object.material]) : [];
      if (object.isSprite || (materials.length && materials.every(material => material.transparent && material.depthWrite === false))) object.visible = false;
    });
    board.updateMatrixWorld(true);
    const bounds = root.app.view3d._solidBox(board), center = bounds.getCenter(new T.Vector3());
    const scene = new T.Scene(); scene.add(board);
    scene.add(new T.AmbientLight(0xffffff, thumbnail ? .38 : .65));
    scene.add(new T.HemisphereLight(0xfffaf0, 0x7c7464, thumbnail ? .35 : .45));
    const key = new T.DirectionalLight(0xfff9ec, thumbnail ? .9 : 1.1);
    key.position.set(center.x - 100, 240, center.z + 140); scene.add(key);
    const fill = new T.DirectionalLight(0xe5edf0, thumbnail ? .25 : .5);
    fill.position.set(200, 150, -120); scene.add(fill);
    const camera = new T.OrthographicCamera(-1, 1, 1, -1, 1, 2000);
    if (topView) {
      // World X/Z are the editor's X/Y. Keep this projection exact for the pin annotations.
      const { x, y, w, h } = topView;
      camera.up.set(0, 0, -1);
      camera.position.set(x + w / 2, 300, y + h / 2);
      camera.lookAt(camera.position.x, 0, camera.position.z);
      camera.left = -w / 2; camera.right = w / 2; camera.top = h / 2; camera.bottom = -h / 2;
    } else {
      const aspect = 1000 / 640;
      camera.position.copy(center).add(thumbnail ? new T.Vector3(105, 185, 275) : new T.Vector3(180, 260, 230)); camera.lookAt(center);
      camera.updateMatrixWorld(true);
      const projected = new T.Box3();
      for (const x of [bounds.min.x, bounds.max.x]) for (const y of [bounds.min.y, bounds.max.y]) for (const z of [bounds.min.z, bounds.max.z]) {
        projected.expandByPoint(new T.Vector3(x, y, z).applyMatrix4(camera.matrixWorldInverse));
      }
      const size = projected.getSize(new T.Vector3()), frame = Math.max(size.x / aspect, size.y) * (thumbnail ? .53 : .57);
      camera.left = -frame * aspect; camera.right = frame * aspect; camera.top = frame; camera.bottom = -frame;
    }
    camera.updateProjectionMatrix();
    const renderer = new T.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    renderer.setSize(topView ? topView.w * 6 : width, topView ? topView.h * 6 : Math.round(width * .64)); renderer.setClearColor(0x000000, 0);
    renderer.outputEncoding = T.sRGBEncoding; renderer.toneMapping = thumbnail ? T.ACESFilmicToneMapping : T.NoToneMapping;
    renderer.render(scene, camera);
    const image = renderer.domElement.toDataURL('image/webp', .95);
    renderer.dispose(); renderer.forceContextLoss();
    return image;
  };
})(window);
