// CubeTopology — 큐브 6면(7x7)의 토폴로지.
// 원본: IsekaiWorld/Assets/_Project/Features/CubeOmok/Runtime/CubeTopology.cs
// 면-로컬 좌표 (col,row)에서 한 칸 step, 가장자리 횡단 시 인접 면으로 좌표/방향 변환.
// 의존성 제로 ES 모듈. Unity Vector3 연산은 아래 vec3 헬퍼(정수 연산)로 대체.
// node로 직접 import 가능.

// ---- vec3 헬퍼 (Unity Vector3 대체, 정수 좌표만 다루므로 부동소수 오차 걱정 없음) ----

export function vec3(x, y, z) {
  return { x, y, z };
}

export function addV(a, b) {
  return vec3(a.x + b.x, a.y + b.y, a.z + b.z);
}

export function subV(a, b) {
  return vec3(a.x - b.x, a.y - b.y, a.z - b.z);
}

export function scaleV(a, s) {
  return vec3(a.x * s, a.y * s, a.z * s);
}

export function dotV(a, b) {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

export function crossV(a, b) {
  return vec3(
    a.y * b.z - a.z * b.y,
    a.z * b.x - a.x * b.z,
    a.x * b.y - a.y * b.x
  );
}

export function distanceV(a, b) {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = a.z - b.z;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

// Unity Mathf.RoundToInt 대체. 이 토폴로지의 모든 좌표 성분은 0.5의 배수이므로
// (col/row는 정수, 축은 -1/0/1, R=(N-1)/2 — 짝수 N이면 반정수) 이진 부동소수로 정확히
// 표현되고, col/row 역산은 반정수끼리의 차라 정확한 정수가 나온다 — 실제 반올림 tie는 없음.
function roundToInt(x) {
  return Math.round(x);
}

// ---- CubeTopology ----

export const FACE_F = 0;
export const FACE_B = 1;
export const FACE_L = 2;
export const FACE_R = 3;
export const FACE_U = 4;
export const FACE_D = 5;
export const FACE_COUNT = 6;
// 기본 격자 크기(한 변 교점 수). 실제 크기는 인스턴스별(new CubeTopology(n)) —
// 아래 모듈 상수들은 기본 크기 전제 코드(테스트 등)의 하위 호환용.
export const N = 7;
export const CELLS_PER_FACE = N * N;
export const CELL_COUNT = FACE_COUNT * CELLS_PER_FACE;

export class CubeTopology {
  /** @param {number} n 한 변 교점 수 (기본 7). 바깥 링은 이웃 면과 공유하므로 "자기 칸"은 (n-2)². */
  constructor(n = N) {
    this._n = n;
    this._initialized = false;
    this.Ensure();
  }

  /** 이 인스턴스의 격자 크기 (한 변 교점 수). */
  get N() {
    return this._n;
  }

  get CellsPerFace() {
    return this._n * this._n;
  }

  get CellCount() {
    return FACE_COUNT * this._n * this._n;
  }

  Ensure() {
    if (this._initialized) return;
    this._initialized = true;

    this._origin = new Array(FACE_COUNT);
    this._colAxis = new Array(FACE_COUNT);
    this._rowAxis = new Array(FACE_COUNT);
    this._normal = new Array(FACE_COUNT);

    // SPEC §1.4 펼침도 기준 (cross net, F 중앙)
    //         [ U ]
    //  [ L ][ F ][ R ][ B ]
    //         [ D ]
    //
    // F는 +Z를 바라봄. 각 면을 "정면에서 봤을 때" col=오른쪽, row=위.
    this._normal[FACE_F] = vec3(0, 0, 1);
    this._colAxis[FACE_F] = vec3(1, 0, 0);
    this._rowAxis[FACE_F] = vec3(0, 1, 0);

    this._normal[FACE_B] = vec3(0, 0, -1);
    this._colAxis[FACE_B] = vec3(-1, 0, 0);
    this._rowAxis[FACE_B] = vec3(0, 1, 0);

    this._normal[FACE_R] = vec3(1, 0, 0);
    this._colAxis[FACE_R] = vec3(0, 0, -1);
    this._rowAxis[FACE_R] = vec3(0, 1, 0);

    this._normal[FACE_L] = vec3(-1, 0, 0);
    this._colAxis[FACE_L] = vec3(0, 0, 1);
    this._rowAxis[FACE_L] = vec3(0, 1, 0);

    // U: 위에서 봤을 때 F쪽이 row=0, B쪽이 row=6 → row+ = -Z
    this._normal[FACE_U] = vec3(0, 1, 0);
    this._colAxis[FACE_U] = vec3(1, 0, 0);
    this._rowAxis[FACE_U] = vec3(0, 0, -1);

    // D: 아래에서 봤을 때 F쪽이 row=6, B쪽이 row=0 → row+ = +Z
    this._normal[FACE_D] = vec3(0, -1, 0);
    this._colAxis[FACE_D] = vec3(1, 0, 0);
    this._rowAxis[FACE_D] = vec3(0, 0, 1);

    // origin = 면 중심 - R*colAxis - R*rowAxis (셀 (0,0)이 좌하단)
    // 면 중심 = normal * R (한 변 N-1, 반지름 R=(N-1)/2 — 짝수 N이면 반정수)
    const R = (this._n - 1) / 2;
    this._R = R;
    for (let f = 0; f < FACE_COUNT; f++) {
      this._origin[f] = subV(
        scaleV(this._normal[f], R),
        addV(scaleV(this._colAxis[f], R), scaleV(this._rowAxis[f], R))
      );
    }
  }

  /** 면의 외향 법선 (큐브 로컬 좌표). 회전 계산용. */
  FaceNormal(face) {
    this.Ensure();
    return this._normal[face];
  }

  /** 면의 col축 (+col 방향, 큐브 로컬). 회전 계산용. */
  FaceColAxis(face) {
    this.Ensure();
    return this._colAxis[face];
  }

  IsCornerCell(col, row) {
    const n = this._n;
    return (col === 0 || col === n - 1) && (row === 0 || row === n - 1);
  }

  IsValidLocal(col, row) {
    const n = this._n;
    if (col < 0 || col >= n) return false;
    if (row < 0 || row >= n) return false;
    return !this.IsCornerCell(col, row);
  }

  // 면 + 로컬좌표 → 글로벌 인덱스 (코너칸은 인덱스 점유하되 무효 처리)
  // 단순화 위해 N²칸 슬롯 그대로 두고, 코너 4칸은 Board에서 항상 0 유지.
  ToGlobalIndex(face, col, row) {
    const n = this._n;
    if (col < 0 || col >= n || row < 0 || row >= n) return -1;
    return face * this.CellsPerFace + row * n + col;
  }

  CellTo3D(face, col, row) {
    this.Ensure();
    return addV(
      this._origin[face],
      addV(scaleV(this._colAxis[face], col), scaleV(this._rowAxis[face], row))
    );
  }

  /**
   * (face,col,row)와 3D 위치가 동일한 "다른 면의 유효 셀"(엣지 짝)을 찾는다.
   * 큐브 모서리 위 공유 교점은 두 면에 셀이 하나씩 있고 3D 좌표가 같다.
   * 찾으면 { has: true, face, col, row }. 면 안쪽 셀(공유 아님)은 has:false.
   * TryStep은 unfold 후 짝을 건너뛰므로 짝 계산에 쓸 수 없어, 3D 위치로 직접 매칭.
   */
  TryGetSharedPair(face, col, row) {
    this.Ensure();

    // 가장자리 셀만 짝이 있을 수 있다 (안쪽/코너/범위 밖은 즉시 탈락).
    if (!this.IsValidLocal(col, row)) return { has: false, face: -1, col: -1, row: -1 };
    const n = this._n;
    const onEdge = col === 0 || col === n - 1 || row === 0 || row === n - 1;
    if (!onEdge) return { has: false, face: -1, col: -1, row: -1 };

    // 가장자리 셀은 큐브 모서리 위에 있어 정확히 두 면의 평면에 동시에 속한다.
    // 내 면이 아닌 그 평면(법선 성분 = +R)의 면에서 (col,row)를 역산하면 짝이다.
    const v = this.CellTo3D(face, col, row);
    for (let f = 0; f < FACE_COUNT; f++) {
      if (f === face) continue;
      if (Math.abs(dotV(v, this._normal[f]) - this._R) > 0.01) continue;
      const d = subV(v, this._origin[f]);
      const c = roundToInt(dotV(d, this._colAxis[f]));
      const r = roundToInt(dotV(d, this._rowAxis[f]));
      if (!this.IsValidLocal(c, r)) continue;
      return { has: true, face: f, col: c, row: r };
    }
    return { has: false, face: -1, col: -1, row: -1 };
  }

  // 큐브 표면 3D 점 → (face, col, row). 절댓값 최대 컴포넌트로 면 결정.
  Point3DToFaceLocal(p) {
    this.Ensure();
    const ax = Math.abs(p.x);
    const ay = Math.abs(p.y);
    const az = Math.abs(p.z);
    let face;
    if (ax >= ay && ax >= az) face = p.x > 0 ? FACE_R : FACE_L;
    else if (ay >= ax && ay >= az) face = p.y > 0 ? FACE_U : FACE_D;
    else face = p.z > 0 ? FACE_F : FACE_B;

    const d = subV(p, this._origin[face]);
    const col = roundToInt(dotV(d, this._colAxis[face]));
    const row = roundToInt(dotV(d, this._rowAxis[face]));
    return { face, col, row };
  }

  /**
   * (face,col,row)에서 (dCol,dRow) 방향으로 한 칸 step.
   * - 면 안: 같은 면, 좌표/방향 그대로
   * - 한 축만 면경계 횡단: 인접 면으로 좌표·방향 변환 (큐브 표면 unfold)
   * - 두 축 동시 횡단(꼭짓점 향함): 라인 종료
   * - 도착 칸이 코너 또는 무효: 라인 종료
   * 반환: { ok, face, col, row, dCol, dRow }
   */
  TryStep(face, col, row, dCol, dRow) {
    this.Ensure();
    const fail = { ok: false, face: -1, col: -1, row: -1, dCol: 0, dRow: 0 };

    const n = this._n;
    const R = this._R;
    const tc = col + dCol;
    const tr = row + dRow;
    const colOut = tc < 0 || tc >= n;
    const rowOut = tr < 0 || tr >= n;

    if (!colOut && !rowOut) {
      if (this.IsCornerCell(tc, tr)) return fail;
      return { ok: true, face, col: tc, row: tr, dCol, dRow };
    }

    if (colOut && rowOut) return fail; // 꼭짓점 향함

    // 가상 3D 위치 (면 좌표계에서 일단 면 밖으로 나간 위치)
    const pV = addV(
      this._origin[face],
      addV(scaleV(this._colAxis[face], tc), scaleV(this._rowAxis[face], tr))
    );

    // 면 결정 + 새 면 평면으로 클램프(투영). p = 클램프된 점(q).
    let nf;
    let p;
    const ax = Math.abs(pV.x);
    const ay = Math.abs(pV.y);
    const az = Math.abs(pV.z);
    if (ax > ay && ax > az) {
      nf = pV.x > 0 ? FACE_R : FACE_L;
      p = vec3(pV.x > 0 ? R : -R, pV.y, pV.z);
    } else if (ay > ax && ay > az) {
      nf = pV.y > 0 ? FACE_U : FACE_D;
      p = vec3(pV.x, pV.y > 0 ? R : -R, pV.z);
    } else if (az > ax && az > ay) {
      nf = pV.z > 0 ? FACE_F : FACE_B;
      p = vec3(pV.x, pV.y, pV.z > 0 ? R : -R);
    } else {
      // 꼭짓점/모서리 직격 (절댓값 tie) — 라인 종료
      return fail;
    }

    // unfold(펼침 회전): 단순 클램프는 새 면 법선 방향 오프셋을 "삭제"해
    // 대각선이 능선을 넘을 때 엉뚱한 칸에 착지한다(거리 불변식 붕괴).
    // 클램프로 잘려나간 높이 h(= pV의 nf-법선 성분)를 from 면 안쪽(-normal[face])으로
    // 되돌려, 두 면을 모서리에서 펼친 평면 위의 올바른 다음 교점을 얻는다.
    // 이렇게 하면 엣지 짝 칸을 건너뛰고 바로 다음 물리 교점에 착지한다.
    const h = dotV(subV(pV, p), this._normal[nf]);
    p = subV(p, scaleV(this._normal[face], h));

    // 결정된 면 좌표계에서 (col, row) 역산
    const d = subV(p, this._origin[nf]);
    const nc = roundToInt(dotV(d, this._colAxis[nf]));
    const nr = roundToInt(dotV(d, this._rowAxis[nf]));
    if (!this.IsValidLocal(nc, nr)) return fail;

    // 방향 변환 — unfold: 두 면을 가장자리에서 펼쳐 한 평면 위 직선 이동으로 표현
    //   edge     = normal[from] × normal[to]   (가장자리 단위 벡터)
    //   fromPerp = edge × normal[from]         (from 위 가장자리 수직축)
    //   toPerp   = edge × normal[to]           (to 위 가장자리 수직축)
    //   기존 step = edgeComp·edge + perpComp·fromPerp
    //   new step  = edgeComp·edge + perpComp·toPerp   ← from→to로 90° 꺾어줌
    const dir3D = addV(scaleV(this._colAxis[face], dCol), scaleV(this._rowAxis[face], dRow));
    const edge = crossV(this._normal[face], this._normal[nf]);
    const fromPerp = crossV(edge, this._normal[face]);
    const toPerp = crossV(edge, this._normal[nf]);
    const edgeComp = dotV(dir3D, edge);
    const perpComp = dotV(dir3D, fromPerp);
    const newDir3D = addV(scaleV(edge, edgeComp), scaleV(toPerp, perpComp));
    const ndc = roundToInt(dotV(newDir3D, this._colAxis[nf]));
    const ndr = roundToInt(dotV(newDir3D, this._rowAxis[nf]));

    return { ok: true, face: nf, col: nc, row: nr, dCol: ndc, dRow: ndr };
  }
}
