# 外卖商品桶 · 线上迁移与 AI 智能识别实施规划

**版本**：v2.0
**日期**：2026-12-03
**作者**：产品侧
**目标读者**：后端开发

---

## 一、背景

线上当前跑的是老规则：饿了么纯类目匹配（商家自填类目不可靠）、美团 25 桶。误匹配率约 1%，兜底桶占比约 30%。

新规则 v2 已产出（见本目录下的 `饿了么规则_v2.json` / `线上美团规则_拆桶版_v2.json`）：
- **39 桶**：37 业务 + non_food（priority=0，垃圾前置过滤）+ soft_drink（priority=15，纯饮料桶）+ default（兜底）
- **关键字**：美团 63 桶合计 900+；饿了么 73 桶合计 1,100+（含本轮补的蜜雪冰城/茶百道等奶茶品牌、盖码饭/老友粉等高频品类词）
- **前端匹配逻辑**：加了繁简转换（卤肉飯 → 卤肉饭），避免繁体商品名漏命中

### 图片展示策略 —— hybrid 智能混排（v2.0 新增）

这是本次方案的核心变化。原来美团/饿了么都统一用规则桶配图；现在改成：

| 条件 | 美团 | 饿了么 |
|------|------|--------|
| 命中业务桶（coffee / milk_tea / fried_chicken / rice_meals…） | 规则桶配图 | 规则桶配图 |
| 命中 soft_drink（可乐/雪碧/红牛…） | 规则桶配图 | **饿了么原生商品图** |
| 命中 non_food（纸巾/餐具/药膏…） | 规则桶配图 | **饿了么原生商品图** |
| 命中 default（没命中任何规则） | 灰色占位图 | **饿了么原生商品图** |

**一句话**：饿了么只给命中业务桶的商品套规则图，其余直接露饿了么自己的原生商品图。因为饿了么天生有图，软饮/日用品/兜底都有真实图可看，不需要我们做桶图兜底。

本文档描述如何把这套新规则落到线上。

---

## 二、实施步骤

### Step 1：清理线上旧桶配置

**目标**：让线上不再跑老规则。

| 清理项 | 说明 |
|--------|------|
| 老规则表/配置（25 桶） | 标记废弃或直接删除 |
| 饿了么老的纯类目匹配逻辑 | 下线，不再执行 |
| 老桶的 image_url 引用 | 清理（避免 404） |

**保留**：default 兜底桶的灰色占位图（美团侧兜底时仍需展示）。

---

