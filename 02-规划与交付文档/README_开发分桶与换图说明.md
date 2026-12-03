# 美团商品配图规则：拆桶与换图开发说明（v4）

## 1. 交付目标

将现有美团商品配图规则从：

- 25 个业务桶 + 1 个 `default` 兜底桶
- 共 26 条规则
- 共 921 个关键字

调整为：

- 37 个业务桶 + 1 个 `default` 兜底桶
- 共 38 条规则
- 关键字总量仍为 921，保留率必须为 100%

本目录的 `images/` 已包含全部 37 张业务配图，文件名与最终 `rule_key` 一一对应。

## 2. 输入与输出

- 输入规则：`线上美团规则_20261202.json`
- 目标输出：`线上美团规则_拆桶版_v4.json`
- 图片目录：`images/`
- `default` 规则不拆分、不换图、不修改现有 `image_urls`

目标 JSON 顶层建议保持现有字段，并在文件开头增加统计字段：

```json
{
  "original_rule_count": 26,
  "new_rule_count": 38,
  "total_keywords": 921,
  "keyword_retention_rate": "100%",
  "exported_at": "实际导出时间",
  "source": "原 source，可追加 split-v4 标记",
  "rule_count": 38,
  "rules": []
}
```

统计口径：`original_rule_count` 和 `new_rule_count` 均包含 `default`；业务桶数量为 25 → 37。

## 3. Rule 对象结构

每条规则必须包含以下字段：

```json
{
  "rule_key": "fried_chicken",
  "name": "炸鸡",
  "priority": 31,
  "keywords": [],
  "keyword_count": 0,
  "image_urls": ["上传后的 CDN URL"],
  "enabled": true,
  "is_fallback": false,
  "version": 2,
  "original_bucket": "burger_fried_chicken"
}
```

字段处理规则：

- `rule_key`、`name`、`priority`：按本文映射生成。
- `keywords`：从对应原桶中拆分；关键字原文不得改写、删除或漏掉。
- `keyword_count`：必须严格等于 `keywords.length`。
- `image_urls`：业务桶上传对应 PNG 后填写 CDN URL，建议每桶一个 URL：`["url"]`。
- `enabled`：从原桶继承。
- `is_fallback`：业务桶为 `false`；`default` 为 `true`。
- `version`：默认继承原桶；如果线上用该字段做缓存刷新，则按项目发布规范统一升级，`default` 不动。
- `original_bucket`：所有规则都填写来源原桶；未拆桶规则填写自身旧 `rule_key`，`default` 填写 `default`。

## 4. Priority 规则

数值越小，匹配优先级越高。商品名按 priority 从小到大匹配，命中后停止继续匹配。

例如：`coffee` 的 priority 为 10，包含“浓缩”的“浓缩美式”应先命中咖啡桶，不能被后续宽泛词抢走。

原桶拆成多个子桶时，在原 priority 基础上顺延；不得改变其他原桶的相对顺序。

## 5. 需要拆分的 11 个原桶

