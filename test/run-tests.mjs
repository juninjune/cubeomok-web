// CubeOmok 웹 포팅 검증 테스트.
// 원본 EditMode 테스트(CubeTopologyTests.cs, BoardWinDetectorTests.cs, BoardUndoTests.cs)와
// research/omok/PLAYTEST_WIN_CASES.md의 좌표 케이스에서 핵심 항목을 이식.
// 순수 node로 실행: `node test/run-tests.mjs` (의존성 없음).

import {
  CubeTopology,
  FACE_F,
  FACE_B,
  FACE_L,
  FACE_R,
  FACE_U,
  FACE_D,
  N,
  distanceV,
  dotV,
} from '../logic/topology.js';
import { Board, BLACK, WHITE } from '../logic/board.js';
import { WinDetector } from '../logic/windetector.js';

// ---- 미니 테스트 하네스 ----

let pass = 0;
let fail = 0;
const failures = [];

function test(name, fn) {
  try {
    fn();
    pass++;
    console.log('  ok - ' + name);
  } catch (e) {
    fail++;
    failures.push({ name, error: e });
    console.log('  FAIL - ' + name);
    console.log('    ' + (e && e.message ? e.message : String(e)));
  }
}

function assertTrue(cond, msg) {
  if (!cond) throw new Error(msg || 'expected true');
}

function assertFalse(cond, msg) {
  if (cond) throw new Error(msg || 'expected false');
}

function assertEqual(actual, expected, msg) {
  if (actual !== expected) {
    throw new Error((msg || 'mismatch') + ` (expected=${expected}, actual=${actual})`);
  }
}

// ---- 헬퍼: 새 게임 인스턴스 ----

function freshGame() {
  const topo = new CubeTopology();
  const board = new Board(topo, null); // winDetector는 아래에서 주입
  const win = new WinDetector(board, topo);
  board._winDetector = win;
  return { topo, board, win };
}

// ============================================================
// 1. CubeTopology — TryStep 가역성 (전수)
// ============================================================

console.log('\n[1] CubeTopology.TryStep 전수 가역성');
test('Step_IsReversible_ForAllValidCellsAndDirections', () => {
  const topo = new CubeTopology();
  const dcs = [1, -1, 0, 0, 1, 1, -1, -1];
  const drs = [0, 0, 1, -1, 1, -1, 1, -1];

  let checkedCount = 0;
  for (let face = 0; face < 6; face++) {
    for (let col = 0; col < N; col++) {
      for (let row = 0; row < N; row++) {
        if (!topo.IsValidLocal(col, row)) continue;
        const start = topo.CellTo3D(face, col, row);
        for (let d = 0; d < 8; d++) {
          const s = topo.TryStep(face, col, row, dcs[d], drs[d]);
          if (!s.ok) continue;

          const back = topo.TryStep(s.face, s.col, s.row, -s.dCol, -s.dRow);
          assertTrue(
            back.ok,
            `역 step 실패: face${face}(${col},${row}) dir(${dcs[d]},${drs[d]}) -> face${s.face}(${s.col},${s.row})`
          );
          const dist = distanceV(start, topo.CellTo3D(back.face, back.col, back.row));
          assertTrue(
            dist < 0.01,
            `왕복 후 3D 교점 불일치: face${face}(${col},${row}) dir(${dcs[d]},${drs[d]}) dist=${dist}`
          );
          checkedCount++;
        }
      }
    }
  }
  assertTrue(checkedCount > 0, '검증된 step이 하나도 없음');
  console.log(`    (checked ${checkedCount} steps)`);
});

test('Topology_Step_PreservesNeighborDistance (8방향 거리 불변식)', () => {
  const topo = new CubeTopology();
  const dc8 = [1, 0, 1, -1, -1, 0, -1, 1];
  const dr8 = [0, 1, 1, 1, 0, -1, -1, -1];
  let checkedCount = 0;
  for (let f = 0; f < 6; f++) {
    for (let c = 0; c < N; c++) {
      for (let r = 0; r < N; r++) {
        if (!topo.IsValidLocal(c, r)) continue;
        const cur = topo.CellTo3D(f, c, r);
        for (let k = 0; k < 8; k++) {
          const s = topo.TryStep(f, c, r, dc8[k], dr8[k]);
          if (!s.ok) continue;
          const dist = distanceV(cur, topo.CellTo3D(s.face, s.col, s.row));
          // 기대 거리는 "반환된" 방향 기준 — 꼭짓점 통과에서 능선↔대각으로 꺾이며
          // 걸음이 1↔√2로 전환되는 것이 규칙이다(면 경계 unfold는 유형 보존).
          const expect = s.dCol !== 0 && s.dRow !== 0 ? 1.41421356 : 1.0;
          assertTrue(
            Math.abs(dist - expect) < 0.01,
            `TryStep 거리 불변식 위반: F${f}(${c},${r})+(${dc8[k]},${dr8[k]}) dist=${dist} expect=${expect}`
          );
          checkedCount++;
        }
      }
    }
  }
  assertTrue(checkedCount > 2000, '충분한 스텝이 검사되어야 한다: ' + checkedCount);
});

test('CellTo3D_RoundTrips_ThroughPoint3DToFaceLocal', () => {
  const topo = new CubeTopology();
  for (let face = 0; face < 6; face++) {
    for (let col = 1; col < N - 1; col++) {
      for (let row = 1; row < N - 1; row++) {
        const p = topo.CellTo3D(face, col, row);
        const r = topo.Point3DToFaceLocal(p);
        assertEqual(r.face, face, `face round-trip @ f${face}(${col},${row})`);
        assertEqual(r.col, col, `col round-trip @ f${face}(${col},${row})`);
        assertEqual(r.row, row, `row round-trip @ f${face}(${col},{row})`);
      }
    }
  }
});

// ============================================================
// 2. CubeTopology — 면 경계 횡단 좌표/방향
// ============================================================

console.log('\n[2] 면 경계 횡단 (F->R, F->U)');

test('Step_CrossesFtoR_OnRightEdge', () => {
  const topo = new CubeTopology();
  const s = topo.TryStep(FACE_F, 6, 3, 1, 0);
  assertTrue(s.ok);
  assertEqual(s.face, FACE_R, 'F 오른쪽 넘으면 R로');
  assertEqual(s.col, 1, '짝 셀 R(0,3) 건너뛰고 R(1,3) 도착');
  assertEqual(s.row, 3, 'row 유지');
  assertEqual(s.dCol, 1, '방향(col) 유지');
  assertEqual(s.dRow, 0, '방향(row) 유지');
});

