# AI 骨骼动画工作室

文章入口：`/posts/53.ai-skeletal-animation/`；应用入口：`/ai-skeletal-animation/`。
页面沿用 51 工作室的 Three.js 引擎、示例角色、58 个 CC0 预置、自动映射、校准缓存与 GLB 导出。

## 使用

1. 导入包含骨骼、蒙皮与纹理的独立 `.glb`（最大 100 MB），也可直接使用示例角色。
2. 在“连接设置”填写 API Base URL、API Key。停止输入约 700 毫秒后自动请求该接口的 `GET /v1/models`，在模型下拉框中选择，也可点击“刷新模型”或手动填写。修改 Key 或地址会取消旧请求并清空旧列表，刷新不会覆盖当前模型选择。无 Key 的自建服务可以手动刷新。列表为空、权限不足或兼容服务未实现模型接口时，仍可手动填写模型名。默认 OpenAI `/v1`、`gpt-4.1`；模型列表不表示支持所有 API 能力，所选模型还必须支持 Chat Completions，以及 OpenAI Structured Outputs 或 DeepSeek JSON Output。ChatGPT 网页订阅不能代替 API Key 与 API 额度。
3. 在“骨骼映射”核对角色对应；复杂体型先在 51 工作室校准并导出 GLB，再导入这里。生成后映射锁定，避免修改后影响已有动作。
4. 描述动作。第一次请求会给出数据格式、动作库、用户需求和专业要求。AI 自己决定要不要参考、参考哪些、参考几个；不参考时，客户端只发送当前角色骨架，由 AI 直接制作。选了参考时，客户端再发送这些真实参考帧和骨架。最后校验并预览新动作。普通动画问答只进行第一步。
5. 选中一个 AI 动画后继续对话，可基于其数据生成新版本。旧版本保留。选中预置或原有动画后创作会使用需求与预置参考，不把它当作已有 AI 版本。
6. 导出 GLB，包含原模型、原动画和本次所有生成版本。拖动中间分隔条调整宽度；也支持方向键调整、Home 或双击恢复默认。

密钥仅在页面内存，不写入 localStorage、文件或模型。只保存 API 地址和模型名。
发送的是骨架名称、层级、默认姿态、长度、所选预置的位移与旋转关键帧、当前 AI 动画和最近对话；网格和纹理留在浏览器。
动画与对话不持久化，刷新前请导出。生成过程通常分两次 API 调用。一次选择超过 12 个参考时最多再请求 AI 收窄一次，不选参考是允许的；返回数据仍有无法在本地修复的结构错误时，页面会显示修正进度，并额外调用一次 AI 修正，最多一次，不会无限重试。调用会产生相应 API 费用。

模型列表、参考选择、动画生成和纠错的每次 API 请求超时均为 30 分钟；Node 代理的上游请求和连接空闲超时也为 30 分钟。用户点击“停止”仍会立即取消。这里按单次请求计时，多阶段生成并非合计最多 30 分钟。已运行的 Node 代理需重启以应用修改。

## 数据协议与限制

第一步只发送最后一条用户原话，并附上动画数据格式与定义、现有动作库、当前模型骨架和专业要求，让 AI 返回 `{intent, message, references}`。`create` 是新创建。`references` 可以为空，表示不使用动作库，下一步只下发模型骨架并直接生成；不为空时，用哪些预置、用几个都由 AI 决定，一次最多 12 个。随后的生成可以带上本次创作对话。`revise` 表示修改当前演示，参考列表为空；修改不建立新的对话，也不发送之前的消息，只发送这句需求和当前演示的 17 帧核心数据。`chat` 是普通问答。新创建一次选择超过 12 个时，客户端最多再请求 AI 自己收窄一次。生成过程中 AI 可以最多三轮要求本地计算：采样预置、采样当前演示，或计算相邻帧角速度。本地只执行这三项，不执行模型给出的代码。计算结束后 AI 返回 `action=animate` 的动画。
AI 决定不参考时，第二步不采样动作库，只把当前模型骨架和同一份数据格式发给模型，由它直接返回动画。AI 选了预置时，第二步使用 51 的引擎把已选预置重定向到当前角色，按目标 30 FPS 烘焙且保留源动作的根移动轨迹，再采样为与返回结果相同的 17 帧。因此每条参考旋转恰好 68 个数，根位置恰好 51 个数。每条轨道除骨骼名外还带 `role`、中文 `part` 和 `region`，并给出该部位相对默认姿态的逐帧角度 `fromRestDegrees`；`partMotion` 汇总每个部位的最大摆动。所有已选动作都会发送；AI 只能把同一 `role` 的动作用到同一部位。参考采样用于控制上下文体积，不是把整个二进制资源发给模型。返回的 `times` 也必须是 17 个数，每条 `rotations` 必须是 68 个数，且 `role` 与 `bone` 必须成对；schema 固定这些长度和部位枚举。

