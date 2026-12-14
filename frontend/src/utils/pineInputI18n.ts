import type { PineInputMeta } from "../types/market";

interface LocalizedInputEntry {
  label: string;
  tooltip: string;
}

const SCRIPT_TITLE_ZH_MAP: Record<string, string> = {
  "apex signal matrix pro": "ASM Pro 交易信号矩阵",
  "asm pro": "ASM Pro 交易信号矩阵",
  "gex option walls": "GEX 期权 Gamma 墙",
  gex: "GEX 期权 Gamma 墙",
};

const GROUP_ZH_MAP: Record<string, string> = {
  engine: "核心引擎（基础周期）",
  "signal thresholds": "信号门槛（打分开关）",
  filters: "过滤条件（防假信号）",
  "risk model": "风控与止盈止损",
  "scoring weights": "打分权重（5大维度）",
  zones: "支撑与压力区",
  visual: "图表画面显示",
  dashboard: "仪表盘面板",
  alerts: "消息提醒",
};

// [normalizedTitleKey, varId, 中文标签, 中文说明]
const INPUT_DEFS: Array<[string, string, string, string]> = [
  ["core lookback", "inputLookback", "核心回看根数", "打分时往回参考多少根 K 线。数值越大打分越稳、反应越慢；数值越小反应越灵敏。"],
  ["swing confirmation length", "inputSwingLen", "高低点确认根数", "左右各数几根 K 线来确认一个波峰或波谷。数值越大，只认更明显的大拐点。"],
  ["atr length", "inputATRLen", "波动幅度统计周期", "计算最近多少根 K 线的平均涨跌振幅，用来自动决定止损线该放多宽、提示牌该离 K 线多远。"],
  ["fast ema", "inputEMAFast", "短期均线（快线）", "蓝色快线使用的 K 线根数，紧贴当前价格变化，用来判断短期是不是刚转强或转弱。"],
  ["mid ema", "inputEMAMid", "中期均线（中线）", "橙色中线使用的 K 线根数，用来和快线组成彩带，判断波段整体走势。"],
  ["slow ema", "inputEMASlow", "长期均线（慢线）", "灰色慢线使用的 K 线根数（牛熊分界线），价格在它上面说明大趋势偏多，在下面偏空。"],
  ["adx length", "inputADXLen", "趋势强弱统计周期", "用来分辨现在是“单边猛涨/猛跌”还是“原地来回晃荡”的统计周期，默认 14 即可。"],
  ["score smoothing", "inputSmooth", "打分平滑系数", "把打分曲线磨平一点，减少分数一惊一乍来回跳。1 表示完全不平滑，数值越大越稳。"],
  ["entry threshold", "inputEntryThreshold", "普通买卖门槛分", "多空得分达到多少分（0-100）才弹出买入/卖出信号。调高会变保守、少出手；调低提示更频繁。"],
  ["strong entry threshold", "inputStrongThreshold", "强信号门槛分", "得分高于这个分数会显示加号强信号（BUY+ / SELL+），表示多个条件同时站在一边。"],
  ["exit threshold", "inputExitThreshold", "平仓离场门槛分", "持仓方向得分跌破这个分数时，系统提示该考虑落袋或撤退（EXIT）。"],
  ["bias edge", "inputBiasEdge", "多空领先分差", "看涨分与看跌分至少拉开多少分，面板才算“明确偏多”或“明确偏空”，分差太小就显示观望。"],
  ["signal cooldown (bars)", "inputCooldown", "信号冷却间隔（K 线数）", "刚弹出一次买卖提示后，至少隔几根 K 线才允许再提示下一次，避免同一波行情反复弹牌子。"],
  ["use higher-timeframe alignment", "inputUseHTF", "顺大周期方向才提示", "开启后，会先看更大时间周期是不是同方向，不逆着大趋势发信号，减少被洗盘。"],
  ["higher-timeframe", "inputHTF", "参考的大周期", "上方开关开启时，用来判断大方向的周期（默认 240 表示 4 小时图）。"],
  ["avoid choppy regime", "inputAvoidChop", "横盘震荡时不出信号", "开启后，行情上下拉锯没方向时主动按住不提示，避免来回挨打。"],
  ["use session filter", "inputUseSessionFilter", "只看指定交易时段", "开启后，只在下面填写的时间窗口内才触发买卖信号，冷清时段自动屏蔽。"],
  ["allowed session", "inputSession", "允许提示的时间段", "填写允许发信号的时间区间（格式如 0700-1700），仅在开启时段过滤时生效。"],
  ["minimum r:r", "inputMinRR", "最低盈亏比要求", "潜在赚的钱至少是潜在亏的钱的几倍才肯出手。默认 1.2 表示起码“亏 1 块有机会赚 1.2 块”。"],
  ["base stop atr", "inputStopATR", "基础止损宽容度", "止损线设在多远位置（按平均波动幅度的倍数算）。数值大不容易被正常抖动扫掉，但单笔风险也更大。"],
  ["trail atr", "inputTrailATR", "移动保本止损距离", "价格往赚钱方向走后，黄色跟踪止损线离价格有多远。设太近容易过早平仓，设太远回吐利润多。"],
  ["trail lookback", "inputTrailLookback", "移动止损参考根数", "黄色跟踪止损线参考最近几根 K 线的高低点来上移或下移，跟着行情保护利润。"],
  ["tp1 r multiple", "inputRR1", "第一目标止盈倍数", "第一条绿色止盈线设在多少倍止损距离处（默认 1 倍：冒 1 块风险先看赚 1 块）。"],
  ["tp2 r multiple", "inputRR2", "第二目标止盈倍数", "第二条绿色主要止盈线设在多少倍止损距离处（默认 2 倍：赚够 2 倍风险）。"],
  ["tp3 r multiple", "inputRR3", "第三目标止盈倍数", "第三条绿色远期止盈线设在多少倍止损距离处（默认 3 倍：大行情博取 3 倍收益）。"],
  ["clear trade map on exit", "inputResetPlanOnExit", "平仓后自动清除旧交易线", "强烈建议开启：老单子结束后立即擦掉入场/止损/止盈横线，避免旧价格把当前 K 线压扁。"],
  ["trend", "inputWeightTrend", "趋势方向权重", "均线排列和趋势强度在总打分里占多大比重（0 到 1 之间，5 项合计通常约等于 1）。"],
  ["momentum", "inputWeightMomentum", "涨跌冲劲权重", "价格上涨/下跌加速度和动能指标在总打分里占多大比重。"],
  ["structure", "inputWeightStructure", "价格形态结构权重", "波峰波谷突破与支撑压力结构在总打分里占多大比重。"],
  ["participation", "inputWeightParticipation", "成交量活跃度权重", "成交量是否放大配合在总打分里占多大比重。"],
  ["risk/reward", "inputWeightRisk", "盈亏比划算度权重", "当前位置出手赚赔比划不划算在总打分里占多大比重。"],
  ["show demand/supply zones", "inputShowZones", "显示支撑区与压力区", "在图上画出下方绿色支撑带（容易止跌反弹）和上方红色压力带（容易遇阻回落）。"],
  ["zone memory", "inputZoneDepth", "支撑压力记忆数量", "最多记住历史上多少个高低拐点来凑出支撑区和压力区。"],
  ["zone width (atr)", "inputZoneWidthATR", "支撑压力区厚度", "绿带/红带上下有多厚（按平均波动幅度算），画出来方便看清大概区间。"],
  ["show liquidity sweep marks", "inputShowSweepMarks", "显示假突破扫损圆点", "价格瞬间刺破高低点又迅速拉回时，在 K 线上下方标出一个橙色“S”小圆点提醒。"],
  ["show ema ribbon", "inputShowRibbon", "显示均线彩带", "是否在 K 线上叠加快线、中线、慢线及中间半透明多空彩带。"],
  ["show trade map", "inputShowTradeMap", "显示交易计划线", "是否在图上画出蓝线入场价、红线止损价、绿线止盈目标和黄色移动保护线。"],
  ["color candles by bias", "inputShowBarColor", "按多空偏向给 K 线上色", "开启后，市场偏多时 K 线染青绿、偏空时染粉红；关闭则恢复普通红绿 K 线。"],
  ["show bias background", "inputShowBackground", "显示多空背景底色", "是否在图背景铺上一层淡淡的绿/红底色表示当前整体氛围，觉得太花可以关掉。"],
  ["show marker shapes", "inputShowSignalMarkers", "显示简洁信号箭头", "在信号 K 线旁边画上箭头、叉号等简洁小图形。"],
  ["show detailed signal tags", "inputShowSignalTags", "显示详细买卖文字气泡", "在 K 线旁边挂出写着买入/卖出概率和盈亏比的文字气泡，觉得画面太乱可以关掉。"],
  ["show dashboard", "inputShowDashboard", "显示状态仪表盘", "总开关：控制右上角体检表和图上浮动小黑盒要不要显示。"],
  ["dashboard mode", "inputDashMode", "仪表盘显示方式", "选择只显示固定角落表格、只显示跟随 K 线的浮动小盒，还是两者一起显示。"],
  ["position", "inputDashPosition", "仪表盘停靠位置", "固定体检表停靠在图表的哪个角落（如右上角、左上角、右下角等）。"],
  ["text size", "inputDashSize", "仪表盘文字大小", "调整仪表盘表格和浮动小盒里的字体大小。"],
  ["hud bar offset", "inputHudBarsOffset", "浮动标签右移距离", "跟随最后一根 K 线的浮动小黑盒向右多挪几根空位，避免挡住最新价格。"],
  ["entry alerts", "inputAlertEntries", "普通买卖信号提醒", "达到普通买卖门槛时是否允许触发 TradingView 风格提醒条件。"],
  ["strong signal alerts", "inputAlertStrong", "强信号提醒", "达到加号强信号（BUY+ / SELL+）时是否允许触发提醒条件。"],
  ["exit alerts", "inputAlertExits", "平仓离场提醒", "出现平仓离场提示（EXIT）时是否允许触发提醒条件。"],
  ["sweep alerts", "inputAlertSweeps", "假突破扫损提醒", "出现“S”扫损圆点时是否允许触发提醒条件。"],
];