test('Step_CrossesFtoU_OnTopEdge', () => {
  const topo = new CubeTopology();
  const s = topo.TryStep(FACE_F, 3, 6, 0, 1);
  assertTrue(s.ok);
  assertEqual(s.face, FACE_U, 'F 위쪽 넘으면 U로');
  assertEqual(s.col, 3, 'col 유지');
  assertEqual(s.row, 1, '짝 셀 U(3,0) 건너뛰고 U(3,1) 도착');
  assertEqual(s.dCol, 0, '방향(col) 유지');
  assertEqual(s.dRow, 1, '방향(row) 유지');
});

// ============================================================
// 3. CubeTopology — 꼭짓점(코너 칸) 착지/통과 (대칭 측지선)
// ============================================================

console.log('\n[3] 꼭짓점 착지/통과');

test('Step_IntoCorner_Lands', () => {
  const topo = new CubeTopology();
  const s = topo.TryStep(FACE_F, 1, 1, -1, -1);
  assertTrue(s.ok, '꼭짓점 칸 착지는 유효');
  assertEqual(s.face, FACE_F);
  assertEqual(s.col, 0);
  assertEqual(s.row, 0);
});

test('Step_VertexPassThrough_RidgeToDiagonal', () => {
  // F/D 능선을 따라 꼭짓점 F(0,0)=(-3,-3,3)에 도달한 라인 → 반대편 L 면의 대각선으로.
  const topo = new CubeTopology();
  const s = topo.TryStep(FACE_F, 0, 0, -1, 0);
  assertTrue(s.ok);
  assertEqual(s.face, FACE_L, '능선 도착 라인은 반대편 면 대각으로');
  assertEqual(s.col, 5);
  assertEqual(s.row, 1);
  assertEqual(s.dCol, -1);
  assertEqual(s.dRow, 1);
});

test('Step_VertexPassThrough_DiagonalToRidge', () => {
  // F 대각선으로 꼭짓점 도달 → 반대편 L/D 능선으로 (걸음 √2→1 전환).
  const topo = new CubeTopology();
  const s = topo.TryStep(FACE_F, 0, 0, -1, -1);
  assertTrue(s.ok);
  assertEqual(s.face, FACE_L, '대각 도착 라인은 반대편 능선으로 (대표 면 = 첫 매칭)');
  assertEqual(s.col, 5);
  assertEqual(s.row, 0);
  assertEqual(s.dCol, -1);
  assertEqual(s.dRow, 0);
});

test('Step_VertexPassThrough_IsFrameIndependent', () => {
  // 같은 물리적 라인(F/D 능선 도착 → L 대각 출구)을 꼭짓점의 두 좌표계로 걸어도
  // 같은 3D 지점에 착지해야 한다. (일반 unfold를 코너에 쓰면 여기가 어긋난다.)
  const topo = new CubeTopology();
  const a = topo.TryStep(FACE_F, 0, 0, -1, 0); // F 좌표계 — 3D 방향 (-1,0,0)
  const b = topo.TryStep(FACE_D, 0, 6, -1, 0); // D 좌표계 — 같은 3D 방향
  assertTrue(a.ok && b.ok);
  const pa = topo.CellTo3D(a.face, a.col, a.row);
  const pb = topo.CellTo3D(b.face, b.col, b.row);
  assertTrue(distanceV(pa, pb) < 0.001, '두 좌표계의 착지점 3D 일치');

  // 역방향(L 대각 도착 라인)은 F/D 능선으로 나가야 한다 — 페어링은 대합.
  const w = topo.TryStep(FACE_L, 6, 0, 1, -1);
  assertTrue(w.ok);
  assertEqual(w.face, FACE_F);
  assertEqual(w.col, 1);
  assertEqual(w.row, 0);
});

test('Step_VertexDeadDirection_Fails', () => {
  // 꼭짓점을 지나는 격자 라인이 존재하지 않는 방향(면 좌표계의 (−1,+1)류) → 라인 종료.
  const topo = new CubeTopology();
  assertFalse(topo.TryStep(FACE_F, 0, 0, -1, 1).ok);
  assertFalse(topo.TryStep(FACE_F, 0, 0, 1, -1).ok);
});

// ============================================================
// 4. CubeTopology — SharedPair 대칭성
// ============================================================

console.log('\n[4] TryGetSharedPair 대칭성');

test('SharedPair_FR_IsSymmetric', () => {
  const topo = new CubeTopology();
  const p1 = topo.TryGetSharedPair(FACE_F, 6, 3);
  assertTrue(p1.has);
  assertEqual(p1.face, FACE_R);
  assertEqual(p1.col, 0);
  assertEqual(p1.row, 3);

  const p2 = topo.TryGetSharedPair(p1.face, p1.col, p1.row);
  assertTrue(p2.has, '짝의 짝도 존재해야 한다');
  assertEqual(p2.face, FACE_F, '짝의 짝은 원래 면으로 돌아와야 한다');
  assertEqual(p2.col, 6);
  assertEqual(p2.row, 3);
});

test('SharedGroup_AllCells_SizeAndMutualSymmetry', () => {
  // 그룹 크기: 꼭짓점 2(3면 공유), 능선 1, 안쪽 0. 그룹 멤버끼리는 서로를 포함하고
  // 3D 좌표가 일치해야 한다.
  const topo = new CubeTopology();
  let checked = 0;
  for (let f = 0; f < 6; f++) {
    for (let c = 0; c < N; c++) {
      for (let r = 0; r < N; r++) {
        const g = topo.GetSharedGroup(f, c, r);
        const corner = topo.IsCornerCell(c, r);
        const onEdge = c === 0 || c === N - 1 || r === 0 || r === N - 1;
        assertEqual(g.length, corner ? 2 : onEdge ? 1 : 0, `그룹 크기: F${f}(${c},${r})`);
        const p0 = topo.CellTo3D(f, c, r);
        for (const m of g) {
          assertTrue(distanceV(p0, topo.CellTo3D(m.face, m.col, m.row)) < 0.001, `3D 불일치: F${f}(${c},${r})`);
          const back = topo.GetSharedGroup(m.face, m.col, m.row);
          assertTrue(
            back.some((x) => x.face === f && x.col === c && x.row === r),
            `상호 대칭 위반: F${f}(${c},${r}) <-> F${m.face}(${m.col},${m.row})`
          );
          checked++;
        }
      }
    }
  }
  assertTrue(checked > 0, '검증된 공유 셀이 없음');
});

test('SharedPair_InnerCell_HasNoPair', () => {
  const topo = new CubeTopology();
  const p = topo.TryGetSharedPair(FACE_F, 3, 3);
  assertFalse(p.has, '면 안쪽 셀은 모서리 짝이 없다');
});

// ============================================================
// 5. Board — 착수/코너/엣지 짝
// ============================================================

console.log('\n[5] Board 착수 기본 + 엣지 짝');