| 原桶 | 新 rule_key | 中文名 | priority | 核心判断词示例 | 配图文件 |
| --- | --- | --- | ---: | --- | --- |
| `burger_fried_chicken` | `burger` | 汉堡 | 30 | 汉堡、堡、芝士堡、鸡腿堡 | `images/burger-01.png` |
| `burger_fried_chicken` | `fried_chicken` | 炸鸡 | 31 | 炸鸡、鸡排、鸡翅、鸡腿、鸡块 | `images/fried_chicken-01.png` |
| `burger_fried_chicken` | `fries` | 薯条 | 32 | 薯条 | `images/fries-01.png` |
| `pizza_western` | `pizza` | 披萨 | 40 | 披萨、比萨 | `images/pizza-01.png` |
| `pizza_western` | `western` | 西餐意面牛排 | 41 | 牛排、意面、意大利面、西餐、焗饭 | `images/western-01.png` |
| `barbecue` | `bbq_skewer` | 烧烤烤串 | 70 | 烧烤、烤串、肉串、串烧 | `images/bbq_skewer-01.png` |
| `barbecue` | `roast_chicken` | 烤鸭烧鸡 | 71 | 烤鸭、烧鸭、烧鸡、窑鸡、烤鸡 | `images/roast_chicken-01.png` |
| `dumplings_wonton` | `dumpling` | 饺子 | 80 | 饺子、水饺、蒸饺、煎饺、锅贴 | `images/dumpling-01.png` |
| `dumplings_wonton` | `wonton` | 馄饨云吞 | 81 | 馄饨、云吞、抄手 | `images/wonton-01.png` |
| `porridge_breakfast` | `porridge` | 粥品 | 90 | 粥、稀饭 | `images/porridge-01.png` |
| `porridge_breakfast` | `breakfast_side` | 早餐 | 91 | 早餐、油条、豆浆、鸡蛋、早餐套餐 | `images/breakfast_side-01.png` |
| `bread_cake` | `bread_bakery` | 面包烘焙 | 110 | 面包、吐司、贝果、可颂、欧包、烘焙 | `images/bread_bakery-01.png` |
| `bread_cake` | `cake` | 蛋糕 | 111 | 蛋糕、慕斯、千层、奶油蛋糕 | `images/cake-01.png` |
| `dessert` | `sweet_soup` | 糖水甜品 | 120 | 糖水、西米露、双皮奶、烧仙草、甜品 | `images/sweet_soup-01.png` |
| `dessert` | `ice_dessert` | 冰品冰淇淋 | 121 | 冰淇淋、雪糕、圣代、冰品、刨冰、冰沙 | `images/ice_dessert-01.png` |
| `hotpot` | `hotpot_core` | 火锅串串 | 130 | 火锅、串串、涮锅、锅底 | `images/hotpot_core-01.png` |
| `hotpot` | `pot_stew` | 煲类鸡公煲 | 131 | 鸡公煲、肉蟹煲、牛蛙煲、砂锅、煲类 | `images/pot_stew-01.png` |
| `japanese_korean` | `japanese_korean` | 日韩料理 | 160 | 寿司、刺身、饭团、韩式、部队锅、日料 | `images/japanese_korean-01.png` |
| `japanese_korean` | `curry_rice` | 咖喱蛋包饭 | 161 | 咖喱、蛋包饭、咖喱饭 | `images/curry_rice-01.png` |
| `seafood_fish` | `grilled_fish` | 烤鱼 | 170 | 烤鱼、烤鱼柳、豆花烤鱼 | `images/grilled_fish-01.png` |
| `seafood_fish` | `seafood` | 海鲜 | 171 | 海鲜、虾、蟹、小龙虾、贝类 | `images/seafood-01.png` |
| `snacks_braised` | `braised_snacks` | 卤味 | 220 | 卤味、卤、鸭脖、鸭货、鸡爪、卤蛋 | `images/braised_snacks-01.png` |
| `snacks_braised` | `street_snacks` | 街头小吃 | 221 | 小吃、炸串、烤冷面、凉皮、饭团、肉片 | `images/street_snacks-01.png` |

### 多核心词和模糊关键字的处理

1. 每个原关键字作为一个完整字符串，只能迁移到对应原桶的某个子桶中，不能拆字符串。
2. 同时出现多个核心食物时，按商品名中最主要、最靠前或占比最高的食物归桶。
3. “套餐、双人餐、四件套、随心配”等没有明确食物的词，结合完整商品名中的主食物判断，不要单独新建套餐桶。
4. 完全无法判断的关键字，放入该原桶最宽泛的子桶，并单独记录人工复核清单；不得删除。
5. 不建议为了省事把同一个原关键字复制到多个子桶，否则总关键字数量和优先级行为会发生变化。

## 6. 保持原样的 14 个桶

这些桶不拆分，`rule_key`、`name`、`priority` 和关键字列表保持原样，只替换为交付配图，并增加 `original_bucket`。

