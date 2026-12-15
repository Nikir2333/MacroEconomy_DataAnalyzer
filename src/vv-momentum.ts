'use strict';

// ============================================================================
// Value–Volume momentum engine —— 「筹码分布 + 流动性不完全均衡」框架的第一部分
// ----------------------------------------------------------------------------
// 思路来源：早年的 ValueVolume_analyse.py。原脚本只做到描述统计：用日内振幅率
// (high-low)/close 去除成交量，得到一个「单位振幅所需成交量」的比值，再看它的
// 分布。这里把它扩展成一个点时间（point-in-time）、可解释、可复算的动量引擎。
//
// 一、核心假设
//   价格不是均匀流动的：同样的资金，在浮筹锁定 / 抛压沉重 / 流动性枯竭三种状态下
//   推动出的振幅完全不同。把「成交量 → 振幅」的效率单独度量出来，就能 observed
//   资金推动动量，而不用先知道主力的真实持仓成本。
//
//   定义：推动效率 pushEff = 单位成交量带来的振幅率（每万手推动多少个百分点的振幅）。
//         pushEff 越高 = 越少的钱推出越大的波动 = 浮筹轻、锁仓好、动量强。
//   原脚本的 vv = volume / valuePct / 10000 恰好是 pushEff 的倒数（缩放后），
//   为了和旧口径对账，两个都算，但评分只用 pushEff。
//
// 二、四层结构
//   L1 原始指标：valuePct（振幅率）、vv（旧口径）、pushEff（效率口径）、
//                closePos（收盘位置，日内买卖偏度代理）、ret（涨跌幅）。
//   L2 滚动基线：全部用「截至前一日」的窗口，绝不使用全样本统计量做判定，
//                避免未来函数。振幅 z-score 对应原注释里「一倍标准差为常态 K」。
//   L3 状态判定：推力（pushRank）× 活跃度（换手率或量比）→ 四象限 + 过渡态。
//   L4 动量评分：分位加权，0–100，可解释、权重可调。
//
// 三、代理与局限
//   - 数据源若没有 turnover_rate（现有 A 股日线采集器就是这种情况），用
//     「当日成交量在过去 60 日的分位」作为活跃度代理；有换手率时优先用真实换手率。
//     volRatio（量比 = 当日量 / 历史中位量）仍输出供人工查看，但不参与状态判定。
//   - 没有 1 小时 K 线，closePos 是日内分布偏度的日线级代理，不是真实筹码分布。
//   - 第二部分的同花顺筹码分布（获利比例 / 平均成本 / 90% 集中度）尚未接入，
//     本模块的 JSON 输出即为其预留的数据契约。
// ============================================================================

/** 一根日线输入。volume 与 amount 的单位只要在序列内一致即可，因为核心指标都是比值。 */
export interface VVBar {
  date: string;                       // yyyy-mm-dd
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;                     // 手（lots）；其他一致单位亦可
  amount?: number | null;             // 元，可选
  turnoverRate?: number | null;       // 换手率（%），可选；缺失时用量比代理
}

/** 振幅状态：基于「截至前一日」的振幅率 z-score。 */
export type AmpState = 'expansion' | 'normal' | 'contraction' | 'insufficient';
/** 推力状态：基于 pushEff 的历史分位。 */
export type PushState = 'strong' | 'neutral' | 'weak' | 'insufficient';
/** 活跃度状态：基于换手率或量比的历史分位。 */
export type LiqState = 'active' | 'neutral' | 'quiet' | 'insufficient';
/** 四象限状态。transition = 至少一个维度落在中性区。 */
export type Quadrant =
  | 'volume_driven_move'
  | 'locked_float_push'
  | 'churning'
  | 'illiquid_stall'
  | 'transition'
  | 'insufficient';

/** 当日方向，由日涨跌幅决定；用于给中性象限叠加方向，避免把放量下跌误读为拉升。 */
export type VVDirection = 'up' | 'down' | 'flat';

/** 综合动量信号。 */
export type VVSignal = 'strong' | 'watch' | 'neutral' | 'weak';

/** 活跃度判定实际使用的数据源。 */
export type LiqBasis = 'turnover_rate' | 'volume';

