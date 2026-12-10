// One page per asset. Loads the category payload, resolves the asset from the
// URL, and renders the main positioning chart plus a reserved lower slot for a
// future price/K-line view (Lightweight Charts) and statistical sub-charts.

import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { loadPayload } from '../api/payload';
import { ASSETS, DEFAULT_METRICS } from '../config';
import type { CategoryPayload, RangeKey } from '../types';
import PositioningChart from '../components/PositioningChart';

export default function AssetPage() {
  const { category, asset } = useParams();
  const [payload, setPayload] = useState<CategoryPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [range, setRange] = useState<RangeKey>('3Y');
  const [selected, setSelected] = useState<string[]>(DEFAULT_METRICS);

  const assetView = ASSETS.find((item) => item.key === asset && item.category === category);

  useEffect(() => {
    if (!category || !['Commodity', 'Forex', 'Stock', 'Crypto'].includes(category)) {
      setError('Unknown category.');
      return;
    }
    let active = true;
    setPayload(null);
    setError(null);
    loadPayload(category as CategoryPayload['category'])
      .then((data) => {
        if (active) setPayload(data);
      })
      .catch((err: Error) => {
        if (active) setError(err.message);
      });
    return () => {
      active = false;
    };
  }, [category]);

  if (!assetView) {
    return <div className="state-card">Asset not found. Pick a contract in the sidebar.</div>;
  }
  if (error) {
    return <div className="state-card error">{error}</div>;
  }
  if (!payload) {
    return <div className="state-card">Loading payload…</div>;
  }

  const rowCount = payload.rows.filter((row) => row.asset === asset).length;
  if (rowCount === 0) {
    return (
      <div className="state-card">
        No records for {assetView.label} yet. Add a data source and rerun the collector.
      </div>
    );
  }

  const toggleMetric = (key: string) => {
    setSelected((current) =>
      current.includes(key) ? current.filter((item) => item !== key) : [...current, key],
    );
  };

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <div className="breadcrumb">
            FICC <span>/</span> {assetView.category} <span>/</span> {assetView.label}
          </div>
          <h1>{assetView.label}</h1>
          <div className="page-subtitle">
            {assetView.sublabel} · CFTC legacy COT · {rowCount} weekly observations
          </div>
        </div>
        <div className="header-meta">
          <span className="header-tag">Futures only</span>
          <span className="header-updated">Payload updated {payload.updatedAt}</span>
        </div>
      </header>

      <PositioningChart
        payload={payload}
        asset={asset!}
        range={range}
        selected={selected}
        onToggleMetric={toggleMetric}
        onRangeChange={setRange}
      />

      <section className="reserved-panel">
        <div className="reserved-icon">▤</div>
        <div>
          <strong>Price &amp; statistics panel — reserved</strong>
          <p>
            Planned: daily/weekly K-line and price line via Lightweight Charts, with optional
            statistical sub-charts. Kept separate from the positioning chart above.
          </p>
        </div>
      </section>
    </div>
  );
}
