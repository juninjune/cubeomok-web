// CubeOmok 웹 뷰 — Three.js(CDN import map)로 CubeTopology/Board/WinDetector(logic/*.js) 상태를
// 3D 큐브로 렌더링하는 로컬 핫시트 2인용 프로토타입. 빌드 도구 없이 정적 파일로 동작.
//
// 원본 참고: IsekaiWorld/.../CubeOmok/Runtime/CubeView.cs (ComputeUpRotation/Slerp 방식)

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

import { CubeTopology, FACE_F, FACE_B, FACE_L, FACE_R, FACE_U, FACE_D } from './logic/topology.js';
import { Board, EMPTY, BLACK, WHITE } from './logic/board.js';
import { WinDetector } from './logic/windetector.js';

// ---- 게임 로직 인스턴스 (보드 크기 변경 시 buildCube가 재생성) ----
//
// 보드 크기 표기: UI의 "3×3~7×7"은 한 면의 자기 칸(내부) 기준이다. 바깥 링은 능선 위라
// 이웃 면과 공유하는 칸이므로 면의 소유 영역은 (격자N-2)². 격자N = 내부 + 2 = 5..9.
const INNER_DEFAULT = 5; // 기본 5×5 (격자 7 — 기존 크기)
const innerToGridN = (inner) => inner + 2;

// 착수 순서 모드 ('fixed' = 흑백·흑백, 'alternate' = 흑백·백흑). 크기 변경(보드 재생성)
// 후에도 유지되도록 뷰 쪽에 보관하고 buildCube가 새 Board에 다시 적용한다.
let turnMode = 'fixed';

let topology = null;
let board = null;
let winDetector = null;

const FACE_LETTERS = { [FACE_F]: 'F', [FACE_B]: 'B', [FACE_L]: 'L', [FACE_R]: 'R', [FACE_U]: 'U', [FACE_D]: 'D' };
const FACE_NAMES_KO = {
  [FACE_F]: 'F (정면)',
  [FACE_B]: 'B (뒷면)',
  [FACE_L]: 'L (왼쪽)',
  [FACE_R]: 'R (오른쪽)',
  [FACE_U]: 'U (윗면)',
  [FACE_D]: 'D (아랫면)',
};
// 밝고 발랄한 파스텔 팔레트. 면끼리 색상환에서 충분히 벌려 두어(파랑/보라/민트/살구/
// 레몬/라벤더) 회전 중에도 어느 면인지 색만으로 구분된다.
const FACE_COLORS = {
  [FACE_F]: 0x7fa8ff,
  [FACE_B]: 0xc98cf0,
  [FACE_L]: 0x6fdcb0,
  [FACE_R]: 0xffb066,
  [FACE_U]: 0xf2e06a,
  [FACE_D]: 0xaeb8d8,
};
const ALL_FACES = [FACE_F, FACE_B, FACE_L, FACE_R, FACE_U, FACE_D];

// ---- three.js 기본 셋업 ----

const app = document.getElementById('app');

const scene = new THREE.Scene();

// 배경: 위는 맑은 하늘색, 아래는 따뜻한 크림색으로 떨어지는 세로 그라디언트.
// 단색 어두운 배경이 전체를 칙칙하게 눌러서, 화면 자체를 밝은 쪽으로 끌어올린다.
function makeSkyTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 4;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, '#8fd0ff');
  g.addColorStop(0.45, '#cfe6ff');
  g.addColorStop(1, '#ffeede');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 4, 256);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
scene.background = makeSkyTexture();
// 안개는 배경 밝은 쪽 색으로 맞추고 멀리 밀어 둔다 — 뿌옇게 덮지 않고 원경만 살짝 눕힌다.
scene.fog = new THREE.Fog(0xdcecff, 26, 52);

const camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.1, 100);
camera.position.set(7.5, 6.2, 9);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
// 광량을 크게 올리면 하이라이트가 흰색으로 뭉개지므로 필름 톤매핑으로 받아낸다.
// 노출은 밝기 전체를 한 번에 조절하는 손잡이 — 더 밝게/차분하게는 이 값부터.
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
app.appendChild(renderer.domElement);