test('Board_PlaceThenGet_ReturnsColor', () => {
  const { board } = freshGame();
  assertTrue(board.TryPlaceIgnoringActiveFace(FACE_F, 3, 3, BLACK));
  assertEqual(board.GetCell(FACE_F, 3, 3), BLACK);
});

test('Board_PlaceOnVertex_SyncsTriple', () => {
  // 꼭짓점 F(0,0)=L(6,0)=D(0,6)은 3면이 공유하는 하나의 착수점.
  const { board } = freshGame();
  assertTrue(board.TryPlaceIgnoringActiveFace(FACE_F, 0, 0, BLACK), '꼭짓점 착수 가능');
  assertEqual(board.GetCell(FACE_L, 6, 0), BLACK, 'L 좌표로도 같은 돌');
  assertEqual(board.GetCell(FACE_D, 0, 6), BLACK, 'D 좌표로도 같은 돌');
  assertFalse(board.TryPlaceIgnoringActiveFace(FACE_D, 0, 6, WHITE), '찬 교점에 재착수 불가');
  const disp = [
    board.IsDisplayCell(FACE_F, 0, 0),
    board.IsDisplayCell(FACE_L, 6, 0),
    board.IsDisplayCell(FACE_D, 0, 6),
  ];
  assertEqual(disp.filter(Boolean).length, 1, '표시 담당은 3중 그룹에서 정확히 하나');
});

test('EdgePair_PlaceOnOneSide_BlocksOtherSide', () => {
  const { board } = freshGame();
  assertTrue(board.TryPlaceIgnoringActiveFace(FACE_F, 6, 3, BLACK));
  assertFalse(board.TryPlaceIgnoringActiveFace(FACE_R, 0, 3, WHITE), '모서리 짝 셀은 이미 찼으므로 착수 불가');
});

test('EdgePair_PlaceSyncsBothIndices', () => {
  const { board } = freshGame();
  assertTrue(board.TryPlaceIgnoringActiveFace(FACE_F, 6, 3, BLACK));
  assertEqual(board.GetCell(FACE_F, 6, 3), BLACK);
  assertEqual(board.GetCell(FACE_R, 0, 3), BLACK, '짝 셀도 같은 돌로 보여야 한다');
});

// ============================================================
// 6. 회전 룰: 2수마다 면 회전, FDRUBL 시퀀스
// ============================================================

console.log('\n[6] 회전 룰 (2수마다, FDRUBL)');

test('Rotation_InitialActiveFace_IsFront', () => {
  const { board } = freshGame();
  assertEqual(board.ActiveFace, FACE_F, '초기 정면은 F');
});

test('Rotation_PlaceOnNonActiveFace_Fails', () => {
  const { board } = freshGame();
  assertFalse(board.TryPlace(FACE_R, 3, 3, BLACK), '정면이 F일 때 R에는 착수 불가');
});

test('Rotation_RotatesEveryTwoPlacements', () => {
  const { board } = freshGame();
  board.TryPlace(FACE_F, 3, 3, BLACK); // 흑
  board._AdvanceTurn();
  assertEqual(board.ActiveFace, FACE_F, '흑이 둔 직후엔 아직 같은 면(F) — 백 차례');

  board.TryPlace(FACE_F, 3, 4, WHITE); // 백
  board._AdvanceTurn();
  assertEqual(board.ActiveFace, FACE_D, '흑·백 한 라운드 후 다음 면(D)으로 회전');
  assertTrue(board.TryPlace(FACE_D, 3, 3, BLACK), '이제 D에 착수 가능');
});

test('Rotation_FollowsFDRUBL_SixTurnCycle', () => {
  const { board } = freshGame();
  const expected = [FACE_F, FACE_D, FACE_R, FACE_U, FACE_B, FACE_L, FACE_F];
  for (let i = 0; i < expected.length; i++) {
    assertEqual(board.ActiveFace, expected[i], `라운드 ${i} 착수 면`);
    board._AdvanceTurn(); // 흑 둔 뒤
    board._AdvanceTurn(); // 백 둔 뒤 -> 회전
  }
});

test('Rotation_FaceSequence_ConsecutiveFacesAreAdjacent (90° 롤 보장)', () => {
  // FDRUBL의 핵심: 연속 전환(마지막 L→F 랩 포함)이 전부 인접면(법선 수직)이어야
  // 매번 90° 롤이 된다. 대척면(법선 내적 -1)이 하나라도 끼면 180° 뒤집힘.
  const { topo, board } = freshGame();
  const seq = board.FaceSequence;
  assertEqual(seq.length, 6);
  for (let i = 0; i < 6; i++) {
    const a = seq[i];
    const b = seq[(i + 1) % 6];
    const dot = dotV(topo.FaceNormal(a), topo.FaceNormal(b));
    assertEqual(dot, 0, `시퀀스 ${i}→${(i + 1) % 6} (면 ${a}→${b})는 인접면이어야 한다`);
  }
});

test('Rotation_PeekFace_ReturnsUpcomingFaces', () => {
  const { board } = freshGame();
  assertEqual(board.PeekFace(0), FACE_F);
  assertEqual(board.PeekFace(1), FACE_D, '다음 면은 D');
  assertEqual(board.PeekFace(6), FACE_F, '한 바퀴 돌면 다시 F');
  board._AdvanceTurn();
  board._AdvanceTurn();
  assertEqual(board.PeekFace(0), FACE_D);
  assertEqual(board.PeekFace(1), FACE_R);
});

test('Rotation_Clear_ResetsToFront', () => {
  const { board } = freshGame();
  board._AdvanceTurn();
  board._AdvanceTurn();
  assertTrue(board.ActiveFace !== FACE_F);
  board.Clear();
  assertEqual(board.ActiveFace, FACE_F, 'Clear 후 정면 F로 복귀');
});

// ============================================================
// 7. WinDetector — 면 내부 5목 / 4목 아님
// ============================================================

console.log('\n[7] 면 내부 5목 판정');

test('Win_FiveInARow_HorizontalInsideFace', () => {
  const { board, win } = freshGame();
  for (let c = 1; c <= 5; c++) assertTrue(board.TryPlaceIgnoringActiveFace(FACE_F, c, 3, BLACK));
  assertTrue(win.CheckWin(FACE_F, 5, 3, BLACK));
});

test('Win_FiveInARow_DiagonalInsideFace', () => {
  const { board, win } = freshGame();
  const cells = [
    [1, 1],
    [2, 2],
    [3, 3],
    [4, 4],
    [5, 5],
  ];
  for (const [c, r] of cells) assertTrue(board.TryPlaceIgnoringActiveFace(FACE_F, c, r, BLACK));
  assertTrue(win.CheckWin(FACE_F, 5, 5, BLACK));
});

