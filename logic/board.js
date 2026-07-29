// Board — 큐브 6면 × 7×7 보드. 셀 상태 0=empty / 1=Black / 2=White.
// 원본: IsekaiWorld/Assets/_Project/Features/CubeOmok/Runtime/Board.cs
// 웹 포팅: 네트워크(소유권/직렬화/RequestPlace 등)는 전부 제거하고
// 로컬 핫시트 2인용으로 단순화 — TryPlace/ApplyMove를 직접 호출한다.

import {
  CubeTopology,
  FACE_F,
  FACE_B,
  FACE_L,
  FACE_R,
  FACE_U,
  FACE_D,
} from './topology.js';
import { WinDetector, WIN_LINE_BUFFER } from './windetector.js';

export const EMPTY = 0;
export const BLACK = 1;
export const WHITE = 2;

export class Board {
  /**
   * @param {CubeTopology} topology
   * @param {WinDetector} winDetector
   */
  constructor(topology, winDetector) {
    this._topology = topology;
    this._winDetector = winDetector;
    this._initialized = false;
    this.Ensure();
  }

  Ensure() {
    if (this._initialized) return;
    this._initialized = true;

    const cellCount = this._topology.CellCount; // 보드 크기는 topology 인스턴스가 결정
    this._cells = new Array(cellCount).fill(EMPTY);
    this._turnColor = BLACK;
    // 착수 순서 모드. 'fixed' = 매 면 흑 선(흑백·흑백), 'alternate' = 면마다 선공 교대
    // (흑백·백흑 — 면이 넘어갈 때 같은 색이 연속 두 수를 두는 게 공정성 메커니즘).
    this._turnMode = 'fixed';
    // 현재 라운드(면)에서 둔 수 (0 또는 1). 라운드 완료 판정용 — 색으로 추론하면
    // alternate 모드에서 라운드 경계 양쪽이 같은 색이라 구분이 불가능하다.
    this._movesInRound = 0;
    this._winner = EMPTY;
    this._winLine = new Array(WIN_LINE_BUFFER).fill(-1);
    this._winLineCount = 0;
    this._stateGen = 0;
    this._history = new Array(cellCount).fill(-1);
    this._historyCount = 0;
    this._turnStep = 0;

    // 정면 순서: F → D → R → U → B → L (FDRUBL). 모든 연속 전환(마지막 L→F 포함)이
    // 인접면이라 매번 90° 롤로 이어진다. 구 패턴 A'(F→R→B→L→U→D, SPEC §2.3)는
    // U→D가 대척면이라 180° 뒤집힘으로 판의 흐름이 끊기는 문제가 있었다.
    this._faceSequence = [FACE_F, FACE_D, FACE_R, FACE_U, FACE_B, FACE_L];

    this._isRotating = false;
  }

  /** 현재 착수 가능한 정면 인덱스(0..5). FDRUBL 시퀀스에서 결정. */
  get ActiveFace() {
    this.Ensure();
    return this.PeekFace(0);
  }

  /** 현재로부터 offset 라운드 뒤의 착수 면 (0=현재, 1=다음). 진행 순서 칩 UI용. */
  PeekFace(offset = 0) {
    this.Ensure();
    let i = (this._turnStep + offset) % 6;
    if (i < 0) i += 6;
    return this._faceSequence[i];
  }

  /** 면 진행 순서 배열 (읽기 전용으로 취급할 것). */
  get FaceSequence() {
    this.Ensure();
    return this._faceSequence;
  }

  /** 착수 순서 모드 ('fixed' | 'alternate'). */
  get TurnMode() {
    this.Ensure();
    return this._turnMode;
  }

  /**
   * 착수 순서 모드 변경: 'fixed' = 매 면 흑 선(흑백·흑백), 'alternate' = 면마다
   * 선공 교대(흑백·백흑). 진행 중 전환하면 순서 의미가 꼬이므로 항상 새 게임으로 리셋.
   */
  SetTurnMode(mode) {
    this.Ensure();
    this._turnMode = mode === 'alternate' ? 'alternate' : 'fixed';
    this.Clear();
  }

  // 라운드(면) step의 선공 색. fixed는 항상 흑, alternate는 짝수 라운드 흑 / 홀수 백.
  _RoundStarter(step) {
    if (this._turnMode !== 'alternate') return BLACK;
    let i = step % 2;
    if (i < 0) i += 2;
    return i === 0 ? BLACK : WHITE;
  }

  get Topology() {
    return this._topology;
  }

  /** 회전 애니메이션 진행 중인지(로컬). 클릭 입력 잠금용(뷰 계층 편의). */
  get IsRotating() {
    return this._isRotating;
  }

  /** 뷰가 회전 시작/종료 시 호출. */
  SetRotating(rotating) {
    this._isRotating = rotating;
  }

  GetCell(face, col, row) {
    this.Ensure();
    if (!this._topology.IsValidLocal(col, row)) return EMPTY;
    const idx = this._topology.ToGlobalIndex(face, col, row);
    if (idx < 0) return EMPTY;
    return this._cells[idx];
  }

  IsEmpty(face, col, row) {
    return this.GetCell(face, col, row) === EMPTY;
  }

