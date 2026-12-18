// Floating watchlist for the A-share daily page.
// Collapsed: a circular button pinned bottom-right with a total-count badge.
// Expanded: a z-index-top panel listing the active group's stocks as daily-bar
// snapshots. Group management lives here; the chart button only adds to 自选股.
// Deliberately omitted: real-time change %, change amount and YTD return.

import { useState, type FormEvent } from 'react';
import { Check, Pencil, Plus, Star, Trash2, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  DEFAULT_GROUP_ID,
  selectWatchlistCount,
  useWatchlistStore,
} from '@/store/watchlist';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

const fmtPrice = (value: number | null) => (value === null ? '—' : value.toFixed(2));
const fmtVolume = (value: number | null) =>
  value === null ? '—' : Math.round(value).toLocaleString('en-US');
const fmtTurnover = (value: number | null) =>
  value === null || value <= 0 ? '—' : `${value.toFixed(2)}%`;

export default function WatchlistWidget() {
  const isOpen = useWatchlistStore((state) => state.isOpen);
  const groups = useWatchlistStore((state) => state.groups);
  const activeGroupId = useWatchlistStore((state) => state.activeGroupId);
  const count = useWatchlistStore(selectWatchlistCount);
  const { openPanel, closePanel, setActiveGroup, addGroup, renameGroup, removeGroup, moveStock, removeStock } =
    useWatchlistStore.getState();

  const [addingGroup, setAddingGroup] = useState(false);
  const [groupName, setGroupName] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');

  const activeGroup = groups.find((group) => group.id === activeGroupId) ?? groups[0];
  const items = activeGroup?.items ?? [];

  const submitGroup = (event: FormEvent) => {
    event.preventDefault();
    if (addGroup(groupName)) {
      setGroupName('');
      setAddingGroup(false);
    }
  };

  const submitRename = (event: FormEvent) => {
    event.preventDefault();
    if (editingId) renameGroup(editingId, editingName);
    setEditingId(null);
    setEditingName('');
  };

  if (!isOpen) {
    return (
      <button
        type="button"
        onClick={openPanel}
        aria-label="打开自选股票池"
        title="自选股票池"
        className="fixed bottom-6 right-6 z-[100] flex h-14 w-14 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      >
        <Star className="h-6 w-6 fill-current" />
        <span className="absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full border-2 border-background bg-secondary px-1 font-mono text-[10px] text-secondary-foreground">
          {count}
        </span>
      </button>
    );
  }

  return (
    <section
      aria-label="自选股票池"
      className="fixed bottom-6 right-6 z-[100] flex w-[560px] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-xl border bg-card text-card-foreground shadow-2xl"
      style={{ maxHeight: 'min(620px, calc(100vh - 3rem))' }}
    >
      <header className="flex items-center gap-2 border-b px-4 py-3">
        <Star className="h-4 w-4 fill-current text-primary" />
        <h2 className="text-sm font-medium">自选股票池</h2>
        <span className="rounded bg-secondary px-1.5 py-0.5 font-mono text-[10px] text-secondary-foreground">
          {count}
        </span>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="ml-auto h-7 w-7"
          onClick={closePanel}
          aria-label="收起自选股票池"
          title="收起"
        >
          <X className="h-4 w-4" />
        </Button>
      </header>

      <div className="flex items-center gap-1 overflow-x-auto border-b bg-muted/30 px-3 py-2">
        {groups.map((group) => (
          <button
            key={group.id}
            type="button"
            onClick={() => setActiveGroup(group.id)}
            className={cn(
              'shrink-0 rounded-md px-2.5 py-1 text-xs transition-colors',
              group.id === activeGroup?.id
                ? 'bg-background font-medium text-foreground shadow-sm'
                : 'text-muted-foreground hover:bg-background/60 hover:text-foreground',
            )}
          >
            {group.name}
            <span className="ml-1 font-mono text-[10px] opacity-60">{group.items.length}</span>
          </button>
        ))}
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="ml-1 h-7 w-7 shrink-0"
          onClick={() => setAddingGroup((value) => !value)}
          aria-label="新增分组"
          title="新增分组"
        >
          <Plus className="h-4 w-4" />
        </Button>
      </div>

      {addingGroup && (
        <form onSubmit={submitGroup} className="flex items-center gap-2 border-b bg-muted/20 px-3 py-2">
          <Input
            value={groupName}
            onChange={(event) => setGroupName(event.target.value)}
            placeholder="输入分组名称"
            aria-label="分组名称"
            className="h-7 flex-1 text-xs"
            autoFocus
          />
          <Button type="submit" size="sm" className="h-7 px-2 text-xs" disabled={!groupName.trim()}>
            <Check className="mr-1 h-3.5 w-3.5" />
            确定
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 px-2 text-xs"
            onClick={() => {
              setAddingGroup(false);
              setGroupName('');
            }}
          >
            取消
          </Button>
        </form>
      )}

      <div className="flex items-center gap-2 border-b px-4 py-1.5">
        {editingId === activeGroup?.id ? (
          <form onSubmit={submitRename} className="flex flex-1 items-center gap-2">
            <Input
              value={editingName}
              onChange={(event) => setEditingName(event.target.value)}
              className="h-6 flex-1 text-xs"
              aria-label="重命名分组"
              autoFocus
            />
            <Button type="submit" variant="ghost" size="icon" className="h-6 w-6" aria-label="保存分组名">
              <Check className="h-3.5 w-3.5" />
            </Button>
          </form>
        ) : (
          <span className="flex-1 truncate text-[11px] text-muted-foreground">
            {activeGroup?.name ?? '自选股'} · 日线快照，无实时行情
          </span>
        )}
        {activeGroup && activeGroup.id !== DEFAULT_GROUP_ID && (
          <>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-6 w-6"
              title="重命名分组"
              aria-label="重命名分组"
              onClick={() => {
                setEditingId(activeGroup.id);
                setEditingName(activeGroup.name);
              }}
            >
              <Pencil className="h-3.5 w-3.5" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-6 w-6 text-destructive hover:text-destructive"
              title="删除分组"
              aria-label="删除分组"
              onClick={() => removeGroup(activeGroup.id)}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          </>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {items.length === 0 ? (
          <div className="flex h-40 flex-col items-center justify-center gap-1 text-sm text-muted-foreground">
            <Star className="h-6 w-6 opacity-40" />
            <span>请新增数据</span>
            <span className="text-[11px]">在图表右上角点击「加入收藏」添加标的</span>
          </div>
        ) : (
          <table className="w-full table-fixed text-left text-[11px]">
            <thead className="sticky top-0 z-10 bg-muted/80 text-[10px] font-medium text-muted-foreground backdrop-blur">
              <tr>
                <th className="w-[30%] px-3 py-2">名称 / 代码</th>
                <th className="w-[15%] px-2 py-2 text-right">最新收盘</th>
                <th className="w-[17%] px-2 py-2 text-right">成交量 (手)</th>
                <th className="w-[14%] px-2 py-2 text-right">换手率</th>
                <th className="w-[14%] px-2 py-2 text-right">日期</th>
                <th className="w-[10%] px-2 py-2 text-right">操作</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.code} className="border-b last:border-0 hover:bg-muted/30">
                  <td className="px-3 py-2">
                    <div className="truncate font-medium text-foreground">{item.name}</div>
                    <div className="font-mono text-[10px] text-muted-foreground">{item.code}</div>
                  </td>
                  <td className="px-2 py-2 text-right font-mono">{fmtPrice(item.price)}</td>
                  <td className="px-2 py-2 text-right font-mono">{fmtVolume(item.volume)}</td>
                  <td className="px-2 py-2 text-right font-mono">{fmtTurnover(item.turnoverRate)}</td>
                  <td className="px-2 py-2 text-right font-mono text-muted-foreground">{item.date ?? '—'}</td>
                  <td className="px-2 py-2">
                    <div className="flex items-center justify-end gap-1">
                      <select
                        value={activeGroup?.id}
                        onChange={(event) => moveStock(item.code, event.target.value)}
                        aria-label={`将 ${item.name} 移动到分组`}
                        title="移动到分组"
                        className="h-6 max-w-[62px] rounded border border-input bg-background px-1 text-[10px] text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                      >
                        {groups.map((group) => (
                          <option key={group.id} value={group.id}>
                            {group.name}
                          </option>
                        ))}
                      </select>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-6 w-6 text-muted-foreground hover:text-destructive"
                        onClick={() => removeStock(item.code, activeGroup.id)}
                        aria-label={`从自选池移除 ${item.name}`}
                        title="移除"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <footer className="border-t px-4 py-2 text-[10px] text-muted-foreground">
        收盘价 / 成交量 / 换手率取自最近一个已完成交易日，非实时行情
      </footer>
    </section>
  );
}
