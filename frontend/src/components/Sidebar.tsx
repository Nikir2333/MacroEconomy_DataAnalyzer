// FICC navigation: one top-level group (FICC), four asset categories beneath it,
// and the tracked contracts as second-level links. Built from shadcn/ui
// primitives; each category header toggles its own children.

import { useState } from 'react';
import { NavLink } from 'react-router-dom';
import { Activity, ChevronDown, ChevronRight } from 'lucide-react';
import { ASSETS, CATEGORY_LABELS, CATEGORY_ORDER } from '@/config';
import type { Category } from '@/types';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Separator } from '@/components/ui/separator';
import { cn } from '@/lib/utils';

export default function Sidebar() {
  // Initial state: only the first category (Commodity) is open and its first
  // asset (copper) is the active route from App's default redirect. Everything
  // else starts collapsed until the user expands it.
  const [expanded, setExpanded] = useState<Record<Category, boolean>>({
    Commodity: true,
    Forex: false,
    Stock: false,
    Crypto: false,
  });

  const toggle = (category: Category) => {
    setExpanded((current) => ({ ...current, [category]: !current[category] }));
  };

  return (
    <aside className="sticky top-0 flex h-screen w-[268px] shrink-0 flex-col border-r bg-card">
      <div className="flex h-16 items-center gap-3 border-b px-5">
        <div className="grid h-9 w-9 place-items-center rounded-lg bg-primary text-primary-foreground shadow-sm">
          <Activity className="h-4 w-4" />
        </div>
        <div className="min-w-0">
          <div className="truncate text-sm font-semibold tracking-tight">FICC Explorer</div>
          <div className="truncate text-[11px] text-muted-foreground">Positioning · Weekly</div>
        </div>
      </div>

      <ScrollArea className="flex-1">
        <nav className="px-3 py-4" aria-label="FICC assets">
          <div className="mb-2 px-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
            FICC
          </div>

          {CATEGORY_ORDER.map((category) => {
            const children = ASSETS.filter((asset) => asset.category === category);
            const open = expanded[category];

            return (
              <div className="mb-1" key={category}>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="w-full justify-start gap-2 px-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground hover:text-foreground"
                  onClick={() => toggle(category)}
                  aria-expanded={open}
                  aria-label={`${open ? 'Collapse' : 'Expand'} ${CATEGORY_LABELS[category]}`}
                >
                  {open ? (
                    <ChevronDown className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5" />
                  )}
                  <span className="flex-1 text-left">{CATEGORY_LABELS[category]}</span>
                  <Badge variant="secondary" className="h-5 px-1.5 text-[10px] font-medium">
                    {children.length}
                  </Badge>
                </Button>

                {open && (
                  <div className="mt-1 space-y-0.5 pl-3">
                    {children.length > 0 ? (
                      children.map((asset) => (
                        <NavLink
                          key={asset.key}
                          to={`/${asset.category}/${asset.key}`}
                          className={({ isActive }) =>
                            cn(
                              buttonVariants({
                                variant: 'ghost',
                                size: 'sm',
                              }),
                              'h-auto w-full justify-start gap-2.5 px-2 py-2 text-left font-normal',
                              isActive
                                ? 'bg-primary/10 text-primary hover:bg-primary/10'
                                : 'text-muted-foreground hover:text-foreground',
                            )
                          }
                        >
                          <span
                            className={cn(
                              'h-1.5 w-1.5 shrink-0 rounded-full',
                              'bg-muted-foreground/50',
                            )}
                          />
                          <span className="min-w-0">
                            <span className="block text-[13px] font-medium leading-tight">
                              {asset.label}
                            </span>
                            <span className="block truncate text-[10px] leading-tight text-muted-foreground">
                              {asset.sublabel}
                            </span>
                          </span>
                        </NavLink>
                      ))
                    ) : (
                      <div className="px-2 py-2 text-[11px] italic text-muted-foreground">
                        No data source yet
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </nav>
      </ScrollArea>

      <Separator />
      <div className="px-5 py-3 text-[10px] text-muted-foreground">
        Static payloads · on-demand equity API
      </div>
    </aside>
  );
}
