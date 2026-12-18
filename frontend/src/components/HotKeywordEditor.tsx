// Editable shortlist of hot keywords shown above the weekly attention metrics.
// Selecting / removing a keyword immediately rescores the page's snapshots;
// the list is persisted in localStorage by `useHotKeywordsStore`.
//
// WeChat Index observation is intentionally parked: only the data-source hook
// and comments remain (see src/lib/wechat-index-source.ts and
// src/hooks/useWechatIndexAutoSync.ts). No manual-entry UI is shown until a
// reliable data source is available.

import { useMemo, useState, type FormEvent } from 'react';
import { Plus, RotateCcw, Tags, X } from 'lucide-react';
import { useWechatIndexAutoSync } from '@/hooks/useWechatIndexAutoSync';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { useHotKeywordsStore } from '@/store/hot-keywords';
import type { HotConceptDef } from '@/types';

const POPULAR_KEYWORDS = ['比特币', '金价', '特斯拉'];

export default function HotKeywordEditor({
  concepts,
  defaults,
}: {
  concepts: HotConceptDef[];
  defaults: string[];
}) {
  const keywords = useHotKeywordsStore((state) => state.keywords);
  const { addKeyword, removeKeyword, resetKeywords } = useHotKeywordsStore.getState();
  const [draft, setDraft] = useState('');

  // Reserved automation hook: no-op while the active WeChat Index source is 'manual'.
  useWechatIndexAutoSync(keywords);

  const isDefault =
    keywords.length === defaults.length &&
    keywords.every((k, i) => k.toLowerCase() === defaults[i]?.toLowerCase());

  const suggestions = useMemo(() => {
    const candidates = [...POPULAR_KEYWORDS, ...concepts.map((c) => c.label)];
    const seen = new Set<string>();
    return candidates
      .filter((label) => {
        const key = label.toLowerCase();
        if (seen.has(key)) return false;
        seen.add(key);
        return !keywords.some((k) => k.toLowerCase() === key);
      })
      .slice(0, 6);
  }, [concepts, keywords]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (addKeyword(draft)) setDraft('');
  };

  return (
    <Card>
      <CardHeader className="border-b pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <Tags className="h-4 w-4 text-primary" />
              热度关键词
              <Badge variant="secondary" className="text-[10px]">
                {keywords.length} 个
              </Badge>
            </CardTitle>
            <CardDescription>
              当前选中的关键词，用于计算狂热指数与概念命中 · 增删后即时重算并保存在本地
            </CardDescription>
          </div>
          {!isDefault && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-[11px] text-muted-foreground"
              onClick={() => resetKeywords(defaults)}
              title="恢复为默认热度关键词"
            >
              <RotateCcw className="mr-1 h-3 w-3" />
              恢复默认
            </Button>
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-3 pt-3">
        {keywords.length === 0 ? (
          <p className="text-[11px] text-muted-foreground">
            尚未选择热度关键词，请在下方添加或点选推荐词
          </p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {keywords.map((keyword) => (
              <span
                key={keyword}
                className="inline-flex items-center gap-1.5 rounded-full border bg-secondary/60 py-1 pl-2.5 pr-1 text-[11px] font-medium text-foreground"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-orange-500" />
                {keyword}
                <button
                  type="button"
                  onClick={() => removeKeyword(keyword)}
                  aria-label={`移除热度关键词 ${keyword}`}
                  title={`移除 ${keyword}`}
                  className="rounded-full p-0.5 text-muted-foreground transition-colors hover:bg-background hover:text-destructive"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <form onSubmit={submit} className="flex min-w-[220px] flex-1 items-center gap-1.5">
            <Input
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder="输入热度关键词，如 比特币 / 黄金 / 白银"
              aria-label="新增热度关键词"
              className="h-7 flex-1 text-[11px]"
            />
            <Button type="submit" size="sm" className="h-7 px-2.5 text-[11px]" disabled={!draft.trim()}>
              <Plus className="mr-1 h-3 w-3" />
              添加
            </Button>
          </form>
          {suggestions.length > 0 && (
            <div className="flex flex-wrap items-center gap-1">
              <span className="text-[10px] text-muted-foreground">推荐：</span>
              {suggestions.map((label) => (
                <button
                  key={label}
                  type="button"
                  onClick={() => addKeyword(label)}
                  className="rounded-full border border-dashed border-border px-2 py-0.5 text-[10px] text-muted-foreground transition-colors hover:border-primary hover:text-primary"
                  title={`添加 ${label}`}
                >
                  + {label}
                </button>
              ))}
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
