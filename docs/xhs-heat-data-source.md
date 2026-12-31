# 小红书关键词热度：数据源说明与统计框架

> 状态：采集器与校验器已实现，受 `DATAXAPI_API_KEY` 门控（未配置 key 时不抓取、不编造数据）；前端热度图页面尚未实现。
> 更新：2026-12-30 · 对应代码 `src/xhs-heat-fetch.ts`、`src/xhs-heat-store.ts`、`xhs-heat.ts`、`config.ts`
> 口径文档：`SKILL.md` §2g、`references/data_contracts.md`「Xiaohongshu keyword heat — DataXAPI contract」

---

## 0. 一句话结论

每周一次，用 **DataXAPI** 的两个小红书接口（笔记搜索一页 + 蒲公英关键词逐日指数）按 5 个投资关键词取数，存 ISO 周原始快照，按中科网联公式重算每个关键词的「热度指数」及 4 个 ln 分量，输出按周递增的时间序列供热度图使用。它是**描述性关注度观察，不是交易信号**，且只用于单个关键词自身的时间趋势，不可跨关键词比较绝对值。

---

## 1. 定位与边界

| 项目 | 说明 |
|---|---|
| 目标 | 观察「黄金 / 白银 / BTC / 半导体 / 英伟达」在小红书上的讨论热度随时间变化，作为散户关注度的辅助观察 |
| 更新频率 | 周更（ISO 周，按 `capturedAt` 归属周；同周重跑覆盖该周快照） |
| 与 Step 5 `hot-search` 的区别 | `hot-search` 只读微博/抖音/小红书公开热榜的排名与标题，做概念命中与狂热指数；本数据集按关键词取笔记卡片点赞/收藏/评论与蒲公英逐日内容数，口径完全不同，不可混用 |
| 数据性质 | 「固定口径头部样本」——固定 `sort=latest` 的第一页笔记 + 平台侧 30 天逐日内容数，**不是全量** |
| 禁止用途 | 跨关键词绝对排名、作为买卖信号、与热榜 feverIndex 或千瓜/新榜指数直接比较 |

---

## 2. 数据源说明

### 2.1 供应商与工具关系

- **供应商**：DataXAPI（`https://github.com/data-x-api/dataxapi`，`https://dataxapi.com`），公开社媒数据按次付费 API，一个 Key、统一返回结构、失败不收费、新账户有免费试用额度。
- **与 `uvx social-media-export` 的关系**：README 中的「一条命令按关键词导出 15 个平台的内容和评论，不下载代码；`uvx social-media-export`；B 站、TikTok 一页 $0.002，小红书 $0.02」是同一家 DataXAPI 提供的 **Python CLI 封装**，用同一个 `DATAXAPI_API_KEY`、调同一批 REST 接口，小红书笔记搜索同样是 `$0.02/页`。
- **本项目取数方式**：不使用该 CLI，而是由 `src/xhs-heat-fetch.ts` 直接调用两个 REST 接口。原因是热度公式需要「发文 = 蒲公英关键词逐日内容数」，`social-media-export` 不提供该指标；它额外抓取的**评论正文**（每篇笔记再调一次 `xiaohongshu.notes.comments.list`，$0.02/篇）本公式也不需要，公式只用笔记卡片上的评论**总数**。

### 2.2 接口清单（每关键词 2 次调用，不翻页）

| 用途 | 能力 ID | REST 端点 | 单价 | 请求参数 | 主要返回字段 |
|---|---|---|---|---|---|
| 头部样本笔记卡片（赞/藏/评） | `xiaohongshu.notes.search` | `GET https://api.dataxapi.com/v1/xiaohongshu/notes/search` | **$0.02/页** | `query`、`sort=latest`、`view=full`、`limit=20` | `data.items[].id / title / url / published_at`、`metrics.likes / favorites / comments`、`ext.is_sponsored`、`page` |
| 发文量（平台侧逐日相关内容数） | `xiaohongshu.pgy.keywords.history` | `GET https://api.dataxapi.com/v1/xiaohongshu/pgy/keywords/history` | **$0.04/次** | `keyword` | `data.item.points[].date / search_index / notes / impressions / views / engagements` |

