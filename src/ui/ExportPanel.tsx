import { useMemo, useState } from 'react';
import type { GameMap, PrintSettings, RenderSettings } from '../core/types';
import { countTiles, download, exportPdf, exportPng, maxCanvasPixels, planPrint } from '../export/print';
import { MM_PER_INCH, type Layout } from '../render/layout';
import { NumberInput, Segmented, Select, Toggle } from './controls';

interface Props {
  map: GameMap;
  rs: RenderSettings;
  ps: PrintSettings;
  layout: Layout;
  setPs: (p: Partial<PrintSettings>) => void;
  onSaveJson: () => void;
}

const inch = (mm: number) => (mm / MM_PER_INCH).toFixed(1);

export function ExportPanel({ map, rs, ps, layout, setPs, onSaveJson }: Props) {
  const [progress, setProgress] = useState<{ f: number; msg: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const plan = useMemo(() => planPrint(layout, ps), [layout, ps]);
  const b = layout.board;
  const ppm = ps.dpi / MM_PER_INCH;
  const pxW = Math.round((b.w + 2 * ps.bleedMm) * ppm);
  const pxH = Math.round((b.h + 2 * ps.bleedMm) * ppm);
  const pngTooBig = pxW * pxH > maxCanvasPixels() || pxW > 32000 || pxH > 32000;
  const fileBase = `${(rs.title || 'map').replace(/[^\w-]+/g, '-').toLowerCase()}-${map.seed}`;

  const run = async (kind: 'pdf' | 'png') => {
    setError(null);
    setProgress({ f: 0, msg: 'Starting…' });
    try {
      const onP = (f: number, msg: string) => setProgress({ f, msg });
      if (kind === 'pdf') {
        const blob = await exportPdf(map, rs, layout, ps, onP);
        download(blob, `${fileBase}-${ps.mode}-${ps.dpi}dpi.pdf`);
      } else {
        const blob = await exportPng(map, rs, layout, ps, onP);
        download(blob, `${fileBase}-${ps.dpi}dpi.png`);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setProgress(null);
    }
  };

  return (
    <div className="export">
      <div className="size-card">
        <div className="size-main">
          {b.w.toFixed(0)} × {b.h.toFixed(0)} mm
        </div>
        <div className="muted small">
          {inch(b.w)} × {inch(b.h)} in · hex {rs.hexMm} mm ({inch(rs.hexMm)} in) across flats
        </div>
      </div>

      <Segmented
        label="Output"
        value={ps.mode}
        onChange={(mode) => setPs({ mode })}
        options={[
          { value: 'single', label: 'Full sheet', title: 'One page at full size — large-format print or mounted board' },
          { value: 'panels', label: 'Panels', title: 'Split into equal panels, each with bleed — folding/jigsaw boards' },
          { value: 'tiled', label: 'Tiled', title: 'Standard paper sheets with overlap — card stock' },
        ]}
      />
      <div className="muted tiny" style={{ marginBottom: 8 }}>
        {plan.note}
      </div>

      <div className="grid2">
        <Select label="Resolution" value={ps.dpi} onChange={(dpi) => setPs({ dpi })} options={[150, 200, 300, 400].map((d) => ({ value: d, label: `${d} dpi` }))} />
        <Select label="Bleed" value={ps.bleedMm} onChange={(bleedMm) => setPs({ bleedMm })} options={[0, 2, 3, 5].map((d) => ({ value: d, label: `${d} mm` }))} />
      </div>
      {ps.mode !== 'tiled' && <Toggle label="Crop marks" checked={ps.cropMarks} onChange={(cropMarks) => setPs({ cropMarks })} />}

      {ps.mode === 'panels' && (
        <div className="grid2">
          <NumberInput label="Panel columns" value={ps.panelCols} min={1} max={8} onChange={(panelCols) => setPs({ panelCols })} />
          <NumberInput label="Panel rows" value={ps.panelRows} min={1} max={8} onChange={(panelRows) => setPs({ panelRows })} />
        </div>
      )}
      {ps.mode === 'tiled' && (
        <>
          <Select
            label="Paper"
            value={ps.paper}
            onChange={(paper) => setPs({ paper })}
            options={[
              { value: 'A4', label: 'A4 (210×297)' },
              { value: 'A3', label: 'A3 (297×420)' },
              { value: 'SRA3', label: 'SRA3 (320×450)' },
              { value: 'Letter', label: 'US Letter' },
              { value: 'Tabloid', label: 'Tabloid / Ledger' },
            ]}
          />
          <div className="grid2">
            <NumberInput label="Paper margin" suffix="mm" value={ps.paperMarginMm} min={3} max={25} onChange={(paperMarginMm) => setPs({ paperMarginMm })} />
            <NumberInput label="Overlap" suffix="mm" value={ps.overlapMm} min={0} max={30} onChange={(overlapMm) => setPs({ overlapMm })} />
          </div>
        </>
      )}

      <div className="muted tiny">
        {plan.pages.length} page{plan.pages.length > 1 ? 's' : ''} · {countTiles(plan, ps.dpi)} render tiles · full image {pxW.toLocaleString()} × {pxH.toLocaleString()} px
      </div>

      <div className="btn-col">
        <button className="primary" disabled={!!progress} onClick={() => run('pdf')}>
          Download print PDF
        </button>
        <button disabled={!!progress || pngTooBig} onClick={() => run('png')} title={pngTooBig ? 'Too large for one PNG in this browser — lower the DPI or use PDF' : 'Full board + bleed as one PNG with DPI metadata'}>
          Download PNG{pngTooBig ? ' (too large)' : ''}
        </button>
        <button className="ghost" onClick={onSaveJson}>
          Save map file (.json)
        </button>
      </div>
      {progress && (
        <div className="progress">
          <div className="bar">
            <div style={{ width: `${Math.round(progress.f * 100)}%` }} />
          </div>
          <span className="tiny">{progress.msg}</span>
        </div>
      )}
      {error && <div className="error">{error}</div>}
      <details className="tips">
        <summary>Print shop tips</summary>
        <ul>
          <li>Images are RGB at the chosen DPI; most shops convert to CMYK — ask for a proof if colours matter.</li>
          <li>For mounted boards, ask for the <b>Full sheet</b> or <b>Panels</b> PDF with 3 mm bleed and crop marks.</li>
          <li>For card stock at home or a copy shop, use <b>Tiled</b> output; trim one sheet along the dashed overlap ticks and glue it over the next.</li>
          <li>300 dpi is the usual standard; 200 dpi is enough for boards viewed at arm’s length and halves the file size.</li>
        </ul>
      </details>
    </div>
  );
}