test('Win_FourInARow_IsNotWin', () => {
  const { board, win } = freshGame();
  for (let c = 1; c <= 4; c++) board.TryPlaceIgnoringActiveFace(FACE_F, c, 3, BLACK);
  assertFalse(win.CheckWin(FACE_F, 4, 3, BLACK), '4목은 승리 아님');
});

// ============================================================
// 8. WinDetector — 면 경계 횡단 5목 (핵심 룰)
// ============================================================

console.log('\n[8] 면 경계 횡단 5목 (가로/대각, 2면/3면)');

test('Win_FiveInARow_CrossingFtoR_Boundary (가로 경계, 모든 칸 기준)', () => {
  const { board, win } = freshGame();
  // F(3,3),(4,3),(5,3),(6,3=R0,3) + R(1,3)
  board.TryPlaceIgnoringActiveFace(FACE_F, 3, 3, BLACK);
  board.TryPlaceIgnoringActiveFace(FACE_F, 4, 3, BLACK);
  board.TryPlaceIgnoringActiveFace(FACE_F, 5, 3, BLACK);
  board.TryPlaceIgnoringActiveFace(FACE_F, 6, 3, BLACK);
  board.TryPlaceIgnoringActiveFace(FACE_R, 1, 3, BLACK);

  assertTrue(win.CheckWin(FACE_F, 3, 3, BLACK), 'F(3,3) 기준');
  assertTrue(win.CheckWin(FACE_F, 6, 3, BLACK), 'F(6,3)=능선 기준');
  assertTrue(win.CheckWin(FACE_R, 1, 3, BLACK), 'R(1,3) 기준');
});

test('Win_FourInARow_CrossingBoundary_IsNotWin (엣지 짝 이중 카운트 금지, 가로)', () => {
  const { board, win } = freshGame();
  // F(4,3),(5,3),(6,3=R0,3) + R(1,3) = 물리 4목
  board.TryPlaceIgnoringActiveFace(FACE_F, 4, 3, BLACK);
  board.TryPlaceIgnoringActiveFace(FACE_F, 5, 3, BLACK);
  board.TryPlaceIgnoringActiveFace(FACE_F, 6, 3, BLACK);
  board.TryPlaceIgnoringActiveFace(FACE_R, 1, 3, BLACK);

  assertFalse(win.CheckWin(FACE_F, 6, 3, BLACK), '경계 넘는 물리 4목은 승리 아님');
  assertFalse(win.CheckWin(FACE_R, 1, 3, BLACK));
});

test('Win_Diagonal_CrossingBoundary_IsWin (F/R 2면 대각선, 모든 칸 기준)', () => {
  const { board, win } = freshGame();
  // F(3,5),F(4,4),F(5,3),R(0,2),R(1,1)
  const cells = [
    [FACE_F, 3, 5],
    [FACE_F, 4, 4],
    [FACE_F, 5, 3],
    [FACE_R, 0, 2],
    [FACE_R, 1, 1],
  ];
  for (const [f, c, r] of cells) board.TryPlaceIgnoringActiveFace(f, c, r, BLACK);
  for (const [f, c, r] of cells) {
    assertTrue(win.CheckWin(f, c, r, BLACK), `2면 대각선 5목이 (F${f},${c},${r}) 기준으로 인식되어야 한다`);
  }
});

test('Win_Diagonal_CrossingBoundary_FourIsNotWin', () => {
  const { board, win } = freshGame();
  board.TryPlaceIgnoringActiveFace(FACE_F, 4, 4, BLACK);
  board.TryPlaceIgnoringActiveFace(FACE_F, 5, 3, BLACK);
  board.TryPlaceIgnoringActiveFace(FACE_R, 0, 2, BLACK);
  board.TryPlaceIgnoringActiveFace(FACE_R, 1, 1, BLACK);
  assertFalse(win.CheckWin(FACE_F, 5, 3, BLACK), '능선 넘는 대각선 4목은 승리 아님');
});

test('Win_Diagonal_CrossingThreeFaces_AllCellsDetect (U/F/R 3면 대각선)', () => {
  const { board, win } = freshGame();
  // U(3,1),U(4,0),F(5,5),F(6,4),R(1,3)
  const cells = [
    [FACE_U, 3, 1],
    [FACE_U, 4, 0],
    [FACE_F, 5, 5],
    [FACE_F, 6, 4],
    [FACE_R, 1, 3],
  ];
  for (const [f, c, r] of cells) board.TryPlaceIgnoringActiveFace(f, c, r, BLACK);
  for (const [f, c, r] of cells) {
    assertTrue(win.CheckWin(f, c, r, BLACK), `3면 대각선 5목이 (F${f},${c},${r}) 기준으로 인식되어야 한다`);
  }
});

test('WinLine_CrossingBoundary_IncludesPairIndices', () => {
  const { board, topo } = freshGameWithTopo();
  board.TryPlaceIgnoringActiveFace(FACE_F, 3, 5, BLACK);
  board.TryPlaceIgnoringActiveFace(FACE_F, 4, 4, BLACK);
  board.TryPlaceIgnoringActiveFace(FACE_F, 5, 3, BLACK);
  board.TryPlaceIgnoringActiveFace(FACE_R, 0, 2, BLACK);
  board.TryPlaceIgnoringActiveFace(FACE_R, 1, 1, BLACK);

  assertTrue(board.IsGameOver(), '대각선 5목 성립');
  assertTrue(board.IsInWinLine(topo.ToGlobalIndex(FACE_R, 0, 2)), 'R(0,2) 인덱스 포함');
  assertTrue(board.IsInWinLine(topo.ToGlobalIndex(FACE_F, 6, 2)), '엣지 짝 F(6,2) 인덱스도 포함');
  assertTrue(board.IsInWinLine(topo.ToGlobalIndex(FACE_F, 3, 5)), '라인 끝 F(3,5) 포함');
  assertTrue(board.IsInWinLine(topo.ToGlobalIndex(FACE_R, 1, 1)), '라인 끝 R(1,1) 포함');
});

function freshGameWithTopo() {
  const g = freshGame();
  return { ...g, topo: g.topo };
}

// ============================================================
// 9. Board — 무르기 (Undo)
// ============================================================

console.log('\n[9] 무르기(Undo)');

test('Undo_RemovesLastStone', () => {
  const { board } = freshGame();
  assertTrue(board.TryPlaceIgnoringActiveFace(FACE_F, 3, 3, BLACK));
  assertTrue(board.CanUndo);
  assertTrue(board.UndoLast());
  assertEqual(board.GetCell(FACE_F, 3, 3), 0, '무른 칸은 비어야 한다');
  assertFalse(board.CanUndo, '이력을 소진하면 더 무를 수 없다');
});

