// Lucian UX/UI Prompt #392 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#392
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { ArrowLeft, ArrowRight, Calculator, Flag, Grid3X3, Settings, Sparkles } from 'lucide-react';
import {
  GAME_IDS, OPERATORS, nearbyMines, newMineGame, restartMine, newSudoku, newTwentyFour,
  playMine, playSudoku, playTwentyFour, sudokuConflicts, sudokuWon, twentyFourWon,
  type GameId, type MineState, type Operator, type SudokuState, type TwentyFourState,
} from '../lib/break-games';
import { useGameTransition } from '../hooks/useGameTransition';
import '../styles/break.css';

const GAMES = {
  mines: { title: '扫雷', detail: '翻开安全格，给地雷插旗。', icon: Flag },
  twentyFour: { title: '24 点', detail: '四张数字牌，算出 24。', icon: Calculator },
  sudoku: { title: '迷你数独', detail: '从 4×4 开始，把空格补齐。', icon: Grid3X3 },
};
type Saves = { mines: MineState; twentyFour: TwentyFourState; sudoku: SudokuState };
const SAVE_KEY = 'pn_break_progress_v1';

function loadSaves(): Saves {
  const initial = { mines: newMineGame(), twentyFour: newTwentyFour(), sudoku: newSudoku() };
  try {
    const saved = JSON.parse(window.localStorage.getItem(SAVE_KEY) ?? 'null') as Partial<Saves> | null;
    if (!saved) return initial;
    return {
      mines: saved.mines && Array.isArray(saved.mines.open) && saved.mines.size ? saved.mines : initial.mines,
      twentyFour: saved.twentyFour && Array.isArray(saved.twentyFour.tiles) && Array.isArray(saved.twentyFour.history) ? saved.twentyFour : initial.twentyFour,
      sudoku: saved.sudoku && Array.isArray(saved.sudoku.board) && saved.sudoku.size ? saved.sudoku : initial.sudoku,
    };
  } catch {
    return initial;
  }
}

const gridStyle = (size: number) => ({ '--break-cols': size }) as CSSProperties;

export function BreakPage({ active, game: requested, hasAppUpdate = false, onGameChange, onSettings }: {
  active: boolean; game: GameId | null; hasAppUpdate?: boolean; onGameChange: (game: GameId | null) => void; onSettings: () => void;
}) {
  const [saves, setSaves] = useState(loadSaves);
  const surface = useRef<HTMLDivElement>(null);
  const { game, layer, lobby, title: gameTitle, options } = useGameTransition(requested, active);

  useEffect(() => {
    try { window.localStorage.setItem(SAVE_KEY, JSON.stringify(saves)); } catch { /* Play continues without persistence. */ }
  }, [saves]);

  useEffect(() => {
    const node = surface.current;
    if (!active || !game || !node) return;
    let origin: { x: number; y: number } | undefined;
    const start = (event: TouchEvent) => {
      const touch = event.touches.length === 1 ? event.touches[0] : undefined;
      origin = touch && { x: touch.clientX, y: touch.clientY };
    };
    const move = (event: TouchEvent) => {
      const touch = event.touches.length === 1 ? event.touches[0] : undefined;
      if (!origin || !touch) return;
      const x = Math.abs(touch.clientX - origin.x);
      const y = Math.abs(touch.clientY - origin.y);
      if (y > 8 && y > x) origin = undefined;
      else if (x > y && event.cancelable) event.preventDefault();
    };
    node.addEventListener('touchstart', start, { passive: true });
    node.addEventListener('touchmove', move, { passive: false });
    return () => {
      node.removeEventListener('touchstart', start);
      node.removeEventListener('touchmove', move);
    };
  }, [active, game]);

  const save = <K extends GameId>(key: K, value: Saves[K]) => {
    setSaves((current) => ({ ...current, [key]: value }));
  };

  return (
    <div className="break-stage" ref={surface}>
      {game && (
        <div ref={layer} className="break-page break-layer" inert={!requested} data-pager-ignore>
          <div className="break-play">
            <div className="page-topbar break-topbar">
              <button type="button" className="btn-ghost break-back" onClick={() => onGameChange(null)}>
                <ArrowLeft size={17} aria-hidden="true" /> 游戏列表
              </button>
              <span className="break-level tabular">第 {saves[game].level} 关</span>
            </div>
            <h1 ref={gameTitle} tabIndex={-1} className="page-heading break-game-title">{GAMES[game].title}</h1>
            <div className="break-body">
              {game === 'mines' && <MineGame active={active && !!requested} state={saves.mines} onChange={(state) => save('mines', state)} />}
              {game === 'twentyFour' && <TwentyFourGame state={saves.twentyFour} onChange={(state) => save('twentyFour', state)} />}
              {game === 'sudoku' && <SudokuGame state={saves.sudoku} onChange={(state) => save('sudoku', state)} />}
            </div>
          </div>
        </div>
      )}
      <div ref={lobby} className="break-page break-lobby" inert={!!game}>
        <div className="page-topbar break-topbar">
          <h1 className="page-heading">歇一会</h1>
          <button
            type="button"
            className="icon-btn break-settings"
            aria-label={hasAppUpdate ? '设置（有可用界面更新）' : '设置'}
            onClick={onSettings}
          >
            <Settings size={19} aria-hidden="true" />
            {hasAppUpdate && <span className="icon-btn-dot" aria-hidden="true" />}
          </button>
        </div>
        <p className="break-intro">挑一个小游戏，按自己的节奏来。</p>
        <div className="break-picker" aria-label="游戏列表">
          {GAME_IDS.map((id) => {
            const { title, detail, icon: Icon } = GAMES[id];
            return (
              <button type="button" className="break-game-card" key={id}
                ref={(el) => { options.current[id] = el; }} onClick={() => onGameChange(id)}>
                <span className="break-game-mark"><Icon size={21} strokeWidth={1.65} aria-hidden="true" /></span>
                <span className="break-card-copy"><strong>{title}</strong><span>{detail}</span></span>
                <span className="break-card-meta"><span>第 {saves[id].level} 关</span><ArrowRight size={15} aria-hidden="true" /></span>
              </button>
            );
          })}
        </div>
        <p className="break-note"><Sparkles size={14} aria-hidden="true" /> 不限时，进度只留在这台设备。</p>
      </div>
    </div>
  );
}

