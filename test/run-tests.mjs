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
          const expect = dc8[k] !== 0 && dr8[k] !== 0 ? 1.41421356 : 1.0;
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
// 3. CubeTopology — 코너 라인 종료
// ============================================================

console.log('\n[3] 코너 라인 종료');

test('Step_TowardCorner_ReturnsFalse', () => {
  const topo = new CubeTopology();
  const s = topo.TryStep(FACE_F, 1, 1, -1, -1);
  assertFalse(s.ok, '코너 칸으로 향하면 라인 종료해야 한다');
});

test('Step_DiagonalOffCornerEdge_TwoAxisOut_ReturnsFalse', () => {
  const topo = new CubeTopology();
  const s = topo.TryStep(FACE_F, 5, 5, 1, 1); // (6,6)은 코너
  assertFalse(s.ok);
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

test('SharedPair_AllEdgeCells_AreSymmetric', () => {
  const topo = new CubeTopology();
  let checked = 0;
  for (let f = 0; f < 6; f++) {
    for (let c = 0; c < N; c++) {
      for (let r = 0; r < N; r++) {
        if (!topo.IsValidLocal(c, r)) continue;
        const p1 = topo.TryGetSharedPair(f, c, r);
        if (!p1.has) continue;
        const p2 = topo.TryGetSharedPair(p1.face, p1.col, p1.row);
        assertTrue(p2.has, `짝의 짝이 없음: F${f}(${c},${r}) -> F${p1.face}(${p1.col},${p1.row})`);
        assertEqual(p2.face, f, `대칭성 위반(face): F${f}(${c},${r})`);
        assertEqual(p2.col, c, `대칭성 위반(col): F${f}(${c},${r})`);
        assertEqual(p2.row, r, `대칭성 위반(row): F${f}(${c},${r})`);
        checked++;
      }
    }
  }
  assertTrue(checked > 0, '검증된 엣지 셀이 없음');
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

test('Board_PlaceOnCorner_Fails', () => {
  const { board } = freshGame();
  assertFalse(board.TryPlaceIgnoringActiveFace(FACE_F, 0, 0, BLACK), '코너 칸은 착수 불가');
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
// 6. 회전 룰: 2수마다 면 회전, 패턴 A'
// ============================================================

console.log('\n[6] 회전 룰 (2수마다, 패턴 A\')');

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
  assertEqual(board.ActiveFace, FACE_R, '흑·백 한 라운드 후 다음 면(R)으로 회전');
  assertTrue(board.TryPlace(FACE_R, 3, 3, BLACK), '이제 R에 착수 가능');
});

test('Rotation_FollowsPatternAPrime_SixTurnCycle', () => {
  const { board } = freshGame();
  const expected = [FACE_F, FACE_R, FACE_B, FACE_L, FACE_U, FACE_D, FACE_F];
  for (let i = 0; i < expected.length; i++) {
    assertEqual(board.ActiveFace, expected[i], `라운드 ${i} 착수 면`);
    board._AdvanceTurn(); // 흑 둔 뒤
    board._AdvanceTurn(); // 백 둔 뒤 -> 회전
  }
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
  assertEqual(board.ActiveFace, FACE_R);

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