- 路径规则：能力 ID 中的点 `.` 换成 `/`，挂在 `/v1` 下；`notes.search` 的 `page` 只有 `next_cursor / cursor_expires_at / has_more / returned`，**没有总结果数字段**，因此总量只能来自蒲公英历史接口。
- `points[].notes` 的官方释义是「这一天和这个词有关的内容数」，**不是去重新增笔记数**（同一篇笔记可能被多日计入）；`points[].date` 是北京时间日历日写成当日 UTC 零点，取 ISO 日期前缀即北京时间 `yyyy-mm-dd`。
- 注释与字段对应：`favorites → saves`、`ext.is_sponsored === true → isPromoted`；`view=full` 是拿到 `is_sponsored` 的前提。

### 2.3 认证、计费与容错

| 机制 | 实现 |
|---|---|
| 密钥 | 环境变量 `DATAXAPI_API_KEY`，`Authorization: Bearer $DATAXAPI_API_KEY`；不落盘、不进 git、不打印到日志 |
| 防超支 | 每次调用带 `X-Max-Price`：搜索 `0.03`（标价 0.02）、历史 `0.05`（标价 0.04） |
| 幂等 | 每次新调用生成新 `Idempotency-Key` (UUID)；仅重试同一请求时复用，避免重复扣费 |
| 速率 | 串行调用 + 1.2s 间隔，适配免费试用 1 req/s 限制 |
| 错误处理 | 读取 `retry` / `retry_after_seconds` 最多重试一次；`402 insufficient_balance` 为终态并输出 `top_up_url`；`charged: null` 时查 `/v1/calls/{request_id}`；失败调用不收费 |
| 网络兜底 | Node `fetch` 优先，本地代理异常时 `curl` 兜底（沿用同一 `Idempotency-Key`） |
| 数据诚实性 | 任一接口失败 → 该关键词 `ok:false`、行数为 0，不臆造；抓取失败保留上次有效快照并离线重建 payload |

### 2.4 固定参数与关键词（`config.ts`）

- `XHS_KEYWORDS`：黄金→`黄金`、白银→`白银`、BTC→`比特币`、半导体→`半导体`、英伟达→`英伟达`
- `XHS_SORT = 'latest'`（固定最新排序，保证累计互动量周周可比）
- `XHS_VIEW = 'full'`、`XHS_PAGE_LIMIT = 20`（实际返回可能只有 9–19 条，按「调用次数」而非「假定 20 条」做预算）
- `XHS_WINDOW_DAYS = 30`（闭区间：捕获日及前 29 天，共 30 个北京时间日历日）
- `XHS_RAW_DIR = data/raw/xhs-heat`、`XHS_JSON_FILE = output/Stock/xhs_heat.json`

### 2.5 成本测算

| 方案 | 单关键词 | 5 关键词/周 | 说明 |
|---|---:|---:|---|
| **当前实现（直连两接口）** | $0.02 + $0.04 = **$0.06** | **≈ $0.30/周** | 10 次/周，含 0.4 权重所需的发文量 |
| `uvx social-media-export --comments 1` | $0.02 + 20×$0.02 ≈ **$0.42** | ≈ $2.10/周 | 只给评论正文，缺蒲公英逐日内容数；需另加 $0.04 才有发文量 |

### 2.6 注册、免费试用与充值（2026-12-30 核实）

