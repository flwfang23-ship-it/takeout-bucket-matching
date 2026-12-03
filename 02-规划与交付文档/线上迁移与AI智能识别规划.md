# 外卖商品桶 · 线上迁移与 AI 智能识别实施规划

**版本**：v1.0
**日期**：2026-12-03
**作者**：产品侧
**目标读者**：后端开发

---

## 一、背景

线上当前跑的是老规则：饿了么纯类目匹配（商家自填类目不可靠）、美团 25 桶。误匹配率约 1%，兜底桶占比约 30%。

新规则 v2 已产出（见本目录下的 `饿了么规则_v2.json` / `线上美团规则_拆桶版_v2.json`）：
- **39 桶**：37 业务 + non_food（priority=0，垃圾前置过滤）+ soft_drink（priority=15，纯饮料桶）+ default（兜底）
- **1,469 关键字**（美团 921 + 饿了么扩展 548）
- **命中率**：饿了么从 ~70% → ~91%

本文档描述如何把这套新规则落到线上，并通过 AI 实现兜底/垃圾桶商品的自动归类。

---

## 二、实施步骤

### Step 1：清理线上旧桶配置

**目标**：让线上不再跑老规则。

| 清理项 | 说明 |
|--------|------|
| 老规则表/配置（25 桶） | 标记废弃或直接删除 |
| 饿了么老的纯类目匹配逻辑 | 下线，不再执行 |
| 老桶的 image_url 引用 | 清理（避免 404） |

**保留**：default 兜底桶的灰色占位图（兜底时仍需展示）。

---

### Step 2：导入新桶数据 + 配图

#### 2.1 桶定义导入

**数据源**：

- 美团侧：`线上美团规则_拆桶版_v2.json`
- 饿了么侧：`饿了么规则_v2.json`

**存储方式**（二选一）：
- **A. JSON 配置文件**：代码仓库内放一份 `bucket_rules_v2.json`，代码启动时加载（简单，适合桶数稳定阶段）
- **B. MySQL 表**：`bucket_rules` 表，字段见下表（灵活，适合后续运营手动调桶）

**推荐表结构**（方案 B）：

```sql
CREATE TABLE bucket_rules (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  platform ENUM('meituan','eleme') NOT NULL,  -- 平台
  rule_key VARCHAR(64) NOT NULL,               -- 桶唯一标识（milk_tea / non_food / soft_drink / default...）
  rule_name VARCHAR(32) NOT NULL,               -- 桶中文名（奶茶饮品 / 非食物/日用百货...）
  priority INT NOT NULL DEFAULT 999,            -- 优先级（0=最优先，数字越小越先匹配）
  keywords JSON NOT NULL,                       -- 关键字数组
  image_url VARCHAR(512),                       -- 桶配图 CDN 地址
  is_fallback TINYINT DEFAULT 0,                -- 1=兜底桶，0=业务桶
  enabled TINYINT DEFAULT 1,                    -- 1=启用，0=停用
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY idx_platform_key (platform, rule_key)
);
```

**39 桶 priority 顺序**：

```
0    non_food     → 垃圾/非食物（纸巾/餐具/药膏/日用品...）
10   coffee       → 咖啡
15   soft_drink   → 纯饮料（可乐/雪碧/红牛/矿泉水/加多宝...）
20   milk_tea     → 奶茶店现做（杨枝甘露/班戟/千层/果茶...）
30   burger       → 汉堡
40   fried_chicken→ 炸鸡
50   rice_meals   → 盖饭快餐
60   rice_noodles → 米粉米线
...（其余业务桶按 v2 JSON priority 依次）
```

#### 2.2 配图导入

**图片清单**（40 张）：

| 桶 | 来源 | CDN 路径示例 |
|----|------|-------------|
| 37 个业务桶 | 已有（美团拆桶版 v4 配图） | `https://cdn.example.com/buckets/{rule_key}_01.png` |
| non_food | 产品提供的黄色外卖袋图 | `https://cdn.example.com/buckets/non_food_01.png` |
| soft_drink | 产品提供的瓶装饮料桶图 | `https://cdn.example.com/buckets/soft_drink_01.png` |
| default | 已有的灰色占位图 | `https://cdn.example.com/buckets/default_01.png` |

**美团侧商品图返回"无"**——美团商品不走 OCR 识图流程，群文案里商品图字段填 `无`。

---

### Step 3：AI 智能识别（定时任务）

#### 3.1 触发时间

| 项目 | 值 |
|------|-----|
| 执行时段 | **早上 09:00 ~ 晚上 19:00** |
| 执行频率 | 每小时 1 次，**共 11 次**（09:00 / 10:00 / ... / 19:00） |
| 跳过时段 | 20:00 ~ 次日 08:00（不执行） |

#### 3.2 扫描范围

**每次扫描对象**：

1. 过去 **1 小时内**新入库的订单商品
2. 当前命中 **default 兜底桶** 或 **non_food 桶** 的商品（这两个桶意味着"没被业务桶精准接住"）