const INPUT_ZH_BY_KEY: Record<string, LocalizedInputEntry> = {};
const INPUT_ZH_BY_VAR_ID: Record<string, LocalizedInputEntry> = {};
for (const [key, varId, label, tooltip] of INPUT_DEFS) {
  const entry = { label, tooltip };
  INPUT_ZH_BY_KEY[key] = entry;
  INPUT_ZH_BY_VAR_ID[varId] = entry;
}

const OPTION_ZH_MAP: Record<string, string> = {
  "chart anchored": "跟随 K 线浮动", "fixed table": "固定角落表格", both: "两者同时显示",
  "top right": "右上角", "top left": "左上角", "bottom right": "右下角", "bottom left": "左下角",
  "middle right": "右侧居中", "middle left": "左侧居中", tiny: "极小", small: "小", normal: "标准", large: "大",
};

const normKey = (raw?: string) => String(raw || "").trim().replace(/\s+/g, " ").toLowerCase();

export const localizePineScriptTitle = (title: string) => SCRIPT_TITLE_ZH_MAP[normKey(title)] ?? title;
export const localizePineGroup = (group: string) => GROUP_ZH_MAP[normKey(group)] ?? group;
export const localizePineOption = (option: string | number) => OPTION_ZH_MAP[normKey(String(option))] ?? String(option);

export function localizePineInput(meta: Pick<PineInputMeta, "title" | "name" | "varId" | "tooltip">): { label: string; tooltip?: string } {
  return (
    INPUT_ZH_BY_KEY[normKey(meta.title)] ||
    INPUT_ZH_BY_KEY[normKey(meta.name)] ||
    (meta.varId ? INPUT_ZH_BY_VAR_ID[meta.varId] : undefined) || {
      label: meta.title || meta.name,
      tooltip: meta.tooltip,
    }
  );
}