test('Undo_EdgeCell_ClearsPairToo', () => {
  const { board } = freshGame();
  assertTrue(board.TryPlaceIgnoringActiveFace(FACE_F, 6, 3, BLACK));
  assertEqual(board.GetCell(FACE_R, 0, 3), BLACK);
  board.UndoLast();
  assertEqual(board.GetCell(FACE_F, 6, 3), 0);
  assertEqual(board.GetCell(FACE_R, 0, 3), 0, '엣지 짝 셀도 함께 비워야 한다');
  assertTrue(board.TryPlaceIgnoringActiveFace(FACE_R, 0, 3, WHITE), '무른 교점에는 짝 쪽 좌표로도 다시 둘 수 있어야 한다');
});

test('Undo_RevertsTurnColor', () => {
  const { board } = freshGame();
  assertEqual(board.NextColor(), BLACK);
  board.TryPlace(FACE_F, 3, 3, BLACK);
  board._AdvanceTurn();
  assertEqual(board.NextColor(), WHITE);

  board.UndoLast();
  assertEqual(board.NextColor(), BLACK, '무르면 흑 차례로 복귀');
  assertEqual(board.ActiveFace, FACE_F, '면은 그대로 F');
});

test('Undo_AfterRoundComplete_RevertsActiveFace', () => {
  const { board } = freshGame();
  board.TryPlace(FACE_F, 3, 3, BLACK);
  board._AdvanceTurn();
  board.TryPlace(FACE_F, 3, 4, WHITE);
  board._AdvanceTurn();
  assertEqual(board.ActiveFace, FACE_D);

  board.UndoLast();
  assertEqual(board.ActiveFace, FACE_F, '백 수를 무르면 면이 F로 복귀');
  assertEqual(board.NextColor(), WHITE, '백 차례로 복귀');
  assertTrue(board.TryPlace(FACE_F, 3, 4, WHITE), '복귀한 면에 같은 수를 다시 둘 수 있어야 한다');
});

test('Undo_TwiceInARow_RevertsFullRound', () => {
  const { board } = freshGame();
  board.TryPlace(FACE_F, 3, 3, BLACK);
  board._AdvanceTurn();
  board.TryPlace(FACE_F, 3, 4, WHITE);
  board._AdvanceTurn();

  board.UndoLast(); // 백 무름
  board.UndoLast(); // 흑 무름
  assertEqual(board.NextColor(), BLACK, '두 번 무르면 흑 차례');
  assertEqual(board.ActiveFace, FACE_F);
  assertEqual(board.GetCell(FACE_F, 3, 3), 0);
  assertEqual(board.GetCell(FACE_F, 3, 4), 0);
  assertFalse(board.CanUndo);
});

test('Undo_WinningMove_ClearsWinnerAndWinLine', () => {
  const { board } = freshGame();
  for (let c = 1; c <= 5; c++) board.TryPlaceIgnoringActiveFace(FACE_F, c, 3, BLACK);
  assertTrue(board.IsGameOver());
  assertTrue(board.WinLineCount > 0);

  assertTrue(board.UndoLast());
  assertFalse(board.IsGameOver(), '승리 수를 무르면 게임이 재개되어야 한다');
  assertEqual(board.Winner, 0);
  assertEqual(board.WinLineCount, 0, '하이라이트도 해제');
  assertEqual(board.GetCell(FACE_F, 5, 3), 0);
});

test('Undo_WinningMove_AllowsRewinning', () => {
  const { board } = freshGame();
  for (let c = 1; c <= 5; c++) board.TryPlaceIgnoringActiveFace(FACE_F, c, 3, BLACK);
  board.UndoLast();
  assertTrue(board.TryPlaceIgnoringActiveFace(FACE_F, 5, 3, BLACK));
  assertTrue(board.IsGameOver());
  assertEqual(board.Winner, BLACK);
});

// ============================================================
// 10. PLAYTEST_WIN_CASES.md 좌표 케이스
// ============================================================

console.log('\n[10] PLAYTEST_WIN_CASES.md 케이스');

test('PLAYTEST-④ F/U 세로 경계: F_3_3 F_3_4 F_3_5 F_3_6* U_3_1', () => {
  const { board, win } = freshGame();
  const cells = [
    [FACE_F, 3, 3],
    [FACE_F, 3, 4],
    [FACE_F, 3, 5],
    [FACE_F, 3, 6],
    [FACE_U, 3, 1],
  ];
  for (const [f, c, r] of cells) board.TryPlaceIgnoringActiveFace(f, c, r, BLACK);
  assertTrue(win.CheckWin(FACE_U, 3, 1, BLACK), 'U(3,1) 기준 5목 인식');
  assertTrue(win.CheckWin(FACE_F, 3, 6, BLACK), '능선 F(3,6) 기준 5목 인식');
});

test('PLAYTEST-⑤ F/L 가로 경계: F_3_3 F_2_3 F_1_3 F_0_3* L_5_3', () => {
  const { board, win } = freshGame();
  const cells = [
    [FACE_F, 3, 3],
    [FACE_F, 2, 3],
    [FACE_F, 1, 3],
    [FACE_F, 0, 3],
    [FACE_L, 5, 3],
  ];
  for (const [f, c, r] of cells) board.TryPlaceIgnoringActiveFace(f, c, r, BLACK);
  assertTrue(win.CheckWin(FACE_L, 5, 3, BLACK), 'L(5,3) 기준 5목 인식');
  assertTrue(win.CheckWin(FACE_F, 0, 3, BLACK), '능선 F(0,3) 기준 5목 인식');
});

test('PLAYTEST-⑥ F/D 세로 경계: F_3_3 F_3_2 F_3_1 F_3_0* D_3_5', () => {
  const { board, win } = freshGame();
  const cells = [
    [FACE_F, 3, 3],
    [FACE_F, 3, 2],
    [FACE_F, 3, 1],
    [FACE_F, 3, 0],
    [FACE_D, 3, 5],
  ];
  for (const [f, c, r] of cells) board.TryPlaceIgnoringActiveFace(f, c, r, BLACK);
  assertTrue(win.CheckWin(FACE_D, 3, 5, BLACK), 'D(3,5) 기준 5목 인식');
  assertTrue(win.CheckWin(FACE_F, 3, 0, BLACK), '능선 F(3,0) 기준 5목 인식');
});

test('PLAYTEST-⑦ U/F 대각선 (능선 칸에서 시작): U_0_1* U_1_0* F_2_5 F_3_4 F_4_3', () => {
  const { board, win } = freshGame();
  const cells = [
    [FACE_U, 0, 1],
    [FACE_U, 1, 0],
    [FACE_F, 2, 5],
    [FACE_F, 3, 4],
    [FACE_F, 4, 3],
  ];
  for (const [f, c, r] of cells) board.TryPlaceIgnoringActiveFace(f, c, r, BLACK);
  for (const [f, c, r] of cells) {
    assertTrue(win.CheckWin(f, c, r, BLACK), `⑦ 케이스 (F${f},${c},${r}) 기준 5목 인식`);
  }
});