function GameResult({ result, onNext, onRetry }: {
  result: 'won' | 'lost' | 'playing'; onNext: () => void; onRetry: () => void;
}) {
  return (
    <div className="break-result">
      <span role="status" className={result === 'lost' ? 'break-error' : 'break-success'}>
        {result === 'won' ? '这一关完成了' : result === 'lost' ? '差一点，再试一局吧' : ''}
      </span>
      {result === 'won' ? <button className="btn-primary" type="button" onClick={onNext}>下一关 <ArrowRight size={16} aria-hidden="true" /></button>
        : <button className="btn-ghost" type="button" onClick={onRetry}>{result === 'lost' ? '重试本关' : '重新开始'}</button>}
    </div>
  );
}

const FLAG_HOLD_MS = 150;

function MineGame({ active, state, onChange }: { active: boolean; state: MineState; onChange: (state: MineState) => void }) {
  const [flag, setFlag] = useState(false);
  const [preview, setPreview] = useState<number | null>(null);
  const press = useRef<{
    cell: number; id: number; x: number; y: number; left: number; top: number;
    timer?: number; dragging: boolean; started: number;
  } | null>(null);
  const clearPress = () => {
    window.clearTimeout(press.current?.timer);
    press.current = null;
    setPreview(null);
  };
  useEffect(() => {
    if (!active) return;
    window.addEventListener('blur', clearPress);
    document.addEventListener('visibilitychange', clearPress);
    return () => {
      window.removeEventListener('blur', clearPress);
      document.removeEventListener('visibilitychange', clearPress);
      clearPress();
    };
  }, [active]);
  const update = (cell: number, mark: boolean) => onChange(playMine(state, cell, mark));
  const restart = () => { clearPress(); setFlag(false); onChange(restartMine(state)); };

  return (
    <>
      <div className="break-toolbar">
        <p className="break-hint">还可插旗 <b className="tabular">{state.total - state.flags.length}</b></p>
        <div className="break-toggle" role="group" aria-label="扫雷操作">
          <button className="btn-ghost" type="button" aria-pressed={!flag} onClick={() => setFlag(false)}>翻格</button>
          <button className="btn-ghost" type="button" aria-pressed={flag} onClick={() => setFlag(true)}>插旗</button>
        </div>
      </div>
      <div className="mine-viewport" key={state.level}
        onPointerDown={(event) => {
          if (!event.isPrimary || event.button !== 0) return;
          const { pointerId: id, clientX: x, clientY: y, currentTarget: viewport } = event;
          const button = (event.target as Element).closest<HTMLButtonElement>('[data-cell]');
          const i = button ? Number(button.dataset.cell) : -1;
          viewport.setPointerCapture(id);
          press.current = { cell: i, id, x, y, left: viewport.scrollLeft, top: viewport.scrollTop,
            dragging: false, started: event.timeStamp };
          if (i >= 0 && !state.open.includes(i) && state.status === 'playing' &&
              (state.flags.includes(i) || state.flags.length < state.total)) {
            press.current.timer = window.setTimeout(() => {
              if (!press.current || press.current.dragging) return;
              setPreview(i);
            }, FLAG_HOLD_MS);
          }
        }}
        onPointerMove={(event) => {
          const pending = press.current;
          if (pending?.id !== event.pointerId) return;
          const dx = event.clientX - pending.x;
          const dy = event.clientY - pending.y;
          if (!pending.dragging && Math.hypot(dx, dy) <= 9) return;
          pending.dragging = true;
          window.clearTimeout(pending.timer);
          setPreview(null);
          event.currentTarget.scrollTo(pending.left - dx, pending.top - dy);
        }}
        onPointerUp={(event) => {
          const pending = press.current;
          if (pending?.id !== event.pointerId) return;
          clearPress();
          if (pending.dragging || pending.cell < 0) return;
          // A delayed preview timer must never turn a hold into a reveal.
          update(pending.cell, flag || preview === pending.cell || event.timeStamp - pending.started >= FLAG_HOLD_MS);
        }}
        onPointerCancel={clearPress} onLostPointerCapture={clearPress}
      >
        <div className="break-grid break-mine-grid" role="group" aria-label="扫雷棋盘" style={gridStyle(state.size)}>
          {Array.from({ length: state.size ** 2 }, (_, i) => {
            const open = state.open.includes(i);
            const marked = state.flags.includes(i) !== (preview === i);
            const mine = state.status === 'lost' && state.mines?.includes(i);
            const count = open ? nearbyMines(state, i) : 0;
            const label = mine ? '地雷' : open ? (count ? '周围 ' + count + ' 雷' : '空白') : marked ? '已插旗' : '未翻开';
            return <button key={i} type="button" className="break-cell" data-cell={i}
              data-open={open || undefined} data-flag={marked || undefined} data-danger={mine || undefined}
              aria-label={'第 ' + (Math.floor(i / state.size) + 1) + ' 行第 ' + (i % state.size + 1) + ' 格：' + label}
              aria-disabled={open || state.status !== 'playing'}
              onClick={(event) => { if (event.detail === 0) update(i, flag); }}
              onContextMenu={(event) => {
                event.preventDefault();
                const native = event.nativeEvent as PointerEvent;
                if (!press.current && (!native.pointerType || native.pointerType === 'mouse')) update(i, true);
              }}>
              {mine ? '✳' : open ? count || '' : marked && <Flag size={14} aria-hidden="true" />}
            </button>;
          })}
        </div>
      </div>
      <p className="break-mine-help">长按预览，松手插旗或取消。右键也可插旗。</p>
      <GameResult result={state.status} onNext={restart} onRetry={restart} />
    </>
  );
}