请求通过 `motionDataContract` 明确数据格式与含义，`targetRig` 提供目标骨架，`referenceAnimations` 提供真实的采样轨道：

| 字段 | 精确定义 |
| --- | --- |
| `targetRig.restNodes` | 骨骼及必要祖先节点的默认局部位置、四元数、缩放和实际父节点 ID，包含非骨骼祖先。 |
| `bones[].role / parent / parentNodeId` | 人形语义、最近父骨骼、实际父节点 ID；返回动画必须使用精确 `name`。 |
| `bones[].restPositionModel` | 基准关节在模型坐标中的位置，包含模型根节点及祖先变换，排除预览 wrapper 与相机。 |
| `lengthToParentModel / childSegmentsModel` | 基准姿态中关节到父骨骼的距离，以及到各子骨骼的长度与方向。 |
| `boneLengthModel` | 恰有一个子骨骼时的连线长度；分叉、末端返回 null，避免猜测。 |
| `duration / times / frameCount` | 时长与各采样时间均以秒计，帧数为 `times.length`，包含 0 和 duration。 |
| `sampling.bakedFPS / sampledFPS` | 烘焙目标帧率、实际参考采样率；末尾补帧会使实际烘焙间隔与目标帧率略有差异。 |
| `tracks[].role / part / region` | 人形部位、中文名和所属区域。返回轨道必须使用同一 `role` 与精确 `bone`。 |
| `tracks[].fromRestDegrees / partMotion` | 相对默认姿态的 XYZ 欧拉角（度）及该部位最大摆动角度，用来阅读动作；精确姿态仍是 `rotations`。 |
| `tracks[].rotations` | 时间轴对应的展平绝对局部四元数，`4*i` 开始的四个数对应 `times[i]`，顺序 xyzw。 |
| `tracks[].positions / rootPositions` | 同一时间轴上的绝对父节点局部坐标，`3*i` 开始的三个数对应 `times[i]`；根位置与相应骨骼轨道一致。 |
| `rootMotion.displacements / netDisplacement / pathLength` | 相对首帧的每帧偏移、末帧偏移、采样路径累计长度，均在根骨骼父节点局部坐标中，包含 XYZ 运动。 |

所有长度和距离保留模型自身的数值坐标约定，不假设为米或厘米；模型空间长度和骨骼父节点局部位置必须结合祖先旋转与缩放解释。默认姿态独立于当前播放状态，不保证为 T/A pose。数值使用七位有效数字，避免小尺寸骨架因固定小数位而丢失位移。没有源水平位移的动作不会被凭空增加前进轨迹。

AI 按该格式返回一个全新的动画，而非预置 ID。客户端创建对应四元数与根位置轨道，生成新的 AnimationClip，加入角色动画列表；导出 GLB 时保留原有动画，并追加所有本次生成动画。
生成协议为：

```json
{
  "name": "轻轻点头",
  "duration": 1,
  "loop": false,
  "times": [0, 0.5, 1],
  "tracks": [{"bone": "Head", "role": "head", "rotations": [0,0,0,1, 0.1,0,0,0.995, 0,0,0,1]}],
  "rootPositions": []
}
```

`rotations` 为按时间轴展平的绝对局部 `[x,y,z,w]` 四元数；`rootPositions` 为空或按相同时间轴展平的根骨骼绝对局部 `[x,y,z]`。
生成指令要求 17 帧：先选择 duration，再令 `times[i] = duration * i / 16`，所有旋转和位移使用相同时间轴，避免照搬不同时长的参考帧。