export interface VVParams {
  /** 滚动窗口长度（交易日）。默认 60 ≈ 一个季度。 */
  window: number;
  /** 判定所需的最少历史样本数。不足时状态记为 insufficient。 */
  minPeriods: number;
  /** 振幅 z-score 超出该阈值即为非常态。默认 1（对应注释的「一倍标准差」）。 */
  zThreshold: number;
  /** pushEff 分位 >= pushHigh 记为强推；<= pushLow 记为弱推。 */
  pushHigh: number;
  pushLow: number;
  /** 活跃度分位 >= liqHigh 记为活跃；<= liqLow 记为清淡。 */
  liqHigh: number;
  liqLow: number;
  /** 收益动量的累计窗口（交易日），默认 5。 */
  retWindow: number;
  /** 评分子项权重，四项之和须为 1。 */
  weights: { push: number; closePos: number; ret: number; amplitude: number };
}

export const DEFAULT_VV_PARAMS: VVParams = {
  window: 60,
  minPeriods: 20,
  zThreshold: 1,
  pushHigh: 0.6,
  pushLow: 0.4,
  liqHigh: 0.6,
  liqLow: 0.4,
  retWindow: 5,
  weights: { push: 0.4, closePos: 0.3, ret: 0.2, amplitude: 0.1 },
};

/** 逐日输出行。所有比值类字段在不可计算时保留 null，便于 JSON / Excel 直接消费。 */
export interface VVRow {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  amount: number | null;
  turnoverRate: number | null;

  // L1 原始指标
  valuePct: number | null;            // (high-low)/close，小数
  vvUnit: number | null;              // 旧口径：volume/valuePct/10000，单位万手/单位振幅率
  pushEff: number | null;             // 效率口径：valuePct*10000/volume
  closePos: number | null;            // (close-low)/(high-low)，0..1
  ret: number | null;                 // 日涨跌幅，小数

  // L2 滚动基线（截至前一日，无前视）
  ampMean: number | null;
  ampStd: number | null;
  ampZ: number | null;
  ampState: AmpState;
  volMedian: number | null;
  volRatio: number | null;

  // L3 分位与状态
  liqBasis: LiqBasis | null;
  liqValue: number | null;
  liqRank: number | null;
  pushRank: number | null;
  retMom: number | null;
  retMomRank: number | null;
  pushState: PushState;
  liqState: LiqState;
  quadrant: Quadrant;
  direction: VVDirection;

  // L4 评分
  momentumScore: number;
  signal: VVSignal;
}

export interface DescribeStats {
  count: number;
  mean: number | null;
  std: number | null;
  min: number | null;
  p25: number | null;
  p50: number | null;
  p75: number | null;
  max: number | null;
}

export interface VVBaseline {
  valuePct: DescribeStats;
  vvUnit: DescribeStats;
  pushEff: DescribeStats;
  closePos: DescribeStats;
  volume: DescribeStats;
  turnoverRate: DescribeStats;
}

export interface VVAnalysis {
  source: string;                     // 数据来源描述，例如 'demo' / '301071'
  params: VVParams;
  rows: VVRow[];                      // 按日期升序（内部计算顺序）
  baseline: VVBaseline;               // 全样本描述统计，仅用于对照，不参与判定
  stateCounts: Record<Quadrant, number>;
  signalCounts: Record<VVSignal, number>;
  latest: VVRow | null;
}

// ---------------------------------------------------------------------------
// 统计小工具
// ---------------------------------------------------------------------------

function mean(xs: number[]): number {
  if (xs.length === 0) return 0;
  let sum = 0;
  for (const x of xs) sum += x;
  return sum / xs.length;
}

/** 样本标准差（n-1）。与 Excel STDEV.S / pandas 默认 ddof=1 一致。 */
function sampleStd(xs: number[]): number {
  if (xs.length < 2) return 0;
  const m = mean(xs);
  let ss = 0;
  for (const x of xs) ss += (x - m) ** 2;
  return Math.sqrt(ss / (xs.length - 1));
}

function median(xs: number[]): number | null {
  if (xs.length === 0) return null;
  const sorted = [...xs].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * 当前值在过去样本中的百分位：#(历史值 < 当前值) / 样本数，∈[0,1]。
 * 用严格小于，因此最小值得 0、最大值得 1（最大值不重复时）。
 */
function rankOf(value: number, history: number[]): number | null {
  if (history.length === 0) return null;
  let below = 0;
  for (const h of history) if (h < value) below += 1;
  return below / history.length;
}

function quantile(xs: number[], q: number): number | null {
  if (xs.length === 0) return null;
  const sorted = [...xs].sort((a, b) => a - b);
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

/**
 * 取第 i 根 K 线之前、最多 window 根的有效数值（不含 i 本身）。
 * 这是全模块「点时间」保证的唯一入口：任何判定统计量都只能从这里取样本。
 */
function historyAt(values: Array<number | null>, i: number, window: number): number[] {
  const start = Math.max(0, i - window);
  const out: number[] = [];
  for (let k = start; k < i; k += 1) {
    const v = values[k];
    if (v !== null && Number.isFinite(v)) out.push(v);
  }
  return out;
}

function describe(values: Array<number | null>): DescribeStats {
  const xs = values.filter((v): v is number => v !== null && Number.isFinite(v));
  if (xs.length === 0) {
    return { count: 0, mean: null, std: null, min: null, p25: null, p50: null, p75: null, max: null };
  }
  return {
    count: xs.length,
    mean: mean(xs),
    std: sampleStd(xs),
    min: Math.min(...xs),
    p25: quantile(xs, 0.25),
    p50: quantile(xs, 0.5),
    p75: quantile(xs, 0.75),
    max: Math.max(...xs),
  };
}

function clamp(x: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, x));
}