test('PLAYTEST-⑧ B/D 대각선: D_0_1* D_1_0* B_4_1 B_3_2 B_2_3', () => {
  const { board, win } = freshGame();
  const cells = [
    [FACE_D, 0, 1],
    [FACE_D, 1, 0],
    [FACE_B, 4, 1],
    [FACE_B, 3, 2],
    [FACE_B, 2, 3],
  ];
  for (const [f, c, r] of cells) board.TryPlaceIgnoringActiveFace(f, c, r, BLACK);
  for (const [f, c, r] of cells) {
    assertTrue(win.CheckWin(f, c, r, BLACK), `⑧ 케이스 (F${f},${c},${r}) 기준 5목 인식`);
  }
});

test('PLAYTEST-D1 능선 넘는 물리 4목(대각) 승리 안 뜸: F_4_4 F_5_3 R_0_2* R_1_1', () => {
  const { board, win } = freshGame();
  const cells = [
    [FACE_F, 4, 4],
    [FACE_F, 5, 3],
    [FACE_R, 0, 2],
    [FACE_R, 1, 1],
  ];
  for (const [f, c, r] of cells) board.TryPlaceIgnoringActiveFace(f, c, r, BLACK);
  assertFalse(win.CheckWin(FACE_R, 1, 1, BLACK), 'D-1: 물리 4목은 승리 아님');
});

test('PLAYTEST-D2 능선 넘는 물리 4목(가로) 승리 안 뜸: F_4_3 F_5_3 F_6_3* R_1_3', () => {
  const { board, win } = freshGame();
  const cells = [
    [FACE_F, 4, 3],
    [FACE_F, 5, 3],
    [FACE_F, 6, 3],
    [FACE_R, 1, 3],
  ];
  for (const [f, c, r] of cells) board.TryPlaceIgnoringActiveFace(f, c, r, BLACK);
  assertFalse(win.CheckWin(FACE_R, 1, 3, BLACK), 'D-2: 물리 4목은 승리 아님');
  assertFalse(board.IsGameOver());
});

test('PLAYTEST-D3 게임 종료 후 착수 차단', () => {
  const { board } = freshGame();
  for (let c = 1; c <= 5; c++) board.TryPlaceIgnoringActiveFace(FACE_F, c, 3, BLACK);
  assertTrue(board.IsGameOver());
  assertFalse(board.TryPlaceIgnoringActiveFace(FACE_F, 1, 1, WHITE), '승부 후 착수 차단');
});

// ============================================================
// 11. 가변 보드 크기 (격자 N=5..9 = 내부 3×3~7×7)
// ============================================================

console.log('\n[11] 가변 보드 크기 (N=5..9)');

test('VarSize_StepInvariants_AllSizes (가역성 + 거리 불변식 전수)', () => {
  const dc8 = [1, 0, 1, -1, -1, 0, -1, 1];
  const dr8 = [0, 1, 1, 1, 0, -1, -1, -1];
  for (const n of [5, 6, 7, 8, 9]) {
    const topo = new CubeTopology(n);
    assertEqual(topo.N, n);
    assertEqual(topo.CellCount, 6 * n * n);
    let checked = 0;
    for (let f = 0; f < 6; f++) {
      for (let c = 0; c < n; c++) {
        for (let r = 0; r < n; r++) {
          if (!topo.IsValidLocal(c, r)) continue;
          const cur = topo.CellTo3D(f, c, r);
          for (let k = 0; k < 8; k++) {
            const s = topo.TryStep(f, c, r, dc8[k], dr8[k]);
            if (!s.ok) continue;
            const dist = distanceV(cur, topo.CellTo3D(s.face, s.col, s.row));
            // 반환된 방향 기준 (꼭짓점 통과 시 능선↔대각 1↔√2 전환이 규칙)
            const expect = s.dCol !== 0 && s.dRow !== 0 ? 1.41421356 : 1.0;
            assertTrue(
              Math.abs(dist - expect) < 0.01,
              `N=${n} 거리 불변식 위반: F${f}(${c},${r})+(${dc8[k]},${dr8[k]}) dist=${dist}`
            );
            const back = topo.TryStep(s.face, s.col, s.row, -s.dCol, -s.dRow);
            assertTrue(back.ok, `N=${n} 역 step 실패: F${f}(${c},${r})+(${dc8[k]},${dr8[k]})`);
            assertTrue(
              distanceV(cur, topo.CellTo3D(back.face, back.col, back.row)) < 0.01,
              `N=${n} 왕복 후 3D 교점 불일치: F${f}(${c},${r})+(${dc8[k]},${dr8[k]})`
            );
            checked++;
          }
        }
      }
    }
    assertTrue(checked > 0, `N=${n}: 검증된 step이 없음`);
  }
});

test('VarSize_SharedGroup_SymmetricAndComplete_AllSizes', () => {
  for (const n of [5, 6, 7, 8, 9]) {
    const topo = new CubeTopology(n);
    let partnerCount = 0;
    for (let f = 0; f < 6; f++) {
      for (let c = 0; c < n; c++) {
        for (let r = 0; r < n; r++) {
          const g = topo.GetSharedGroup(f, c, r);
          const corner = topo.IsCornerCell(c, r);
          const onEdge = c === 0 || c === n - 1 || r === 0 || r === n - 1;
          assertEqual(g.length, corner ? 2 : onEdge ? 1 : 0, `N=${n}: 그룹 크기 F${f}(${c},${r})`);
          const p0 = topo.CellTo3D(f, c, r);
          for (const m of g) {
            partnerCount++;
            assertTrue(distanceV(p0, topo.CellTo3D(m.face, m.col, m.row)) < 0.001, `N=${n}: 3D 불일치 F${f}(${c},${r})`);
            assertTrue(
              topo.GetSharedGroup(m.face, m.col, m.row).some((x) => x.face === f && x.col === c && x.row === r),
              `N=${n}: 상호 대칭 위반 F${f}(${c},${r})`
            );
          }
        }
      }
    }
    // 면당 능선 칸 4(n-2)개×짝1 + 꼭짓점 칸 4개×짝2, 6면 → 24(n-2) + 48
    assertEqual(partnerCount, 24 * (n - 2) + 48, `N=${n}: 공유 짝 총수`);
  }
});