const pencilRings = [
  'M24 17 Q46 5 63 8 C84 11 93 31 92 49 Q91 72 73 87 C64 96 39 96 24 89 Q6 80 7 58 C7 43 14 30 30 16 Q52 0 73 9 Q82 13 86 21',
  'M33 12 Q57 2 74 13 C96 25 96 56 85 74 Q69 102 32 90 C9 83 2 56 11 36 Q24 5 56 7 Q74 7 83 23',
  'M18 25 C34 4 67 2 82 20 Q103 52 80 78 C63 98 32 98 16 80 Q1 60 13 35 C22 12 52 2 71 11 Q82 16 87 26',
  'M29 15 Q58 0 80 19 C98 36 96 68 74 85 Q49 102 23 85 C1 71 5 39 23 22 Q43 2 68 10 Q81 14 85 20',
];

const tileValue = (tile: TwentyFourState['tiles'][number]) => tile.d === 1 ? String(tile.n) : tile.n + '/' + tile.d;

function TwentyFourGame({ state, onChange }: { state: TwentyFourState; onChange: (state: TwentyFourState) => void }) {
  const [picked, setPicked] = useState<number[]>([]);
  const [error, setError] = useState('');
  const won = twentyFourWon(state);
  const step = state.history.length;
  // Each result has the same ID in its saved snapshot, including older saves.
  const equations = state.history.map((_, i) => (state.history[i + 1] ?? state.tiles).find((tile) => tile.id === 4 + i));
  const clear = () => { setPicked([]); setError(''); };
  const choose = (id: number) => {
    setError('');
    setPicked((current) => current.includes(id) ? current.filter((value) => value !== id) : [...current.slice(0, 1), id]);
  };
  const calculate = (op: Operator) => {
    const [first, second] = picked;
    if (first === undefined || second === undefined) return;
    const next = playTwentyFour(state, first, second, op);
    if (!next) { setError('不能除以 0，可以换个运算符。'); return; }
    onChange(next);
    clear();
  };
  const undo = () => {
    const previous = state.history.at(-1);
    if (previous) onChange({ ...state, tiles: previous, history: state.history.slice(0, -1) });
    clear();
  };
  const restart = (level: number) => { onChange(newTwentyFour(level)); clear(); };

  return (
    <section className="break-worksheet" aria-label="24 点演算纸">
      <p className="break-step">第 {Math.min(step + 1, 3)} 步 / 共 3 步</p>
      <div className="break-numbers" role="group" aria-label="可选数字">
        {state.tiles.map((t) => (
          <button type="button" key={t.id} className="break-number" aria-pressed={picked.includes(t.id)}
            aria-label={tileValue(t)} data-fraction={t.d !== 1 || tileValue(t).length > 2 || undefined}
            disabled={state.tiles.length === 1} onClick={() => choose(t.id)}>
            <strong>{tileValue(t)}</strong>
            <svg className="break-pencil-ring" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
              <path pathLength="1" d={pencilRings[t.id % pencilRings.length]} />
            </svg>
          </button>
        ))}
      </div>
      <div className="break-equations" role="log" aria-label="演算过程" aria-relevant="additions text">
        {equations.map((tile) => tile && (
          <p key={tile.id}><span>{tile.label.slice(1, -1)}</span>{' '}<b>= {tileValue(tile)}</b></p>
        ))}
      </div>
      <p className={error ? 'break-error break-instruction' : 'break-instruction'} role="status">
        {error || (won ? '正好是 24。' : state.tiles.length === 1 ? '还不是 24，可以撤销上一步。'
          : picked.length === 2 ? '选一个运算符，先圈的数放在左边。'
            : picked.length === 1 ? '已圈一个数，再圈一个。' : '圈两个数，最后只留下 24。')}
      </p>
      <div className="break-operators" role="group" aria-label="计算操作">
        <button type="button" className="btn-ghost break-undo" disabled={!step} onClick={undo}>撤销</button>
        {OPERATORS.map((item, i) => <button key={item} type="button" className="btn-ghost break-operation"
          aria-label={['加', '减', '乘', '除'][i]} disabled={picked.length !== 2} onClick={() => calculate(item)}>{item}</button>)}
      </div>
      <div className="break-worksheet-footer">
        {won ? <button type="button" className="break-next" onClick={() => restart(state.level + 1)}>下一题</button>
          : <button type="button" className="btn-ghost" disabled={!step} onClick={() => restart(state.level)}>重新开始</button>}
      </div>
    </section>
  );
}