**幂等性规则**（重要）：

> 任何被 AI 识别过的商品（无论结果是"建议归入业务桶"还是"建议保留原样"），**下一次及后续 AI 执行时不再扫描**。
>
> 实现方式：一张 `ai_review_log` 表记录所有 AI 处理过的商品 ID，扫描时 LEFT JOIN 排除。

#### 3.3 AI 输入

**Prompt 内容**：

```
你是外卖商品分类专家。根据以下 39 个桶的定义，判断下方每个商品应该归入哪个桶。
如果商品是真正的非食物/日用品/奇怪商品，输出 "保留"。

桶列表（rule_key: 桶名 - 核心关键字）：
- non_food: 非食物/日用百货 - 纸巾/餐具/药膏/避孕套/电热毯...（priority=0，垃圾前置）
- coffee: 咖啡 - 美式/拿铁/卡布奇诺...
- soft_drink: 饮料/瓶装饮品 - 可乐/雪碧/矿泉水/红牛/加多宝...（priority=15，纯饮料）
- milk_tea: 奶茶饮品 - 杨枝甘露/班戟/千层/果茶...
- burger: 汉堡 - 汉堡/巨无霸...
- fried_chicken: 炸鸡 - 炸鸡/鸡米花...
...（39 桶完整列表）

待分类商品（每行：商品ID | 平台 | 商品名）：
10086 | eleme | 可口可乐330ml × 2
10087 | meituan | 红牛能量饮料
10088 | eleme | 感冒灵颗粒 × 2
...

请按以下格式输出 JSON：
[
  {"product_id": 10086, "action": "move", "target_bucket": "soft_drink", "reason": "纯碳酸饮料，瓶装"},
  {"product_id": 10087, "action": "move", "target_bucket": "soft_drink", "reason": "功能性饮料"},
  {"product_id": 10088, "action": "keep", "reason": "药品，属于非食物"}
]

规则：
1. soft_drink（饮料桶）只接纯饮料（可乐/雪碧/矿泉水/红牛），奶茶店现做饮品归 milk_tea
2. 药品/日用品/保健品归 non_food 或 default，action=keep
3. 不确定时，action=keep，不要硬塞
```

#### 3.4 AI 输出处理

```
AI 返回 JSON
    ↓
解析 action=move 的建议
    ↓
写入 ai_review_suggestions 表（待人工审核）
    ↓
本次识别完成，触发群推送（Step 4）
```

**AI 结果不直接改线上规则**。运营/产品人工审核后，决定是否把新发现的关键字加进 bucket_rules 表。

#### 3.5 数据表设计

```sql
-- AI 识别日志（幂等性：已识别过的不再扫描）
CREATE TABLE ai_review_log (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  product_id BIGINT NOT NULL,
  platform ENUM('meituan','eleme') NOT NULL,
  product_name VARCHAR(256) NOT NULL,
  ai_action ENUM('move','keep') NOT NULL,     -- AI 判断
  ai_target_bucket VARCHAR(64),                -- move 时的目标桶
  ai_reason VARCHAR(256),                      -- AI 理由
  batch_id VARCHAR(32) NOT NULL,               -- 批次ID，如 202612031400
  reviewed TINYINT DEFAULT 0,                  -- 运营是否已审核
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY idx_product (product_id)
);
```

---

### Step 4：群推送

#### 4.1 推送时机

每小时 AI 执行完成后（09:00 ~ 19:00 共 11 次），自动推送到指定飞书群/钉钉群。

#### 4.2 文案模板（最终版）

```
🍱 外卖商品桶 · AI 智能识别（{YYYY-MM-DD HH:mm}）

⏰ 扫描周期：{上一个小时 HH:mm} ~ {当前 HH:mm}
📊 本小时扫描：{X} 条
   ├─ default 兜底桶：{a} 条
   └─ non_food 桶：{b} 条
✅ AI 建议归入业务桶：{m} 条
⚠️  AI 建议保留原样：{k} 条

━━━━ 建议归入业务桶（{m}）━━━━

{idx}. 【{平台}】{商品名}
   📦 商品图：{图片URL 或 "无"（美团侧）}
   🎯 建议桶：{桶名}（{rule_key}）
   🖼️ 桶图：{桶配图 CDN URL}
   💬 AI 理由：{reason}

（...依次列出全部 m 条）

━━━━ 建议保留原样（{k}）━━━━

• 【{平台}】{商品名} → 继续 {non_food / default} ✅
  📦 {图片URL 或 "无"}  🖼️ {桶配图 CDN URL}

（建议保留原样的只列 Top 5 最值得注意的，避免过长）

━━━━ 操作入口 ━━━━
👉 批量审核（本次批次）：https://review.example.com/batch?task={batch_id}
👉 历史记录：https://review.example.com/history

💡 以上为 AI 自动识别结果，最终加桶需运营手动确认
```

