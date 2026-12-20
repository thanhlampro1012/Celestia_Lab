/**
 * Barnes-Hut Octree 3D (O(N log N)) sử dụng Struct-of-Arrays (SoA) và bộ nhớ tái sử dụng.
 * Nâng cấp v4.0:
 * - Lưu biên chính xác (min/max float64) khớp bit-for-bit với mặt phẳng chia mid = (min+max)*0.5,
 *   triệt tiêu hoàn toàn lệch biên 1-ULP IEEE-754 tại tiêu chuẩn MAC & nút lá gộp (-2).
 * - Duyệt BFS theo tầng khi exportBounds() giúp mọi thiên hà (Galaxy A & B) đều hiển thị đầy đủ Octree 3D.
 * - Thống nhất theta >= 0 và bảo vệ mọi trường hợp khối lượng/tọa độ không hữu hạn.
 */

const MAX_TREE_DEPTH = 40;
const TRAVERSAL_STACK_SIZE = 1024;

export class BarnesHutOctree {
  private capacity = 4096;
  private nodeCount = 0;

  // Biên chính xác [min, max) & tâm chia mid (khớp bit-for-bit với getOctant)
  private minX: Float64Array;
  private maxX: Float64Array;
  private minY: Float64Array;
  private maxY: Float64Array;
  private minZ: Float64Array;
  private maxZ: Float64Array;
  private cx: Float64Array;
  private cy: Float64Array;
  private cz: Float64Array;
  private halfSize: Float64Array;
  private depthArr: Uint8Array;

  // Thuộc tính khối lượng & tâm khối
  private mass: Float64Array;
  private comX: Float64Array;
  private comY: Float64Array;
  private comZ: Float64Array;

  // -1: nút nội bộ; >=0: nút lá chứa 1 thiên thể; -2: nút lá gộp ở độ sâu tối đa (trùng tọa độ)
  private bodyIndex: Int32Array;
  private children: Int32Array;
  private readonly stack = new Int32Array(TRAVERSAL_STACK_SIZE);
  private bfsQueue = new Int32Array(1024);

  constructor(initialCapacity = 8192) {
    this.capacity = Math.max(256, initialCapacity);
    this.minX = new Float64Array(this.capacity);
    this.maxX = new Float64Array(this.capacity);
    this.minY = new Float64Array(this.capacity);
    this.maxY = new Float64Array(this.capacity);
    this.minZ = new Float64Array(this.capacity);
    this.maxZ = new Float64Array(this.capacity);
    this.cx = new Float64Array(this.capacity);
    this.cy = new Float64Array(this.capacity);
    this.cz = new Float64Array(this.capacity);
    this.halfSize = new Float64Array(this.capacity);
    this.depthArr = new Uint8Array(this.capacity);
    this.mass = new Float64Array(this.capacity);
    this.comX = new Float64Array(this.capacity);
    this.comY = new Float64Array(this.capacity);
    this.comZ = new Float64Array(this.capacity);
    this.bodyIndex = new Int32Array(this.capacity);
    this.children = new Int32Array(this.capacity * 8);
  }

  private ensureCapacity(minCapacity: number): void {
    if (minCapacity <= this.capacity) return;
    let nextCap = this.capacity;
    while (nextCap < minCapacity) nextCap *= 2;

    const growF64 = (src: Float64Array): Float64Array => {
      const dst = new Float64Array(nextCap);
      dst.set(src);
      return dst;
    };
    const growI32 = (src: Int32Array, scale = 1): Int32Array => {
      const dst = new Int32Array(nextCap * scale);
      dst.set(src);
      return dst;
    };
    const growU8 = (src: Uint8Array): Uint8Array => {
      const dst = new Uint8Array(nextCap);
      dst.set(src);
      return dst;
    };

    this.minX = growF64(this.minX);
    this.maxX = growF64(this.maxX);
    this.minY = growF64(this.minY);
    this.maxY = growF64(this.maxY);
    this.minZ = growF64(this.minZ);
    this.maxZ = growF64(this.maxZ);
    this.cx = growF64(this.cx);
    this.cy = growF64(this.cy);
    this.cz = growF64(this.cz);
    this.halfSize = growF64(this.halfSize);
    this.depthArr = growU8(this.depthArr);
    this.mass = growF64(this.mass);
    this.comX = growF64(this.comX);
    this.comY = growF64(this.comY);
    this.comZ = growF64(this.comZ);
    this.bodyIndex = growI32(this.bodyIndex, 1);
    this.children = growI32(this.children, 8);
    this.capacity = nextCap;
  }