function SudokuGame({ state, onChange }: { state: SudokuState; onChange: (state: SudokuState) => void }) {
  const [selected, setSelected] = useState(-1);
  const won = sudokuWon(state);
  const write = (value: number) => onChange(playSudoku(state, selected, value));
  const restart = (level: number) => { setSelected(-1); onChange(newSudoku(level)); };

  return (
    <>
      <p className="break-hint">每一行、每一列和每一宫，都填入 1 到 {state.size}，不能重复。</p>
      <div className="break-grid break-sudoku-grid" role="group" aria-label="数独棋盘" style={gridStyle(state.size)}
        onKeyDown={(event) => {
          if (/^[1-9]$/.test(event.key) && selected >= 0) { event.preventDefault(); write(Number(event.key)); }
          if ((event.key === 'Backspace' || event.key === 'Delete') && selected >= 0) { event.preventDefault(); write(0); }
        }}>
        {state.board.map((value, i) => (
          <button key={i} type="button" className="break-cell" aria-pressed={selected === i}
            data-given={Boolean(state.givens[i]) || undefined} data-danger={sudokuConflicts(state, i) || undefined}
            data-right={(i % state.size + 1) % state.boxCols === 0 && i % state.size !== state.size - 1 || undefined}
            data-bottom={(Math.floor(i / state.size) + 1) % state.boxRows === 0 && i < state.size * (state.size - 1) || undefined}
            aria-label={'第 ' + (Math.floor(i / state.size) + 1) + ' 行第 ' + (i % state.size + 1) + ' 格：' + (value || '空白') + (state.givens[i] ? '，题目给定' : '')}
            onClick={() => setSelected(i)}>{value || ''}</button>
        ))}
      </div>
      <div className="break-keypad" role="group" aria-label="填写数字">
        {Array.from({ length: state.size }, (_, i) => i + 1).map((n) => (
          <button key={n} type="button" className="btn-secondary" onClick={() => write(n)}
            disabled={won || selected < 0 || !!state.givens[selected]}>{n}</button>
        ))}
        <button type="button" className="btn-ghost" onClick={() => write(0)}
          disabled={won || selected < 0 || !!state.givens[selected]}>清除</button>
      </div>
      <GameResult result={won ? 'won' : 'playing'} onNext={() => restart(state.level + 1)} onRetry={() => restart(state.level)} />
    </>
  );
}