function validBars(bars: VVBar[]): VVBar[] {
  const byDate = new Map<string, VVBar>();
  for (const b of bars) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(b.date)) continue;
    const o = Number(b.open), h = Number(b.high), l = Number(b.low), c = Number(b.close);
    const v = Number(b.volume);
    if (![o, h, l, c, v].every(Number.isFinite) || c <= 0 || v < 0) continue;
    byDate.set(b.date, {
      ...b,
      open: o,
      high: Math.max(h, o, c),
      low: Math.min(l, o, c),
      close: c,
      volume: v,
    });
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

// ---------------------------------------------------------------------------
// 状态判定
// ---------------------------------------------------------------------------

function ampStateOf(z: number | null, n: number, params: VVParams): AmpState {
  if (z === null || n < params.minPeriods) return 'insufficient';
  if (z > params.zThreshold) return 'expansion';
  if (z < -params.zThreshold) return 'contraction';
  return 'normal';
}

function pushStateOf(rank: number | null, params: VVParams): PushState {
  if (rank === null) return 'insufficient';
  if (rank >= params.pushHigh) return 'strong';
  if (rank <= params.pushLow) return 'weak';
  return 'neutral';
}

function liqStateOf(rank: number | null, params: VVParams): LiqState {
  if (rank === null) return 'insufficient';
  if (rank >= params.liqHigh) return 'active';
  if (rank <= params.liqLow) return 'quiet';
  return 'neutral';
}

/**
 * 推力 × 活跃度 四象限：
 *   强推 + 活跃  -> volume_driven_move   放量推动：资金主动，方向看 direction/closePos
 *   强推 + 清淡  -> locked_float_push    锁仓轻推：浮筹少，趋势易延续
 *   弱推 + 活跃  -> churning             充分换手滞涨：吸筹/派发待辨
 *   弱推 + 清淡  -> illiquid_stall       流动性枯竭：推不动，信号可靠性低
 *   其余         -> transition           过渡态
 */
function quadrantOf(push: PushState, liq: LiqState): Quadrant {
  if (push === 'insufficient' || liq === 'insufficient') return 'insufficient';
  if (push === 'neutral' || liq === 'neutral') return 'transition';
  if (push === 'strong' && liq === 'active') return 'volume_driven_move';
  if (push === 'strong' && liq === 'quiet') return 'locked_float_push';
  if (push === 'weak' && liq === 'active') return 'churning';
  return 'illiquid_stall';
}

/**
 * 动量评分 0–100。四项均转为 0–1 后按权重相加：
 *   push    = pushEff 历史分位                     权重 40%
 *   closePos= 日内收盘位置（买盘掌控度）           权重 30%
 *   ret     = retWindow 日累计收益的历史分位       权重 20%
 *   amplitude = 方向确认的振幅：z * (2*closePos-1)，
 *               clamp 到 [-1,1] 后映射到 [0,1]     权重 10%
 * 振幅项只有在「扩张且收高」时才给高分；扩张但收低会被 closePos 反转成低分，
 * 避免把恐慌性放量下跌误判成动量突破。
 */
function scoreRow(
  pushRank: number | null,
  closePos: number | null,
  retMomRank: number | null,
  ampZ: number | null,
  ampState: AmpState,
  params: VVParams,
): number {
  const w = params.weights;
  const pushPart = pushRank === null ? 0.5 : pushRank;
  const closePart = closePos === null ? 0.5 : closePos;
  const retPart = retMomRank === null ? 0.5 : retMomRank;
  let ampPart = 0.5;
  if (ampZ !== null && ampState !== 'insufficient' && closePos !== null) {
    ampPart = 0.5 + clamp(ampZ * (2 * closePos - 1), -1, 1) * 0.5;
  }
  const raw = pushPart * w.push + closePart * w.closePos + retPart * w.ret + ampPart * w.amplitude;
  return Math.round(clamp(raw, 0, 1) * 1000) / 10;
}