- **注册**：打开 `https://dataxapi.com/zh/signin/` → 选「用 Google 继续」或「邮箱」→ 输入邮箱并点「把验证码发到邮箱」→ 填 6 位验证码，**无需设密码** → 同意服务条款与隐私政策即登录。登录后到控制台 `https://dataxapi.com/zh/console/keys/` 创建 API Key，`dx_…` **只在创建时完整显示一次**，需立即保存到环境变量 `DATAXAPI_API_KEY`。
- **免费试用的真实额度**：宣传语「最多 333 次」是指按最低单价 `$0.0003` 折算的调用次数，**实际是 $0.10 试用金**（每个邮箱注册仅发一次），不用绑卡；官网明说「$0.10 额度 = 5 次小红书笔记搜索」。因此：
  - 本任务单关键词 2 次调用 = `$0.06`，**免费金只够跑 1 个完整关键词（$0.06）+ 1 次蒲公英历史（$0.04）**，跑不了 5 词 × $0.06 = `$0.30/周` 的完整周更；
  - 试用期限速 1 req/s（现有 1.2s 间隔已适配），首次充值后提到 5 req/s。
- **是否需要绑卡**：**不需要**。注册和试用都不绑卡，也没有订阅/自动续费；正式使用是预充值，最低 **$10 起充**，余额不过期，通过 Stripe 支付，支持**支付宝、微信支付（显示人民币）与银行卡**，在控制台充值页按需付款即可，不是「绑卡扣款」模式。$50 / $100 / $500 档分别有 5% / 10% / 20% 赠额；充值不可退款，建议先用免费金验证接口。
- 控制台可为每把 Key 设置每日/每月/总预算上限，配合每次调用的 `X-Max-Price` 双保险。

---

## 3. 数据统计框架（周更流水线）

```
DataXAPI（2 次/词）
   ↓  xhs-heat.ts / npm run xhs-heat
原始快照  data/raw/xhs-heat/<yyyy-Www>.json      ← 保留原始卡片 + 逐日点 + billing
   ↓  derivePoint()：清洗 → 30 天窗口求和 → ln 变换 → 指数
派生周点  XhsPoint（每词每周一条）
   ↓  buildPayload()：按周去重、日期升序、不跨词排名
输出  output/Stock/xhs_heat.json
   ↓  npm run sync（sync-data.mjs）
前端  frontend/public/data/xhs_heat.json
```

### 3.1 周更节奏与调度挂钩

- ISO 周标识由 `isoWeek(capturedAt)` 生成；同周重跑覆盖 `data/raw/xhs-heat/<yyyy-Www>.json`，因此同一周不会出现两个点。
- 打包后的 payload 中，派生值**全部在构建时从原始快照重算**，改窗口或公式无需重新抓取付费接口。
- 周六 09:00 周更自动化（id `0ffc0e61-f5cb-4132-8555-11a9105b0cc4`）目前**未纳入 `npm run xhs-heat`**，仅在 prompt 末尾有 key-gated 说明；配置 `DATAXAPI_API_KEY` 后才把该步与 `verify_xhs_heat.js` 加入自动化。
- `npm run all` 同样不包含本任务；`npm run xhs-heat:export` 可离线重建。

### 3.2 三层数据与清洗规则

1. **原始层（snapshot）**：`{ week, capturedAt, source:'DataXAPI', sort, windowDays, keywords[] }`；每个关键词保存 `notes[]`（原文扁平化）、`publish.points[]`、两笔 `billing`、`ok`、可选 `error`。失败源也如实存 `ok:false` + 零行。
2. **清洗层（derivePoint）**：
   - 捕获日 `to = beijingDate(capturedAt)`，窗口 `from = to - 29 天`；
   - 笔记过滤：剔除 `isPromoted`、按 `id` 去重、仅保留 `publishedAt` 落在 `[from, to]` 的卡片；
   - 逐日发布点过滤：仅累加 `date ∈ [from, to]` 的 `points[].notes`；
   - 记录 `sampleSize`（清洗后笔记数）与 `publishDays`（有效逐日点数）用于质量审计。
3. **派生层（XhsPoint）**：求和 → `ln(x+1)` → 加权 → 指数；按周去重、日期严格升序。

