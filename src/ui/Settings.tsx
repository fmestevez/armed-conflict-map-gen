import { useState } from 'react';
import type { ArtStyle, GameMap, GenerationSettings, GridStyle, RenderSettings } from '../core/types';
import { computeLayout } from '../render/layout';
import { STYLES } from '../render/palette';
import { NumberInput, Section, Segmented, Select, Slider, TextInput, Toggle } from './controls';

interface Props {
  gen: GenerationSettings;
  setGen: (g: Partial<GenerationSettings>) => void;
  rs: RenderSettings;
  setRs: (r: Partial<RenderSettings>) => void;
  map: GameMap;
}

const BOARD_PRESETS: { label: string; w: number; h: number }[] = [
  { label: 'Original-like 90 × 60 cm', w: 900, h: 600 },
  { label: 'A1 landscape 84 × 59 cm', w: 841, h: 594 },
  { label: 'A2 landscape 59 × 42 cm', w: 594, h: 420 },
  { label: '36 × 24 in', w: 914.4, h: 609.6 },
  { label: '30 × 20 in', w: 762, h: 508 },
  { label: '24 × 18 in', w: 609.6, h: 457.2 },
];

export function Settings({ gen, setGen, rs, setRs, map }: Props) {
  const [fitW, setFitW] = useState(900);
  const [fitH, setFitH] = useState(600);
  const mixTotal = gen.mix.fields + gen.mix.forest + gen.mix.hills + (gen.waterMode === 'none' ? 0 : gen.mix.water) || 1;
  const pct = (v: number) => `${Math.round((v / mixTotal) * 100)}%`;

  const fitBoard = (w: number, h: number) => {
    let lo = 8,
      hi = 200;
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      const L = computeLayout(map, { ...rs, hexMm: mid });
      if (L.board.w <= w && L.board.h <= h) lo = mid;
      else hi = mid;
    }
    setRs({ hexMm: Math.floor(lo * 10) / 10 });
  };

  return (
    <div className="settings">
      <Section title="Map grid">
        <div className="grid2">
          <NumberInput label="Columns" value={gen.cols} min={4} max={60} onChange={(cols) => setGen({ cols: Math.round(cols) })} />
          <NumberInput label="Rows" value={gen.rows} min={3} max={60} onChange={(rows) => setGen({ rows: Math.round(rows) })} />
        </div>
        <Segmented
          label="Hex orientation"
          value={gen.orientation}
          onChange={(orientation) => setGen({ orientation })}
          options={[
            { value: 'flat', label: '⬣ Flat top (columns)' },
            { value: 'pointy', label: '⬢ Pointy top (rows)' },
          ]}
        />
      </Section>

      <Section title="Scale & size">
        <Slider label="Hex size" hint="across flats" value={rs.hexMm} min={12} max={120} step={0.5} format={(v) => `${v} mm · ${(v / 25.4).toFixed(2)} in`} onChange={(hexMm) => setRs({ hexMm })} />
        <Slider label="Border margin" value={rs.marginMm} min={0} max={60} step={1} format={(v) => `${v} mm`} onChange={(marginMm) => setRs({ marginMm })} />
        <div className="fit">
          <span className="field-label">Fit board to a size</span>
          <select
            value=""
            onChange={(e) => {
              const p = BOARD_PRESETS[+e.target.value];
              if (p) {
                setFitW(p.w);
                setFitH(p.h);
                fitBoard(p.w, p.h);
              }
            }}
          >
            <option value="">Choose a preset…</option>
            {BOARD_PRESETS.map((p, i) => (
              <option key={p.label} value={i}>
                {p.label}
              </option>
            ))}
          </select>
          <div className="fit-row">
            <input type="number" value={fitW} onChange={(e) => setFitW(+e.target.value)} aria-label="Target width (mm)" />
            <span>×</span>
            <input type="number" value={fitH} onChange={(e) => setFitH(+e.target.value)} aria-label="Target height (mm)" />
            <span className="muted">mm</span>
            <button onClick={() => fitBoard(fitW, fitH)}>Fit</button>
          </div>
        </div>
      </Section>

      <Section title="Terrain">
        <Slider label="Fields" value={gen.mix.fields} min={0} max={100} format={pct} onChange={(v) => setGen({ mix: { ...gen.mix, fields: v } })} />
        <Slider label="Forest" value={gen.mix.forest} min={0} max={100} format={pct} onChange={(v) => setGen({ mix: { ...gen.mix, forest: v } })} />
        <Slider label="Hills" value={gen.mix.hills} min={0} max={100} format={pct} onChange={(v) => setGen({ mix: { ...gen.mix, hills: v } })} />
        {gen.waterMode !== 'none' && (
          <Slider label="Water" value={gen.mix.water} min={0} max={60} format={pct} onChange={(v) => setGen({ mix: { ...gen.mix, water: v } })} />
        )}
        <Select
          label="Water layout"
          value={gen.waterMode}
          onChange={(waterMode) => setGen({ waterMode })}
          options={[
            { value: 'coast', label: 'Coastline along one side' },
            { value: 'lakes', label: 'Inland lakes' },
            { value: 'scattered', label: 'Scattered ponds' },
            { value: 'none', label: 'No water' },
          ]}
        />
        <Slider label="Region size" hint="noisy ↔ large regions" value={gen.clumping} min={0} max={1} step={0.05} format={(v) => `${Math.round(v * 100)}%`} onChange={(clumping) => setGen({ clumping })} />
      </Section>

      <Section title="Cities, roads & players">
        <div className="grid2">
          <NumberInput label="Cities" value={gen.cityCount} min={2} max={40} onChange={(cityCount) => setGen({ cityCount: Math.round(cityCount) })} />
          <NumberInput label="Players" value={gen.players} min={2} max={6} onChange={(players) => setGen({ players: Math.round(players) })} />
        </div>
        <div className="muted tiny">The rules use 12 cities: 6/4/3/2/2 each for 2–6 players.</div>
        <Slider label="Road links" value={gen.roadDensity} min={0} max={1} step={0.05} format={(v) => `${Math.round(v * 100)}%`} onChange={(roadDensity) => setGen({ roadDensity })} />
        <Slider label="Dead-end side roads" value={gen.roadSpurs} min={0} max={1.5} step={0.05} format={(v) => `${Math.round(v * 100)}%`} onChange={(roadSpurs) => setGen({ roadSpurs })} />
        <Slider label="Road winding" value={rs.roadWinding} min={0} max={1.5} step={0.05} format={(v) => `${Math.round(v * 100)}%`} onChange={(roadWinding) => setRs({ roadWinding })} />
        <Toggle label="Balance-aware placement" hint="(best of 24 layouts)" checked={gen.balanceAware} onChange={(balanceAware) => setGen({ balanceAware })} />
      </Section>

      <Section title="Art style">
        <div className="style-cards">
          {(Object.keys(STYLES) as ArtStyle[]).map((s) => (
            <button
              key={s}
              className={`style-card ${rs.style === s ? 'on' : ''}`}
              onClick={() => setRs({ style: s, grid: STYLES[s].defaultGrid, frameColor: '' })}
            >
              <span className="swatches">
                {(['fields', 'forest', 'hills', 'city', 'water'] as const).map((t) => (
                  <span key={t} style={{ background: STYLES[s].swatch[t] }} />
                ))}
              </span>
              <span>{STYLES[s].label}</span>
            </button>
          ))}
        </div>
        <Slider label="Texture detail" value={rs.texture} min={0} max={1} step={0.05} format={(v) => `${Math.round(v * 100)}%`} onChange={(texture) => setRs({ texture })} />
        <Slider
          label="Natural terrain edges"
          hint="organic coasts & towns"
          value={rs.naturalEdges}
          min={0}
          max={1}
          step={0.05}
          format={(v) => (v === 0 ? 'Off' : `${Math.round(v * 100)}%`)}
          onChange={(naturalEdges) => setRs({ naturalEdges })}
        />
        {rs.naturalEdges > 0 && rs.grid === 'gapped' && (
          <div className="muted tiny" style={{ marginTop: -4, marginBottom: 8 }}>
            Tip: natural edges read best with line, tick or shaded grids.
          </div>
        )}
        <div className="grid2">
          <ColorField label="Road colour" value={rs.roadColor} fallback={toHex(STYLES[rs.style].road.fill)} onChange={(roadColor) => setRs({ roadColor })} />
          <ColorField label="Road outline" value={rs.roadOutline} fallback={toHex(STYLES[rs.style].road.casing)} onChange={(roadOutline) => setRs({ roadOutline })} />
        </div>
        <div className="field">
          <span className="field-label row">
            <span>Border colour</span>
            {rs.frameColor && (
              <button className="link" onClick={() => setRs({ frameColor: '' })}>
                reset
              </button>
            )}
          </span>
          <input type="color" value={rs.frameColor || STYLES[rs.style].frame} onChange={(e) => setRs({ frameColor: e.target.value })} />
        </div>
      </Section>

      <Section title="Grid style">
        <Select
          label="Hex outlines"
          value={rs.grid}
          onChange={(grid: GridStyle) => setRs({ grid })}
          options={[
            { value: 'gapped', label: 'Separated tiles (original)' },
            { value: 'lines', label: 'Thin lines' },
            { value: 'bold', label: 'Bold lines' },
            { value: 'ticks', label: 'Corner ticks only' },
            { value: 'shade', label: 'Shaded edges' },
          ]}
        />
        {rs.grid === 'gapped' && (
          <Slider label="Gap width" value={rs.gapMm} min={0.5} max={8} step={0.1} format={(v) => `${v} mm`} onChange={(gapMm) => setRs({ gapMm })} />
        )}
        {(rs.grid === 'lines' || rs.grid === 'bold' || rs.grid === 'ticks') && (
          <Slider label="Line opacity" value={rs.gridOpacity} min={0.1} max={1} step={0.05} format={(v) => `${Math.round(v * 100)}%`} onChange={(gridOpacity) => setRs({ gridOpacity })} />
        )}
      </Section>

      <Section title="Labels">
        <Toggle label="Coordinates around the edge" checked={rs.edgeCoords} onChange={(edgeCoords) => setRs({ edgeCoords })} />
        <Toggle label="Coordinate in every hex" checked={rs.inHexCoords} onChange={(inHexCoords) => setRs({ inHexCoords })} />
        <Select
          label="Coordinate format"
          value={rs.coordFormat}
          onChange={(coordFormat) => setRs({ coordFormat })}
          options={[
            { value: 'A1', label: 'Letter + number (C7)' },
            { value: 'A-01', label: 'Letter - number (C-07)' },
            { value: '0101', label: 'Wargame (0307)' },
            { value: '1,1', label: 'Numeric (3,7)' },
          ]}
        />
        <Toggle label="Terrain name in hexes" checked={rs.terrainNames} onChange={(terrainNames) => setRs({ terrainNames })} />
        <Toggle label="Defence benefit in hexes" checked={rs.benefitValues} onChange={(benefitValues) => setRs({ benefitValues })} />
        <Toggle label="City names" checked={rs.cityNames} onChange={(cityNames) => setRs({ cityNames })} />
        <Select
          label="Legend"
          value={rs.legend}
          onChange={(legend) => setRs({ legend })}
          options={[
            { value: 'right', label: 'Panel on the right' },
            { value: 'bottom', label: 'Strip along the bottom' },
            { value: 'none', label: 'None' },
          ]}
        />
        <TextInput label="Title" value={rs.title} onChange={(title) => setRs({ title })} />
        <TextInput label="Subtitle" value={rs.subtitle} onChange={(subtitle) => setRs({ subtitle })} />
      </Section>
    </div>
  );
}

function ColorField({ label, value, fallback, onChange }: { label: string; value: string; fallback: string; onChange: (v: string) => void }) {
  return (
    <div className="field">
      <span className="field-label row">
        <span>{label}</span>
        {value && (
          <button className="link" onClick={() => onChange('')}>
            reset
          </button>
        )}
      </span>
      <input type="color" value={value || fallback} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

/** Colour inputs need #rrggbb; style colours may be rgba(). */
function toHex(c: string): string {
  if (c.startsWith('#')) return c.length === 4 ? '#' + [...c.slice(1)].map((x) => x + x).join('') : c.slice(0, 7);
  const m = c.match(/\d+(\.\d+)?/g);
  if (!m) return '#000000';
  return '#' + m.slice(0, 3).map((x) => Math.round(+x).toString(16).padStart(2, '0')).join('');
}