#### 4.3 群文案示例（渲染后效果）

```
🍱 外卖商品桶 · AI 智能识别（2026-12-03 14:00）

⏰ 扫描周期：13:00 ~ 14:00
📊 本小时扫描：42 条
   ├─ default 兜底桶：36 条
   └─ non_food 桶：6 条
✅ AI 建议归入业务桶：14 条
⚠️  AI 建议保留原样：28 条

━━━━ 建议归入业务桶（14）━━━━

1. 【饿了么】可口可乐330ml × 2
   📦 商品图：https://img-c.eleme.com/xxx.jpg
   🎯 建议桶：饮料/瓶装饮品（soft_drink）
   🖼️ 桶图：https://cdn.example.com/buckets/soft_drink_01.png
   💬 AI 理由：纯碳酸饮料，瓶装，归饮料桶更准确

2. 【美团】红牛能量饮料
   📦 商品图：无
   🎯 建议桶：饮料/瓶装饮品（soft_drink）
   🖼️ 桶图：https://cdn.example.com/buckets/soft_drink_01.png
   💬 AI 理由：功能性饮料，已有 soft_drink 桶覆盖

3. 【饿了么】冰红茶500ml × 3
   📦 商品图：https://img-c.eleme.com/yyy.jpg
   🎯 建议桶：饮料/瓶装饮品（soft_drink）
   🖼️ 桶图：https://cdn.example.com/buckets/soft_drink_01.png
   💬 AI 理由：瓶装茶饮料，非奶茶店现做

4. 【美团】原味手抓饼 × 2
   📦 商品图：无
   🎯 建议桶：包子饼类（buns_pastries）
   🖼️ 桶图：https://cdn.example.com/buckets/buns_pastries_01.png
   💬 AI 理由：预烙半成品饼皮，和包子饼类同属方便面点

━━━━ 建议保留原样（Top 5 / 28）━━━━

• 【饿了么】一次性餐具包 × 5 → 继续 non_food ✅
  📦 https://img-c.eleme.com/ppp.jpg  🖼️ https://cdn.example.com/buckets/non_food_01.png
• 【美团】感冒灵颗粒 × 2 → 继续 non_food ✅
  📦 无  🖼️ https://cdn.example.com/buckets/non_food_01.png
• 【饿了么】电热毯单人款 → 继续 non_food ✅
  📦 https://img-c.eleme.com/qqq.jpg  🖼️ https://cdn.example.com/buckets/non_food_01.png
• 【美团】美团红包5元券 × 3 → 继续 default ✅
  📦 无  🖼️ https://cdn.example.com/buckets/default_01.png
• 【饿了么】便携针线包 → 继续 non_food ✅
  📦 https://img-c.eleme.com/rrr.jpg  🖼️ https://cdn.example.com/buckets/non_food_01.png

━━━━ 操作入口 ━━━━
👉 批量审核：https://review.example.com/batch?task=202612031400
👉 历史记录：https://review.example.com/history

💡 AI 自动识别，最终加桶需运营确认
```

---

## 三、整体时间节奏

```
Day 1
├─ Step 1: 清理线上旧桶（半天）
└─ Step 2: 导入新桶数据 + 配图（半天）
      ↓
Day 2
├─ Step 3: 定时任务开发 + AI 接入（1 天）
├─ Step 4: 群推送文案渲染开发（半天）
└─ 联调测试（半天）
      ↓
Day 3 起
└─ 每日 09:00 ~ 19:00 自动执行 AI 识别 + 群推送
```

---

## 四、v2 规则文件索引

| 文件 | 路径 | 说明 |
|------|------|------|
| 美团拆桶版 v2 | `01-规则配置/线上美团规则_拆桶版_v2.json` | 39 桶，priority 顺序，关键字 |
| 饿了么规则 v2 | `01-规则配置/饿了么规则_v2.json` | 同上 + Layer 3 类目兜底 |
| 37 张业务桶配图 | `03-配图素材/美团拆桶版_v4_完整37张/` | CDN 待上传 |
| non_food 桶图 | 产品提供 | CDN 待上传 |
| soft_drink 桶图 | 产品提供 | CDN 待上传 |
| 饿了么匹配升级规划 | `02-规划与交付文档/饿了么匹配升级规划.md` | 完整设计文档 |

---

## 五、注意事项

1. **美团商品图为"无"**——美团不走 OCR，群文案里商品图字段固定填 `无`
2. **AI 幂等性**——同一商品只被 AI 识别一次，无论结果是 move 还是 keep，写 ai_review_log 表
3. **AI 结果不自动改规则**——AI 只是建议，运营/产品审核后决定是否把新关键字加进 bucket_rules 表
4. **新桶/新配图上线**——后续运营手动加桶时，只需要改 bucket_rules 表 + 上传配图 CDN 即可，代码逻辑不需要变更（keywordMatch 按 priority 自动排序）