  /**
   * 착수 시도. 성공 시 true 반환 + 보드 변경.
   * 회전 룰: 현재 정면에 보이는 면에만 착수 가능(SPEC §2.2).
   */
  TryPlace(face, col, row, color) {
    this.Ensure();
    // 능선 칸의 짝은 다른 면이지만, 착수하는 면이 정면이면 짝 기록은 자동 허용.
    if (face !== this.ActiveFace) return false;
    return this._placeInternal(face, col, row, color);
  }

  /**
   * 정면 제약을 무시하고 착수한다. 회전 룰과 무관한 로직(엣지 공유, 승리 판정)
   * 테스트/디버그용. 게임 흐름에서는 TryPlace를 쓴다.
   */
  TryPlaceIgnoringActiveFace(face, col, row, color) {
    this.Ensure();
    return this._placeInternal(face, col, row, color);
  }

  // 실제 착수 처리. 정면 제약 검사는 호출자(TryPlace)가 담당.
  _placeInternal(face, col, row, color) {
    if (this._winner !== EMPTY) return false; // 승부가 났으면 더 못 둔다
    if (color !== BLACK && color !== WHITE) return false;
    if (!this._topology.IsValidLocal(col, row)) return false;
    const idx = this._topology.ToGlobalIndex(face, col, row);
    if (idx < 0) return false;
    if (this._cells[idx] !== EMPTY) return false;

    // 엣지 공유: 큐브 모서리를 사이에 둔 짝 셀은 같은 물리적 교점이다.
    // 짝 셀이 이미 차 있으면(=시각적으로 그 자리에 돌이 있으면) 착수 불가.
    const pair = this.TryGetEdgePair(face, col, row);
    let pIdx = -1;
    if (pair.has) {
      pIdx = this._topology.ToGlobalIndex(pair.face, pair.col, pair.row);
      if (pIdx >= 0 && this._cells[pIdx] !== EMPTY) return false;
    }

    this._cells[idx] = color;
    // 짝 셀에도 같은 색을 기록해 두 인덱스를 하나의 교점으로 동기화.
    if (pair.has && pIdx >= 0) this._cells[pIdx] = color;

    // 무르기용 이력 기록 (착수한 쪽 인덱스만; 짝은 무르기 시 재계산).
    if (this._historyCount < this._history.length) this._history[this._historyCount++] = idx;
    this._stateGen++;

    // 방금 놓은 자리 기준 5목 판정. 나면 승자 확정(이후 착수 금지)
    // + 이긴 라인을 복사해 하이라이트 대상으로 공개.
    if (this._winDetector != null && this._winDetector.CheckWin(face, col, row, color)) {
      this._winner = color;
      let n = this._winDetector.WinLineCount;
      if (n > this._winLine.length) n = this._winLine.length;
      for (let i = 0; i < n; i++) this._winLine[i] = this._winDetector.GetWinLineIndex(i);
      this._winLineCount = n;
    }
    return true;
  }

  /** 글로벌 인덱스가 승리 라인(하이라이트 대상)에 포함되는지. */
  IsInWinLine(globalIndex) {
    this.Ensure();
    for (let i = 0; i < this._winLineCount; i++) {
      if (this._winLine[i] === globalIndex) return true;
    }
    return false;
  }

  /** 승리 라인 인덱스 개수 (0=승부 전/리셋됨). */
  get WinLineCount() {
    this.Ensure();
    return this._winLineCount;
  }

  /**
   * (face,col,row)가 모서리 공유 셀이면, 같은 물리적 교점인 인접 면의 짝 셀을 돌려준다.
   * 3D 위치가 동일한 다른 면 셀을 찾는다(CubeTopology.TryGetSharedPair).
   * 면 안쪽 셀은 짝 없음 → has:false.
   */
  TryGetEdgePair(face, col, row) {
    return this._topology.TryGetSharedPair(face, col, row);
  }

  /**
   * 이 셀이 돌 "표시"를 담당하는지. 엣지 짝(같은 3D 교점의 두 셀)은 글로벌
   * 인덱스가 작은 쪽 하나만 돌을 그린다 — 누가/어느 좌표로 착수했든 모든
   * 클라이언트에서 동일하게 결정되도록. 두 셀은 같은 위치라 시각 결과는 같다.
   */
  IsDisplayCell(face, col, row) {
    this.Ensure();
    const idx = this._topology.ToGlobalIndex(face, col, row);
    if (idx < 0) return false;
    const pair = this._topology.TryGetSharedPair(face, col, row);
    if (!pair.has) {
      return true; // 짝 없음(안쪽 셀) → 항상 표시 담당
    }
    const pIdx = this._topology.ToGlobalIndex(pair.face, pair.col, pair.row);
    if (pIdx < 0) return true;
    return idx < pIdx;
  }

  Clear() {
    this.Ensure();
    const n = this._cells.length;
    for (let i = 0; i < n; i++) this._cells[i] = EMPTY;
    this._turnStep = 0; // 착수 면을 F로 되돌림
    this._turnColor = this._RoundStarter(0); // 두 모드 다 첫 라운드는 흑 선
    this._movesInRound = 0;
    this._winner = EMPTY;
    this._winLineCount = 0; // 하이라이트 해제
    this._historyCount = 0; // 무르기 이력 비움
    this._stateGen++; // 상태 변경 감지용
  }