test('VarSize_WinAcrossBoundary_N5 (최소 보드에서 능선 넘는 5목)', () => {
  const topo = new CubeTopology(5);
  const board = new Board(topo, null);
  const win = new WinDetector(board, topo);
  board._winDetector = win;
  // N=5: col 0..4, 능선 col=4 = R(0,·) 짝. F(1..4,2) 4점 + R(1,2) = 물리 5목.
  const cells = [
    [FACE_F, 1, 2],
    [FACE_F, 2, 2],
    [FACE_F, 3, 2],
    [FACE_F, 4, 2],
    [FACE_R, 1, 2],
  ];
  for (const [f, c, r] of cells) {
    assertTrue(board.TryPlaceIgnoringActiveFace(f, c, r, BLACK), `N=5 착수 실패 F${f}(${c},${r})`);
  }
  assertTrue(board.IsGameOver(), 'N=5 능선 넘는 5목 승리');
  assertEqual(board.Winner, BLACK);
  // 물리 4목(짝 이중 카운트 금지)도 확인
  const b2 = new Board(new CubeTopology(5), null);
  b2._winDetector = new WinDetector(b2, b2.Topology);
  b2.TryPlaceIgnoringActiveFace(FACE_F, 2, 2, BLACK);
  b2.TryPlaceIgnoringActiveFace(FACE_F, 3, 2, BLACK);
  b2.TryPlaceIgnoringActiveFace(FACE_F, 4, 2, BLACK);
  b2.TryPlaceIgnoringActiveFace(FACE_R, 1, 2, BLACK);
  assertFalse(b2.IsGameOver(), 'N=5 물리 4목은 승리 아님');
});

test('VarSize_BoardPlaceAndUndo_N9', () => {
  const topo = new CubeTopology(9);
  const board = new Board(topo, null);
  board._winDetector = new WinDetector(board, topo);
  assertTrue(board.TryPlaceIgnoringActiveFace(FACE_F, 8, 4, BLACK), 'N=9 능선 착수');
  assertEqual(board.GetCell(FACE_R, 0, 4), BLACK, 'N=9 짝 셀 동기화');
  assertTrue(board.UndoLast());
  assertEqual(board.GetCell(FACE_F, 8, 4), 0);
  assertEqual(board.GetCell(FACE_R, 0, 4), 0, 'N=9 무르기 시 짝도 비움');
});

// ============================================================
// 12. 착수 순서 모드 (fixed = 흑백·흑백 / alternate = 흑백·백흑)
// ============================================================

console.log('\n[12] 착수 순서 모드');

test('TurnMode_Default_IsFixed_BlackAlwaysStarts', () => {
  const { board } = freshGame();
  assertEqual(board.TurnMode, 'fixed');
  const seq = board.FaceSequence;
  for (let r = 0; r < 6; r++) {
    assertEqual(board.NextColor(), BLACK, `fixed 라운드 ${r} 선공은 흑`);
    assertTrue(board.TryPlace(seq[r], 2, 2, BLACK));
    board._AdvanceTurn();
    assertEqual(board.NextColor(), WHITE, `fixed 라운드 ${r} 후공은 백`);
    assertTrue(board.TryPlace(seq[r], 2, 3, WHITE));
    board._AdvanceTurn();
  }
});

test('TurnMode_Alternate_StarterAlternatesPerRound', () => {
  const { board } = freshGame();
  board.SetTurnMode('alternate');
  const seq = board.FaceSequence;
  // 라운드별 선공: r0 흑, r1 백, r2 흑, ... (흑백|백흑|흑백|백흑...)
  for (let r = 0; r < 6; r++) {
    const first = r % 2 === 0 ? BLACK : WHITE;
    const second = first === BLACK ? WHITE : BLACK;
    assertEqual(board.ActiveFace, seq[r], `alternate 라운드 ${r} 면`);
    assertEqual(board.NextColor(), first, `alternate 라운드 ${r} 선공`);
    assertTrue(board.TryPlace(seq[r], 2, 2, first));
    board._AdvanceTurn();
    assertEqual(board.NextColor(), second, `alternate 라운드 ${r} 후공`);
    assertTrue(board.TryPlace(seq[r], 2, 3, second));
    board._AdvanceTurn();
  }
  // 한 바퀴(6라운드=짝수) 후 → 다시 흑 선
  assertEqual(board.ActiveFace, FACE_F);
  assertEqual(board.NextColor(), BLACK, '7번째 라운드 선공은 다시 흑');
});

test('TurnMode_Alternate_UndoRestoresOrderAcrossBoundary', () => {
  const { board } = freshGame();
  board.SetTurnMode('alternate');
  // r0(F): 흑, 백 → r1(D): 백 — 라운드 경계 양쪽이 백백이라 색으로는 구분 불가한 케이스.
  board.TryPlace(FACE_F, 2, 2, BLACK);
  board._AdvanceTurn();
  board.TryPlace(FACE_F, 2, 3, WHITE);
  board._AdvanceTurn();
  assertEqual(board.ActiveFace, FACE_D);
  assertEqual(board.NextColor(), WHITE, 'r1 선공은 백');
  board.TryPlace(FACE_D, 2, 2, WHITE);
  board._AdvanceTurn();
  assertEqual(board.NextColor(), BLACK, 'r1 후공은 흑');

  // 무르기 사슬: D 백(r1 첫수) → F 백(r0 둘째수, 면 복귀) → F 흑(r0 첫수)
  assertTrue(board.UndoLast());
  assertEqual(board.ActiveFace, FACE_D, 'r1 첫수 무르면 면은 D 유지');
  assertEqual(board.NextColor(), WHITE, '다시 백 차례(r1 선공)');
  assertTrue(board.UndoLast());
  assertEqual(board.ActiveFace, FACE_F, '경계 넘어 무르면 면 복귀');
  assertEqual(board.NextColor(), WHITE, 'F 둘째 수(백) 차례로 복귀');
  assertTrue(board.UndoLast());
  assertEqual(board.ActiveFace, FACE_F);
  assertEqual(board.NextColor(), BLACK, '처음으로 복귀');
  assertFalse(board.CanUndo);
});

test('TurnMode_SwitchResetsGame', () => {
  const { board } = freshGame();
  board.TryPlace(FACE_F, 2, 2, BLACK);
  board._AdvanceTurn();
  board.SetTurnMode('alternate');
  assertEqual(board.GetCell(FACE_F, 2, 2), 0, '모드 전환은 새 게임');
  assertEqual(board.NextColor(), BLACK, '두 모드 다 첫 라운드는 흑 선');
  assertEqual(board.ActiveFace, FACE_F);
  board.SetTurnMode('fixed');
  assertEqual(board.TurnMode, 'fixed');
});

