# ETO-Chat 前端（ETC-client）

ETO-Chat 的静态 Web 前端，配合后端 ETC-main 使用。后端通过 WebSocket 提供服务（默认端口 `52764`），协议为 hack.chat 风格的 JSON 消息。

本仓是纯静态站：没有构建步骤、没有包管理器依赖，把目录托管到任意静态服务器（或本地直接打开）即可，聊天逻辑全部在浏览器里通过 WebSocket 与后端通信。第三方库（remarkable、KaTeX、highlight.js）全部本地托管在 `vendor/`，无 CDN 依赖。

## 上游关系与归属

- 本前端源自十字街聊天室（CrosSt-Chat）旧开源版本的前端，原 README 声明为「从十字街以前的开源版本里面提取出来的」，并经过部分修改；整体聊天室逻辑源自 [hack.chat](https://github.com/hack-chat)。
- UX 形制借鉴说明（只学形制，代码与素材均为自写，未复制两站源码）：一屏加入表单、随机频道骰子、最近访问频道、`/` 命令补全、发送前预览、@提及高亮与桌面通知、用户菜单与忽略、昵称颜色、emoji 短代码，借鉴 hack.chat；首页公告区、公共频道列表、文章式信息架构，借鉴十字街 crosst.chat 现行站。
- 本仓采用 GPL-3.0 许可证，全文见 [`LICENSE`](LICENSE)（与后端 ETC-main 相同）。

## 快速开始

1. 先启动后端 ETC-main（默认监听 `52764`，启动方式见后端仓库 README）。
2. 用任意静态服务器托管本目录，例如：

   ```sh
   python3 -m http.server 8000
   ```

3. 打开 `http://127.0.0.1:8000/` 是首页；`http://127.0.0.1:8000/?公共聊天室` 直接进入（或创建）对应频道。

频道就是 URL 的 query 部分：`/?频道名` 进入频道，空 query 是首页。把频道名换成任意字符串即可开新房间，把链接发给别人即可邀请加入。

首页有一屏加入表单：填频道名（或点骰子随机生成）、昵称，可选填密码与昵称颜色、勾选「记住我」后点「加入聊天室」；表单会先校验频道名/昵称规则并在表单内报错。首页同时显示站点公告（后端 `getinfo.notice`）、公共频道列表（带实时人数）与最近访问频道（浏览器本地保存，最多 10 个）。

直接打开 `/?频道名` 时会弹出加入表单（昵称/密码/记住我/颜色）；取消后页面上有「重新加入」按钮，不会卡死。密码是独立字段：填写后后端据此生成稳定的 trip 标识显示在昵称旁，用于认人；不填则为无 trip 的普通昵称。昵称颜色（`#rrggbb`）随加入发送并在他人界面显示。

## 后端地址配置

前端按以下优先级决定连接哪个 WebSocket 后端（`ws-config.js` 的 `resolveWsAddress`，从高到低）：

1. **URL 参数**：`?频道&ws=<URL 编码的 ws 地址>`，例如 `/?公共聊天室&ws=ws%3A%2F%2F127.0.0.1%3A52764`。带 `ws` 参数打开的链接**不会**自动发送浏览器里保存的账号凭证（保存的 trip/key），也不会把新凭证写入 localStorage；需要时手动输入昵称登录。地址只接受 `ws:`/`wss:` 且不允许夹带 userinfo。
2. **localStorage**：键 `eto-ws-address`。可在侧边栏设置或清除自定义后端地址，设置后对该浏览器后续访问生效。
3. **同源推导**：页面为 https 时连 `wss://<当前域名>/chat-ws`，http 时连 `ws://<当前域名>/chat-ws`。部署时需用反向代理把 `/chat-ws` 转发到后端 `52764`（见下方示例）。
4. **本地开发默认**：`ws://127.0.0.1:52764`。页面托管在 loopback 静态服务器（端口不是 52764）或以 `file://` 打开时自动走此地址。

注意：https 页面连接 `ws://` 明文地址会被浏览器按混合内容拦截。生产环境请通过反向代理提供 `wss://`，不要让用户直连明文 ws。跨源托管前端时，后端还需把前端 Origin 加入其 `allowedOrigins` / `ETC_ALLOWED_ORIGINS` 白名单（见后端 README）。

### nginx 反代示例

```nginx
location /chat-ws {
    proxy_pass http://127.0.0.1:52764;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
}
```

静态文件由同一站点根目录或任意子路径托管均可，前端资源引用全是相对路径。

## 部署说明

- **任意子路径**：资源引用均为相对路径，可部署在域名根目录或任意子路径下，无需改配置。
- **错误页**：`error-page/` 可作为服务器错误页（404 等）使用，按服务器配置指向它即可。
- **robots.txt**：默认全站禁抓（`Disallow: *`）。希望被搜索引擎收录时自行修改。
- **体积**：跟踪文件约 9.0MB。大头是 `font/Ali_Puhui_Medium.woff`（约 6.1MB，全站默认字体）、`vendor/`（约 1.8MB，其中 KaTeX 字体三格式合计约 1.4MB）、图标（`favicon.ico` 与 `icon/` 两枚深浅色图标各约 265KB）。如需瘦身：阿里普惠可做子集化或换系统字体栈；KaTeX 可只保留 woff2 并同步改 `vendor/katex/katex.min.css` 的 `@font-face`（约省 1.07MB，但会失去旧浏览器兼容）。当前版本未做这些取舍。

## 功能

- Markdown 渲染（remarkable），链接自动识别；原始 HTML 一律转义。
- KaTeX 数学公式：**默认关闭**，侧边栏勾选「启用 LaTeX」后开启。
- 代码块语法高亮（highlight.js），侧边栏可切换 9 种高亮样式（agate/androidstudio/atom-one-dark/darcula/github/rainbow/tomorrow/xcode/zenburn），也可整体关闭。
- 图片：仅白名单图床的 https 图片自动加载显示，其余以普通链接呈现；侧边栏可整体关闭图片查看。
- 主题配色 10 套（`schemes/`，侧边栏切换，含默认高亮搭配）：黑色系 - 寒夜（默认）/都市/荧黄/晨雾/新春/纯黑/终端、青色系 - 初夏、白色系 - 入冬/晨光。选择保存在浏览器本地，加载失败自动回退寒夜。
- 命令补全：输入框以 `/` 开头时弹出命令列表，按已知权限等级过滤。
- 发送前预览：「预览」按钮用与消息相同的 Markdown 渲染管线（含净化）预览。
- @提及/私聊/邀请消息高亮；桌面通知默认关（侧边栏 opt-in，页面不可见时弹出），@提示音可开关。
- 用户菜单与忽略：点在线用户、或右键/长按消息昵称弹出菜单（@他/私聊/邀请/忽略）；忽略名单保存在浏览器本地（按 trip 优先），被忽略者消息折叠为一行占位、点击展开。点消息昵称引用回复等原有手势保留。
- emoji 短代码：48 个常用 `:smile:`、`:heart:`、`:+1:` 等，代码块/行内代码内不转换。
- 消息列表上限 3000 条，超出自动裁剪最旧消息。
- 断线自动重连（退避+心跳看门狗），重连后自动重新加入；发送失败保留输入文本。
- 侧边栏还提供：在线用户列表、加入/退出提醒开关、侧边栏常开、清空本页聊天记录、账号管理（自动登录开关与清除账号信息）、「使用帮助」等。首页也能打开侧栏改设置/后端地址。

### 快捷键

| 按键 | 作用 |
| --- | --- |
| Enter | 发送（输入法选词回车不发送） |
| Shift+Enter | 换行 |
| `/` 开头输入 | 弹出命令补全；↑↓ 选择、Tab/Enter 补全、Esc 关闭 |
| ↑ / ↓（输入框首/尾） | 翻已发送历史 |
| Tab | 补全 `@昵称`；无匹配时插入制表符 |
| Esc | 清空输入框；关闭弹窗/菜单 |

### 斜杠命令

斜杠命令由后端解析（`/help` 前端本地拦截，未加入也能用，侧栏「使用帮助」亦可打开；后端亦有兜底），输入 `/` 会弹出补全列表。常用命令：

| 命令 | 说明 |
| --- | --- |
| `/help` | 显示命令帮助 |
| `/w 昵称 内容` | 私聊指定用户 |
| `/r 内容` | 回复最近一次私聊 |
| `/me 动作` | 以动作形式发言 |
| `/kickme 昵称` | 把卡住的同名连接踢出当前频道 |
| `/elevate 口令` | 用口令提升权限 |
| `/stats` | 查看统计信息（member 及以上） |

管理员命令（admin 及以上）：`/ban 昵称`、`/unban 昵称`、`/banip IP`、`/unbanall`、`/mute 昵称 [分钟]`、`/unmute 昵称`、`/broadcast 内容`、`/roomlist`、`/ipcheck 规则 [类型]`、`/lockroom`、`/unlockroom`、`/locksite`、`/unlocksite`、`/addmem trip`、`/delmem trip`。root 命令：`/addadmin trip`、`/deladmin trip`、`/reload`。参数以实际后端实现为准。

注意：`/whisper`、`/emote` **不存在**；私聊用 `/w`，动作发言用 `/me`。

## 本地保存（localStorage）

以下键保存在浏览器 localStorage，清除浏览器站点数据或侧栏「清除账号信息」可移除账号类键：

| 键 | 内容 |
| --- | --- |
| `eto-ws-address` | 自定义后端地址 |
| `saved-nick` / `saved-trip` / `saved-key` / `saved-stats` | 保存的账号身份（trip/key 明文，见安全说明） |
| `auto-login` | 自动登录开关 |
| `saved-color` | 昵称颜色 |
| `prevChannels` | 最近访问频道（≤10） |
| `ignored-users` | 忽略名单 |
| `scheme` / `highlight` | 主题与代码高亮选择 |
| `pin-sidebar` / `sound-switch` / `joined-left` / `parse-latex` / `syntax-highlight` / `desktop-notify` / `allow-imgur` | 侧栏开关 |

首页加入时昵称/密码/颜色经 sessionStorage（`eto-pending-join`）带到频道页，读一次即删，密码不写 localStorage。

## 安全说明

- **CSP**：`index.html` 内置 Content-Security-Policy（`default-src 'self'`，脚本仅同源，图片仅 https/data，连接仅 ws/wss）与 `referrer: no-referrer`。
- **无 HTML 消息**：消息按 Markdown 渲染并转义原始 HTML，没有查看 HTML 消息的开关；昵称等字段渲染前转义。
- **图片白名单**：只有白名单 https 图床图片自动加载（带 `referrerpolicy="no-referrer"`），其他来源不自动请求；不需要时侧边栏关闭图片查看。
- **凭证不外泄**：带 `?ws=` 参数的链接不自动发送保存的 trip/key，也不写入新凭证。但**不要打开带陌生 `ws` 参数的链接并手动输入密码**——手动输入的密码会发往该后端，只在确认后端可信时使用此类链接。
- **账号明文保存**：昵称与 trip/key 以明文存 localStorage（见上表）。公共/他人电脑上用完请在侧栏「账号管理」点「清除账号信息」；trip 密码不要与他人共用。

## 开发与测试

无构建步骤，改完刷新页面即可。测试：

```sh
node --check client.js     # 语法检查
node tests/smoke.mjs       # 静态冒烟（103 条断言）
```

联调 E2E（Playwright 三用户真实浏览器：加入/聊天/whisper 隔离/命令补全/@高亮/忽略/昵称颜色/断线重连/移动端，共 43 条断言）脚本不在本仓，位于维护者的 `etc-browser-test/e2e.mjs`，需同时启动后端 ETC-main 运行。

## 目录结构

| 路径 | 说明 |
| --- | --- |
| `index.html` | 页面入口（首页与聊天室共用，含 CSP） |
| `client.js` | 前端主逻辑：连接、渲染、侧边栏设置 |
| `ws-config.js` | 后端 WebSocket 地址解析（URL 参数 / localStorage / 同源推导 / 本地默认） |
| `icon.js` | 按系统深浅色切换 favicon |
| `style.css` | 基础样式与字体声明 |
| `schemes/` | 10 套主题配色 CSS |
| `vendor/` | 第三方前端库（remarkable、KaTeX、highlight.js，本地托管） |
| `font/`、`icon/`、`audio/`、`favicon.ico` | 字体、图标、提示音 |
| `error-page/` | 可选的服务器错误页 |
| `robots.txt` | 默认全站禁抓，需要收录时自行修改 |
| `tests/smoke.mjs` | 静态冒烟测试 |
| `docs/changelog.md` | 变更记录 |
| `LICENSE` | GPL-3.0 许可证全文 |