参考选择、动画生成和自动修正都包含相同的动作质量指令：明显体现重力、惯性、支撑与重心转移，协调步长、步频和根移动速度，保持合理关节范围及着地缓冲；通过阶段时长、关键帧变化和身体各部位相位差表达节奏，避免滑步、漂浮、反折、随机抖动和不合常理的滑稽动作。每一帧保持父子骨骼在关节处相连，不能拉伸骨长，不能让关节错位或断开；以参考动画里的连接和活动范围为基准，在新动画中按现实的支撑、接触和屈推导。等间隔采样仍要求表达速度变化，前进循环保留合理净位移。生成这一步还会要求模型先在内部安排起始、预备、主要动作、跟随和恢复，用局部四元数和帧间变化体现重量、重心与支撑，并在返回前检查翻转、滑步、抖动和循环衔接。方案和检测不写入 JSON。风格化需求才加大动作幅度。这些属于 AI 生成要求，客户端未增加物理仿真或物理合理性验证。

客户端限制时长 0.2–12 秒，先校验未知/重复骨骼、递增时间、原始数组长度、非有限数值、四元数长度和位移范围。起止时间在 `max(0.0001 秒, duration × 0.001)` 内的小数误差会对齐边界；缺少起止帧时，复制最近的姿态与根位置补齐，按轨道外推的保持姿态语义处理。输入超过 65 帧但不超过 2049 帧且各轨道完整时，用四元数插值与位置线性插值统一采样到 65 帧；输出保留 2–65 帧，处理结果会在对话中说明。归一化不会修改原始返回对象。

乱序、重复时间、明显超出时长以及轨道长度不一致仍会拒绝，并显示实际帧数或时间。少一帧也不会在本地补数。页面会将这类错误和有大小限制的上一版数据交回 AI 修正一次，并再次要求 17 帧、每条旋转 68 个数；仍不合格则停止，不添加本次动画，保留已有动作。不执行 AI 代码。

兼容网关可能忽略 `response_format`，因此请求提示中也会明确完整 JSON Schema。返回的单个完整 JSON 若外包 Markdown 代码块或说明文字，可安全提取后再校验；多个候选数据块不猜测选择，不执行代码。若括号未闭合或存在 JSON 语法错误，会显示所在阶段并最多请求模型重新输出一次完整 JSON，页面显示重写进度；不会通过补括号、补数值或拼接片段伪造缺失动画。上游明确报告 `finish_reason=length` 时，直接提示输出长度上限。每次重写也有独立的 30 分钟请求超时，用户可随时停止。
只有根骨骼允许位移，其他关节保留绑定位置，避免修改骨长。省略旋转轨道的骨骼保留绑定姿态。导出时写入 `extras.motionLab` 的循环和根位移元数据。

AI 生成的是稀疏关键帧，由 Three.js 插值；参考动作使用现有重定向与 IK，但生成结果不再次经过 IK，不能保证足底完全贴地、无穿模或动作达到专业动捕质量。请在导出前检查；非人形骨架需要其他制作流程。

OpenAI 与其他兼容服务使用 `response_format: json_schema` 与严格 schema。直连 `api.deepseek.com` 时，按 DeepSeek 协议自动使用 `response_format: json_object`、`max_tokens` 和关闭思考模式，并把所需 schema 写入 JSON 指令。两种模式返回的数据都经过相同的客户端骨骼与数值校验；不会执行模型代码，也不会在失败后改用另一个服务商。

### DeepSeek 直连

Base URL 填 `https://api.deepseek.com` 或 `https://api.deepseek.com/v1`，Key 使用自己的 DeepSeek API Key，再刷新并选择接口返回的模型。当前实现会请求 `https://api.deepseek.com/v1/models` 与 `https://api.deepseek.com/v1/chat/completions`。切换服务商后请确认模型也已切换，不要沿用 OpenAI 的模型名。

连接设置会显示本次生成请求的完整地址，失败信息也会附上发出该请求时的地址。DeepSeek 官方将 402 定义为余额不足、429 定义为请求频率或并发限制。如果向 DeepSeek 发出的请求却返回 OpenAI 充值地址，页面会提示服务商信息不一致；应检查旧对话报错是否属于切换前的请求，或浏览器扩展、系统代理、网络网关是否改写了路由，不能仅凭那段文字认定 DeepSeek 余额不足。

仓库附带的 Node 代理默认只转发 OpenAI；填写 DeepSeek 地址直连不会经过它。需要自行代理 DeepSeek 时，应配置专门的 DeepSeek 上游，同时保留相应请求参数，不能让 DeepSeek Key 经过固定的 OpenAI 上游。

## 跨域方案