// 환경맵(밝은 실내). "반짝반짝"의 핵심 — 방향광만으로는 점 하이라이트 하나뿐이지만,
// 환경 반사가 있어야 돌·큐브 표면이 각도마다 다르게 빛나며 윤이 난다.
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
pmrem.dispose();

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.minDistance = 5;
controls.maxDistance = 20;
controls.target.set(0, 0, 0);
controls.update();

// ---- 조명 + 바닥 (디오라마) ----

// 하늘색-크림색 반구광으로 바닥까지 띄우고, 환경맵이 이미 전방위를 채우므로
// 앰비언트는 그림자만 살짝 열어 주는 정도로 남긴다(과하면 대비가 죽어 다시 밋밋해진다).
scene.add(new THREE.HemisphereLight(0xcfe8ff, 0xffe2bd, 1.5));
scene.add(new THREE.AmbientLight(0xffffff, 0.35));

const keyLight = new THREE.DirectionalLight(0xfff6e8, 2.6);
keyLight.position.set(6, 10, 5);
keyLight.castShadow = true;
keyLight.shadow.mapSize.set(1024, 1024);
keyLight.shadow.camera.near = 1;
keyLight.shadow.camera.far = 30;
keyLight.shadow.camera.left = -8;
keyLight.shadow.camera.right = 8;
keyLight.shadow.camera.top = 8;
keyLight.shadow.camera.bottom = -8;
keyLight.shadow.bias = -0.0015;
scene.add(keyLight);

// 서로 반대편에서 들어오는 컬러 림라이트 2개. 광택 있는 표면의 가장자리에
// 청록/분홍 하이라이트가 얹혀 각도를 틀 때마다 색이 튀어 오른다.
const rimCool = new THREE.DirectionalLight(0x74e4ff, 1.1);
rimCool.position.set(-7, 3, -6);
scene.add(rimCool);

const rimWarm = new THREE.DirectionalLight(0xff9ec8, 0.9);
rimWarm.position.set(5, -4, -7);
scene.add(rimWarm);

const floorGeo = new THREE.CircleGeometry(11, 48);
// 밝은 바닥 — 그림자가 새까맣게 뭉치지 않고 부드러운 회색으로 떨어진다.
const floorMat = new THREE.MeshStandardMaterial({ color: 0xeaf0fb, roughness: 0.6, metalness: 0.05 });
const floor = new THREE.Mesh(floorGeo, floorMat);
floor.rotation.x = -Math.PI / 2;
floor.position.y = -4.4;
floor.receiveShadow = true;
scene.add(floor);

// ---- 큐브 루트 (Board.transform 대응 — 이 그룹을 회전시켜 활성 면을 윗면으로) ----

const cubeRoot = new THREE.Group();
scene.add(cubeRoot);