function signalOf(score: number, push: PushState): VVSignal {
  if (score >= 70 && push !== 'weak') return 'strong';
  if (score >= 55) return 'watch';
  if (score >= 40) return 'neutral';
  return 'weak';
}

// ---------------------------------------------------------------------------
// 主入口
// ---------------------------------------------------------------------------

/**
 * 对一组日线计算完整的多头 / 空头通用动量分析。
 * 返回行按日期升序；导出层负责转成前端习惯的降序。
 */
export function buildVVAnalysis(bars: VVBar[], source: string, options: Partial<VVParams> = {}): VVAnalysis {
  const params: VVParams = {
    ...DEFAULT_VV_PARAMS,
    ...options,
    weights: { ...DEFAULT_VV_PARAMS.weights, ...(options.weights ?? {}) },
  };
  const sumOfWeights =
    params.weights.push + params.weights.closePos + params.weights.ret + params.weights.amplitude;
  if (Math.abs(sumOfWeights - 1) > 1e-9) throw new Error('VV weights must sum to 1');
  if (params.window < 5 || params.minPeriods < 2 || params.minPeriods > params.window) {
    throw new Error('Invalid VV window / minPeriods');
  }

  const clean = validBars(bars);
  if (clean.length === 0) throw new Error('No valid daily bars for VV analysis');

  // ---- L1：先算所有与历史无关的原始序列 ----
  const valuePcts: number[] = [];
  const vvUnits: Array<number | null> = [];
  const pushEffs: Array<number | null> = [];
  const closePositions: number[] = [];
  const rets: Array<number | null> = [];
  const volumes = clean.map((b) => b.volume);

  for (let i = 0; i < clean.length; i += 1) {
    const b = clean[i];
    const range = b.high - b.low;
    const valuePct = range > 0 ? range / b.close : 0;
    valuePcts.push(valuePct);

    // 旧口径 vv = volume / valuePct / 10000（万手 / 单位振幅率）
    vvUnits.push(valuePct > 0 ? b.volume / valuePct / 10000 : null);
    // 新口径 pushEff = valuePct * 10000 / volume（每万手推动的振幅率）
    pushEffs.push(b.volume > 0 ? valuePct * 10000 / b.volume : null);
    closePositions.push(range > 0 ? (b.close - b.low) / range : 0.5);
    rets.push(i > 0 ? b.close / clean[i - 1].close - 1 : null);
  }

  // 收益动量：截至当日的 retWindow 日累计收益（含当日，属于「已发生事实」）。
  const retMomSeries: Array<number | null> = rets.map((_, i) => {
    if (i < params.retWindow) return null;
    let sum = 0;
    for (let k = i - params.retWindow + 1; k <= i; k += 1) {
      const r = rets[k];
      if (r === null) return null;
      sum += r;
    }
    return sum;
  });

  // 活跃度原始序列：优先真实换手率（%），否则直接用当日成交量（手）。
  // 这里只用「这一列是否存在」的 schema 信息，不涉及任何统计量，不构成前视偏差。
  // 注意：不要再对 volRatio 取分位——volRatio 本身已是相对量，二次相对化会让
  // 活跃度判定漂移；直接对同一量纲的原始序列取历史分位才稳定可解释。
  const hasTurnover = clean.some(
    (b) => b.turnoverRate != null && Number.isFinite(b.turnoverRate) && b.turnoverRate > 0,
  );
  const liqRaw: Array<number | null> = [];

  const rows: VVRow[] = [];

  for (let i = 0; i < clean.length; i += 1) {
    const b = clean[i];

    // ---- L2：点时间基线（样本截止 i-1，不含当日） ----
    const ampHist = historyAt(valuePcts, i, params.window);
    const ampMean = ampHist.length > 0 ? mean(ampHist) : null;
    const ampStd = ampHist.length >= 2 ? sampleStd(ampHist) : null;
    const ampZ = ampMean !== null && ampStd !== null && ampStd > 0
      ? (valuePcts[i] - ampMean) / ampStd
      : null;
    const ampState = ampStateOf(ampZ, ampHist.length, params);

    const volHist = historyAt(volumes, i, params.window);
    const volMedian = median(volHist);
    const volRatio = volMedian !== null && volMedian > 0 ? b.volume / volMedian : null;

    const turnover = b.turnoverRate != null && Number.isFinite(b.turnoverRate) && b.turnoverRate > 0
      ? b.turnoverRate
      : null;
    const liqBasis: LiqBasis | null = hasTurnover ? 'turnover_rate' : 'volume';
    // 无论哪种口径，分位都建立在同量纲的原始序列上：换手率(%) 或 成交量(手)。
    const liqValue = hasTurnover ? turnover : b.volume;
    liqRaw.push(liqValue);
    const liqRank = liqValue === null ? null : rankOf(liqValue, historyAt(liqRaw, i, params.window));

    // ---- L3：分位与四象限 ----
    const pushNow = pushEffs[i];
    const pushRank = pushNow === null ? null : rankOf(pushNow, historyAt(pushEffs, i, params.window));
    const retMom = retMomSeries[i];
    const retMomRank = retMom === null ? null : rankOf(retMom, historyAt(retMomSeries, i, params.window));
    const pushState = pushStateOf(pushRank, params);
    const liqState = liqStateOf(liqRank, params);
    const quadrant = quadrantOf(pushState, liqState);

    // ---- L4：评分与信号 ----
    const momentumScore = scoreRow(
      pushRank, closePositions[i], retMomRank, ampZ, ampState, params,
    );
    const signal = signalOf(momentumScore, pushState);

    rows.push({
      date: b.date,
      open: b.open,
      high: b.high,
      low: b.low,
      close: b.close,
      volume: b.volume,
      amount: b.amount ?? null,
      turnoverRate: turnover ?? null,
      valuePct: valuePcts[i],
      vvUnit: vvUnits[i],
      pushEff: pushEffs[i],
      closePos: closePositions[i],
      ret: rets[i],
      ampMean,
      ampStd,
      ampZ,
      ampState,
      volMedian,
      volRatio,
      liqBasis,
      liqValue,
      liqRank,
      pushRank,
      retMom,
      retMomRank,
      pushState,
      liqState,
      quadrant,
      direction: (() => {
        const r = rets[i];
        return r === null || r === 0 ? 'flat' : r > 0 ? 'up' : 'down';
      })(),
      momentumScore,
      signal,
    });
  }

  const stateCounts: Record<Quadrant, number> = {
    volume_driven_move: 0,
    locked_float_push: 0,
    churning: 0,
    illiquid_stall: 0,
    transition: 0,
    insufficient: 0,
  };
  const signalCounts: Record<VVSignal, number> = { strong: 0, watch: 0, neutral: 0, weak: 0 };
  for (const row of rows) {
    stateCounts[row.quadrant] += 1;
    signalCounts[row.signal] += 1;
  }

  const baseline: VVBaseline = {
    valuePct: describe(valuePcts),
    vvUnit: describe(vvUnits),
    pushEff: describe(pushEffs),
    closePos: describe(closePositions),
    volume: describe(clean.map((b) => b.volume)),
    turnoverRate: describe(clean.map((b) => b.turnoverRate ?? null)),
  };

  return {
    source,
    params,
    rows,
    baseline,
    stateCounts,
    signalCounts,
    latest: rows[rows.length - 1] ?? null,
  };
}