这个仓库用 `output: "export"` 发布 GitHub Pages，静态页面不能运行 Next.js API Route。
不同域名本身不是问题：浏览器会对包含 Authorization 和 JSON 的请求发 OPTIONS 预检，目标服务器正确响应 CORS 才允许页面读结果。
`mode: "no-cors"` 会产生不可读的 opaque 响应；给网页加 `Access-Control-Allow-Origin`、关闭前端检查也无法修复目标 API 的跨域策略。

### 方案一：API 允许浏览器直连

Base URL 填 `https://api.openai.com/v1` 或受信任的兼容 API 地址，填自己的 Key。如果该服务的 CORS、网络或区域访问不支持，就使用代理。请不要把公共共享 Key 写进客户端源码或静态环境变量。

### 方案二：独立代理 + 精确 CORS

仓库提供 Node 20+、无额外依赖的代理：

```sh
npm run proxy:ai-motion
```

默认监听 `127.0.0.1:8787`，允许 `http://localhost:3000` 和 `http://127.0.0.1:3000`。
本地开发时，页面 Base URL 填 `http://127.0.0.1:8787/v1`，Key 填自己的 API Key。
生产环境由 HTTPS 反向代理暴露它，Base URL 比如 `https://ai.example.com/v1`，并设置：

```sh
export MOTION_ALLOWED_ORIGINS='https://5163.xyz'
npm run proxy:ai-motion
```

Origin 必须精确匹配协议、域名和端口，不带末尾 `/`。HTTPS 网页不要访问 HTTP 代理（mixed content）。
若经容器网络绑定，可显式设 `MOTION_PROXY_HOST=0.0.0.0`，并用防火墙限制对外访问。
CORS 不是身份验证：非浏览器客户端仍可调用。默认代理只转发访问者自己的 Key，固定请求 OpenAI 的 `POST /v1/chat/completions` 和 `GET /v1/models`，两者使用相同的身份验证与 Origin 限制，不接受自定义上游。已有代理进程需要重启以支持新增的模型列表接口。

如需把真实 Key 保存在服务端，使用部署平台 Secret 或当前终端隐藏输入，设置 `OPENAI_API_KEY`，同时必须设置高强度 `MOTION_PROXY_TOKEN`。
页面 Key 栏填写的是代理令牌，此时不会把真实 OpenAI Key 发送到浏览器。代理令牌只适合自己的工具或受控用户，公共多用户产品应改用登录会话、用户限流与配额。
不要把 Secret 提交到仓库、写到命令参数或打印日志。代理限制 Origin、路径、方法、2 MB 请求体、输出 token 数与超时，禁止匿名使用服务端 Key。

### 方案三：Nginx 同域代理（可控制网站入口时推荐）

让静态站和 API 使用同一个对外 Origin。Node 代理仍运行在 `127.0.0.1:8787`，Nginx 增加：

```nginx
location /api/ai/ {
    proxy_pass http://127.0.0.1:8787/;
    proxy_http_version 1.1;
    proxy_set_header Authorization $http_authorization;
    proxy_set_header Origin $http_origin;
    proxy_read_timeout 1800s;
    proxy_send_timeout 1800s;
    client_max_body_size 2m;
    proxy_buffering off;
}
```

将代理的 `MOTION_ALLOWED_ORIGINS` 配成本站域名，页面 Base URL 填 `/api/ai/v1`。
浏览器只访问本站，服务端访问 OpenAI，避免浏览器到上游的 CORS 限制。
GitHub Pages 自身不能配置 Nginx；需要额外网关、服务器或 Worker。也可以把同样的固定上游代理部署到 Cloudflare Worker/其他函数平台，正确处理 OPTIONS、Origin 和密钥验证；这仍然需要单独部署，静态构建不会自动启动代理。

## 检查

```sh
npm run test:ai-skeletal-animation
npm run test:skeletal-animation
npm run build
```

测试使用本地 mock API，不消耗真实 API 额度。真正的模型生成效果、账号权限、额度与部署域名 CORS 需要配置后实测。

参考：[OpenAI 模型列表](https://developers.openai.com/api/reference/resources/models/methods/list)、[OpenAI Chat Completions](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create)、[OpenAI API Key 安全建议](https://help.openai.com/en/articles/5112595-best-practices-for-api-key-safety)、[DeepSeek JSON Output](https://api-docs.deepseek.com/guides/json_mode/)、[DeepSeek 错误码](https://api-docs.deepseek.com/quick_start/error_codes/)。