### Step 2：导入新桶数据 + 配图 + 饿了么商品图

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
  image_url VARCHAR(512),                       -- 桶配图 CDN 地址（饿了么侧 soft_drink/non_food/default 留空）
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
20   milk_tea     → 奶茶（蜜雪冰城/茶百道/奈雪的茶/喜茶/红糖姜乳茶...）
30   burger       → 汉堡
40   fried_chicken→ 炸鸡
50   rice_meals   → 盖饭快餐（卤肉飯/盖码饭/蛋包饭/烧肉饭...）
60   rice_noodles → 米粉米线（老友粉/汤粉/炒粉/河粉...）
...（其余业务桶按 v2 JSON priority 依次）
```

#### 2.2 配图导入（hybrid 方案减半）

**核心变化**：饿了么侧 soft_drink / non_food / default **不准备桶配图**，展示时直接用饿了么原生商品图。

| 桶 | 美团侧 | 饿了么侧 | 来源 |
|----|--------|---------|------|
| 37 个业务桶 | ✅ 规则桶配图 | ✅ 规则桶配图 | 已有（美团拆桶版 v4 配图）→ 上传 CDN |
| soft_drink | ✅ 规则桶配图 | ❌ **露原生商品图** | 瓶装饮料桶图（只传一份给美团用） |
| non_food | ✅ 规则桶配图 | ❌ **露原生商品图** | 黄色外卖袋图（只传一份给美团用） |
| default | ✅ 灰色占位图 | ❌ **露原生商品图** | 已有的灰色占位图 |

**结论**：CDN 只需上传 37 + 2（soft_drink + non_food）+ 1（default 灰色占位）= **40 张**（其中 3 张饿了么侧不会引用）。

#### 2.3 饿了么原生商品图获取（hybrid 方案新增）

**目标**：订单展示时，饿了么侧 non_food / soft_drink / default 桶的商品，直接露出饿了么原始商品图，不用规则桶图兜底。

**存储方式**（二选一）：

- **方案 A：下单时保存**（推荐）
  
  饿了么开放平台回调 / 接口拉取订单时，把每个商品的 `pic_url`（饿了么原生商品图 URL）写入订单表新字段：
  
  ```sql
  ALTER TABLE orders ADD COLUMN eleme_product_image_url VARCHAR(512) DEFAULT NULL COMMENT '饿了么原生商品图URL，下单时从开放平台接口获取';
  ```
  
  优点：一次获取，持久可用，不依赖饿了么后续接口稳定性。

- **方案 B：实时拉取**
  
  展示时用订单里的饿了么商品 ID，调用饿了么开放平台 `GetProductPic` 接口实时拿图。
  
  优点：不需要改表。缺点：接口可能限流、图片 URL 可能过期、展示慢一拍。

**推荐方案 A**。代码里已有饿了么订单拉取逻辑（接收开放平台推送或主动拉取），在那个环节顺便把每个商品的 `pic_url` 存到 `eleme_product_image_url` 字段即可。

---

### Step 3：AI 智能识别 —— 仅美团侧（hybrid 方案砍半）

**hybrid 方案下，饿了么侧 default / non_food 桶不需要 AI 帮着归类**——因为这些商品展示时直接露原生商品图，有图可看，不影响 C 端体验。AI 只扫美团侧。

#### 3.1 触发时间

| 项目 | 值 |
|------|-----|
| 执行时段 | **早上 09:00 ~ 晚上 19:00** |
| 执行频率 | 每小时 1 次，**共 11 次**（09:00 / 10:00 / ... / 19:00） |
| 跳过时段 | 20:00 ~ 次日 08:00（不执行） |

#### 3.2 扫描范围（hybrid 方案变更）

**每次扫描对象**：

1. 过去 **1 小时内**新入库、**平台 = 美团** 的订单商品
2. 当前命中 **default 兜底桶** 或 **non_food 桶** 的**美团**商品（这两个桶意味着"没被业务桶精准接住，且美团没有原生图兜底"）

**⚠️ 饿了么侧 default / non_food 不扫描**——饿了么有原生图可露，归不归业务桶都能展示。

**幂等性规则**（重要）：

> 任何被 AI 识别过的商品（无论结果是"建议归入业务桶"还是"建议保留原样"），**下一次及后续 AI 执行时不再扫描**。
>
> 实现方式：一张 `ai_review_log` 表记录所有 AI 处理过的商品 ID，扫描时 LEFT JOIN 排除。

#### 3.3 AI 输入

**Prompt 内容**：

```
你是外卖商品分类专家。根据以下 39 个桶的定义，判断下方每个美团商品应该归入哪个桶。
如果商品是真正的非食物/日用品/奇怪商品，输出 "保留"。

桶列表（rule_key: 桶名 - 核心关键字）：
- non_food: 非食物/日用百货 - 纸巾/餐具/药膏/避孕套/电热毯...（priority=0，垃圾前置）
- coffee: 咖啡 - 美式/拿铁/卡布奇诺...
- soft_drink: 饮料/瓶装饮品 - 可乐/雪碧/矿泉水/红牛/加多宝...（priority=15，纯饮料）
- milk_tea: 奶茶饮品 - 蜜雪冰城/茶百道/奈雪的茶/喜茶/杨枝甘露...
- burger: 汉堡 - 汉堡/巨无霸...
- fried_chicken: 炸鸡 - 炸鸡/鸡米花...
...（39 桶完整列表）

待分类商品（每行：商品ID | 商品名）：
10087 | meituan | 红牛能量饮料
10088 | meituan | 感冒灵颗粒 × 2
...（只有美团商品，饿了么不扫）

