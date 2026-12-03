import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { analyzeBalance } from '../core/balance';
import { renameCity } from '../core/edit';
import { cityNames } from '../core/names';
import { mulberry32 } from '../core/rng';
import { DEFAULT_GENERATION, generateMap, rerollCitiesAndRoads, rerollRoads } from '../core/generate';
import type { GameMap, GenerationSettings, PrintSettings, RenderSettings, Terrain } from '../core/types';
import { download } from '../export/print';
import { computeLayout } from '../render/layout';
import { STYLES } from '../render/palette';
import { BalancePanel } from './BalancePanel';
import { ExportPanel } from './ExportPanel';
import { Preview, type Overlay, type Tool } from './Preview';
import { Settings } from './Settings';
import { DEFAULT_PRINT, DEFAULT_RENDER, loadProject, parseProject, saveProject } from './state';

type Snapshot = { map: GameMap; edited: boolean };
const randomSeed = () => Math.floor(Math.random() * 999_999) + 1;
const genKey = (g: GenerationSettings) => JSON.stringify({ ...g, players: 0 });

export function App() {
  const saved = useMemo(() => loadProject(), []);
  const [gen, setGenState] = useState<GenerationSettings>(saved?.gen ?? DEFAULT_GENERATION);
  const [rs, setRsState] = useState<RenderSettings>(saved?.render ?? DEFAULT_RENDER);
  const [ps, setPsState] = useState<PrintSettings>(saved?.print ?? DEFAULT_PRINT);
  const [map, setMap] = useState<GameMap>(() => saved?.map ?? generateMap(saved?.gen ?? DEFAULT_GENERATION));
  const [edited, setEdited] = useState(saved?.edited ?? false);
  const [stale, setStale] = useState(false);
  const [past, setPast] = useState<Snapshot[]>([]);
  const [future, setFuture] = useState<Snapshot[]>([]);
  const [tool, setTool] = useState<Tool>('inspect');
  const [brush, setBrush] = useState<Exclude<Terrain, 'city'>>('forest');
  const [overlay, setOverlay] = useState<Overlay>('none');
  const [improving, setImproving] = useState(false);
  const [rightTab, setRightTab] = useState<'balance' | 'export'>('balance');
  const fileRef = useRef<HTMLInputElement>(null);

  const setGen = (g: Partial<GenerationSettings>) => setGenState((s) => ({ ...s, ...g }));
  const setRs = (r: Partial<RenderSettings>) => setRsState((s) => ({ ...s, ...r }));
  const setPs = (p: Partial<PrintSettings>) => setPsState((s) => ({ ...s, ...p }));

  // Regenerate when generation settings change (unless the map has hand edits).
  const lastKey = useRef(genKey(gen));
  useEffect(() => {
    const k = genKey(gen);
    if (k === lastKey.current) return;
    if (edited) {
      setStale(true);
      return;
    }
    const t = setTimeout(() => {
      lastKey.current = k;
      commit(generateMap(gen), false);
      setStale(false);
    }, 120);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gen]);

  const commit = (m: GameMap, isEdit: boolean) => {
    setPast((p) => [...p.slice(-49), { map, edited }]);
    setFuture([]);
    setMap(m);
    setEdited(isEdit);
  };

  const regenerate = (seed = gen.seed) => {
    const g = { ...gen, seed };
    lastKey.current = genKey(g);
    setGenState(g);
    commit(generateMap(g), false);
    setStale(false);
  };

  const undo = useCallback(() => {
    if (!past.length) return;
    const prev = past[past.length - 1];
    setFuture([{ map, edited }, ...future]);
    setMap(prev.map);
    setEdited(prev.edited);
    setPast(past.slice(0, -1));
  }, [past, future, map, edited]);
  const redo = useCallback(() => {
    if (!future.length) return;
    setPast([...past, { map, edited }]);
    setMap(future[0].map);
    setEdited(future[0].edited);
    setFuture(future.slice(1));
  }, [past, future, map, edited]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input, textarea, select')) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if (!e.metaKey && !e.ctrlKey) {
        const keys: Record<string, Tool> = { v: 'inspect', t: 'terrain', r: 'road', c: 'city' };
        if (keys[e.key]) setTool(keys[e.key]);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undo, redo]);

  // Persist.
  useEffect(() => {
    const t = setTimeout(() => saveProject({ version: 1, gen, render: rs, print: ps, map, edited }), 400);
    return () => clearTimeout(t);
  }, [gen, rs, ps, map, edited]);

  const layout = useMemo(() => computeLayout(map, rs), [map, rs]);
  const balance = useMemo(() => analyzeBalance(map, gen.players), [map, gen.players]);

  // Edits from the preview: one history entry per stroke.
  const strokeStart = useRef<Snapshot | null>(null);
  const onBeginEdit = () => {
    strokeStart.current = { map, edited };
  };
  const onEdit = (m: GameMap) => {
    if (strokeStart.current) {
      const s = strokeStart.current;
      setPast((p) => [...p.slice(-49), s]);
      setFuture([]);
      strokeStart.current = null;
    }
    setMap(m);
    setEdited(true);
  };

  const improve = () => {
    setImproving(true);
    setTimeout(() => {
      commit(rerollCitiesAndRoads(map, gen, randomSeed()), edited);
      setImproving(false);
    }, 30);
  };

  const saveJson = () => {
    const blob = new Blob([JSON.stringify({ version: 1, gen, render: rs, print: ps, map, edited }, null, 1)], { type: 'application/json' });
    download(blob, `${(rs.title || 'map').replace(/[^\w-]+/g, '-').toLowerCase()}-${map.seed}.json`);
  };

  const loadJson = async (file: File) => {
    try {
      const p = parseProject(await file.text());
      if (p.gen) {
        lastKey.current = genKey(p.gen);
        setGenState(p.gen);
      }
      if (p.render) setRsState(p.render);
      if (p.print) setPsState(p.print);
      if (p.map) commit(p.map, !!p.edited);
      else if (p.gen) commit(generateMap(p.gen), false);
    } catch (e) {
      alert(`Could not load map file: ${e instanceof Error ? e.message : e}`);
    }
  };

  const tools: { id: Tool; label: string; key: string; tip: string }[] = [
    { id: 'inspect', label: '✋ Inspect', key: 'V', tip: 'Hover for details, drag to pan' },
    { id: 'terrain', label: '🖌 Terrain', key: 'T', tip: 'Paint terrain' },
    { id: 'road', label: '〰 Roads', key: 'R', tip: 'Drag across hexes to add or remove roads' },
    { id: 'city', label: '🏙 Cities', key: 'C', tip: 'Click a land hex to add or remove a city' },
  ];

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <svg viewBox="0 0 32 32" width="22" height="22" aria-hidden>
            <polygon points="8,3 24,3 31,16 24,29 8,29 1,16" fill="#6aaa4e" stroke="#c9d77a" strokeWidth="2" />
          </svg>
          <span>Armed Conflict · Map Generator</span>
        </div>
        <div className="seed">
          <label>
            Seed
            <input
              type="number"
              value={gen.seed}
              onChange={(e) => {
                const v = parseInt(e.target.value, 10);
                if (Number.isFinite(v)) regenerate(v);
              }}
            />
          </label>
          <button className="primary" onClick={() => regenerate(randomSeed())} title="Generate a new random map">
            🎲 New map
          </button>
        </div>
        <div className="actions">
          <button onClick={undo} disabled={!past.length} title="Undo (⌘/Ctrl+Z)">
            ↶ Undo
          </button>
          <button onClick={redo} disabled={!future.length} title="Redo (⌘/Ctrl+Shift+Z)">
            ↷ Redo
          </button>
          <button onClick={() => fileRef.current?.click()}>Open…</button>
          <button onClick={saveJson}>Save</button>
          <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={(e) => e.target.files?.[0] && loadJson(e.target.files[0])} />
        </div>
      </header>

      <aside className="left">
        <Settings gen={gen} setGen={setGen} rs={rs} setRs={setRs} map={map} />
        <footer className="credits">
          <p>
            Made with <span aria-label="love">❤️</span> by{' '}
            <a href="https://www.instagram.com/theboardgamesfamily/" target="_blank" rel="noopener noreferrer">
              <b>@theboardgamesfamily</b>
            </a>
          </p>
          <p>
            <a href="https://armed-conflict.com/" target="_blank" rel="noopener noreferrer">
              Armed Conflict
            </a>{' '}
            and all related rights are owned by{' '}
            <a href="https://bockholmgames.com/" target="_blank" rel="noopener noreferrer">
              Bockholm Games
            </a>
            . This is an unofficial fan-made tool.
          </p>
        </footer>
      </aside>

      <main className="center">
        <div className="toolbar">
          {tools.map((t) => (
            <button key={t.id} className={tool === t.id ? 'on' : ''} onClick={() => setTool(t.id)} title={`${t.tip} (${t.key})`}>
              {t.label}
            </button>
          ))}
          {tool === 'terrain' && (
            <span className="brushes">
              {(['fields', 'forest', 'hills', 'water'] as const).map((t) => (
                <button key={t} className={`brush ${brush === t ? 'on' : ''}`} onClick={() => setBrush(t)} title={t}>
                  <span className="sw" style={{ background: STYLES[rs.style].swatch[t] }} />
                  {t[0].toUpperCase() + t.slice(1)}
                </button>
              ))}
            </span>
          )}
          <span className="spacer" />
          {edited && <span className="badge">hand-edited</span>}
        </div>
        {stale && (
          <div className="banner">
            Generation settings changed, but this map has hand edits.
            <button onClick={() => regenerate()}>Regenerate (discard edits)</button>
            <button
              className="ghost"
              onClick={() => {
                lastKey.current = genKey(gen);
                setStale(false);
              }}
            >
              Keep my map
            </button>
          </div>
        )}
        <Preview map={map} rs={rs} layout={layout} balance={balance} tool={tool} brush={brush} overlay={overlay} onBeginEdit={onBeginEdit} onEdit={onEdit} onRenameCity={(hex, name) => commit(renameCity(map, hex, name), true)} />
      </main>

      <aside className="right">
        <div className="tabs">
          <button className={rightTab === 'balance' ? 'on' : ''} onClick={() => setRightTab('balance')}>
            Balance <span className="pill">{balance.overall}</span>
          </button>
          <button className={rightTab === 'export' ? 'on' : ''} onClick={() => setRightTab('export')}>
            Print & export
          </button>
        </div>
        {rightTab === 'balance' ? (
          <BalancePanel
            report={balance}
            map={map}
            players={gen.players}
            overlay={overlay}
            setOverlay={setOverlay}
            onImprove={improve}
            onRerollRoads={() => commit(rerollRoads(map, gen, randomSeed()), edited)}
            onRename={(hex, name) => commit(renameCity(map, hex, name), true)}
            onRandomNames={() => {
              const names = cityNames(map.cities.length, mulberry32(randomSeed()));
              commit({ ...map, cities: map.cities.map((c, i) => ({ ...c, name: names[i] ?? c.name })) }, true);
            }}
            improving={improving}
          />
        ) : (
          <ExportPanel map={map} rs={rs} ps={ps} layout={layout} setPs={setPs} onSaveJson={saveJson} />
        )}
      </aside>
    </div>
  );
}
