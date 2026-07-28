// CubeOmok 웹 뷰 — Three.js(CDN import map)로 CubeTopology/Board/WinDetector(logic/*.js) 상태를
// 3D 큐브로 렌더링하는 로컬 핫시트 2인용 프로토타입. 빌드 도구 없이 정적 파일로 동작.
//
// 원본 참고: IsekaiWorld/.../CubeOmok/Runtime/CubeView.cs (ComputeUpRotation/Slerp 방식)

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

import { CubeTopology, FACE_F, FACE_B, FACE_L, FACE_R, FACE_U, FACE_D, N } from './logic/topology.js';
import { Board, EMPTY, BLACK, WHITE } from './logic/board.js';
import { WinDetector } from './logic/windetector.js';

// ---- 게임 로직 인스턴스 ----

const topology = new CubeTopology();
const board = new Board(topology, null);
const winDetector = new WinDetector(board, topology);
board._winDetector = winDetector;

const FACE_LETTERS = { [FACE_F]: 'F', [FACE_B]: 'B', [FACE_L]: 'L', [FACE_R]: 'R', [FACE_U]: 'U', [FACE_D]: 'D' };
const FACE_NAMES_KO = {
  [FACE_F]: 'F (정면)',
  [FACE_B]: 'B (뒷면)',
  [FACE_L]: 'L (왼쪽)',
  [FACE_R]: 'R (오른쪽)',
  [FACE_U]: 'U (윗면)',
  [FACE_D]: 'D (아랫면)',
};
const FACE_COLORS = {
  [FACE_F]: 0x5d739e,
  [FACE_B]: 0x8a5d9e,
  [FACE_L]: 0x5d9e78,
  [FACE_R]: 0x9e7d5d,
  [FACE_U]: 0x9ea45d,
  [FACE_D]: 0x6a6a75,
};
const ALL_FACES = [FACE_F, FACE_B, FACE_L, FACE_R, FACE_U, FACE_D];

// ---- three.js 기본 셋업 ----

const app = document.getElementById('app');

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x14161c);
scene.fog = new THREE.Fog(0x14161c, 18, 34);

const camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.1, 100);
camera.position.set(7.5, 6.2, 9);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
app.appendChild(renderer.domElement);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.minDistance = 5;
controls.maxDistance = 20;
controls.target.set(0, 0, 0);
controls.update();

// ---- 조명 + 바닥 (디오라마) ----

scene.add(new THREE.HemisphereLight(0x9db4ff, 0x1a1712, 0.55));
scene.add(new THREE.AmbientLight(0xffffff, 0.18));

const keyLight = new THREE.DirectionalLight(0xfff2e0, 1.1);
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

const rimLight = new THREE.DirectionalLight(0x7aa2ff, 0.35);
rimLight.position.set(-6, 4, -6);
scene.add(rimLight);

const floorGeo = new THREE.CircleGeometry(11, 48);
const floorMat = new THREE.MeshStandardMaterial({ color: 0x1c1e26, roughness: 0.95, metalness: 0.0 });
const floor = new THREE.Mesh(floorGeo, floorMat);
floor.rotation.x = -Math.PI / 2;
floor.position.y = -4.4;
floor.receiveShadow = true;
scene.add(floor);

// ---- 큐브 루트 (Board.transform 대응 — 이 그룹을 회전시켜 활성 면을 윗면으로) ----

const cubeRoot = new THREE.Group();
scene.add(cubeRoot);

// ---- 그리드 텍스처 (면마다 색조만 다르게) ----

function makeFaceTexture(baseColorHex) {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  const base = new THREE.Color(baseColorHex);
  ctx.fillStyle = `rgb(${Math.round(base.r * 255)}, ${Math.round(base.g * 255)}, ${Math.round(base.b * 255)})`;
  ctx.fillRect(0, 0, size, size);

  // 은은한 비네트
  const grad = ctx.createRadialGradient(size / 2, size / 2, size * 0.1, size / 2, size / 2, size * 0.72);
  grad.addColorStop(0, 'rgba(255,255,255,0.05)');
  grad.addColorStop(1, 'rgba(0,0,0,0.12)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // 7x7 격자선 (col=0..6, row=0..6 → 6등분선)
  ctx.strokeStyle = 'rgba(20,20,25,0.55)';
  ctx.lineWidth = 2.5;
  for (let i = 0; i <= 6; i++) {
    const t = (i / 6) * size;
    ctx.beginPath();
    ctx.moveTo(t, 0);
    ctx.lineTo(t, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, t);
    ctx.lineTo(size, t);
    ctx.stroke();
  }

  // 테두리
  ctx.strokeStyle = 'rgba(10,10,12,0.7)';
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, size - 6, size - 6);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeLabelSprite(letter) {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, size, size);
  ctx.fillStyle = 'rgba(10,10,14,0.55)';
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, size * 0.42, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#eef0f5';
  ctx.font = 'bold 64px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(letter, size / 2, size / 2 + 4);

  const tex = new THREE.CanvasTexture(canvas);
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(0.6, 0.6, 1);
  return sprite;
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
function computeUpRotation(face) {
  const nf = toV3(topology.FaceNormal(face));
  const cf = toV3(topology.FaceColAxis(face));
  const qCur = lookRotation(new THREE.Vector3().crossVectors(cf, nf), nf);

  const nu = toV3(topology.FaceNormal(FACE_U));
  const cu = toV3(topology.FaceColAxis(FACE_U));
  const qTgt = lookRotation(new THREE.Vector3().crossVectors(cu, nu), nu);

  return qTgt.clone().multiply(qCur.clone().invert());
}

// ---- 면 플레이트 + 라벨 + 셀 히트타깃 생성 ----

const cellHitMeshes = []; // 레이캐스트 대상 (userData: {face,col,row})
const stoneMeshByIndex = new Map(); // globalIndex -> Mesh

const blackStoneMat = new THREE.MeshStandardMaterial({ color: 0x17181c, roughness: 0.35, metalness: 0.05 });
const whiteStoneMat = new THREE.MeshStandardMaterial({ color: 0xf2f3f6, roughness: 0.35, metalness: 0.05 });
const blackWinMat = new THREE.MeshStandardMaterial({
  color: 0x17181c,
  roughness: 0.25,
  emissive: 0xffcf5c,
  emissiveIntensity: 0.75,
});
const whiteWinMat = new THREE.MeshStandardMaterial({
  color: 0xf2f3f6,
  roughness: 0.25,
  emissive: 0xffcf5c,
  emissiveIntensity: 0.65,
});

const stoneGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.16, 24);
const hitGeo = new THREE.CircleGeometry(0.4, 16);
const hitMat = new THREE.MeshBasicMaterial({ visible: false });