  private allocNode(
    x0: number,
    x1: number,
    y0: number,
    y1: number,
    z0: number,
    z1: number,
    depth: number
  ): number {
    const idx = this.nodeCount++;
    if (idx >= this.capacity) {
      this.ensureCapacity(idx + 1);
    }
    this.minX[idx] = x0;
    this.maxX[idx] = x1;
    this.minY[idx] = y0;
    this.maxY[idx] = y1;
    this.minZ[idx] = z0;
    this.maxZ[idx] = z1;
    this.cx[idx] = (x0 + x1) * 0.5;
    this.cy[idx] = (y0 + y1) * 0.5;
    this.cz[idx] = (z0 + z1) * 0.5;
    this.halfSize[idx] = Math.max(x1 - x0, y1 - y0, z1 - z0) * 0.5;
    this.depthArr[idx] = depth;
    this.mass[idx] = 0;
    this.comX[idx] = 0;
    this.comY[idx] = 0;
    this.comZ[idx] = 0;
    this.bodyIndex[idx] = -1;
    const base = idx * 8;
    this.children[base] = -1;
    this.children[base + 1] = -1;
    this.children[base + 2] = -1;
    this.children[base + 3] = -1;
    this.children[base + 4] = -1;
    this.children[base + 5] = -1;
    this.children[base + 6] = -1;
    this.children[base + 7] = -1;
    return idx;
  }

  private getOctant(node: number, x: number, y: number, z: number): number {
    let oct = 0;
    if (x >= this.cx[node]) oct |= 1;
    if (y >= this.cy[node]) oct |= 2;
    if (z >= this.cz[node]) oct |= 4;
    return oct;
  }

  private getOrCreateChild(node: number, oct: number, childDepth: number): number {
    const slot = node * 8 + oct;
    const existing = this.children[slot];
    if (existing !== -1) return existing;

    // Chia biên đúng bằng điểm giữa cx/cy/cz: left.max === right.min === cx (khớp bit-for-bit!)
    const x0 = oct & 1 ? this.cx[node] : this.minX[node];
    const x1 = oct & 1 ? this.maxX[node] : this.cx[node];
    const y0 = oct & 2 ? this.cy[node] : this.minY[node];
    const y1 = oct & 2 ? this.maxY[node] : this.cy[node];
    const z0 = oct & 4 ? this.cz[node] : this.minZ[node];
    const z1 = oct & 4 ? this.maxZ[node] : this.cz[node];

    const childIdx = this.allocNode(x0, x1, y0, y1, z0, z1, childDepth);
    this.children[slot] = childIdx;
    return childIdx;
  }

  private insert(
    rootNode: number,
    bIdx: number,
    px: number,
    py: number,
    pz: number,
    m: number,
    posX: Float64Array,
    posY: Float64Array,
    posZ: Float64Array,
    masses: Float64Array
  ): void {
    let node = rootNode;
    let depth = 0;

    while (true) {
      if (this.mass[node] === 0 && this.bodyIndex[node] === -1) {
        this.bodyIndex[node] = bIdx;
        this.mass[node] = m;
        this.comX[node] = px * m;
        this.comY[node] = py * m;
        this.comZ[node] = pz * m;
        return;
      }

      this.mass[node] += m;
      this.comX[node] += px * m;
      this.comY[node] += py * m;
      this.comZ[node] += pz * m;

      if (this.bodyIndex[node] === -2) {
        return;
      }

      if (this.bodyIndex[node] >= 0) {
        if (depth >= MAX_TREE_DEPTH) {
          this.bodyIndex[node] = -2;
          return;
        }
        const existingIdx = this.bodyIndex[node];
        this.bodyIndex[node] = -1;

        const ex = posX[existingIdx];
        const ey = posY[existingIdx];
        const ez = posZ[existingIdx];
        const em = masses[existingIdx];
        const existingOct = this.getOctant(node, ex, ey, ez);
        const existingChild = this.getOrCreateChild(node, existingOct, depth + 1);
        this.bodyIndex[existingChild] = existingIdx;
        this.mass[existingChild] = em;
        this.comX[existingChild] = ex * em;
        this.comY[existingChild] = ey * em;
        this.comZ[existingChild] = ez * em;
      }

      if (depth >= MAX_TREE_DEPTH) {
        this.bodyIndex[node] = -2;
        return;
      }

      const oct = this.getOctant(node, px, py, pz);
      node = this.getOrCreateChild(node, oct, depth + 1);
      depth++;
    }
  }