### 3.3 热度指数公式（中科网联）

```
X     = ln(publishCount + 1) × 0.4
      + ln(likes         + 1) × 0.2
      + ln(saves         + 1) × 0.2
      + ln(comments      + 1) × 0.2

index = round(X² × 10)
```

- `ln` 压缩爆款离群值；0.4 权重给「发文量」高于三类互动；平方拉开量级；取整后为整数指数。
- 四个 ln 分量各自单独保存（`lnPublish / lnLikes / lnSaves / lnComments`），便于拆解和复算校验。
- 仅比较**同一关键词**不同周的 `index` 走势；不同关键词的笔记基数相差数量级，绝对分值不可比。

### 3.4 三项偏差与校正

| 偏差 | 风险 | 已实施校正 |
|---|---|---|
| ① 发文量误用首页笔记数 | 首页固定约 20 篇会使 `ln(publishCount+1)` 恒定，0.4 权重失效 | 改用蒲公英 30 天逐日 `notes` 之和；payload 明确注明其为「相关内容数」而非去重新增笔记数 |
| ② 赞/藏/评是累计值 | 老爆文长期满额计入，周周不可比 | 固定 `sort=latest`，且仅统计窗口 `[from, to]` 内发布的笔记 |
| ③ 排序决定样本 | 综合排序偏向老爆文，复现性差 | 固定 `sort=latest`、记录 `capturedAt`、标注「固定口径头部样本」；剔除 sponsored、按 id 去重、记录 `sampleSize` |

### 3.5 输出契约

`output/Stock/xhs_heat.json`：

```
{
  title, updatedAt, source, sourceUrl, note, formula, windowDays, sort,
  keywords: [ { label, query, ok, points: XhsPoint[] } ]   // 每词一条自包含序列；无 rank 字段
}
```

| 字段 | 含义 | 类别 |
|---|---|---|
| `week` / `date` | ISO 周 / 捕获日（北京时间 `yyyy-mm-dd`） | 时间轴 |
| `index` | 热度指数 `round(X²×10)` | **主指标** |
| `lnPublish` / `lnLikes` / `lnSaves` / `lnComments` | 四项 ln 分量 | **构成指标**（权重 0.4/0.2/0.2/0.2） |
| `publishCount` / `likes` / `saves` / `comments` | 四项原始合计 | 原始量 |
| `sampleSize` / `publishDays` / `publishWindow` | 清洗后笔记数 / 有效逐日点数 / 30 天窗口 `{from,to}` | 样本质量 |
| `ok` | 该词是否有有效数据点 | 完整性 |

`updatedAt` 取所有快照中最新的 `capturedAt`，即使某关键词调用失败也保持诚实。

### 3.6 校验器

`node .workbuddy/skills/macro-data-analyzer/scripts/verify_xhs_heat.js`（离线、无网络）：

- 来源为 DataXAPI、`sourceUrl` 存在、`note` 含「非交易信号」、`formula` 已记录；
- 5 个配置关键词齐全、无重复、无 `rank` 字段；
- 日期严格升序、周唯一、窗口恰好 30 天且 `publishWindow.to === date`；
- 从 ln 分量复算 `index === round(X²×10)`，且 `lnX === ln(sumX + 1)` 误差 < 1e-9；
- 所有指标有限且非负、`series.ok === (points.length > 0)`；
- 原始快照 `ok` 诚实性：`ok:false` 不得带行，`ok:true` 必须两源都有行；首采前不得出现伪造数据。

---

## 4. 构成热度图的指标

### 4.1 指标层级

