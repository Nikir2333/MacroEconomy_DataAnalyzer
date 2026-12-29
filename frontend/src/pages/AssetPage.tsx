// One page per asset. Loads both the CFTC positioning payload and the
// independent weekly price payload, then renders the main positioning chart
// and the lower weekly line / K-line chart. Stock and Crypto have no price
// source yet, so the lower panel degrades to a reserved state for them.

import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { ChevronRight, Clock3, Info, Layers3 } from 'lucide-react';
import {
  loadBtcDistributionPayload,
  loadBtcPayload,
  loadPayload,
  loadPricePayload,
  type BtcDistributionPayload,
} from '@/api/payload';
import {
  ASSETS,
  DEFAULT_LEGACY_METRICS,
  DEFAULT_METRICS_BY_CATEGORY,
  LEGACY_METRICS,
  LEGACY_REPORT_LABEL,
  METRICS_BY_CATEGORY,
  REPORT_LABELS,
} from '@/config';
import type { CategoryPayload, PricePayload, RangeKey } from '@/types';
import PositioningChart from '@/components/PositioningChart';
import PriceChart from '@/components/PriceChart';
import BtcAnalytics from '@/components/BtcAnalytics';
import BtcAddressTrend from '@/components/BtcAddressTrend';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

export default function AssetPage() {
  const { category, asset } = useParams();
  const [payload, setPayload] = useState<CategoryPayload | null>(null);
  const [pricePayload, setPricePayload] = useState<PricePayload | null>(null);
  const [btcDistribution, setBtcDistribution] = useState<BtcDistributionPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [range, setRange] = useState<RangeKey>('3Y');
  const [selected, setSelected] = useState<string[]>(DEFAULT_METRICS_BY_CATEGORY.Commodity);
  const [legacySelected, setLegacySelected] = useState<string[]>(DEFAULT_LEGACY_METRICS);

  const assetView = ASSETS.find((item) => item.key === asset && item.category === category);

  useEffect(() => {
    if (!category || !['Commodity', 'Forex', 'Stock', 'Crypto'].includes(category)) {
      setError('Unknown category.');
      return;
    }
    let active = true;
    setPayload(null);
    setPricePayload(null);
    setBtcDistribution(null);
    setError(null);
    const typedCategory = category as CategoryPayload['category'];
    setSelected(DEFAULT_METRICS_BY_CATEGORY[typedCategory] ?? []);
    setLegacySelected(DEFAULT_LEGACY_METRICS);

    // Crypto has a dedicated collector payload (btc_positioning.json); every
    // other category uses the standard per-category positioning file.
    const positioningRequest =
      typedCategory === 'Crypto' ? loadBtcPayload() : loadPayload(typedCategory);
    positioningRequest
      .then((data) => {
        if (active) setPayload(data);
      })
      .catch((err: Error) => {
        if (active) setError(err.message);
      });

    // BTC address trend (funded addresses + grouped median) is an optional
    // on-chain observation. The low-frequency rich-list panel is not rendered.
    if (typedCategory === 'Crypto') {
      loadBtcDistributionPayload()
        .then((data) => {
          if (active) setBtcDistribution(data);
        })
        .catch(() => {
          if (active) setBtcDistribution(null);
        });
    }

    // Price data is optional: an absent payload must not break the main chart.
    loadPricePayload(typedCategory)
      .then((data) => {
        if (active) setPricePayload(data);
      })
      .catch(() => {
        if (active) setPricePayload(null);
      });

    return () => {
      active = false;
    };
  }, [category]);

  const toggleMetric = (key: string) => {
    setSelected((current) =>
      current.includes(key) ? current.filter((item) => item !== key) : [...current, key],
    );
  };

  const toggleLegacyMetric = (key: string) => {
    setLegacySelected((current) =>
      current.includes(key) ? current.filter((item) => item !== key) : [...current, key],
    );
  };

  const stateCard = (title: string, description?: string) => (
    <Card className="mx-auto max-w-lg">
      <CardHeader className="text-center">
        <CardTitle>{title}</CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
      </CardHeader>
    </Card>
  );

  if (!assetView) {
    return stateCard('Asset not found', 'Pick a contract in the sidebar.');
  }
  if (error) {
    return stateCard('Unable to load payload', error);
  }
  if (!payload) {
    return stateCard('Loading payload…', 'Reading static JSON from public/data.');
  }

  const rowCount = payload.rows.filter((row) => row.asset === asset).length;
  if (rowCount === 0) {
    return stateCard(
      `No records for ${assetView.label}`,
      'Add a data source and rerun the collector.',
    );
  }

  const hasPriceRows = !!pricePayload?.rows.some((row) => row.asset === asset);

  return (
    <div className="mx-auto w-full max-w-[1440px] space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-2">
          <div className="flex items-center gap-1 text-xs text-muted-foreground">
            <span>FICC</span>
            <ChevronRight className="h-3 w-3" />
            <span>{assetView.category}</span>
            <ChevronRight className="h-3 w-3" />
            <span className="font-medium text-foreground">{assetView.label}</span>
          </div>
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">{assetView.label}</h1>
            <p className="mt-1 text-xs text-muted-foreground">
              {assetView.sublabel} · {REPORT_LABELS[category as CategoryPayload['category']]} · {rowCount} weekly observations
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge className="gap-1.5">
            <Layers3 className="h-3 w-3" />
            Futures only
          </Badge>
          <Badge variant="outline" className="gap-1.5 font-normal text-muted-foreground">
            <Clock3 className="h-3 w-3" />
            Payload updated {payload.updatedAt}
          </Badge>
        </div>
      </header>

      <PositioningChart
        payload={payload}
        asset={asset!}
        range={range}
        metrics={METRICS_BY_CATEGORY[category as CategoryPayload['category']] ?? []}
        selected={selected}
        onToggleMetric={toggleMetric}
        onRangeChange={setRange}
        title="CFTC Positioning"
        description={`Weekly ${REPORT_LABELS[category as CategoryPayload['category']]} series · one point per report`}
      />

      <PositioningChart
        payload={payload}
        asset={asset!}
        range={range}
        metrics={LEGACY_METRICS}
        selected={legacySelected}
        onToggleMetric={toggleLegacyMetric}
        title={`${LEGACY_REPORT_LABEL} (Retained)`}
        description="Commercial / Noncommercial · separate taxonomy, shown independently from the active report"
        height={360}
      />

      {category === 'Crypto' ? (
        <div className="space-y-5">
          <BtcAnalytics payload={payload} asset={asset!} />
          {btcDistribution && btcDistribution.addressTrend?.length > 0 && (
            <BtcAddressTrend data={btcDistribution.addressTrend} />
          )}
        </div>
      ) : hasPriceRows ? (
        <PriceChart
          payload={pricePayload!}
          positionPayload={payload}
          asset={asset!}
        />
      ) : (
        <Card className="border-dashed bg-muted/30">
          <CardHeader className="flex-row items-start gap-3 space-y-0">
            <div className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
              <Info className="h-4 w-4" />
            </div>
            <div className="space-y-1">
              <CardTitle className="text-sm">Weekly price — unavailable</CardTitle>
              <CardDescription>
                No weekly OHLC payload for this asset. Run `npm run prices` for Commodity / Forex,
                or configure a source for Stock / Crypto.
              </CardDescription>
            </div>
          </CardHeader>
          <CardContent className="pb-5 pl-[4.5rem] pt-0">
            <Badge variant="secondary" className="text-[10px]">
              Reserved
            </Badge>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