  /**
   * Xây dựng Octree 3D từ mảng vị trí & khối lượng (bỏ qua tọa độ không hữu hạn).
   */
  public build(
    posX: Float64Array,
    posY: Float64Array,
    posZ: Float64Array,
    masses: Float64Array,
    count: number
  ): void {
    this.nodeCount = 0;
    if (count === 0) return;

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    let validCount = 0;

    for (let i = 0; i < count; i++) {
      const x = posX[i];
      const y = posY[i];
      const z = posZ[i];
      const m = masses[i];
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z) || !Number.isFinite(m) || m <= 0) {
        continue;
      }
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
      validCount++;
    }

    if (validCount === 0) return;

    const centerX = (minX + maxX) * 0.5;
    const centerY = (minY + maxY) * 0.5;
    const centerZ = (minZ + maxZ) * 0.5;
    const span = Math.max(maxX - minX, maxY - minY, maxZ - minZ, 1.0);
    const rootHalf = span * 0.51 + 0.02;

    this.allocNode(
      centerX - rootHalf,
      centerX + rootHalf,
      centerY - rootHalf,
      centerY + rootHalf,
      centerZ - rootHalf,
      centerZ + rootHalf,
      0
    );

    for (let i = 0; i < count; i++) {
      const x = posX[i];
      const y = posY[i];
      const z = posZ[i];
      const m = masses[i];
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z) || !Number.isFinite(m) || m <= 0) {
        continue;
      }
      this.insert(0, i, x, y, z, m, posX, posY, posZ, masses);
    }

    for (let n = 0; n < this.nodeCount; n++) {
      const m = this.mass[n];
      if (m > 0) {
        const invM = 1 / m;
        this.comX[n] *= invM;
        this.comY[n] *= invM;
        this.comZ[n] *= invM;
      }
    }
  }

  /**
   * Tính gia tốc hấp dẫn O(N log N) bằng Barnes-Hut MAC có chống self-interaction tuyệt đối.
   */
  public computeAccelerations(
    posX: Float64Array,
    posY: Float64Array,
    posZ: Float64Array,
    masses: Float64Array,
    count: number,
    G: number,
    softening: number,
    theta: number,
    outAx: Float64Array,
    outAy: Float64Array,
    outAz: Float64Array
  ): void {
    if (count === 0) return;
    if (this.nodeCount === 0) {
      for (let i = 0; i < count; i++) {
        outAx[i] = 0;
        outAy[i] = 0;
        outAz[i] = 0;
      }
      return;
    }

    const eps2 = softening * softening;
    const safeTheta = Math.max(0, Number.isFinite(theta) ? theta : 0.65);
    const thetaSq = safeTheta * safeTheta;
    const stack = this.stack;

    for (let i = 0; i < count; i++) {
      const px = posX[i];
      const py = posY[i];
      const pz = posZ[i];
      const mi = masses[i];
      const miValid = Number.isFinite(mi) && mi > 0;

      let ax = 0;
      let ay = 0;
      let az = 0;

      if (!Number.isFinite(px) || !Number.isFinite(py) || !Number.isFinite(pz)) {
        outAx[i] = 0;
        outAy[i] = 0;
        outAz[i] = 0;
        continue;
      }

      let sp = 0;
      stack[sp++] = 0;

      while (sp > 0) {
        const node = stack[--sp];
        const nodeMass = this.mass[node];
        if (nodeMass <= 0) continue;

        const leafBody = this.bodyIndex[node];
        if (leafBody === i) continue;

        if (leafBody >= 0) {
          const dx = this.comX[node] - px;
          const dy = this.comY[node] - py;
          const dz = this.comZ[node] - pz;
          const softDistSq = dx * dx + dy * dy + dz * dz + eps2;
          if (softDistSq > 1e-18) {
            const invDist = 1 / Math.sqrt(softDistSq);
            const factor = G * nodeMass * invDist * invDist * invDist;
            ax += dx * factor;
            ay += dy * factor;
            az += dz * factor;
          }
          continue;
        }

        // Biên chính xác [min, max) khớp bit-for-bit với mặt phẳng chia của getOctant
        const inside =
          px >= this.minX[node] &&
          px < this.maxX[node] &&
          py >= this.minY[node] &&
          py < this.maxY[node] &&
          pz >= this.minZ[node] &&
          pz < this.maxZ[node];

        if (leafBody === -2) {
          const subtractSelf = inside && miValid;
          const effMass = subtractSelf ? nodeMass - mi : nodeMass;
          if (effMass > 1e-12) {
            const effComX = subtractSelf
              ? (this.comX[node] * nodeMass - px * mi) / effMass
              : this.comX[node];
            const effComY = subtractSelf
              ? (this.comY[node] * nodeMass - py * mi) / effMass
              : this.comY[node];
            const effComZ = subtractSelf
              ? (this.comZ[node] * nodeMass - pz * mi) / effMass
              : this.comZ[node];
            const dx = effComX - px;
            const dy = effComY - py;
            const dz = effComZ - pz;
            const softDistSq = dx * dx + dy * dy + dz * dz + eps2;
            if (softDistSq > 1e-18) {
              const invDist = 1 / Math.sqrt(softDistSq);
              const factor = G * effMass * invDist * invDist * invDist;
              ax += dx * factor;
              ay += dy * factor;
              az += dz * factor;
            }
          }
          continue;
        }

        // Nút nội bộ: tuyệt đối KHÔNG gom MAC nếu hạt i nằm bên trong ô (chống tự hút bản thân!)
        const dx = this.comX[node] - px;
        const dy = this.comY[node] - py;
        const dz = this.comZ[node] - pz;
        const distSq = dx * dx + dy * dy + dz * dz;
        const size = this.halfSize[node] * 2;

        if (!inside && thetaSq > 0 && size * size < thetaSq * distSq) {
          const softDistSq = distSq + eps2;
          if (softDistSq > 1e-18) {
            const invDist = 1 / Math.sqrt(softDistSq);
            const factor = G * nodeMass * invDist * invDist * invDist;
            ax += dx * factor;
            ay += dy * factor;
            az += dz * factor;
          }
        } else {
          const base = node * 8;
          for (let c = 0; c < 8; c++) {
            const child = this.children[base + c];
            if (child !== -1 && sp < TRAVERSAL_STACK_SIZE) {
              stack[sp++] = child;
            }
          }
        }
      }

      outAx[i] = ax;
      outAy[i] = ay;
      outAz[i] = az;
    }
  }

  /**
   * Ước lượng thế năng hấp dẫn tổng của hệ trong O(N log N), tôn trọng đúng theta & chống tự hút.
   */
  public estimatePotentialEnergy(
    posX: Float64Array,
    posY: Float64Array,
    posZ: Float64Array,
    masses: Float64Array,
    count: number,
    G: number,
    softening: number,
    theta: number
  ): number {
    if (count <= 1 || this.nodeCount === 0) return 0;

    const eps2 = softening * softening;
    const safeTheta = Math.max(0, Number.isFinite(theta) ? theta : 0.65);
    const thetaSq = safeTheta * safeTheta;
    const stack = this.stack;
    let doubledPotential = 0;

    for (let i = 0; i < count; i++) {
      const px = posX[i];
      const py = posY[i];
      const pz = posZ[i];
      const mi = masses[i];
      if (!Number.isFinite(px) || !Number.isFinite(py) || !Number.isFinite(pz) || !Number.isFinite(mi) || mi <= 0) {
        continue;
      }

      let phi = 0;
      let sp = 0;
      stack[sp++] = 0;

      while (sp > 0) {
        const node = stack[--sp];
        const nodeMass = this.mass[node];
        if (nodeMass <= 0) continue;

        const leafBody = this.bodyIndex[node];
        if (leafBody === i) continue;

        if (leafBody >= 0) {
          const dx = this.comX[node] - px;
          const dy = this.comY[node] - py;
          const dz = this.comZ[node] - pz;
          const softDistSq = dx * dx + dy * dy + dz * dz + eps2;
          if (softDistSq > 1e-18) {
            phi -= (G * nodeMass) / Math.sqrt(softDistSq);
          }
          continue;
        }

        const inside =
          px >= this.minX[node] &&
          px < this.maxX[node] &&
          py >= this.minY[node] &&
          py < this.maxY[node] &&
          pz >= this.minZ[node] &&
          pz < this.maxZ[node];

        if (leafBody === -2) {
          const effMass = inside ? nodeMass - mi : nodeMass;
          if (effMass > 1e-12) {
            const effComX = inside ? (this.comX[node] * nodeMass - px * mi) / effMass : this.comX[node];
            const effComY = inside ? (this.comY[node] * nodeMass - py * mi) / effMass : this.comY[node];
            const effComZ = inside ? (this.comZ[node] * nodeMass - pz * mi) / effMass : this.comZ[node];
            const dx = effComX - px;
            const dy = effComY - py;
            const dz = effComZ - pz;
            const softDistSq = dx * dx + dy * dy + dz * dz + eps2;
            if (softDistSq > 1e-18) {
              phi -= (G * effMass) / Math.sqrt(softDistSq);
            }
          }
          continue;
        }

        const dx = this.comX[node] - px;
        const dy = this.comY[node] - py;
        const dz = this.comZ[node] - pz;
        const distSq = dx * dx + dy * dy + dz * dz;
        const size = this.halfSize[node] * 2;

        if (!inside && thetaSq > 0 && size * size < thetaSq * distSq) {
          const softDistSq = distSq + eps2;
          if (softDistSq > 1e-18) {
            phi -= (G * nodeMass) / Math.sqrt(softDistSq);
          }
        } else {
          const base = node * 8;
          for (let c = 0; c < 8; c++) {
            const child = this.children[base + c];
            if (child !== -1 && sp < TRAVERSAL_STACK_SIZE) {
              stack[sp++] = child;
            }
          }
        }
      }

      doubledPotential += mi * phi;
    }

    return 0.5 * doubledPotential;
  }

  /**
   * Xuất ranh giới các nút Octree theo thứ tự BFS (từng tầng độ sâu 0 -> maxDepth)
   * giúp phủ đều không gian của mọi thiên hà/cụm sao thay vì chỉ lấy nhánh DFS đầu tiên.
   */
  public exportBounds(maxNodes = 700, maxDepth = 6): Float32Array {
    if (this.nodeCount === 0 || maxNodes <= 0) return new Float32Array(0);
    if (this.bfsQueue.length < this.nodeCount) {
      this.bfsQueue = new Int32Array(this.capacity);
    }

    const q = this.bfsQueue;
    let head = 0;
    let tail = 0;
    q[tail++] = 0;

    const out = new Float32Array(maxNodes * 5);
    let count = 0;

    while (head < tail && count < maxNodes) {
      const n = q[head++];
      if (this.mass[n] <= 0) continue;
      const d = this.depthArr[n];
      if (d > maxDepth) continue;

      const baseOut = count * 5;
      out[baseOut] = this.cx[n];
      out[baseOut + 1] = this.cy[n];
      out[baseOut + 2] = this.cz[n];
      out[baseOut + 3] = this.halfSize[n];
      out[baseOut + 4] = d;
      count++;

      if (d < maxDepth && this.bodyIndex[n] === -1) {
        const baseChild = n * 8;
        for (let c = 0; c < 8; c++) {
          const child = this.children[baseChild + c];
          if (child !== -1 && tail < q.length) {
            q[tail++] = child;
          }
        }
      }
    }

    return out.subarray(0, count * 5).slice();
  }

  public get allocatedNodeCount(): number {
    return this.nodeCount;
  }
}
