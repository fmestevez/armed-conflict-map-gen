import type { BalanceReport } from '../core/balance';
import type { GameMap } from '../core/types';
import { PLAYER_COLORS } from '../render/palette';
import { CityNameInput } from './CityNameInput';
import type { Overlay } from './Preview';

interface Props {
  report: BalanceReport;
  map: GameMap;
  players: number;
  overlay: Overlay;
  setOverlay: (o: Overlay) => void;
  onImprove: () => void;
  onRerollRoads: () => void;
  onRename: (hex: number, name: string) => void;
  onRandomNames: () => void;
  improving: boolean;
}

const scoreColor = (s: number) => (s >= 85 ? '#4caf6a' : s >= 70 ? '#c9b33b' : s >= 55 ? '#d98a37' : '#d9534f');

export function BalancePanel({ report, map, players, overlay, setOverlay, onImprove, onRerollRoads, onRename, onRandomNames, improving }: Props) {
  const maxSeat = Math.max(...report.seatStrength, 0.0001);
  const order = report.cities.map((c, i) => ({ c, i })).sort((a, b) => b.c.value - a.c.value);
  return (
    <div className="balance">
      <div className="score-head">
        <div className="score-ring" style={{ borderColor: scoreColor(report.overall) }}>
          <span className="score-num">{report.overall}</span>
          <span className="score-grade">{report.grade}</span>
        </div>
        <div>
          <div className="score-title">Balance score</div>
          <div className="muted small">
            {players} players · {map.cities.length} cities{report.citiesPerPlayer ? ` · ${report.citiesPerPlayer} each` : ''}
          </div>
          <div className="btn-row">
            <button onClick={onImprove} disabled={improving} title="Try many city & road layouts on this terrain and keep the most balanced">
              {improving ? 'Searching…' : 'Improve balance'}
            </button>
            <button className="ghost" onClick={onRerollRoads} title="Rebuild only the road network">
              Re-roll roads
            </button>
          </div>
        </div>
      </div>

      <div className="metrics">
        {report.metrics.map((m) => (
          <div key={m.key} className="metric" title={m.detail}>
            <div className="metric-head">
              <span>{m.label}</span>
              <span style={{ color: scoreColor(m.score) }}>{m.score}</span>
            </div>
            <div className="bar">
              <div style={{ width: `${m.score}%`, background: scoreColor(m.score) }} />
            </div>
            <div className="muted tiny">{m.detail}</div>
          </div>
        ))}
      </div>

      {report.seatStrength.length > 0 && (
        <>
          <h4>Seat strength (simulated snake draft)</h4>
          <div className="seats">
            {report.seatStrength.map((s, i) => (
              <div key={i} className="seat">
                <span className="dot" style={{ background: PLAYER_COLORS[i % 6].color }} />
                <span className="seat-name">P{i + 1}</span>
                <div className="bar">
                  <div style={{ width: `${(s / maxSeat) * 100}%`, background: PLAYER_COLORS[i % 6].color }} />
                </div>
                <span className="tiny">{Math.round(s * 100)}</span>
              </div>
            ))}
          </div>
          <div className="muted tiny">P1 picks first; order snakes back and forth, as in the rules.</div>
        </>
      )}

      <div className="field" style={{ marginTop: 10 }}>
        <span className="field-label">Map overlay</span>
        <div className="segmented">
          {(['none', 'draft', 'territory'] as Overlay[]).map((o) => (
            <button key={o} className={overlay === o ? 'on' : ''} onClick={() => setOverlay(o)}>
              {o === 'none' ? 'Off' : o === 'draft' ? 'Draft' : 'Hinterland'}
            </button>
          ))}
        </div>
      </div>

      {report.warnings.length > 0 && (
        <ul className="warnings">
          {report.warnings.map((w, i) => (
            <li key={i}>{w}</li>
          ))}
        </ul>
      )}

      <div className="cities-head">
        <h4>Cities</h4>
        <button className="ghost small-btn" onClick={onRandomNames} title="Give every city a new random name">
          🎲 Random names
        </button>
      </div>
      <div className="muted tiny">Click a name to edit it, or click a city on the map with the Inspect tool.</div>
      <table className="cities">
        <thead>
          <tr>
            <th></th>
            <th>Name</th>
            <th title="Strategic value">Val</th>
            <th title="Mean defence benefit of the surrounding land areas">Ring</th>
            <th title="Movement distance to nearest other city">Near</th>
            <th title="Hexes closer to this city than any other">Land</th>
          </tr>
        </thead>
        <tbody>
          {order.map(({ c, i }) => {
            const seat = report.draftOwners[i];
            return (
              <tr key={c.hex}>
                <td>
                  <span className="dot" style={{ background: seat >= 0 ? PLAYER_COLORS[seat % 6].color : 'transparent', borderStyle: seat >= 0 ? 'solid' : 'dashed' }} />
                </td>
                <td>
                  <CityNameInput value={c.name} showDice taken={map.cities.map((x) => x.name)} onCommit={(name) => onRename(c.hex, name)} />
                </td>
                <td>{Math.round(c.value * 100)}</td>
                <td>{c.ring.toFixed(1)}</td>
                <td>{Number.isFinite(c.isolation) ? c.isolation.toFixed(1) : '∞'}</td>
                <td>{c.territory}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