for (const face of ALL_FACES) {
  const normal = toV3(topology.FaceNormal(face));
  const colAxis = toV3(topology.FaceColAxis(face));

  // 면 플레이트: PlaneGeometry 로컬 X=colAxis, Y=rowAxis, Z=normal 로 정렬.
  // topology는 rowAxis를 직접 노출하지 않으므로 CellTo3D(0,0)→(0,1) 차분으로 역산한다.
  const realRowAxis = deriveRowAxis(face);
  const plateQuat = quaternionFromBasis(colAxis, realRowAxis, normal);

  const plateGeo = new THREE.PlaneGeometry(6, 6);
  const plateMat = new THREE.MeshStandardMaterial({
    map: makeFaceTexture(FACE_COLORS[face]),
    roughness: 0.85,
    metalness: 0.02,
  });
  const plate = new THREE.Mesh(plateGeo, plateMat);
  plate.quaternion.copy(plateQuat);
  plate.position.copy(normal.clone().multiplyScalar(3));
  plate.receiveShadow = true;
  plate.castShadow = true;
  cubeRoot.add(plate);

  // 라벨: 면 안쪽 코너 근처(1,5)에 살짝 띄워서 배치.
  const labelPos = toV3(topology.CellTo3D(face, 1, 5)).add(normal.clone().multiplyScalar(0.06));
  const label = makeLabelSprite(FACE_LETTERS[face]);
  label.position.copy(labelPos);
  cubeRoot.add(label);

  // 셀 히트타깃 + 돌 메시(45칸/면, 코너 4칸 제외).
  for (let col = 0; col < N; col++) {
    for (let row = 0; row < N; row++) {
      if (!topology.IsValidLocal(col, row)) continue;
      const pos = toV3(topology.CellTo3D(face, col, row));

      const hit = new THREE.Mesh(hitGeo, hitMat);
      hit.quaternion.copy(plateQuat);
      hit.position.copy(pos.clone().add(normal.clone().multiplyScalar(0.03)));
      hit.userData = { face, col, row };
      cubeRoot.add(hit);
      cellHitMeshes.push(hit);

      const idx = topology.ToGlobalIndex(face, col, row);
      const stoneQuat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), normal);
      const stone = new THREE.Mesh(stoneGeo, blackStoneMat);
      stone.quaternion.copy(stoneQuat);
      stone.position.copy(pos.clone().add(normal.clone().multiplyScalar(0.12)));
      stone.castShadow = true;
      stone.visible = false;
      cubeRoot.add(stone);
      stoneMeshByIndex.set(idx, stone);
    }
  }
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

let lastFace = board.ActiveFace;
let targetQuat = computeUpRotation(lastFace);
cubeRoot.quaternion.copy(targetQuat);
let animating = false;
board.SetRotating(false);

const ROTATE_SPEED_DEG_PER_SEC = 150;
const SNAP_ANGLE_RAD = THREE.MathUtils.degToRad(0.5);

function updateRotationTarget() {
  const face = board.ActiveFace;
  if (face !== lastFace) {
    lastFace = face;
    targetQuat = computeUpRotation(face);
    animating = true;
    board.SetRotating(true);
  }
}

// ---- 보드 상태 → 화면 반영 ----

function refreshStones() {
  for (const face of ALL_FACES) {
    for (let col = 0; col < N; col++) {
      for (let row = 0; row < N; row++) {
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
const toastEl = document.getElementById('toast');

function refreshHUD() {
  activeFaceNameEl.textContent = FACE_NAMES_KO[board.ActiveFace];
  btnUndo.disabled = !board.CanUndo;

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

let toastTimer = null;
function showToast(msg, ms = 1500) {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), ms);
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
  const hits = raycaster.intersectObjects(cellHitMeshes, false);
  if (hits.length === 0) return;

  const { face, col, row } = hits[0].object.userData;

  if (face !== board.ActiveFace) {
    showToast(`지금은 ${FACE_NAMES_KO[board.ActiveFace]}에만 둘 수 있습니다`);
    return;
  }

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
  refreshAll();
});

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
