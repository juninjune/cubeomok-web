// WinDetector — 방금 놓인 돌 기점으로 4방향(가로 E, 세로 N, 대각 NE, 역대각 NW) 양방향 카운트.
// 원본: IsekaiWorld/Assets/_Project/Features/CubeOmok/Runtime/WinDetector.cs
// 면 경계를 넘는 라인은 CubeTopology.TryStep으로 좌표/방향 자동 변환. 5목 이상이면 승리.

export const WIN_LENGTH = 5;

// 승리 라인 버퍼 크기. 라인 걸음 상한(safety = 4N ≤ 36) × 칸당 최대 인덱스 3개
// (꼭짓점 = 3면 공유) 여유. 꼭짓점을 꺾어 지나는 라인도 수용. 넘치면 하이라이트만 잘린다.
export const WIN_LINE_BUFFER = 160;

// 4 방향 (dCol, dRow) — 양방향 카운트하면 8방향 다 커버됨
const DIR_COL = [1, 0, 1, -1];
const DIR_ROW = [0, 1, 1, 1];

export class WinDetector {
  /**
   * @param {import('./board.js').Board} board
   * @param {import('./topology.js').CubeTopology} topology
   */
  constructor(board, topology) {
    this._board = board;
    this._topology = topology;
    this._winLine = null;
    this._winLineCount = 0;
  }

  /** 마지막 승리 라인의 인덱스 개수 (엣지 짝 포함). */
  get WinLineCount() {
    return this._winLineCount;
  }

  /** 마지막 승리 라인의 i번째 글로벌 인덱스. 범위 밖이면 -1. */
  GetWinLineIndex(i) {
    if (this._winLine == null || i < 0 || i >= this._winLineCount) return -1;
    return this._winLine[i];
  }

  /**
   * (face,col,row)에 방금 color가 놓였다고 가정하고 5목 여부 판정.
   * 승리 시 이긴 연속 라인 전체(6목 이상이면 그 전부)를 수집해 둔다
   * (WinLineCount/GetWinLineIndex로 조회, 엣지 짝 인덱스 포함).
   */
  CheckWin(face, col, row, color) {
    if (color === 0 /* Board.EMPTY */) return false;
    for (let d = 0; d < 4; d++) {
      const dc = DIR_COL[d];
      const dr = DIR_ROW[d];
      const forward = this._countInDirection(face, col, row, dc, dr, color);
      const backward = this._countInDirection(face, col, row, -dc, -dr, color);
      const total = 1 + forward + backward; // 자기 칸 + 양 끝
      if (total >= WIN_LENGTH) {
        this._collectWinLine(face, col, row, dc, dr, color);
        return true;
      }
    }
    return false;
  }

  // 승리 축(dc,dr)의 연속 라인 전체를 _winLine에 수집.
  // 역방향 끝까지 되짚어간 뒤, 정방향으로 훑으며 각 칸 + 엣지 짝을 담는다.
  _collectWinLine(face, col, row, dc, dr, color) {
    if (this._winLine == null) this._winLine = new Array(WIN_LINE_BUFFER).fill(-1);
    this._winLineCount = 0;

    const safety = this._topology.N * 4;

    // 1) 역방향으로 라인 끝까지 이동 (방향은 TryStep이 면 넘어가며 변환).
    let f = face,
      c = col,
      r = row,
      ddc = -dc,
      ddr = -dr;
    for (let i = 0; i < safety; i++) {
      const s = this._topology.TryStep(f, c, r, ddc, ddr);
      if (!s.ok) break;
      if (this._board.GetCell(s.face, s.col, s.row) !== color) break;
      f = s.face;
      c = s.col;
      r = s.row;
      ddc = s.dCol;
      ddr = s.dRow;
    }

    // 2) 끝점에서 정방향(= 마지막 역방향의 반대)으로 훑으며 수집.
    let fdc = -ddc,
      fdr = -ddr;
    this._addCellWithPair(f, c, r);
    for (let i = 0; i < safety; i++) {
      const s = this._topology.TryStep(f, c, r, fdc, fdr);
      if (!s.ok) break;
      if (this._board.GetCell(s.face, s.col, s.row) !== color) break;
      this._addCellWithPair(s.face, s.col, s.row);
      f = s.face;
      c = s.col;
      r = s.row;
      fdc = s.dCol;
      fdr = s.dRow;
    }
  }

  // 칸의 글로벌 인덱스 + 공유 그룹 인덱스를 라인 버퍼에 추가.
  // 능선 돌(2면)·꼭짓점 돌(3면)은 여러 셀이 같은 교점을 공유하므로 전부 하이라이트 대상.
  _addCellWithPair(f, c, r) {
    const idx = this._topology.ToGlobalIndex(f, c, r);
    if (idx >= 0 && this._winLineCount < WIN_LINE_BUFFER) this._winLine[this._winLineCount++] = idx;

    for (const g of this._topology.GetSharedGroup(f, c, r)) {
      const pIdx = this._topology.ToGlobalIndex(g.face, g.col, g.row);
      if (pIdx >= 0 && this._winLineCount < WIN_LINE_BUFFER) this._winLine[this._winLineCount++] = pIdx;
    }
  }

  // 시작 칸은 포함하지 않고, (dc,dr) 방향으로 같은 color가 연속 몇 개인지.
  // 면 경계는 CubeTopology.TryStep이 unfold로 변환하며, 능선의 엣지 짝 칸은
  // 건너뛰고 바로 다음 물리 교점에 착지한다(거리 불변식 보장). 따라서 여기선
  // 별도의 짝 스킵/전환 보정 없이 순수하게 세면 된다. 착수 시 짝 셀 양쪽에
  // 색을 기록해 두므로(Board._placeInternal), 어느 좌표계로 읽어도 값이 일치한다.
  _countInDirection(face, col, row, dc, dr, color) {
    let count = 0;
    let f = face,
      c = col,
      r = row,
      ddc = dc,
      ddr = dr;
    // 한 줄 한도: 큐브 한 바퀴를 돌 일은 없지만 안전 상한
    const safety = this._topology.N * 4;
    for (let i = 0; i < safety; i++) {
      const s = this._topology.TryStep(f, c, r, ddc, ddr);
      if (!s.ok) return count;
      if (this._board.GetCell(s.face, s.col, s.row) !== color) return count;
      count++;
      f = s.face;
      c = s.col;
      r = s.row;
      ddc = s.dCol;
      ddr = s.dRow;
    }
    return count;
  }
}