test('TurnMode_Alternate_ApplyMoveFollowsOrder', () => {
  // ApplyMove(로컬 핫시트 진입점) 경로에서도 순서가 맞는지 — NextColor를 내부에서 쓴다.
  const { board } = freshGame();
  board.SetTurnMode('alternate');
  const seq = board.FaceSequence;
  assertTrue(board.ApplyMove(seq[0], 2, 2)); // 흑
  assertTrue(board.ApplyMove(seq[0], 2, 3)); // 백
  assertTrue(board.ApplyMove(seq[1], 2, 2)); // 백 (r1 선공)
  assertEqual(board.GetCell(seq[1], 2, 2), WHITE, 'r1 첫 수는 백이어야 한다');
  assertTrue(board.ApplyMove(seq[1], 2, 3)); // 흑
  assertEqual(board.GetCell(seq[1], 2, 3), BLACK);
  assertEqual(board.NextColor(), BLACK, 'r2 선공은 흑');
});

// ============================================================
// 13. 꼭짓점 통과 승리 (능선 ↔ 반대면 대각 페어링)
// ============================================================

console.log('\n[13] 꼭짓점 통과 승리');

test('Vertex_Undo_ClearsTriple', () => {
  const { board } = freshGame();
  assertTrue(board.TryPlaceIgnoringActiveFace(FACE_L, 6, 0, BLACK), '꼭짓점을 L 좌표로 착수');
  assertEqual(board.GetCell(FACE_F, 0, 0), BLACK);
  assertTrue(board.UndoLast());
  assertEqual(board.GetCell(FACE_F, 0, 0), 0, '무르기 시 3중 그룹 전부 비움');
  assertEqual(board.GetCell(FACE_L, 6, 0), 0);
  assertEqual(board.GetCell(FACE_D, 0, 6), 0);
  assertTrue(board.TryPlaceIgnoringActiveFace(FACE_D, 0, 6, WHITE), '무른 꼭짓점에 다른 좌표로 재착수 가능');
});

test('Vertex_Win_RidgeThroughVertexToDiagonal', () => {
  // F/L 능선 3 + 꼭짓점 + D 대각 1 = 5목. 페어링: F/L 능선 라인 ↔ D 면 대각.
  const { board, win } = freshGame();
  const cells = [
    [FACE_F, 0, 3],
    [FACE_F, 0, 2],
    [FACE_F, 0, 1],
    [FACE_F, 0, 0], // 꼭짓점
    [FACE_D, 1, 5], // 꺾인 뒤 D 대각 첫 칸
  ];
  for (const [f, c, r] of cells) {
    assertTrue(board.TryPlaceIgnoringActiveFace(f, c, r, BLACK), `착수 실패 F${f}(${c},${r})`);
  }
  assertTrue(board.IsGameOver(), '꼭짓점을 꺾어 지나는 5목 승리');
  // 어느 돌 기준으로도, 어느 좌표계(짝 프레임)로도 인식되어야 한다.
  assertTrue(win.CheckWin(FACE_D, 1, 5, BLACK), 'D 대각 끝 기준');
  assertTrue(win.CheckWin(FACE_F, 0, 0, BLACK), '꼭짓점 기준');
  assertTrue(win.CheckWin(FACE_L, 6, 2, BLACK), '능선 돌의 L 짝 좌표 기준');
  // 하이라이트에 꼭짓점 3중 그룹 전부 포함
  const topo2 = board.Topology;
  assertTrue(board.IsInWinLine(topo2.ToGlobalIndex(FACE_F, 0, 0)));
  assertTrue(board.IsInWinLine(topo2.ToGlobalIndex(FACE_L, 6, 0)));
  assertTrue(board.IsInWinLine(topo2.ToGlobalIndex(FACE_D, 0, 6)));
});

test('Vertex_Win_DiagonalThroughVertexToRidge', () => {
  // F 대각 2 + 꼭짓점 + L/D 능선 2 = 5목. 페어링: F 면 대각 라인 ↔ L/D 능선.
  const { board, win } = freshGame();
  const cells = [
    [FACE_F, 2, 2],
    [FACE_F, 1, 1],
    [FACE_F, 0, 0], // 꼭짓점
    [FACE_L, 5, 0], // 꺾인 뒤 L/D 능선
    [FACE_L, 4, 0],
  ];
  for (const [f, c, r] of cells) {
    assertTrue(board.TryPlaceIgnoringActiveFace(f, c, r, BLACK), `착수 실패 F${f}(${c},${r})`);
  }
  assertTrue(board.IsGameOver(), '대각→꼭짓점→능선 5목 승리');
  assertTrue(win.CheckWin(FACE_F, 2, 2, BLACK), '대각 끝 기준');
  assertTrue(win.CheckWin(FACE_L, 4, 0, BLACK), '능선 끝 기준');
  assertTrue(win.CheckWin(FACE_D, 0, 5, BLACK), '능선 돌의 D 짝 좌표 기준');
});

test('Vertex_Win_FourIsNotWin', () => {
  // 꼭짓점 포함 물리 4목은 승리가 아니어야 한다 (그룹 이중 카운트 금지).
  const { board, win } = freshGame();
  const cells = [
    [FACE_F, 0, 2],
    [FACE_F, 0, 1],
    [FACE_F, 0, 0], // 꼭짓점
    [FACE_D, 1, 5],
  ];
  for (const [f, c, r] of cells) board.TryPlaceIgnoringActiveFace(f, c, r, BLACK);
  assertFalse(board.IsGameOver(), '물리 4목은 승리 아님');
  assertFalse(win.CheckWin(FACE_F, 0, 0, BLACK));
});

test('Vertex_Win_DetectedWhenVertexPlacedViaOtherFrame', () => {
  // 승리 수(꼭짓점)를 L 좌표계로 착수해도 같은 라인이 인식되어야 한다 — 프레임 무관.
  const { board } = freshGame();
  const cells = [
    [FACE_F, 0, 3],
    [FACE_F, 0, 2],
    [FACE_F, 0, 1],
    [FACE_D, 1, 5],
    [FACE_L, 6, 0], // 꼭짓점을 L 좌표로 마지막에 착수 → 이 수로 승리 판정
  ];
  for (const [f, c, r] of cells) {
    assertTrue(board.TryPlaceIgnoringActiveFace(f, c, r, BLACK), `착수 실패 F${f}(${c},${r})`);
  }
  assertTrue(board.IsGameOver(), 'L 좌표 착수로도 꼭짓점 통과 5목 인식');
  assertEqual(board.Winner, BLACK);
});

// ============================================================
// 결과 요약
// ============================================================

console.log(`\n결과: ${pass} passed, ${fail} failed (총 ${pass + fail})`);
if (fail > 0) {
  console.log('\n실패 목록:');
  for (const f of failures) {
    console.log(` - ${f.name}: ${f.error.message}`);
  }
  process.exit(1);
} else {
  process.exit(0);
}