请按以下格式输出 JSON：
[
  {"product_id": 10087, "action": "move", "target_bucket": "soft_drink", "reason": "功能性饮料"},
  {"product_id": 10088, "action": "keep", "reason": "药品，属于非食物"}
]

规则：
1. 只有美团商品在扫描范围内
2. soft_drink（饮料桶）只接纯饮料（可乐/雪碧/矿泉水/红牛），奶茶店现做饮品归 milk_tea
3. 药品/日用品/保健品归 non_food 或 default，action=keep
4. 不确定时，action=keep，不要硬塞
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

**hybrid 方案变化**：去掉 `platform` 字段——AI 永远只扫美团，不需要存平台。

---

### Step 4：群推送 —— 仅美团侧（hybrid 方案砍半）

**hybrid 方案下，饿了么不推送**——饿了么天生有图，运营不需要审核"饿了么 default 桶商品该归哪个桶"。

#### 4.1 推送时机

每小时 AI 执行完成后（09:00 ~ 19:00 共 11 次），自动推送到指定飞书群/钉钉群。

#### 4.2 文案模板（最终版）

```
🍱 外卖商品桶 · AI 智能识别（美团侧） {YYYY-MM-DD HH:mm}

⏰ 扫描周期：{上一个小时 HH:mm} ~ {当前 HH:mm}
📊 本小时扫描：{X} 条（全部美团）
   ├─ default 兜底桶：{a} 条
   └─ non_food 桶：{b} 条
✅ AI 建议归入业务桶：{m} 条
⚠️  AI 建议保留原样：{k} 条

━━━━ 建议归入业务桶（{m}）━━━━

{idx}. 【美团】{商品名}
   📦 商品图：无（美团侧无原生图）
   🎯 建议桶：{桶名}（{rule_key}）
   🖼️ 桶图：{桶配图 CDN URL}
   💬 AI 理由：{reason}

（...依次列出全部 m 条）

━━━━ 建议保留原样（Top 5 / {k}）━━━━

• 【美团】{商品名} → 继续 {non_food / default} ✅
  🖼️ {桶配图 CDN URL}

━━━━ 操作入口 ━━━━
👉 批量审核（本次批次）：https://review.example.com/batch?task={batch_id}
👉 历史记录：https://review.example.com/history

💡 AI 自动识别，最终加桶需运营确认
ℹ️ 饿了么侧已接入原生商品图，不在 AI 扫描范围内
```

#### 4.3 群文案示例（渲染后效果）

```
🍱 外卖商品桶 · AI 智能识别（美团侧） 2026-12-03 14:00

⏰ 扫描周期：13:00 ~ 14:00
📊 本小时扫描：36 条（全部美团）
   ├─ default 兜底桶：31 条
   └─ non_food 桶：5 条
✅ AI 建议归入业务桶：12 条
⚠️  AI 建议保留原样：24 条

━━━━ 建议归入业务桶（12）━━━━

1. 【美团】红牛能量饮料
   📦 商品图：无
   🎯 建议桶：饮料/瓶装饮品（soft_drink）
   🖼️ 桶图：https://cdn.example.com/buckets/soft_drink_01.png
   💬 AI 理由：功能性饮料，已有 soft_drink 桶覆盖

2. 【美团】原味手抓饼 × 2
   📦 商品图：无
   🎯 建议桶：包子饼类（buns_pastries）
   🖼️ 桶图：https://cdn.example.com/buckets/buns_pastries_01.png
   💬 AI 理由：预烙半成品饼皮，和包子饼类同属方便面点

━━━━ 建议保留原样（Top 5 / 24）━━━━

• 【美团】感冒灵颗粒 × 2 → 继续 non_food ✅
  🖼️ https://cdn.example.com/buckets/non_food_01.png
• 【美团】电热毯单人款 → 继续 non_food ✅
  🖼️ https://cdn.example.com/buckets/non_food_01.png
• 【美团】美团红包5元券 × 3 → 继续 default ✅
  🖼️ https://cdn.example.com/buckets/default_01.png

━━━━ 操作入口 ━━━━
👉 批量审核：https://review.example.com/batch?task=202612031400
👉 历史记录：https://review.example.com/history

💡 AI 自动识别，最终加桶需运营确认
ℹ️ 饿了么侧已接入原生商品图，不在 AI 扫描范围内
```

