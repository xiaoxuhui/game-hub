"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.campaignTopics = void 0;
exports.campaignTopicFor = campaignTopicFor;
exports.orderCampaignLevels = orderCampaignLevels;
const campaign_order_1 = require("./campaign-order.cjs");
// Chapters label continuous ranges of the historical route; they never sort it.
const chapterBoundaries = [
    ["tape-basics", "读写、移动与计数入门", "unary-decrement"],
    ["binary-basics", "符号改写、位权与回头扫描", "turn-back"],
    ["carry-borrow", "进位、借位与二进制加一", "binary-increment"],
    ["function-intro", "函数入门与控制流程", "function-ret"],
    ["arithmetic-intro", "加法与乘法入门", "multiply-as-addition"],
    ["function-basics", "函数调用与组合练习", "example-functionComposition"],
    ["function-flow", "函数返回、公开状态与续行", "example-functionMixedContinue"],
    ["symbols-parameters", "默认值、参数、通配与调用路径", "example-functionNestedNames"],
    ["state-decisions", "状态记忆与条件判断", "unary-parity"],
    ["arithmetic-copy", "抵消、重复相加与复制", "unary-times-three"],
    ["binary-arithmetic", "二进制整理与四则运算", "binary-division"],
    ["challenge-integration", "函数、判断与除法综合练习", "example-unaryDivide"],
    ["advanced-counting", "补码与翻倍", "unary-double"],
    ["powers", "乘方、高阶运算与二进制对数", "binary-logarithm"],
    ["inverse-operations", "整数开根与对数", "unary-integer-log"],
    ["language-machines", "λ 归约与 BF 解释", "example-brainfuck"],
    ["advanced-inverses", "高阶整数逆运算", "example-unaryPentaLog"],
    ["conjectures", "猜想的给定输入验证", "example-collatz"],
    ["sequences", "无限十进制数列生成", "example-fibonacciDecimal"],
    ["universal-machine", "通用图灵机", "example-universal"],
];
let chapterStart = 0;
exports.campaignTopics = chapterBoundaries.map(([id, title, lastLevel]) => {
    const end = campaign_order_1.campaignLevelOrder.indexOf(lastLevel) + 1;
    if (end <= chapterStart)
        throw new Error(`章节边界顺序错误：${id}`);
    const start = chapterStart;
    chapterStart = end;
    return { id, title, description: `第 ${start + 1}～${end} 关 · 按原顺序学习`, levelIds: campaign_order_1.campaignLevelOrder.slice(start, end) };
});
if (chapterStart !== campaign_order_1.campaignLevelOrder.length)
    throw new Error("章节未覆盖完整学习路线。");
const topicByLevel = new Map();
for (const topic of exports.campaignTopics)
    for (const id of topic.levelIds) {
        if (topicByLevel.has(id))
            throw new Error(`关卡重复分类：${id}`);
        topicByLevel.set(id, topic);
    }
function campaignTopicFor(level) {
    const topic = topicByLevel.get(level.id);
    if (!topic)
        throw new Error(`关卡缺少章节：${level.id}`);
    return topic;
}
/** Order comes from the historical route, independently of chapter labels. */
function orderCampaignLevels(levels) {
    const byId = new Map(levels.map(level => [level.id, level]));
    if (byId.size !== levels.length)
        throw new Error("学习路线中存在重复关卡。");
    const known = new Set(campaign_order_1.campaignLevelOrder);
    for (const level of levels)
        if (!known.has(level.id))
            throw new Error(`关卡尚未安排学习位置：${level.id}`);
    return campaign_order_1.campaignLevelOrder.map(id => byId.get(id)).filter((level) => level !== undefined);
}