| rule_key | 中文名 | priority | 配图文件 |
| --- | --- | ---: | --- |
| `coffee` | 咖啡 | 10 | `images/coffee-01.png` |
| `milk_tea` | 奶茶饮品 | 20 | `images/milk_tea-01.png` |
| `rice_noodles` | 米粉米线 | 50 | `images/rice_noodles-01.png` |
| `malatang` | 麻辣烫冒菜 | 60 | `images/malatang-01.png` |
| `light_meal_salad` | 轻食沙拉 | 100 | `images/light_meal_salad-01.png` |
| `sichuan_hunan` | 川湘菜 | 140 | `images/sichuan_hunan-01.png` |
| `cantonese` | 粤港菜 | 150 | `images/cantonese-01.png` |
| `soup_stew` | 汤煲炖品 | 180 | `images/soup_stew-01.png` |
| `home_stir_fry` | 家常现炒 | 190 | `images/home_stir_fry-01.png` |
| `rice_meals` | 盖饭快餐 | 200 | `images/rice_meals-01.png` |
| `noodles` | 面条 | 210 | `images/noodles-01.png` |
| `buns_pastries` | 包子饼类 | 230 | `images/buns_pastries-01.png` |
| `regional_food` | 地方菜 | 240 | `images/regional_food-01.png` |
| `fruit` | 水果果切 | 250 | `images/fruit-01.png` |

## 7. 最终规则顺序与完整图片映射

最终 `rules` 数组建议按 priority 从小到大排列，`default` 始终放在最后。

| 顺序 | rule_key | priority | original_bucket | 图片文件 |
| ---: | --- | ---: | --- | --- |
| 1 | `coffee` | 10 | `coffee` | `coffee-01.png` |
| 2 | `milk_tea` | 20 | `milk_tea` | `milk_tea-01.png` |
| 3 | `burger` | 30 | `burger_fried_chicken` | `burger-01.png` |
| 4 | `fried_chicken` | 31 | `burger_fried_chicken` | `fried_chicken-01.png` |
| 5 | `fries` | 32 | `burger_fried_chicken` | `fries-01.png` |
| 6 | `pizza` | 40 | `pizza_western` | `pizza-01.png` |
| 7 | `western` | 41 | `pizza_western` | `western-01.png` |
| 8 | `rice_noodles` | 50 | `rice_noodles` | `rice_noodles-01.png` |
| 9 | `malatang` | 60 | `malatang` | `malatang-01.png` |
| 10 | `bbq_skewer` | 70 | `barbecue` | `bbq_skewer-01.png` |
| 11 | `roast_chicken` | 71 | `barbecue` | `roast_chicken-01.png` |
| 12 | `dumpling` | 80 | `dumplings_wonton` | `dumpling-01.png` |
| 13 | `wonton` | 81 | `dumplings_wonton` | `wonton-01.png` |
| 14 | `porridge` | 90 | `porridge_breakfast` | `porridge-01.png` |
| 15 | `breakfast_side` | 91 | `porridge_breakfast` | `breakfast_side-01.png` |
| 16 | `light_meal_salad` | 100 | `light_meal_salad` | `light_meal_salad-01.png` |
| 17 | `bread_bakery` | 110 | `bread_cake` | `bread_bakery-01.png` |
| 18 | `cake` | 111 | `bread_cake` | `cake-01.png` |
| 19 | `sweet_soup` | 120 | `dessert` | `sweet_soup-01.png` |
| 20 | `ice_dessert` | 121 | `dessert` | `ice_dessert-01.png` |
| 21 | `hotpot_core` | 130 | `hotpot` | `hotpot_core-01.png` |
| 22 | `pot_stew` | 131 | `hotpot` | `pot_stew-01.png` |
| 23 | `sichuan_hunan` | 140 | `sichuan_hunan` | `sichuan_hunan-01.png` |
| 24 | `cantonese` | 150 | `cantonese` | `cantonese-01.png` |
| 25 | `japanese_korean` | 160 | `japanese_korean` | `japanese_korean-01.png` |
| 26 | `curry_rice` | 161 | `japanese_korean` | `curry_rice-01.png` |
| 27 | `grilled_fish` | 170 | `seafood_fish` | `grilled_fish-01.png` |
| 28 | `seafood` | 171 | `seafood_fish` | `seafood-01.png` |
| 29 | `soup_stew` | 180 | `soup_stew` | `soup_stew-01.png` |
| 30 | `home_stir_fry` | 190 | `home_stir_fry` | `home_stir_fry-01.png` |
| 31 | `rice_meals` | 200 | `rice_meals` | `rice_meals-01.png` |
| 32 | `noodles` | 210 | `noodles` | `noodles-01.png` |
| 33 | `braised_snacks` | 220 | `snacks_braised` | `braised_snacks-01.png` |
| 34 | `street_snacks` | 221 | `snacks_braised` | `street_snacks-01.png` |
| 35 | `buns_pastries` | 230 | `buns_pastries` | `buns_pastries-01.png` |
| 36 | `regional_food` | 240 | `regional_food` | `regional_food-01.png` |
| 37 | `fruit` | 250 | `fruit` | `fruit-01.png` |
| 38 | `default` | 2147483647 | `default` | 保留原 `image_urls` |

