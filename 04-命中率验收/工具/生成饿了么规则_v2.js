const fs = require("fs");
const path = require("path");

const projectRoot = path.resolve(__dirname, "..", "..");
const configDir = path.join(projectRoot, "01-规则配置");
const sourcePath = path.join(configDir, "饿了么规则_v1.json");
const outputPath = path.join(configDir, "饿了么规则_v2.json");
const htmlPath = path.join(projectRoot, "04-命中率验收", "外卖商品命中率验收.html");

const config = JSON.parse(fs.readFileSync(sourcePath, "utf8"));
const rule = key => {
  const found = config.rules.find(item => item.rule_key === key);
  if (!found) throw new Error(`未找到规则桶：${key}`);
  return found;
};
const removeKeywords = (key, words) => {
  const blocked = new Set(words);
  rule(key).keywords = rule(key).keywords.filter(word => !blocked.has(word));
};
const addKeywords = (key, words) => {
  rule(key).keywords = [...new Set([...rule(key).keywords, ...words])];
};

config.source = "饿了么规则_v1.json + 2026-12-03 商品名/配图语义审计";
config.design = "Layer1垃圾过滤 + Layer2明确语义覆盖(杨枝甘露) + Layer3按priority商品名关键字匹配 + default；取消包装饮料强制归奶茶";
config.rule_version = 2;
config.created = "2026-12-03";
config.audit_summary = {
  goal: "优先保证商品语义与37张配图一致，不以宽泛词虚增命中率",
  requested_fixes: [
    "中杯/大杯/双杯/X杯装归奶茶饮品",
    "面筋/豆奶/可乐/功能饮料/面纸/饮料不再作为命中词",
    "所有含件套的关键词移除",
    "杨枝甘露归奶茶饮品",
    "茶叶蛋从粥品移到早餐"
  ]
};

config.layer1.hard_garbage_words = ["面纸", "抽纸", "卫生纸", "餐巾纸", "纸抽"];
config.drink_force_milk_tea = ["杨枝甘露"];
config.milk_tea_spec_keywords = ["中杯", "大杯", "双杯", "杯装"];
config.milk_tea_spec_exclude_words = ["方便面", "泡面", "杯面", "速食面", "面筋", "豆奶", "可乐", "功能饮料", "面纸"];

const exactBlocked = new Set(["面筋", "豆奶", "可乐", "功能饮料", "面纸", "饮料"]);
for (const item of config.rules) {
  item.keywords = (item.keywords || []).filter(keyword => !exactBlocked.has(keyword) && !keyword.includes("件套"));
}

// 奶茶与咖啡：杯型词只用于饿了么；咖啡仍以更高 priority 优先。
removeKeywords("coffee", ["生椰", "冷萃"]);
removeKeywords("milk_tea", ["现磨豆浆", "热饮", "冷饮", "气泡水", "无糖饮料", "碳酸饮料", "瓶装饮料", "雪王大圣代"]);
addKeywords("milk_tea", ["杨枝甘露", "中杯", "大杯", "双杯", "杯装"]);

// 薯条桶只保留薯条语义，鸡块类迁回炸鸡，酱料与泛“随心拼”不再命中薯条图。
removeKeywords("fries", ["甜辣酱", "番茄酱", "黄芥末酱", "糖醋酱", "麦乐鸡", "上校鸡块", "黄金鸡块", "鸡米花", "随心拼"]);
addKeywords("fried_chicken", ["麦乐鸡", "上校鸡块", "黄金鸡块", "鸡米花"]);

// 烤鸭、整鸡、窑鸡从烤串/街头小吃迁移到烤鸭烧鸡图。
const barbecueMoves = rule("bbq_skewer").keywords.filter(keyword =>
  keyword.includes("烤鸭") || ["烤鸡", "烤鸡腿", "烤鸡架"].includes(keyword)
);
removeKeywords("bbq_skewer", barbecueMoves);
addKeywords("roast_chicken", [...barbecueMoves, "窑鸡"]);
const streetMoves = rule("street_snacks").keywords.filter(keyword => keyword.includes("窑鸡") || keyword === "藤椒半边鸡");
removeKeywords("street_snacks", streetMoves);
addKeywords("roast_chicken", streetMoves);

// 用户明确指出的跨桶纠正。
removeKeywords("sweet_soup", ["杨枝甘露"]);
removeKeywords("cantonese", ["杨枝甘露"]);
removeKeywords("porridge", ["茶叶蛋"]);
addKeywords("breakfast_side", ["茶叶蛋"]);
addKeywords("ice_dessert", ["雪王大圣代"]);

// “面”会误抓面筋、面纸等非面条商品，保留面条/拉面/拌面等明确词。
removeKeywords("noodles", ["面"]);

for (const item of config.rules) {
  item.keywords = [...new Set(item.keywords || [])];
  item.keyword_count = item.keywords.length;
  item.version = 2;
}
config.total_keywords = config.rules.reduce((sum, item) => sum + item.keyword_count, 0);

fs.writeFileSync(outputPath, JSON.stringify(config, null, 2) + "\n", "utf8");

let html = fs.readFileSync(htmlPath, "utf8");
const startMarker = "    const ELEME_CONFIG = ";
const start = html.indexOf(startMarker);
const end = html.indexOf(";\n\n    const IMAGE_ROOT", start);
if (start < 0 || end < 0) throw new Error("验收页中未找到 ELEME_CONFIG 数据块");
html = html.slice(0, start) + startMarker + JSON.stringify(config) + html.slice(end);
fs.writeFileSync(htmlPath, html, "utf8");

console.log(JSON.stringify({ outputPath, htmlPath, totalKeywords: config.total_keywords, rules: config.rules.length }, null, 2));