| 层级 | 指标 | 在图中的作用 |
|---|---|---|
| 一级（主曲线） | `index` | 每个关键词一条周度热度折线，横轴 `week`、纵轴 `index`；满 2 周起显示趋势，支持关键词勾选 |
| 二级（构成拆解） | `lnPublish`(0.4)、`lnLikes`(0.2)、`lnSaves`(0.2)、`lnComments`(0.2) | 堆叠面积或分组折线，解释「是讨论量上升，还是互动上升」驱动了指数变化 |
| 三级（原始量） | `publishCount`、`likes`、`saves`、`comments` | Tooltip 明细 / 数据表，供核对量级 |
| 质量指标 | `sampleSize`、`publishDays`、`publishWindow`、`ok`、`billing`、`capturedAt` | 样本可信度提示；`sampleSize` 明显低于 20 时提示首页样本偏短 |

### 4.2 建议图表面板

1. **周度热度趋势**：5 条关键词折线（可多选），同一坐标系展示各自走势；标注「仅供同词纵向比较，不做跨词排名」。
2. **指数构成拆解**：选中某一关键词后，展示四个加权 ln 分量随周变化（`0.4×lnPublish` 等）或堆叠占比，直观区分「发文驱动」与「互动驱动」。
3. **样本与数据完整性**：每周 `sampleSize` / `publishDays` / `ok` 状态，以及采集时间 `capturedAt` 与实际扣费 `billing`，避免把样本波动误读为热度变化。
4. **口径说明块**：完整展示 `formula`、`windowDays=30`、`sort=latest`、`note`，与 payload 保持一致。

### 4.3 读图纪律

- 同一关键词的 `index` 周环比变化才有意义；跨词绝对值不可比、不排名。
- 30 天滚动窗口意味着相邻两周样本高度重叠，指数变化是**平滑的趋势**而非单周突变；窗口边界移动带来的变化属正常口径行为。
- 观察到热度抬升只代表关注度上升，既非基本面变化，也非交易信号。

---

## 5. 文件与命令速查

| 项目 | 路径 / 命令 |
|---|---|
| 入口 CLI | `xhs-heat.ts` → `npm run xhs-heat`（抓取 + 重建）、`npm run xhs-heat:export`（离线重建） |
| 采集器 | `src/xhs-heat-fetch.ts` |
| 统计与快照 | `src/xhs-heat-store.ts`（`buildSnapshot` / `derivePoint` / `buildPayload`） |
| 参数与关键词 | `config.ts`（`XHS_*`） |
| 类型 | `src/types.ts`（`Xhs*`） |
| 原始快照 | `data/raw/xhs-heat/<yyyy-Www>.json`（gitignore） |
| 输出 payload | `output/Stock/xhs_heat.json` → `frontend/public/data/xhs_heat.json` |
| 校验器 | `node .workbuddy/skills/macro-data-analyzer/scripts/verify_xhs_heat.js` |
| 方法文档 | `.workbuddy/skills/macro-data-analyzer/SKILL.md` §2g、`references/data_contracts.md` |
| 周更调度 | 自动化 `0ffc0e61-f5cb-4132-8555-11a9105b0cc4`（周六 09:00，当前未纳入本步） |

---

## 6. 当前状态与后续扩展

- **当前状态**：代码与校验器就绪；`output/Stock/xhs_heat.json` 中 5 个关键词均为 `ok:false`、`points: []`，`updatedAt` 为 `1970-01-01T00:00:00.000Z`（尚未首采）。前端页面未实现。
- **启动条件**：注册并创建 Key → 设置 `DATAXAPI_API_KEY` → 运行 `npm run xhs-heat`（免费金 `$0.10` 仅够验证单关键词，完整 5 词周更需先充值）→ 运行 `verify_xhs_heat.js` → 将 `npm run xhs-heat` 与校验加入周六自动化 → 再做前端热度图。
- **可选扩展（独立成本与口径）**：若需评论正文/情绪分析，可新增 `xiaohongshu.notes.comments.list`（$0.02/篇），但需扩展 `XhsNote`/`XhsSnapshot` 字段与 `derivePoint` 逻辑，且不改变现有 `index` 公式，以免破坏与历史周的可比性。