/** 象限的中文标签与解释，供 Excel legend 页和后续前端直接复用。 */
export const QUADRANT_LEGEND: Record<Quadrant, { label: string; meaning: string }> = {
  volume_driven_move: { label: '放量推动', meaning: '强推力 + 高换手：资金主动推动；方向看 direction / closePos，非必然上涨' },
  locked_float_push: { label: '锁仓轻推', meaning: '强推力 + 低换手：浮筹少、抛压轻，趋势易延续' },
  churning: { label: '换手滞涨', meaning: '弱推力 + 高换手：筹码充分交换但价格不动，吸筹/派发待辨' },
  illiquid_stall: { label: '流动性枯竭', meaning: '弱推力 + 低换手：成交稀疏、推不动，信号可靠性低' },
  transition: { label: '过渡态', meaning: '至少一个维度处于中性区，方向未确认' },
  insufficient: { label: '样本不足', meaning: '历史窗口不足，尚不判定' },
};

/** 输出的列顺序，Excel 与 JSON 共用，保证前后端契约稳定。 */
export const VV_COLUMNS = [
  'date', 'open', 'high', 'low', 'close', 'volume', 'amount', 'turnoverRate',
  'valuePct', 'vvUnit', 'pushEff', 'closePos', 'ret',
  'ampMean', 'ampStd', 'ampZ', 'ampState',
  'volMedian', 'volRatio', 'liqBasis', 'liqValue', 'liqRank',
  'pushRank', 'retMom', 'retMomRank',
  'pushState', 'liqState', 'quadrant', 'direction', 'momentumScore', 'signal',
] as const;