// ---- 그리드 텍스처 (면마다 색조 + 워터마크 라벨 문자를 배경에 직접 굽는다) ----
//
// 캔버스는 표준 top-left 원점으로 그린다. PlaneGeometry의 UV는 로컬 X(=colAxis, "오른쪽")를
// u, 로컬 Y(=rowAxis, "위쪽")를 v로 매핑하고, CanvasTexture는 기본 flipY=true라 canvas의
// 위쪽(y=0)이 v=1("위")에 대응한다 — 즉 캔버스에 글자를 그냥 정방향으로 그리면 모든 면에서
// (F/B/L/R/U/D 축 정의가 전부 normal = colAxis × rowAxis 우수계이므로) 밖에서 봤을 때
// 좌우/상하가 뒤집히지 않는다.
function makeFaceTexture(baseColorHex, letter, divisions) {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  const base = new THREE.Color(baseColorHex);
  ctx.fillStyle = `rgb(${Math.round(base.r * 255)}, ${Math.round(base.g * 255)}, ${Math.round(base.b * 255)})`;
  ctx.fillRect(0, 0, size, size);

  // 면 전체를 채우는 워터마크 라벨 — 그리드/돌 가독성을 해치지 않도록 보드색 대비 살짝만
  // 진하게/연하게(밝기 ±10%) 칠하고, 이후 그려지는 격자선·테두리가 그 위에 덮인다.
  const hsl = { h: 0, s: 0, l: 0 };
  base.getHSL(hsl);
  const wmLightness = hsl.l < 0.5 ? Math.min(1, hsl.l + 0.1) : Math.max(0, hsl.l - 0.1);
  const wmColor = new THREE.Color().setHSL(hsl.h, hsl.s, wmLightness);
  ctx.fillStyle = `rgb(${Math.round(wmColor.r * 255)}, ${Math.round(wmColor.g * 255)}, ${Math.round(wmColor.b * 255)})`;
  ctx.font = `bold ${Math.round(size * 0.72)}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(letter, size / 2, size / 2 + size * 0.02);

  // 가운데를 희게 띄우는 광택(비네트를 어둡게 까는 대신 밝은 쪽으로 뒤집었다).
  const grad = ctx.createRadialGradient(size * 0.38, size * 0.3, size * 0.05, size / 2, size / 2, size * 0.8);
  grad.addColorStop(0, 'rgba(255,255,255,0.34)');
  grad.addColorStop(0.55, 'rgba(255,255,255,0.08)');
  grad.addColorStop(1, 'rgba(0,0,0,0.06)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // 격자선 (col/row 0..divisions → divisions등분선). 밝은 파스텔 위라 순검정 대신
  // 남색 계열로 옅게 — 선이 튀지 않으면서 교점은 또렷하다.
  ctx.strokeStyle = 'rgba(38,46,80,0.45)';
  ctx.lineWidth = 2.5;
  for (let i = 0; i <= divisions; i++) {
    const t = (i / divisions) * size;
    ctx.beginPath();
    ctx.moveTo(t, 0);
    ctx.lineTo(t, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, t);
    ctx.lineTo(size, t);
    ctx.stroke();
  }

  // 테두리는 그리지 않는다 — 바깥 격자선(t=0, t=size)이 곧 면의 경계이고, 라운드 처리 후
  // 그 선은 모서리 능선 정중앙에 놓인다. 인접 면의 같은 선과 반쪽씩 만나 온전한 한 줄이 되므로,
  // 여기에 테두리를 덧그리면 두 면 몫이 겹쳐 능선이 검은 띠로 뭉개지고 교점이 안 보인다.

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

// ---- 벡터 헬퍼: topology의 {x,y,z} → THREE.Vector3 ----

function toV3(v) {
  return new THREE.Vector3(v.x, v.y, v.z);
}

// 로컬 X,Y,Z 축을 지정된 world 방향으로 매핑하는 쿼터니언 (Unity LookRotation과 동등한
// 순수 기저-변환 구성; makeBasis로 회전행렬을 만들고 쿼터니언으로 추출).
function quaternionFromBasis(xAxis, yAxis, zAxis) {
  const m = new THREE.Matrix4().makeBasis(xAxis, yAxis, zAxis);
  return new THREE.Quaternion().setFromRotationMatrix(m);
}

// Unity Quaternion.LookRotation(forward, upwards) 대응.
function lookRotation(forward, upwards) {
  const fwd = forward.clone().normalize();
  const right = new THREE.Vector3().crossVectors(upwards, fwd).normalize();
  const correctedUp = new THREE.Vector3().crossVectors(fwd, right).normalize();
  return quaternionFromBasis(right, correctedUp, fwd);
}

// CubeView.ComputeUpRotation 포팅: 면 f가 윗면(+Y)으로 오는 cubeRoot 회전.
// fromQuat을 주면 방위각 자유도를 활용한다 — 어느 면이 위인지는 같아도 world +Y 둘레
// yaw(90°k)를 곱한 4가지 자세가 전부 유효한데, 기본 자세 하나만 고집하면 인접면 전환도
// 정렬 뒤틀림 탓에 90°를 넘는 회전이 나온다. 현재 자세에서 회전량이 최소인 것을 골라
// FDRUBL 인접면 시퀀스에서 매 전환이 정확히 90° 롤이 되게 한다.
function computeUpRotation(face, fromQuat = null) {
  const nf = toV3(topology.FaceNormal(face));
  const cf = toV3(topology.FaceColAxis(face));
  const qCur = lookRotation(new THREE.Vector3().crossVectors(cf, nf), nf);

  const nu = toV3(topology.FaceNormal(FACE_U));
  const cu = toV3(topology.FaceColAxis(FACE_U));
  const qTgt = lookRotation(new THREE.Vector3().crossVectors(cu, nu), nu);

  const base = qTgt.clone().multiply(qCur.clone().invert());
  if (fromQuat === null) return base;

  let best = base;
  let bestAngle = base.angleTo(fromQuat);
  const Y = new THREE.Vector3(0, 1, 0);
  for (let k = 1; k < 4; k++) {
    const cand = new THREE.Quaternion()
      .setFromAxisAngle(Y, (Math.PI / 2) * k)
      .multiply(base);
    const angle = cand.angleTo(fromQuat);
    if (angle < bestAngle) {
      bestAngle = angle;
      best = cand;
    }
  }
  return best;
}

// ---- 라운드 큐브 투영 ----
//
// 셀 격자는 -3..+3이라 바깥 링(col/row = 0 또는 6)이 정확히 큐브 모서리 선 위에 있다.
// 그래서 각진 면 뒤에 라운드 박스를 덧대는 방식은 못 쓴다 — 그 셀들이 필렛 위로 떠버린다.
// 대신 면 자체(플레이트·셀·돌)를 rounded-box 표면으로 투영한다:
//   c = clamp(p, ±FLAT),  surface = c + r * normalize(p - c)
// 안쪽 5x5 셀은 제자리에 있고 바깥 링만 모서리 필렛의 능선 정중앙(45°)으로 말려든다.
// 인접 면의 짝 셀도 같은 점으로 투영되므로 능선에서 두 면이 정확히 맞물린다(코너의 3면도 동일).
let CUBE_R = 3; // 큐브 중심 → 면까지 거리 = (격자N-1)/2. buildCube가 갱신.
// 모서리 필렛 반경 — 셀 간격(1) 기준 로컬 고정. 보드 크기와 무관하게 능선 부근 셀 배치가
// 동일해져(바깥 링-이웃 간격 항상 ≈0.78) 히트 디스크 크기를 다시 잴 필요가 없다.
// 키우면 더 둥글어진다 (1.0 초과 시 안쪽 셀까지 휘기 시작).
const EDGE_RADIUS = 0.9;
let FLAT = CUBE_R - EDGE_RADIUS;

// 각진 큐브 표면 위의 점 → 라운드 큐브 표면 위의 점 + 그 지점의 정확한(해석적) 법선.
function roundProject(p) {
  const c = new THREE.Vector3(
    THREE.MathUtils.clamp(p.x, -FLAT, FLAT),
    THREE.MathUtils.clamp(p.y, -FLAT, FLAT),
    THREE.MathUtils.clamp(p.z, -FLAT, FLAT)
  );
  // 각진 큐브 표면 위 점은 최소 한 성분이 ±3이라 (p - c) 길이가 최소 EDGE_RADIUS — 0 나눗셈 없음.
  const n = p.clone().sub(c).normalize();
  return { pos: c.add(n.clone().multiplyScalar(EDGE_RADIUS)), normal: n };
}

// 플레이트 테셀레이션용 축 샘플값(-3..3). 평탄부는 성기게(어차피 평면), 필렛 구간은
// 각도 균등(θ 0→45°, s = FLAT + r·tanθ)으로 촘촘히 뜬다.
function axisSamples(filletSegs, flatSegs) {
  const s = [];
  for (let i = filletSegs; i >= 1; i--) {
    s.push(-(FLAT + EDGE_RADIUS * Math.tan((Math.PI / 4) * (i / filletSegs))));
  }
  for (let i = 0; i <= flatSegs; i++) s.push(-FLAT + (2 * FLAT * i) / flatSegs);
  for (let i = 1; i <= filletSegs; i++) {
    s.push(FLAT + EDGE_RADIUS * Math.tan((Math.PI / 4) * (i / filletSegs)));
  }
  // tan(45°)의 부동소수 오차 보정 — 끝점이 정확히 ±3이어야 인접 면과 능선에서 맞물린다.
  s[0] = -CUBE_R;
  s[s.length - 1] = CUBE_R;
  return s;
}

// 라운드 처리된 면 플레이트 지오메트리. 로컬 6x6 평면을 격자로 뜬 뒤 각 정점을 투영한다.
// UV를 샘플값에서 그대로 뽑으므로(= CellTo3D와 같은 파라미터화) 격자선과 셀 위치가
// 필렛 위에서도 자동으로 일치한다 — 격자가 라운드를 따라 휘어 감기고 교점은 제자리에 남는다.
function buildFaceGeometry(normal, colAxis, rowAxis) {
  const S = axisSamples(10, 4);
  const n = S.length;
  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];

  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const p = normal
        .clone()
        .multiplyScalar(CUBE_R)
        .addScaledVector(colAxis, S[i])
        .addScaledVector(rowAxis, S[j]);
      const r = roundProject(p);
      positions.push(r.pos.x, r.pos.y, r.pos.z);
      normals.push(r.normal.x, r.normal.y, r.normal.z);
      uvs.push((S[i] + CUBE_R) / (CUBE_R * 2), (S[j] + CUBE_R) / (CUBE_R * 2));
    }
  }
  // (colAxis, rowAxis, normal)이 우수계라 이 순서가 바깥에서 봤을 때 CCW(정면).
  for (let j = 0; j < n - 1; j++) {
    for (let i = 0; i < n - 1; i++) {
      const a = j * n + i;
      indices.push(a, a + 1, a + n + 1, a, a + n + 1, a + n);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

// ---- 면 플레이트 + 라벨 + 셀 히트타깃 생성 (buildCube가 크기별로 재구성) ----

let cellHitsByFace = new Map(); // 면별 레이캐스트 대상 (userData: {face,col,row})
let plateMeshes = []; // 차폐 판정용 (반대편에서 큐브를 뚫고 클릭하는 것 방지)
const stoneMeshByIndex = new Map(); // globalIndex -> Mesh
let cubeDisposables = []; // 크기 변경 시 dispose할 GPU 자원 (지오메트리/재질/텍스처)

// 돌은 유약 바른 바둑알처럼 — 거칠기를 확 낮추고 환경 반사를 강하게 받게 한다.
// 검은 돌은 특히 반사가 유일한 형태 단서라, 광택이 없으면 밝은 배경에서 그냥 검은 원판이 된다.
const blackStoneMat = new THREE.MeshStandardMaterial({
  color: 0x1d2028,
  roughness: 0.08,
  metalness: 0.2,
  envMapIntensity: 1.6,
});
const whiteStoneMat = new THREE.MeshStandardMaterial({
  color: 0xfcfdff,
  roughness: 0.06,
  metalness: 0.1,
  envMapIntensity: 1.4,
});
const blackWinMat = new THREE.MeshStandardMaterial({
  color: 0x1d2028,
  roughness: 0.08,
  metalness: 0.2,
  envMapIntensity: 1.6,
  emissive: 0xffcf5c,
  emissiveIntensity: 0.9,
});
const whiteWinMat = new THREE.MeshStandardMaterial({
  color: 0xfcfdff,
  roughness: 0.06,
  metalness: 0.1,
  envMapIntensity: 1.4,
  emissive: 0xffcf5c,
  emissiveIntensity: 0.8,
});

const stoneGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.16, 24);
// 히트 디스크 반경: 라운드 투영으로 바깥 링 셀 간격은 약 0.78, 꼭짓점(구면 코너)과
// 이웃 능선 셀 간격은 최소 0.6412까지 좁아진다(전 크기 공통 — 필렛이 로컬 고정이라).
// 디스크가 겹치면 어느 칸이 잡힐지 애매해지므로 그 절반(0.32)보다 작게 잡는다.
const hitGeo = new THREE.CircleGeometry(0.31, 16);
const hitMat = new THREE.MeshBasicMaterial({ visible: false });
const AXIS_Y = new THREE.Vector3(0, 1, 0);
const AXIS_Z = new THREE.Vector3(0, 0, 1);

// 격자 크기 n으로 게임 로직 + 큐브 씬 전체를 (재)구성한다. 크기 변경 = 새 게임.
function buildCube(gridN) {
  // 이전 크기의 씬 오브젝트/GPU 자원 정리 (첫 호출 땐 전부 빈 상태라 no-op).
  for (const child of [...cubeRoot.children]) cubeRoot.remove(child);
  for (const d of cubeDisposables) d.dispose();
  cubeDisposables = [];
  stoneMeshByIndex.clear();
  cellHitsByFace = new Map(ALL_FACES.map((f) => [f, []]));
  plateMeshes = [];

  topology = new CubeTopology(gridN);
  board = new Board(topology, null);
  winDetector = new WinDetector(board, topology);
  board._winDetector = winDetector;
  board.SetTurnMode(turnMode); // 새 보드라 리셋은 무해 — 모드만 이어받는다

  CUBE_R = (gridN - 1) / 2;
  FLAT = CUBE_R - EDGE_RADIUS;
  // 로컬 셀 간격은 항상 1로 두고(토폴로지 정수 좌표 정합) 그룹 스케일로 화면상
  // 큐브 크기를 고정한다 — 보드가 클수록 칸·돌이 촘촘해 보인다.
  cubeRoot.scale.setScalar(3 / CUBE_R);

  const n = topology.N;
  for (const face of ALL_FACES) {
    const normal = toV3(topology.FaceNormal(face));
    const colAxis = toV3(topology.FaceColAxis(face));
    // topology는 rowAxis를 직접 노출하지 않으므로 CellTo3D(0,0)→(0,1) 차분으로 역산한다.
    const rowAxis = deriveRowAxis(face);

    // 큐브 표면도 살짝 유약을 먹여 라운드 모서리를 따라 하이라이트가 흐르게 한다.
    const faceTex = makeFaceTexture(FACE_COLORS[face], FACE_LETTERS[face], n - 1);
    const plateMat = new THREE.MeshStandardMaterial({
      map: faceTex,
      roughness: 0.32,
      metalness: 0.06,
      envMapIntensity: 0.9,
    });
    // 지오메트리를 큐브 로컬 좌표로 직접 굽는다(라운드 투영이 로컬 기준) — 별도 회전/이동 없음.
    const plateGeo = buildFaceGeometry(normal, colAxis, rowAxis);
    const plate = new THREE.Mesh(plateGeo, plateMat);
    plate.receiveShadow = true;
    plate.castShadow = true;
    cubeRoot.add(plate);
    plateMeshes.push(plate);
    cubeDisposables.push(faceTex, plateMat, plateGeo);

    // 셀 히트타깃 + 돌 메시(꼭짓점 코너 칸 포함 — 3면이 같은 점에 하나씩 만들고
    // IsDisplayCell이 하나만 표시). 둘 다 라운드 표면 위로 투영하고, 그 지점의 필렛
    // 법선을 따라 세운다 — 능선 칸은 45°, 꼭짓점 칸은 구면 코너 법선으로 기운다.
    const hits = cellHitsByFace.get(face);
    for (let col = 0; col < n; col++) {
      for (let row = 0; row < n; row++) {
        if (!topology.IsValidLocal(col, row)) continue;
        const { pos, normal: cellNormal } = roundProject(toV3(topology.CellTo3D(face, col, row)));

        const hit = new THREE.Mesh(hitGeo, hitMat);
        hit.quaternion.setFromUnitVectors(AXIS_Z, cellNormal);
        hit.position.copy(pos.clone().addScaledVector(cellNormal, 0.03));
        hit.userData = { face, col, row };
        cubeRoot.add(hit);
        hits.push(hit);

        const idx = topology.ToGlobalIndex(face, col, row);
        const stone = new THREE.Mesh(stoneGeo, blackStoneMat);
        stone.quaternion.setFromUnitVectors(AXIS_Y, cellNormal);
        stone.position.copy(pos.clone().addScaledVector(cellNormal, 0.12));
        stone.castShadow = true;
        stone.visible = false;
        cubeRoot.add(stone);
        stoneMeshByIndex.set(idx, stone);
      }
    }
  }

  // 회전 상태 리셋: 시작 면(F)을 애니메이션 없이 즉시 윗면으로 스냅.
  lastFace = board.ActiveFace;
  targetQuat = computeUpRotation(lastFace);
  cubeRoot.quaternion.copy(targetQuat);
  animating = false;
  board.SetRotating(false);
}

// topology 내부 rowAxis를 외부에 노출하는 API가 없으므로, colAxis/normal로부터
// 면별 실제 rowAxis를 CellTo3D(0,0)→(0,1) 차분으로 역산한다 (row+1 방향 = rowAxis).
function deriveRowAxis(face) {
  const p0 = toV3(topology.CellTo3D(face, 0, 0));
  // (0,0)은 코너라 유효 셀은 아니지만 CellTo3D 자체는 순수 좌표 계산이라 값은 유효하다.
  const p1 = toV3(topology.CellTo3D(face, 0, 1));
  return p1.sub(p0).normalize();
}

// ---- 회전 애니메이션 (활성 면을 윗면으로) ----

let lastFace = -1;
let targetQuat = new THREE.Quaternion();
let animating = false;

buildCube(innerToGridN(INNER_DEFAULT));

const ROTATE_SPEED_DEG_PER_SEC = 150;
const SNAP_ANGLE_RAD = THREE.MathUtils.degToRad(0.5);

function updateRotationTarget() {
  const face = board.ActiveFace;
  if (face !== lastFace) {
    lastFace = face;
    // 현재 자세 기준 최소 회전 방위각 선택 — FDRUBL에서 항상 90° 롤.
    targetQuat = computeUpRotation(face, cubeRoot.quaternion);
    animating = true;
    board.SetRotating(true);
  }
}

// ---- 보드 상태 → 화면 반영 ----

function refreshStones() {
  const n = topology.N;
  for (const face of ALL_FACES) {
    for (let col = 0; col < n; col++) {
      for (let row = 0; row < n; row++) {
        if (!topology.IsValidLocal(col, row)) continue;
        const idx = topology.ToGlobalIndex(face, col, row);
        const stone = stoneMeshByIndex.get(idx);
        const cell = board.GetCell(face, col, row);
        const isDisplay = board.IsDisplayCell(face, col, row);
        if (cell === EMPTY || !isDisplay) {
          stone.visible = false;
          continue;
        }
        stone.visible = true;
        const isWin = board.IsGameOver() && board.IsInWinLine(idx);
        if (cell === BLACK) stone.material = isWin ? blackWinMat : blackStoneMat;
        else stone.material = isWin ? whiteWinMat : whiteStoneMat;
      }
    }
  }
}

const turnStoneEl = document.getElementById('turn-stone');
const turnLabelEl = document.getElementById('turn-label');
const activeFaceNameEl = document.getElementById('active-face-name');
const btnUndo = document.getElementById('btn-undo');
const btnReset = document.getElementById('btn-reset');
const winBannerEl = document.getElementById('win-banner');

// ---- 면 진행 순서 칩 (하단 중앙, FDRUBL 고정 순서 — 크기 변경과 무관) ----

const faceStripEl = document.getElementById('face-strip');
const faceChipByFace = new Map();
for (const face of board.FaceSequence) {
  if (faceChipByFace.size > 0) {
    const sep = document.createElement('span');
    sep.className = 'face-sep';
    sep.textContent = '›';
    faceStripEl.appendChild(sep);
  }
  const chip = document.createElement('div');
  chip.className = 'face-chip';
  chip.style.background = '#' + FACE_COLORS[face].toString(16).padStart(6, '0');
  chip.textContent = FACE_LETTERS[face];
  chip.title = FACE_NAMES_KO[face];
  faceStripEl.appendChild(chip);
  faceChipByFace.set(face, chip);
}

function refreshFaceStrip() {
  const cur = board.ActiveFace;
  const next = board.PeekFace(1);
  const over = board.IsGameOver();
  for (const [face, chip] of faceChipByFace) {
    chip.classList.toggle('current', face === cur);
    chip.classList.toggle('next', !over && face === next);
  }
}

function refreshHUD() {
  activeFaceNameEl.textContent = FACE_NAMES_KO[board.ActiveFace];
  btnUndo.disabled = !board.CanUndo;
  refreshFaceStrip();

  if (board.IsGameOver()) {
    const winnerIsBlack = board.Winner === BLACK;
    turnStoneEl.classList.toggle('white', !winnerIsBlack);
    turnLabelEl.textContent = '게임 종료';
    winBannerEl.textContent = winnerIsBlack ? '흑 승리!' : '백 승리!';
    winBannerEl.classList.add('show');
  } else {
    const next = board.NextColor();
    turnStoneEl.classList.toggle('white', next === WHITE);
    turnLabelEl.textContent = next === BLACK ? '흑 차례' : '백 차례';
    winBannerEl.classList.remove('show');
  }
}

function refreshAll() {
  refreshStones();
  refreshHUD();
  updateRotationTarget();
}

refreshAll();

// ---- 입력: 클릭(레이캐스트)으로 착수, 드래그(카메라 궤도)와 구분 ----

const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
let downPos = null;

function onPointerDown(e) {
  downPos = { x: e.clientX, y: e.clientY };
}

function onPointerUp(e) {
  if (!downPos) return;
  const dx = e.clientX - downPos.x;
  const dy = e.clientY - downPos.y;
  downPos = null;
  if (Math.hypot(dx, dy) > 6) return; // 드래그였음 — 클릭 아님

  if (board.IsRotating) return; // 회전 애니메이션 중엔 입력 잠금
  if (board.IsGameOver()) return;

  pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
  pointer.y = -(e.clientY / window.innerHeight) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);

  // 착수 면(윗면)의 셀만 대상 — VRChat 버전(CellButton)이 정면 외 콜라이더를 끄는 것과 동일.
  // 능선 칸은 인접 두 면의 셀이 3D 좌표까지 같아서, 6면을 다 쏘면 옆면 셀이 잡혀 오클릭이 된다.
  // 플레이트도 함께 쏘아 최근접 히트가 셀일 때만 착수 — 큐브 반대편에서 뚫고 두는 것을 막는다.
  const hits = raycaster.intersectObjects(cellHitsByFace.get(board.ActiveFace).concat(plateMeshes), false);
  if (hits.length === 0) return;

  const { face, col, row } = hits[0].object.userData;
  if (face === undefined) return; // 플레이트가 먼저 맞음 = 셀이 큐브에 가려져 있음

  const placed = board.ApplyMove(face, col, row);
  if (placed) {
    refreshAll();
  }
}

renderer.domElement.addEventListener('pointerdown', onPointerDown);
renderer.domElement.addEventListener('pointerup', onPointerUp);

// ---- 버튼 ----

btnUndo.addEventListener('click', () => {
  if (board.UndoLast()) refreshAll();
});

btnReset.addEventListener('click', () => {
  board.Clear();
  refreshAll(); // updateRotationTarget이 F로의 복귀 회전을 애니메이션으로 처리
});

// ---- 보드 크기 선택 (내부 3×3~7×7 = 격자 5..9). 변경 = 새 게임 + 씬 재구성 ----

const sizeBtns = Array.from(document.querySelectorAll('#size-btns button'));
for (const btn of sizeBtns) {
  btn.addEventListener('click', () => {
    const gridN = innerToGridN(Number(btn.dataset.inner));
    if (topology.N === gridN) return;
    buildCube(gridN);
    for (const b of sizeBtns) b.classList.toggle('active', b === btn);
    refreshAll();
  });
}

// ---- 착수 순서 모드 토글. 변경 = 새 게임 (Board.SetTurnMode가 리셋) ----

const modeBtns = Array.from(document.querySelectorAll('#mode-btns button'));
for (const btn of modeBtns) {
  btn.addEventListener('click', () => {
    const mode = btn.dataset.mode;
    if (mode === turnMode) return;
    turnMode = mode;
    board.SetTurnMode(mode);
    for (const b of modeBtns) b.classList.toggle('active', b === btn);
    refreshAll(); // F 복귀 회전은 updateRotationTarget이 애니메이션 처리
  });
}

// ---- 리사이즈 ----

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// ---- 애니메이션 루프 ----

const clock = new THREE.Clock();

function animate() {
  requestAnimationFrame(animate);
  const delta = clock.getDelta();

  if (animating) {
    const step = THREE.MathUtils.degToRad(ROTATE_SPEED_DEG_PER_SEC) * delta;
    cubeRoot.quaternion.rotateTowards(targetQuat, step);
    if (cubeRoot.quaternion.angleTo(targetQuat) <= SNAP_ANGLE_RAD) {
      cubeRoot.quaternion.copy(targetQuat);
      animating = false;
      board.SetRotating(false);
    }
  }

  controls.update();
  renderer.render(scene, camera);
}

animate();
