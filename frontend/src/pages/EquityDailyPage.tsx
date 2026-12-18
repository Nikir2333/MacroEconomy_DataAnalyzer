// On-demand A-share daily page. One input for a code or name; the chart below
// follows the FICC lower-panel design and is rendered only after a query.

import { useState, type FormEvent } from 'react';
import { ChevronRight, RefreshCw, Search } from 'lucide-react';
import { loadEquityDaily } from '@/api/equity';
import EquityDailyChart from '@/components/EquityDailyChart';
import ValueVolumeChart from '@/components/ValueVolumeChart';
import WatchlistWidget from '@/components/WatchlistWidget';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import type { EquityDailyPayload } from '@/types';

export default function EquityDailyPage() {
  const [query, setQuery] = useState('');
  const [payload, setPayload] = useState<EquityDailyPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (refresh: boolean) => {
    const value = query.trim();
    if (!/^\d{6}$/.test(value) || loading) return;
    setLoading(true);
    setError(null);
    try {
      const data = await loadEquityDaily(value, { fqt: 1, refresh });
      setPayload(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(false);
  };

  return (
    <div className="mx-auto w-full max-w-[1440px] space-y-5">
      <header className="space-y-2">
        <div className="flex items-center gap-1 text-xs text-muted-foreground">
          <span>FICC</span>
          <ChevronRight className="h-3 w-3" />
          <span>Stock</span>
          <ChevronRight className="h-3 w-3" />
          <span className="font-medium text-foreground">A股日线</span>
        </div>
        <h1 className="text-2xl font-semibold tracking-tight">A股日线</h1>
        <p className="text-xs text-muted-foreground">
          输入 6 位 A 股代码，按需获取日线 OHLC、成交量与换手率 · 仅包含已完成交易日
        </p>
      </header>

      <Card>
        <CardHeader className="pb-4">
          <CardTitle className="flex items-center gap-2 text-sm">
            <Search className="h-4 w-4 text-primary" />
            查询标的
          </CardTitle>
          <CardDescription>例如 600519 / 000001 / 300750</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center gap-3">
          <form onSubmit={submit} className="flex min-w-0 flex-1 flex-wrap gap-3">
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="6 位股票代码"
              aria-label="6 位股票代码"
              className="max-w-sm"
              inputMode="numeric"
              maxLength={6}
              autoComplete="off"
            />
            <Button type="submit" disabled={loading || !/^\d{6}$/.test(query.trim())}>
              {loading ? '查询中…' : '获取数据'}
            </Button>
          </form>
          {payload && (
            <div className="flex items-center gap-2">
              <Badge variant="outline" className="font-normal text-muted-foreground">
                {payload.updatedAt} · {payload.source}
              </Badge>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={loading}
                onClick={() => void run(true)}
              >
                <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                刷新日更
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {error && (
        <Card className="border-destructive/40">
          <CardContent className="pt-5 text-sm text-destructive">{error}</CardContent>
        </Card>
      )}

      {payload ? (
        <>
          <EquityDailyChart payload={payload} />
          <ValueVolumeChart payload={payload} />
        </>
      ) : (
        <Card className="border-dashed bg-muted/30">
          <CardHeader className="text-center">
            <CardTitle className="text-sm">等待查询</CardTitle>
            <CardDescription>
              输入 6 位代码后展示日线图表。数据默认前复权，成交量单位为手，换手率为百分比。
            </CardDescription>
          </CardHeader>
        </Card>
      )}

      <WatchlistWidget />
    </div>
  );
}