  /** 한 수 무르기 가능 여부 (UI 버튼 활성/비활성 판단용). */
  get CanUndo() {
    this.Ensure();
    return this._historyCount > 0;
  }

  /**
   * 마지막 착수를 되돌린다(엣지 짝 셀 포함). 성공 시 true.
   * 승리 직후에 부르면 승자/하이라이트도 해제되어 그 수를 다시 둘 수 있다.
   * 턴 상태(색/면)는 착수 직전으로 복원된다.
   */
  UndoLast() {
    this.Ensure();
    if (this._historyCount <= 0) return false;

    this._historyCount--;
    const idx = this._history[this._historyCount];

    // 글로벌 인덱스 → (face, col, row) 역산.
    const cpf = this._topology.CellsPerFace;
    const n = this._topology.N;
    const face = Math.floor(idx / cpf);
    const rem = idx - face * cpf;
    const row = Math.floor(rem / n);
    const col = rem - row * n;

    const undoneColor = this._cells[idx];
    this._cells[idx] = EMPTY;

    // 착수 시 짝 셀에도 색을 기록했으므로(_placeInternal) 짝도 함께 비운다.
    const pair = this.TryGetEdgePair(face, col, row);
    if (pair.has) {
      const pIdx = this._topology.ToGlobalIndex(pair.face, pair.col, pair.row);
      if (pIdx >= 0) this._cells[pIdx] = EMPTY;
    }

    if (this._winner !== EMPTY) {
      // 승부가 난 뒤엔 착수가 막히므로 마지막 수 = 승리 수.
      // 승리 시엔 _AdvanceTurn이 호출되지 않아 턴 상태가 이미 착수 직전 그대로다.
      this._winner = EMPTY;
      this._winLineCount = 0;
    } else {
      // _AdvanceTurn 역연산: 무른 수의 색으로 턴을 되돌리고, _movesInRound로
      // 그 수가 라운드 몇째 수였는지 판정해 면 복귀 여부를 결정한다.
      // (alternate 모드에선 라운드 경계 양쪽이 같은 색이라 색 기반 추론이 불가능.)
      this._turnColor = undoneColor;
      if (this._movesInRound === 1) {
        this._movesInRound = 0; // 라운드 첫 수를 무름 — 같은 면 유지
      } else {
        this._turnStep--; // 라운드 둘째 수를 무름 — 면도 복귀
        this._movesInRound = 1;
      }
    }

    this._stateGen++;
    return true;
  }

  /** 보드 상태 세대. 셀 상태가 바뀔 때마다(착수/무르기/리셋) 증가. */
  get StateGen() {
    return this._stateGen;
  }

  /** 승자 색 (EMPTY=진행 중, BLACK/WHITE=승부남). */
  get Winner() {
    return this._winner;
  }

  /** 승부가 났는지 여부. */
  IsGameOver() {
    return this._winner !== EMPTY;
  }

  /** 다음에 둘 색. 착수 전에 조회. */
  NextColor() {
    if (this._turnColor !== BLACK && this._turnColor !== WHITE) this._turnColor = BLACK;
    return this._turnColor;
  }

  /**
   * 한 수 적용: 현재 턴 색으로 착수하고, 승부가 안 났으면 턴을 넘긴다.
   * 로컬 핫시트 진입점(원본의 소유자 경로 ApplyMove에 대응, 네트워크 없음).
   */
  ApplyMove(face, col, row) {
    const color = this.NextColor();
    if (!this.TryPlace(face, col, row, color)) return false;
    if (!this.IsGameOver()) {
      this._AdvanceTurn();
    } else {
      // eslint-disable-next-line no-console
      console.log('[Board] 게임 종료! 승자 color=' + this._winner);
    }
    return true;
  }

  /**
   * 착수 성공 후 호출(ApplyMove 내부/테스트용). 한 면에서 두 수가 놓이면 다음 면으로
   * 회전한다(2수마다 1회전). 라운드 완료는 _movesInRound로 판정 — 색으로 추론하면
   * alternate 모드에서 라운드 경계 양쪽이 같은 색이라 구분할 수 없다.
   */
  _AdvanceTurn() {
    if (this._movesInRound === 0) {
      // 라운드 첫 수 → 같은 면에서 상대 색 차례.
      this._movesInRound = 1;
      this._turnColor = this._turnColor === BLACK ? WHITE : BLACK;
    } else {
      // 라운드 둘째 수 → 다음 면으로 회전, 새 라운드의 선공 색으로.
      this._movesInRound = 0;
      this._turnStep++; // ActiveFace가 자동 반영.
      this._turnColor = this._RoundStarter(this._turnStep);
    }
  }

  // 디버그/테스트용 직접 접근
  get RawCellCount() {
    this.Ensure();
    return this._cells.length;
  }

  RawGetByIndex(idx) {
    this.Ensure();
    return this._cells[idx];
  }
}