---

## 三、整体时间节奏（hybrid 方案更轻量）

```
Day 1
├─ Step 1: 清理线上旧桶（半天）
└─ Step 2: 导入新桶数据 + 配图 + 饿了么商品图存储逻辑（1 天）
      ↓
Day 2
├─ Step 3: 定时任务开发 + AI 接入（半天，只扫美团，范围砍半）
├─ Step 4: 群推送文案渲染开发（半天，只推美团侧）
└─ 联调测试（半天）
      ↓
Day 3 起
└─ 每日 09:00 ~ 19:00 自动执行 AI 识别 + 群推送（美团侧）
```

**hybrid 方案节省**：AI Prompt 更短（39 桶但只有美团商品）、群推送文案长度减半、不需要开发饿了么 AI 相关逻辑。

---

## 四、v2 规则文件索引

| 文件 | 路径 | 说明 |
|------|------|------|
| 美团拆桶版 v2 | `01-规则配置/线上美团规则_拆桶版_v2.json` | 39 桶，63 个桶定义，600+ 关键字 |
| 饿了么规则 v2 | `01-规则配置/饿了么规则_v2.json` | 39 桶，73 个桶定义，700+ 关键字 |
| 37 张业务桶配图 | `03-配图素材/美团拆桶版_v4_完整37张/` | CDN 待上传（美团+饿了么业务桶共用） |
| soft_drink 桶图 | 产品提供 | CDN 待上传（只给美团用） |
| non_food 桶图 | 产品提供 | CDN 待上传（只给美团用） |
| default 灰色占位图 | 已有 | 美团侧兜底用 |
| 饿了么匹配升级规划 | `02-规划与交付文档/饿了么匹配升级规划.md` | 完整设计文档 |

---

## 五、前端验收页口径对齐

验收页（`04-命中率验收/外卖商品命中率验收.html`）三个 tab 对应 hybrid 方案：

| Tab | 覆盖判定 | 说明 |
|-----|---------|------|
| 规则匹配图（rule） | 只算 isHit | 规则关键字命中业务桶的比例 |
| 混合真实图（mixed） | isHit OR 饿了么有官方图 | 所有能展示图片的商品 |
| 智能混排图（hybrid） | 同 mixed | **和 mixed 比例完全一致**——最终 C 端展示时，每条商品都有图可露（规则图或饿了么原生图） |

当前验收数据（8,858 条）：
- **rule 模式**：5,840 条命中业务桶（65.9%）
- **hybrid / mixed 模式**：饿了么 default 桶里 1,442 条有原生图兜底，全部有图率 **7,282 条（82.2%）**

---

## 六、注意事项

1. **美团商品图为"无"**——美团不走 OCR，群文案里商品图字段固定填 `无`。hybrid 方案下美团只有命中业务桶（有规则图）或灰色占位图（兜底）
2. **AI 幂等性**——同一商品只被 AI 识别一次，无论结果是 move 还是 keep，写 ai_review_log 表
3. **AI 结果不自动改规则**——AI 只是建议，运营/产品审核后决定是否把新关键字加进 bucket_rules 表
4. **新桶/新配图上线**——后续运营手动加桶时，只需要改 bucket_rules 表 + 上传配图 CDN 即可，代码逻辑不需要变更（keywordMatch 按 priority 自动排序）
5. **饿了么原生图过期处理**——饿了么 pic_url 有时效性（一般 1 个月），下单时保存的 URL 如果过期，前端展示时需要降级：饿了么侧也显示灰色占位图（同美团 default）
6. **繁简转换**——前端匹配时加了 TRAD_TO_SIMP 映射表（47 个外卖高频繁体字），后端 keywordMatch 代码也需要加同等转换，避免"卤肉飯"漏命中"卤肉饭"关键字
