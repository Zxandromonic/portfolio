// Finger math shared by the hand simulations.
import * as THREE from 'three';

const V = (x, y, z) => new THREE.Vector3(x, y, z), vec = a => V(...a);

export const chain = (G, rig, name) => rig.map((r, i) => r.j.map((j, k) => {
  const g = G[name(i, k)]; return { g, at: vec(j[0]), ax: vec(j[1]).normalize() };
}));
export const place = (list, ang) => {
  // Walk down the finger, turning everything past each joint about that joint.
  const q = new THREE.Quaternion(), p = V(0, 0, 0), M = new THREE.Matrix4(), out = [];
  list.forEach((j, k) => {
    const T = new THREE.Matrix4().makeTranslation(j.at.x, j.at.y, j.at.z).multiply(new THREE.Matrix4().makeRotationAxis(j.ax, ang[k])).multiply(new THREE.Matrix4().makeTranslation(-j.at.x, -j.at.y, -j.at.z));
    M.multiply(T); if (j.g) { j.g.matrixAutoUpdate = false; j.g.matrix.copy(M); } out.push(M.clone());
  });
  return out;
};
