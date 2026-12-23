import * as THREE from 'three';

/**
 * 12 cạnh chuẩn của 1 ô lập phương Octree (hằng số tĩnh, không cấp phát mỗi frame).
 */
export const OCTREE_EDGE_OFFSETS: ReadonlyArray<
  readonly [number, number, number, number, number, number]
> = [
  [-1, -1, -1, 1, -1, -1],
  [1, -1, -1, 1, -1, 1],
  [1, -1, 1, -1, -1, 1],
  [-1, -1, 1, -1, -1, -1],
  [-1, 1, -1, 1, 1, -1],
  [1, 1, -1, 1, 1, 1],
  [1, 1, 1, -1, 1, 1],
  [-1, 1, 1, -1, 1, -1],
  [-1, -1, -1, -1, 1, -1],
  [1, -1, -1, 1, 1, -1],
  [1, -1, 1, 1, 1, 1],
  [-1, -1, 1, -1, 1, 1]
];

export function hashSeed(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) {
    h = (h * 31 + id.charCodeAt(i)) % 997;
  }
  return h * 0.137;
}

/**
 * Dựng 1 BufferGeometry ghép 2 hình nón tia tương đối tính đối xứng (+Y / -Y) với uv.y = 0 tại cực, 1 tại chóp.
 */
export function createTwinPolarJetGeometry(
  baseR: number,
  tipR: number,
  startY: number,
  endY: number,
  radialSegs = 24
): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const appendCone = (sign: 1 | -1) => {
    const baseVertex = positions.length / 3;
    const slope = (tipR - baseR) / Math.max(endY - startY, 0.001);

    for (let i = 0; i <= radialSegs; i++) {
      const u = i / radialSegs;
      const theta = u * Math.PI * 2;
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);

      const nx = cosT;
      const ny = -slope * sign;
      const nz = sinT;
      const nLen = Math.hypot(nx, ny, nz) || 1;

      // Vòng chân cực (v = 0)
      positions.push(cosT * baseR, sign * startY, sinT * baseR);
      normals.push(nx / nLen, ny / nLen, nz / nLen);
      uvs.push(u, 0);

      // Vòng chóp tia (v = 1)
      positions.push(cosT * tipR, sign * endY, sinT * tipR);
      normals.push(nx / nLen, ny / nLen, nz / nLen);
      uvs.push(u, 1);
    }

    for (let i = 0; i < radialSegs; i++) {
      const a = baseVertex + i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      if (sign > 0) {
        indices.push(a, c, b, b, c, d);
      } else {
        indices.push(a, b, c, b, d, c);
      }
    }
  };

  appendCone(1);
  appendCone(-1);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

/**
 * Dựng hình mũi tên nhẹ (~32 tam giác) dọc trục +Y từ 0..1 dùng chung cho InstancedMesh 3D Vector Arrows.
 */
export function createUnitArrowGeometry(): THREE.BufferGeometry {
  const segs = 8;
  const shaftR = 0.045;
  const shaftLen = 0.72;
  const headR = 0.13;
  const positions: number[] = [];
  const indices: number[] = [];

  // Thân trụ (y = 0 -> shaftLen)
  for (let i = 0; i <= segs; i++) {
    const th = (i / segs) * Math.PI * 2;
    const c = Math.cos(th);
    const s = Math.sin(th);
    positions.push(c * shaftR, 0, s * shaftR);
    positions.push(c * shaftR, shaftLen, s * shaftR);
  }
  for (let i = 0; i < segs; i++) {
    const a = i * 2;
    // Thứ tự CCW hướng pháp tuyến ra ngoài (khớp với đầu nón mũi tên)
    indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }

  // Đầu mũi tên (nón từ y = shaftLen -> 1.0)
  const coneBase = positions.length / 3;
  const tipIdx = coneBase;
  positions.push(0, 1.0, 0);
  for (let i = 0; i <= segs; i++) {
    const th = (i / segs) * Math.PI * 2;
    positions.push(Math.cos(th) * headR, shaftLen, Math.sin(th) * headR);
  }
  for (let i = 0; i < segs; i++) {
    const ringA = coneBase + 1 + i;
    const ringB = ringA + 1;
    indices.push(tipIdx, ringB, ringA);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Dựng 1 dải vòng cung từ trường (magnetic prominence ribbon) dùng chung cho Coronal Loops InstancedMesh.
 */
export function createCoronalLoopRibbonGeometry(arcSegs = 20): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const halfWidth = 0.085;

  for (let i = 0; i <= arcSegs; i++) {
    const u = i / arcSegs;
    const ang = u * Math.PI;
    // Chân cắm sâu nhẹ vào bề mặt sao (y=0.92), đỉnh vồng ra 1.48 bán kính sao
    const x = Math.cos(ang) * 0.42;
    const y = 0.92 + Math.sin(ang) * 0.56;
    const w = halfWidth * (0.45 + 0.55 * Math.sin(ang));
    const nx = Math.cos(ang);
    const ny = Math.sin(ang);

    positions.push(x, y, -w, x, y, w);
    normals.push(nx, ny, 0, nx, ny, 0);
    uvs.push(u, 0, u, 1);
  }
  for (let i = 0; i < arcSegs; i++) {
    const a = i * 2;
    indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

export function createLagrangeBadgeTexture(label: string, stable: boolean): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 128, 128);
    ctx.beginPath();
    ctx.arc(64, 64, 46, 0, Math.PI * 2);
    ctx.fillStyle = stable ? 'rgba(16, 185, 129, 0.24)' : 'rgba(250, 204, 21, 0.20)';
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = stable ? '#34d399' : '#facc15';
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(64, 64, 6, 0, Math.PI * 2);
    ctx.fillStyle = stable ? '#a7f3d0' : '#fef08a';
    ctx.fill();

    ctx.font = '700 34px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(label, 64, 34);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createRadialGlowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Tắt dần theo hàm mũ như ánh sáng loé trong ống kính, không thấy mép đĩa.
    const grad = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
    for (let i = 0; i <= 16; i++) {
      const t = i / 16;
      const a = Math.exp(-4.6 * t) * (1 - t) * (1 - t);
      grad.addColorStop(t, `rgba(255,255,255,${a.toFixed(4)})`);
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);
  }
  return new THREE.CanvasTexture(canvas);
}