## 8. 图片上传和 JSON 替换

1. 将 `images/` 中 37 张 PNG 上传到正式 CDN 或项目静态资源目录。
2. 图片文件均为 640×640 PNG，并带透明通道；上传链路不得转成不支持透明背景的 JPEG。
3. 每个业务桶用同名文件对应的线上地址替换 `image_urls`。
4. 拆分后的子桶不得继续使用原混合桶的旧图片 URL。
5. `default.image_urls` 原样保留。
6. 如果 CDN 有缓存，建议使用新的路径或内容哈希，不要用旧 URL 覆盖内容后依赖缓存自然刷新。

示例：

```json
{
  "rule_key": "burger",
  "image_urls": [
    "https://cdn.example.com/meituan/split-v4/burger-01.png"
  ]
}
```

## 9. 必须执行的自动校验

发布前至少执行以下断言：

```text
1. 原规则数量 = 26
2. 新规则数量 = 38
3. 新业务桶数量 = 37
4. default 数量 = 1，且内容除 original_bucket 外保持不变
5. 所有 rule_key 唯一
6. 所有业务桶 priority 唯一，按数值升序匹配
7. 每条规则 keyword_count === keywords.length
8. 新规则全部关键字数量之和 = 921
9. 原、新关键字按“多重集合”比较完全相同
10. keyword_retention_rate = 100%
11. 所有业务桶 image_urls 至少有 1 个可访问 URL
12. 37 个业务 rule_key 与 images 目录的 37 个文件名一一对应
```

关键字必须按多重集合比较，而不是只转成 Set。这样即使原数据中存在同名关键字，也能校验每一次出现都被保留。

伪代码：

```js
const oldKeywords = oldRules.flatMap(rule => rule.keywords).sort();
const newKeywords = newRules.flatMap(rule => rule.keywords).sort();

assert(oldRules.length === 26);
assert(newRules.length === 38);
assert(new Set(newRules.map(rule => rule.rule_key)).size === 38);
assert(newRules.filter(rule => rule.is_fallback).length === 1);
assert(newKeywords.length === 921);
assert(JSON.stringify(oldKeywords) === JSON.stringify(newKeywords));

for (const rule of newRules) {
  assert(rule.keyword_count === rule.keywords.length);
}
```

## 10. 上线前人工验收

- [ ] 用“浓缩美式”确认优先命中 `coffee`。
- [ ] 用汉堡、炸鸡、薯条商品名分别确认命中三个不同桶。
- [ ] 用饺子和馄饨分别确认命中 `dumpling`、`wonton`。
- [ ] 用面包和蛋糕分别确认命中 `bread_bakery`、`cake`。
- [ ] 用甜品糖水和冰淇淋分别确认命中 `sweet_soup`、`ice_dessert`。
- [ ] 用烤鱼和海鲜分别确认命中 `grilled_fish`、`seafood`。
- [ ] 用卤味和街头小吃分别确认命中 `braised_snacks`、`street_snacks`。
- [ ] 随机抽查原 921 个关键字，确认没有掉到 `default`。
- [ ] 图片与桶语义一致，没有继续出现“一张图同时表现多个核心品类”的问题。
- [ ] 图片透明背景、清晰度和 CDN 返回类型正常。

## 11. 交付完成标准

同时满足以下条件才算完成：

- 规则文件成功生成并通过全部自动校验。
- 37 个业务桶均已配置对应新图片 URL。
- `default` 保持原样。
- 921 个关键字 100% 保留。
- 线上或预发布环境完成典型商品名命中测试。

