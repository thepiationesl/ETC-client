/*
 * ETO-Chat 网页版前端（静态站，无构建步骤）。
 * 基于十字街 CrosSt-Chat / hack.chat 的前端修改，保留上游归属。
 * 后端地址解析见 ws-config.js（须在本文件之前加载；缺失时回退本地后端）。
 */

var clientName = '[ETO-Chat 网页版]';

/* ---------- 基础工具 ---------- */

function $(query) {
  return document.querySelector(query);
}

function localStorageGet(key) {
  try {
    return window.localStorage.getItem(key);
  } catch (e) {
    return null;
  }
}

function localStorageSet(key, val) {
  try {
    window.localStorage.setItem(key, String(val));
  } catch (e) { /* 隐私模式等场景下静默失败 */ }
}

function localStorageRemove(key) {
  try {
    window.localStorage.removeItem(key);
  } catch (e) { /* 同上 */ }
}

function asString(value) {
  if (typeof value === 'string') {
    return value;
  }
  if (typeof value === 'number' && isFinite(value)) {
    return String(value);
  }
  return '';
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim() !== '';
}

/* 转义全部 Markdown 标点，用于把外部字段（昵称/来源/版本等）拼进 Markdown。 */
function escapeMarkdown(text) {
  return asString(text).replace(/([\\`*_{}\[\]()#+\-.!|>~])/g, '\\$1');
}

function escapeRegExp(text) {
  return asString(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function escapeHtmlText(text) {
  return asString(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/* trip 缺席或为空格 ' ' 时视为无 trip。 */
function normalizeTrip(trip) {
  return typeof trip === 'string' ? trip.trim() : '';
}

/* client 无名时后端发字符串 'null'，不应显示。 */
function normalizeClient(client) {
  if (typeof client !== 'string') {
    return '';
  }
  var trimmed = client.trim();
  if (trimmed === '' || trimmed === 'null' || trimmed === 'undefined') {
    return '';
  }
  return trimmed;
}

/* admin/member 由 level（>=4 / >=2）或 utype 派生，兼容旧布尔字段。 */
function deriveRole(args) {
  var level = typeof args.level === 'number' ? args.level : NaN;
  var utype = typeof args.utype === 'string' ? args.utype.toLowerCase() : '';
  var admin = args.admin === true || level >= 4 ||
    utype === 'admin' || utype === 'root' ||
    utype === 'mod' || utype === 'moderator';
  var member = args.member === true || level >= 2 ||
    utype === 'member' || utype === 'bot';
  return { admin: admin, member: !admin && member };
}

/* ---------- 后端地址 ---------- */

var wsConfig = (typeof window !== 'undefined' && window.ETOWsConfig) || null;
var resolvedWs;
if (wsConfig && typeof wsConfig.resolveWsAddress === 'function') {
  resolvedWs = wsConfig.resolveWsAddress({
    search: window.location.search,
    stored: localStorageGet('eto-ws-address'),
    protocol: window.location.protocol,
    host: window.location.host,
    hostname: window.location.hostname
  });
} else {
  // ws-config.js 缺失时的守卫回退：频道取 search（容错解码），地址连本地后端。
  var fallbackChannel = window.location.search.replace(/^\?/, '');
  try {
    fallbackChannel = decodeURIComponent(fallbackChannel);
  } catch (e) { /* 畸形编码保留原文，不白屏 */ }
  resolvedWs = {
    address: 'ws://127.0.0.1:52764',
    source: 'local',
    channel: fallbackChannel
  };
}

var wsAddress = resolvedWs.address;
var wsSource = resolvedWs.source;
var myChannel = typeof resolvedWs.channel === 'string' ? resolvedWs.channel : '';

function wsSourceLabel() {
  switch (wsSource) {
    case 'url': return 'URL 参数';
    case 'stored': return '已保存的设置';
    case 'same-origin': return '同源推导';
    default: return '本地默认';
  }
}

function isValidWsAddress(address) {
  if (wsConfig && typeof wsConfig.isValidWsAddress === 'function') {
    return wsConfig.isValidWsAddress(address);
  }
  try {
    var url = new URL(address);
    return (url.protocol === 'ws:' || url.protocol === 'wss:') &&
      !!url.hostname && !url.username && !url.password;
  } catch (e) {
    return false;
  }
}

/* 频道名合法性与后端 verifyChannel 一致（汉字/字母/数字/_/-，<=20）。 */
function isValidChannelName(channel) {
  return typeof channel === 'string' &&
    /^[A-Za-z0-9\u4e00-\u9fa5_-]{1,20}$/.test(channel);
}

/* 昵称合法性与后端 verifyNickname 一致：汉字/字母/数字/_-+.:;，
   总长 <=16（汉字按 1.3 计），特殊字符 <=3。返回错误文案，合法返回 ''。 */
function nickValidationError(nick) {
  if (typeof nick !== 'string' || nick === '') {
    return '请填写昵称。';
  }
  if (!/^[a-zA-Z0-9\u4e00-\u9fa5_\-+.:;]{1,16}$/.test(nick)) {
    return '昵称只能包含汉字、字母、数字和 _-+.:;，且不超过 16 个字符。';
  }
  var weighted = nick.length +
    ((nick.match(/[\u4e00-\u9fa5]/g) || []).length * 0.3);
  if (weighted > 16) {
    return '昵称太长了（汉字占 1.3 个字符，总长不超过 16）。';
  }
  if ((nick.match(/[-_+.:;]/g) || []).length > 3) {
    return '昵称中的特殊字符（_-+.:;）不能超过 3 个。';
  }
  return '';
}

function channelValidationError(channel) {
  if (typeof channel !== 'string' || channel === '') {
    return '请填写频道名。';
  }
  if (!isValidChannelName(channel)) {
    return '频道名只能包含汉字、字母、数字、_ 和 -，且不超过 20 个字符。';
  }
  return '';
}

/* 昵称颜色只接受 #rrggbb，其余一律不用（防样式注入）。 */
function validColor(color) {
  return (typeof color === 'string' && /^#[0-9a-fA-F]{6}$/.test(color))
    ? color.toLowerCase() : '';
}

var NICK_COLOR_PALETTE = [
  '#e06c75', '#d19a66', '#e5c07b', '#98c379', '#56b6c2',
  '#61afef', '#c678dd', '#ff7eb6', '#7ec8a9', '#f2a65a'
];

function randomNickColor() {
  return NICK_COLOR_PALETTE[
    Math.floor(Math.random() * NICK_COLOR_PALETTE.length)];
}

/* 自己的昵称颜色：本地保存优先，没有则随机生成并保存。 */
function mySavedColor() {
  var saved = validColor(localStorageGet('saved-color'));
  if (!saved) {
    saved = randomNickColor();
    localStorageSet('saved-color', saved);
  }
  return saved;
}

/* emoji 短代码子集（借 hack.chat 的 :shortcode: 形制，词表自选约 40 个，
   不引入大词库）。只在普通文本 token 里转换，代码块/行内代码不转换。 */
var EMOJI_SHORTCODES = {
  ':smile:': '😄', ':laugh:': '😂', ':joy:': '😂', ':wink:': '😉',
  ':blush:': '😊', ':heart_eyes:': '😍', ':kiss:': '😘', ':thinking:': '🤔',
  ':sweat_smile:': '😅', ':cry:': '😢', ':sob:': '😭', ':angry:': '😠',
  ':sleepy:': '😪', ':dizzy:': '😵', ':mask:': '😷', ':cool:': '😎',
  ':heart:': '❤️', ':broken_heart:': '💔', ':+1:': '👍', ':-1:': '👎',
  ':ok_hand:': '👌', ':clap:': '👏', ':pray:': '🙏', ':muscle:': '💪',
  ':wave:': '👋', ':eyes:': '👀', ':fire:': '🔥', ':star:': '⭐',
  ':sparkles:': '✨', ':tada:': '🎉', ':gift:': '🎁', ':coffee:': '☕',
  ':tea:': '🍵', ':beer:': '🍺', ':cake:': '🎂', ':cat:': '🐱',
  ':dog:': '🐶', ':fish:': '🐟', ':moon:': '🌙', ':sun:': '☀️',
  ':rain:': '🌧️', ':snow:': '❄️', ':check:': '✅', ':x:': '❌',
  ':question:': '❓', ':exclamation:': '❗', ':zzz:': '💤', ':poop:': '💩'
};

function applyEmojiShortcodes(escapedText) {
  if (escapedText.indexOf(':') === -1) {
    return escapedText;
  }
  return escapedText.replace(/:[a-z0-9_+-]+:/gi, function (code) {
    var emoji = EMOJI_SHORTCODES[code.toLowerCase()];
    return emoji || code;
  });
}

/*
 * 站内频道链接。当前后端来自 URL ?ws= 时必须把 ws 参数带过去，
 * 否则邀请链接/首页链接在新标签页会连到同源或本地默认后端；
 * stored/同源/本地默认在同源新页面可自行推导，无需携带。
 * 频道名整体 encodeURIComponent，用户在聊天里打的 ?频道&ws=... 不会被
 * 当成后端参数（防把点击者带去第三方后端）。
 */
function channelHref(channel) {
  var href = '?' + encodeURIComponent(channel);
  if (wsSource === 'url') {
    href += '&ws=' + encodeURIComponent(wsAddress);
  }
  return href;
}

/* ---------- Markdown ---------- */

var markdownOptions = {
  html: false,
  xhtmlOut: false,
  breaks: true,
  langPrefix: 'language-',
  linkify: true,
  linkTarget: '_blank" rel="noopener noreferrer',
  typographer: false,
  quotes: '""\'\'',

  doHighlight: true,
  highlight: function (str, lang) {
    if (!markdownOptions.doHighlight || !window.hljs) { return ''; }
    if (lang && hljs.getLanguage && hljs.getLanguage(lang)) {
      try {
        return hljs.highlight(lang, str).value;
      } catch (__) { /* 旧版 hljs 签名不匹配时尝试新版 */ }
      try {
        return hljs.highlight(str, { language: lang }).value;
      } catch (__) { /* 落到自动识别 */ }
    }
    try {
      return hljs.highlightAuto(str).value;
    } catch (__) { /* 无高亮 */ }
    return '';
  }
};

var md = null;
if (typeof Remarkable !== 'undefined') {
  md = new Remarkable('full', markdownOptions);
}

function renderMarkdown(text) {
  if (!md) {
    return applyEmojiShortcodes(escapeHtmlText(text)).replace(/\n/g, '<br>');
  }
  try {
    return md.render(text);
  } catch (e) {
    return applyEmojiShortcodes(escapeHtmlText(text)).replace(/\n/g, '<br>');
  }
}

/* 链接白名单：http / https / mailto / 相对路径，其余一律拒绝。 */
function isAllowedLink(url) {
  if (typeof url !== 'string') {
    return false;
  }
  var trimmed = url.trim();
  if (!trimmed || /[\u0000-\u0020\u007f]/.test(trimmed)) {
    return false;
  }
  if (trimmed.indexOf('//') === 0 || trimmed.indexOf('\\\\') === 0) {
    return false; // 协议相对链接不算相对路径
  }
  var schemeMatch = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(trimmed);
  if (!schemeMatch) {
    return true; // 相对路径（含 ?频道、#锚点、/path、./path）
  }
  var scheme = schemeMatch[1].toLowerCase();
  return scheme === 'http' || scheme === 'https' || scheme === 'mailto';
}

if (md && md.inline) {
  md.inline.validateLink = isAllowedLink;
}

/* 图片：开关开启 + 白名单域名 + https + 无凭据，缺一不可。 */
var allowImages = true;
var imgHostWhitelist = [
  'i.loli.net', 's2.loli.net',					// sm.ms
  's1.ax1x.com', 's2.ax1x.com', 'z3.ax1x.com', 's4.ax1x.com',     // imgchr.com
  'i.postimg.cc',
  'bed-1254016670.cos.ap-guangzhou.myqcloud.com',
  'mrpig.eu.org'
];

function allowedImageUrl(src) {
  if (!allowImages || typeof src !== 'string') {
    return null;
  }
  var url;
  try {
    url = new URL(src);
  } catch (e) {
    return null;
  }
  if (url.protocol !== 'https:' || url.username || url.password) {
    return null;
  }
  if (imgHostWhitelist.indexOf(url.hostname) === -1) {
    return null;
  }
  return url.href;
}

if (md) {
  md.renderer.rules.image = function (tokens, idx, options) {
    var rawSrc = asString(tokens[idx].src);
    var safeSrc = allowedImageUrl(rawSrc);
    if (safeSrc) {
      var title = tokens[idx].title
        ? ' title="' + escapeHtmlText(Remarkable.utils.replaceEntities(tokens[idx].title)) + '"'
        : '';
      var alt = ' alt="' + (tokens[idx].alt
        ? escapeHtmlText(Remarkable.utils.replaceEntities(Remarkable.utils.unescapeMd(tokens[idx].alt)))
        : '') + '"';
      var suffix = options.xhtmlOut ? ' /' : '';
      return '<a href="' + escapeHtmlText(safeSrc) + '" target="_blank" rel="noopener noreferrer">' +
        '<img src="' + escapeHtmlText(safeSrc) + '"' + alt + title +
        ' referrerpolicy="no-referrer"' + suffix + '></a>';
    }
    if (isAllowedLink(rawSrc)) {
      return '<a href="' + escapeHtmlText(rawSrc) + '" target="_blank" rel="noopener noreferrer">' +
        escapeHtmlText(rawSrc) + '</a>';
    }
    return escapeHtmlText(rawSrc);
  };

  md.renderer.rules.text = function (tokens, idx) {
    var content = applyEmojiShortcodes(
      Remarkable.utils.escapeHtml(tokens[idx].content));
    if (content.indexOf('?') !== -1) {
      content = content.replace(/(^|\s)(\?)\S+?(?=[,.!?:)\u3002\uff0c\uff01\uff1f\uff1b\uff1a\uff09\u3011\u300d]?\s|$)/gm,
        function (match) {
          var rawChannel = Remarkable.utils.replaceEntities(match.trim());
          var channelLink = escapeHtmlText(rawChannel);
          var whiteSpace = match[0] !== '?' ? match[0] : '';
          return whiteSpace + '<a href="' +
            escapeHtmlText(channelHref(rawChannel.slice(1))) +
            '" target="_blank" rel="noopener noreferrer">' + channelLink + '</a>';
        });
    }
    return content;
  };

  if (typeof remarkableKatex !== 'undefined') {
    try {
      md.use(remarkableKatex);
    } catch (e) { /* LaTeX 插件不可用时跳过 */ }
  }
}

function setLatexEnabled(enabled) {
  if (!md) {
    return;
  }
  try {
    if (enabled) {
      md.inline.ruler.enable(['katex']);
      md.block.ruler.enable(['katex']);
    } else {
      md.inline.ruler.disable(['katex']);
      md.block.ruler.disable(['katex']);
    }
  } catch (e) { /* katex 规则不存在时忽略 */ }
}

/* ---------- 全局状态 ---------- */

var ws = null;
var myNick = '';
var accountStr = '';
var joined = false;
var joinPayload = null;        // 内存中保存的 join 载荷，供断线重连重加入
var pendingManualJoin = false; // 手动填写昵称加入，成功后才清旧凭证
var awaitingManualRejoin = false;
var suppressReconnect = false; // 手动取消后不死循环重连
var reconnectAttempts = 0;
var reconnectTimer = null;
var heartbeatTimer = null;
var lastSeen = 0;
var lastPingSent = 0;
var homepageMode = false;
var hasJoinedOnce = false;
var myLevel = null;
var myUtype = '';
var homeBannerShown = false;
var failureNoticeAt = 0;
var sendFailureNoticeAt = 0;
var lastSent = [''];
var lastSentPos = 0;
var windowActive = true;
var unread = 0;
var pendingFormJoin = null;   // 弹窗/首页表单填好的加入信息（断线时等重连再发）
var userMeta = {};            // nick -> {trip, color}，供用户菜单/忽略/颜色用
var MAX_MESSAGES = 3000;      // 消息 DOM 上限，超出裁剪最旧

/* 忽略名单：键为 'trip:<trip>' 或 'nick:<nick>'，localStorage 持久化。 */
function loadIgnoredUsers() {
  try {
    var parsed = JSON.parse(localStorageGet('ignored-users') || '[]');
    return Array.isArray(parsed)
      ? parsed.filter(function (k) { return typeof k === 'string'; }) : [];
  } catch (e) {
    return [];
  }
}

var ignoredUsers = loadIgnoredUsers();

function ignoreKey(nick, trip) {
  var normalized = normalizeTrip(trip);
  return normalized ? 'trip:' + normalized : 'nick:' + asString(nick);
}

function isIgnoredUser(nick, trip) {
  if (!nick || nick === '*' || nick === '!' || nick === myNick) {
    return false;
  }
  return ignoredUsers.indexOf(ignoreKey(nick, trip)) !== -1 ||
    ignoredUsers.indexOf('nick:' + nick) !== -1;
}

function setUserIgnored(nick, trip, ignored) {
  var key = ignoreKey(nick, trip);
  var idx = ignoredUsers.indexOf(key);
  if (ignored && idx === -1) {
    ignoredUsers.push(key);
  } else if (!ignored && idx !== -1) {
    ignoredUsers.splice(idx, 1);
  }
  localStorageSet('ignored-users', JSON.stringify(ignoredUsers));
}

/* 最近访问频道（借 hack.chat prevChannels）：最多 10 个，私密邀请房不记。 */
function loadPrevChannels() {
  try {
    var parsed = JSON.parse(localStorageGet('prevChannels') || '[]');
    return Array.isArray(parsed)
      ? parsed.filter(isValidChannelName).slice(0, 10) : [];
  } catch (e) {
    return [];
  }
}

function recordPrevChannel(channel) {
  if (!isValidChannelName(channel) || channel.indexOf('Pri_') === 0) {
    return;
  }
  var list = loadPrevChannels().filter(function (c) { return c !== channel; });
  list.unshift(channel);
  localStorageSet('prevChannels', JSON.stringify(list.slice(0, 10)));
}

function removeStoredInfo() {
  localStorageSet('saved-stats', 'no-saved');
  localStorageRemove('saved-nick');
  localStorageRemove('saved-trip');
  localStorageRemove('saved-key');
}

/* send 返回是否真的发出；失败由调用方保留输入并提示。 */
function send(data) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    try {
      ws.send(JSON.stringify(data));
      return true;
    } catch (e) {
      return false;
    }
  }
  return false;
}

function notify() {
  if (localStorageGet('sound-switch') !== 'true') {
    return;
  }
  var sound = document.getElementById('notify-sound');
  if (!sound || typeof sound.play !== 'function') {
    return;
  }
  try {
    var soundPromise = sound.play();
    if (soundPromise && typeof soundPromise.catch === 'function') {
      soundPromise.catch(function (error) {
        console.error('Problem playing sound:\n' + error);
      });
    }
  } catch (e) { /* 自动播放被拦截时忽略 */ }
}

function desktopNotify(args) {
  if (localStorageGet('desktop-notify') !== 'true' || !document.hidden) {
    return;
  }
  if (typeof Notification === 'undefined' ||
      Notification.permission !== 'granted') {
    return;
  }
  try {
    var sender = messageSender(args) || asString(args.nick) || 'ETO-Chat';
    var notification = new Notification(sender + ' · ' +
      (myChannel || 'ETO-Chat'), {
      body: asString(args.text).slice(0, 120)
    });
    notification.onclick = function () {
      window.focus();
      notification.close();
    };
  } catch (e) { /* 通知被浏览器拒绝时忽略 */ }
}

function isAtBottom() {
  if (!document.body) {
    return true;
  }
  return (window.innerHeight + window.scrollY) >= (document.body.scrollHeight - 40);
}

function updateTitle() {
  if (windowActive && isAtBottom()) {
    unread = 0;
  }
  var title;
  if (myChannel) {
    title = myChannel.indexOf('Pri_') === 0
      ? '随机生成的聊天室 - ETO-Chat'
      : myChannel + ' - ETO-Chat';
  } else {
    title = 'ETO-Chat';
  }
  if (unread > 0) {
    title = '[' + unread + '] ' + title;
  }
  document.title = title;
}

/* ---------- 消息渲染 ---------- */

/* 发送者：顶层 from 优先，兼容 invite 的 extraData.from。 */
function messageSender(args) {
  var extra = (args && args.extraData && typeof args.extraData === 'object')
    ? args.extraData : {};
  return asString(args && args.from) || asString(extra.from);
}

/* 后端 time 为毫秒时间戳；秒级/ISO 字符串也容错，避免显示 1970 年。 */
function normalizeMessageTime(value) {
  var time = NaN;
  if (typeof value === 'number' && isFinite(value) && value > 0) {
    time = value < 1e12 ? value * 1000 : value;
  } else if (typeof value === 'string' && value.trim() !== '') {
    var numeric = Number(value);
    time = (isFinite(numeric) && numeric > 0)
      ? (numeric < 1e12 ? numeric * 1000 : numeric)
      : Date.parse(value);
  }
  var date = new Date(isFinite(time) ? time : Date.now());
  return isNaN(date.getTime()) ? new Date() : date;
}

/* 旧后端私聊发送回显无 from、昵称为「【发送私聊】 对方」，不是收到的私聊。 */
function isOwnWhisperEcho(args) {
  return args.type === 'whisper' && !messageSender(args) &&
    asString(args.nick).indexOf('【发送私聊】') === 0;
}

function isMentioned(args) {
  if (!myNick || args.nick === myNick || messageSender(args) === myNick ||
      isOwnWhisperEcho(args)) {
    return false;
  }
  if (args.code === 'INVITE' || args.type === 'whisper' || args.type === 'invite') {
    return true;
  }
  var text = asString(args.text);
  if (!text) {
    return false;
  }
  // 转义昵称中的正则元字符；不用 \b（中文昵称后不构成单词边界会漏报），
  // 只要求昵称后不紧跟单词字符/连字符（那是更长的英文昵称）。
  var pattern = new RegExp('@' + escapeRegExp(myNick) + '(?![\\w-])', 'i');
  return pattern.test(text);
}

function countsAsUnread(args) {
  if (args.nick === myNick || messageSender(args) === myNick ||
      isOwnWhisperEcho(args)) {
    return false;
  }
  if (normalizeTrip(args.trip) === '/Time/') {
    return false;
  }
  return args.cmd === 'chat' || args.type === 'chat' ||
    args.type === 'whisper' || args.code === 'INVITE';
}

function pushMessage(args) {
  if (!args || typeof args !== 'object') {
    return null;
  }
  var text = asString(args.text);
  var nick = asString(args.nick);
  var trip = normalizeTrip(args.trip);
  var from = asString(args.from);

  var mentioned = isMentioned(args);
  var senderNick = messageSender(args) || nick;
  var ignored = isIgnoredUser(senderNick, trip) &&
    nick !== '*' && nick !== '!';
  if (mentioned && !ignored) {
    notify();
    desktopNotify(args);
  }

  var messageEl = document.createElement('div');
  messageEl.classList.add('message');
  var messageDate = normalizeMessageTime(args.time);
  messageEl.dataset.time = String(messageDate.getTime());
  if (nick) { messageEl.dataset.nick = nick; }
  if (from || messageSender(args)) {
    messageEl.dataset.from = from || messageSender(args);
  }
  if (isNonEmptyString(args.type)) { messageEl.dataset.type = args.type; }
  if (isNonEmptyString(args.code)) { messageEl.dataset.code = args.code; }

  if (mentioned && !ignored) {
    messageEl.classList.add('mention');
  }
  var role = deriveRole(args);
  if (myNick && nick === myNick) {
    messageEl.classList.add('me');
  } else if (nick === '!') {
    messageEl.classList.add('warn');
  } else if (nick === '*' || args.type === 'info' || args.type === 'emote') {
    messageEl.classList.add('info');
  } else if (role.admin) {
    messageEl.classList.add('admin');
  } else if (role.member) {
    messageEl.classList.add('member');
  }

  var nickSpanEl = document.createElement('span');
  nickSpanEl.classList.add('nick');
  messageEl.appendChild(nickSpanEl);

  if (trip) {
    var tripEl = document.createElement('span');
    tripEl.textContent = trip + ' ';
    tripEl.classList.add('trip');
    nickSpanEl.appendChild(tripEl);
  }

  if (nick) {
    var nickLinkEl = document.createElement('a');
    nickLinkEl.textContent = nick;

    nickLinkEl.onclick = function () {
      var input = $('#chatinput');
      if (!input) {
        return;
      }
      // 输入 #ban 后点击昵称封禁：优先用结构化 from 字段，不再从文本里猜。
      if (input.value.trim() === '#ban') {
        var target = from || nick;
        if (target && target !== '*' && target !== '!') {
          send({ cmd: 'ban', nick: target });
        }
        return;
      }

      // 私聊/系统消息点击后把原文插入输入框
      if (args.type === 'whisper' || nick === '*' || nick === '!') {
        insertAtCursor(text);
        input.focus();
        return;
      }

      // 引用回复：最多 8 行、单行最多 350 字，长行截断必须生效
      var lines = text.split('\n');
      var overlong = false;
      if (lines.length > 8) {
        lines = lines.slice(0, 8);
        overlong = true;
      }
      var replyText = '>' + (trip ? trip + ' ' : '') + nick + '：\n';
      lines.forEach(function (line) {
        if (line.indexOf('>>') === 0) {
          return; // 跳过二级引用
        }
        if (line.length > 350) {
          line = line.slice(0, 350) + '……';
          overlong = true;
        }
        replyText += '>' + line + '\n';
      });
      if (overlong) {
        replyText += '>……\n';
      }
      replyText += '\n';
      if (nick !== myNick) {
        replyText += '@' + nick + ' ';
      }
      replyText += input.value;
      input.value = '';
      insertAtCursor(replyText);
      input.focus();
    };

    var nickColor = validColor(args.color) ||
      (nick === myNick ? mySavedColor() : '');
    if (nickColor) {
      nickLinkEl.style.color = nickColor;
    }
    if (nick !== '*' && nick !== '!') {
      // 右键/长按昵称弹用户菜单（@他是其中一项；左键引用回复不变）。
      nickLinkEl.oncontextmenu = function (e) {
        e.preventDefault();
        openUserMenu(nick, trip, e.clientX, e.clientY);
        return false;
      };
      attachLongPress(nickLinkEl, function (x, y) {
        openUserMenu(nick, trip, x, y);
      });
    }

    nickLinkEl.title = messageDate.toLocaleString();
    nickSpanEl.appendChild(nickLinkEl);
  }

  var textEl = document.createElement('p');
  textEl.classList.add('text');
  if (ignored) {
    // 被忽略者消息折叠为一行占位，点击展开/收起原文。
    messageEl.classList.add('ignored');
    var fullHtml = renderMarkdown(text);
    var placeholder = '已忽略 ' + senderNick + ' 的消息（点击展开）';
    textEl.textContent = placeholder;
    var expanded = false;
    textEl.onclick = function () {
      expanded = !expanded;
      if (expanded) {
        textEl.innerHTML = fullHtml;
      } else {
        textEl.textContent = placeholder;
      }
    };
  } else {
    textEl.innerHTML = renderMarkdown(text);
  }
  messageEl.appendChild(textEl);

  var messagesEl = $('#messages');
  if (!messagesEl) {
    return messageEl;
  }
  var atBottom = isAtBottom();
  messagesEl.appendChild(messageEl);
  // DOM 上限：超过 MAX_MESSAGES 裁剪最旧（重新加入按钮所在消息保留）。
  while (messagesEl.children.length > MAX_MESSAGES) {
    var oldest = messagesEl.firstElementChild;
    if (oldest && oldest.querySelector &&
        oldest.querySelector('.rejoin-action') &&
        messagesEl.children.length > 1) {
      messagesEl.removeChild(messagesEl.children[1]);
    } else if (oldest) {
      messagesEl.removeChild(oldest);
    } else {
      break;
    }
  }
  if (atBottom) {
    window.scrollTo(0, document.body.scrollHeight);
  }

  if (!ignored && countsAsUnread(args)) {
    unread += 1;
  }
  updateTitle();
  return messageEl;
}

function removeRejoinButton() {
  var old = document.querySelector('.rejoin-action');
  if (old && old.parentNode) {
    old.parentNode.removeChild(old);
  }
}

/* 可点击的“重新加入”按钮（同时只保留一个）。 */
function showRejoinButton() {
  if (document.querySelector('.rejoin-action')) {
    return; // 已有按钮时不重复刷「尚未加入」消息
  }
  var messageEl = pushMessage({
    nick: '!',
    text: '尚未加入聊天室。点击下方按钮重新填写昵称加入。'
  });
  if (!messageEl) {
    return;
  }
  var button = document.createElement('button');
  button.type = 'button';
  button.className = 'rejoin-action';
  button.textContent = '重新加入';
  button.onclick = function () {
    awaitingManualRejoin = false;
    suppressReconnect = false;
    if (button.parentNode) {
      button.parentNode.removeChild(button);
    }
    if (ws && ws.readyState === WebSocket.OPEN) {
      startJoinFlow(myChannel);
    } else {
      pendingManualJoin = true;
      connect();
    }
  };
  messageEl.appendChild(button);
}

function pushConnectionFailure() {
  var now = Date.now();
  if (now - failureNoticeAt < 10000) {
    return; // 重连期间节流，避免刷屏
  }
  failureNoticeAt = now;
  pushMessage({
    nick: '!',
    text: '# dx_xb\n连接聊天室服务器失败，请稍候重试。\n' +
      '当前后端地址：`' + wsAddress + '`（来源：' + wsSourceLabel() + '）\n' +
      '如地址不对，可在侧边栏「后端地址」中修改，或检查本地后端是否已启动。'
  });
}

function insertAtCursor(text) {
  var input = $('#chatinput');
  if (!input) {
    return;
  }
  var start = input.selectionStart || 0;
  var before = input.value.substr(0, start);
  var after = input.value.substr(start);
  before += text;
  input.value = before + after;
  input.selectionStart = input.selectionEnd = before.length;
  updateInputSize();
}

/* ---------- 在线用户列表 ---------- */

var onlineUsers = [];

function userAdd(nick, meta) {
  if (!isNonEmptyString(nick)) {
    return;
  }
  var usersEl = $('#users');
  var role = deriveRole(meta && typeof meta === 'object' ? meta : {});
  userMeta[nick] = {
    trip: normalizeTrip(meta && meta.trip) ||
      (userMeta[nick] && userMeta[nick].trip) || '',
    color: validColor(meta && meta.color) ||
      (userMeta[nick] && userMeta[nick].color) || ''
  };
  var titleParts = [nick === myNick
    ? '这是你自己'
    : '点击打开 ' + nick + ' 的用户菜单（@他/私聊/邀请/忽略）'];
  if (meta && isNonEmptyString(meta.utype)) {
    titleParts.push('身份：' + meta.utype);
  }
  if (meta && typeof meta.level === 'number') {
    titleParts.push('level：' + meta.level);
  }
  if (meta && normalizeTrip(meta.trip)) {
    titleParts.push('trip：' + normalizeTrip(meta.trip));
  }

  if (onlineUsers.indexOf(nick) !== -1) {
    // 已在列表：只刷新身份信息（onlineAdd/onlineSet 重复到达时），不重复加行。
    if (usersEl) {
      Array.prototype.slice.call(usersEl.children).forEach(function (child) {
        if (child.dataset && child.dataset.nick === nick) {
          child.classList.toggle('admin', role.admin);
          child.classList.toggle('member', role.member);
          child.title = titleParts.join('；');
          var link = child.querySelector('a');
          if (link && userMeta[nick].color) {
            link.style.color = userMeta[nick].color;
          }
        }
      });
    }
    return;
  }
  onlineUsers.push(nick);
  if (!usersEl) {
    return;
  }
  var emptyEl = usersEl.querySelector('.users-empty');
  if (emptyEl) {
    usersEl.removeChild(emptyEl);
  }
  var user = document.createElement('a');
  user.textContent = nick; // textContent 必须恰为昵称，userRemove 按它匹配
  user.dataset.nick = nick;
  if (userMeta[nick].color) {
    user.style.color = userMeta[nick].color;
  }
  user.onclick = function (e) {
    if (nick === myNick) {
      return;
    }
    // 不冒泡到 document 的关菜单监听，否则刚打开就被同一次 click 关掉。
    e.stopPropagation();
    openUserMenu(nick, userMeta[nick].trip, e.clientX, e.clientY);
  };
  user.oncontextmenu = function (e) {
    if (nick === myNick) {
      return true;
    }
    e.preventDefault();
    openUserMenu(nick, userMeta[nick].trip, e.clientX, e.clientY);
    return false;
  };
  attachLongPress(user, function (x, y) {
    if (nick !== myNick) {
      openUserMenu(nick, userMeta[nick].trip, x, y);
    }
  });
  var userLi = document.createElement('li');
  userLi.dataset.nick = nick;
  userLi.title = titleParts.join('；');
  if (role.admin) { userLi.classList.add('admin'); }
  if (role.member) { userLi.classList.add('member'); }
  userLi.appendChild(user);
  usersEl.appendChild(userLi);
}

function userRemove(nick) {
  var usersEl = $('#users');
  if (usersEl) {
    // 删净所有同名条目（旧版循环中删节点会跳过相邻项）
    Array.prototype.slice.call(usersEl.children).forEach(function (child) {
      if (child.textContent === nick) {
        usersEl.removeChild(child);
      }
    });
  }
  for (var i = onlineUsers.length - 1; i >= 0; i--) {
    if (onlineUsers[i] === nick) {
      onlineUsers.splice(i, 1);
    }
  }
  delete userMeta[nick];
  showUsersEmptyPlaceholder();
}

function showUsersEmptyPlaceholder() {
  var usersEl = $('#users');
  if (!usersEl || onlineUsers.length > 0 ||
      usersEl.querySelector('.users-empty')) {
    return;
  }
  var li = document.createElement('li');
  li.className = 'users-empty';
  li.textContent = '暂无在线用户';
  usersEl.appendChild(li);
}

function usersClear() {
  var usersEl = $('#users');
  if (usersEl) {
    while (usersEl.firstChild) {
      usersEl.removeChild(usersEl.firstChild);
    }
  }
  onlineUsers.length = 0;
  userMeta = {};
  showUsersEmptyPlaceholder();
}

function userInvite(nick) {
  if (!nick || nick === myNick) {
    return; // 点自己不 invite
  }
  if (!joined) {
    pushSendFailure('尚未加入聊天室，邀请未发送。');
    return;
  }
  if (!send({ cmd: 'invite', nick: nick })) {
    pushSendFailure();
  }
}

function userIgnore(nick, trip) {
  setUserIgnored(nick, trip, true);
}

/* 长按（触屏）触发回调，并吞掉随后的 click，避免误触引用回复。 */
function attachLongPress(el, callback) {
  var timer = null;
  var fired = false;
  el.addEventListener('touchstart', function (e) {
    fired = false;
    var touch = e.touches && e.touches[0];
    var x = touch ? touch.clientX : 0;
    var y = touch ? touch.clientY : 0;
    timer = setTimeout(function () {
      fired = true;
      callback(x, y);
    }, 500);
  }, { passive: true });
  ['touchend', 'touchmove', 'touchcancel'].forEach(function (type) {
    el.addEventListener(type, function () {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    }, { passive: true });
  });
  el.addEventListener('click', function (e) {
    if (fired) {
      fired = false;
      e.preventDefault();
      e.stopPropagation();
    }
  }, true);
}

/* 用户菜单（借 hack.chat 右键菜单形制，自行实现）：
   在线列表点击/右键/长按、消息昵称右键/长按均可打开。 */
function closeUserMenu() {
  var menu = $('#user-menu');
  if (menu) {
    menu.classList.add('hidden');
    menu.innerHTML = '';
  }
}

function openUserMenu(nick, trip, x, y) {
  var menu = $('#user-menu');
  if (!menu || !nick || nick === myNick) {
    return;
  }
  menu.innerHTML = '';
  var ignored = isIgnoredUser(nick, trip);
  var items = [
    {
      label: '@' + nick,
      action: function () {
        insertAtCursor('@' + nick + ' ');
        focusChatInput();
      }
    },
    {
      label: '私聊 ' + nick,
      action: function () {
        var input = $('#chatinput');
        if (input) {
          input.value = '/w ' + nick + ' ';
          input.selectionStart = input.selectionEnd = input.value.length;
          updateInputSize();
        }
        focusChatInput();
      }
    },
    {
      label: '邀请到随机聊天室',
      action: function () { userInvite(nick); }
    },
    {
      label: ignored ? '取消忽略 ' + nick : '忽略 ' + nick,
      action: function () {
        setUserIgnored(nick, trip, !ignored);
        pushMessage({
          nick: '*',
          text: ignored
            ? '已取消忽略 ' + escapeMarkdown(nick) + '。'
            : '已忽略 ' + escapeMarkdown(nick) +
              '，其消息将折叠显示（在用户菜单里可取消）。'
        });
      }
    }
  ];
  items.forEach(function (item) {
    var button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('role', 'menuitem');
    button.textContent = item.label;
    button.onclick = function () {
      closeUserMenu();
      item.action();
    };
    menu.appendChild(button);
  });
  menu.classList.remove('hidden');
  var maxX = window.innerWidth - menu.offsetWidth - 8;
  var maxY = window.innerHeight - menu.offsetHeight - 8;
  menu.style.left = Math.max(8, Math.min(x || 8, maxX)) + 'px';
  menu.style.top = Math.max(8, Math.min(y || 8, maxY)) + 'px';
}

function focusChatInput() {
  var input = $('#chatinput');
  if (input) {
    input.focus();
  }
}

function joinedLeftEnabled() {
  var el = $('#joined-left');
  return !el || !!el.checked;
}

/* ---------- 服务器命令 ---------- */

var COMMANDS = {
  chat: function (args) {
    if (!args.type) {
      args.type = 'chat';
    }
    pushMessage(args);
  },

  info: function (args) {
    var text = asString(args.text);
    var extra = (args.extraData && typeof args.extraData === 'object')
      ? args.extraData : {};
    if (args.code === 'INVITE') {
      // 邀请人：顶层 from > extraData.from > 旧 extraData.nick。
      // 频道合法时用结构化字段重组文本，保证 ?频道 链接可点且带 ws 参数；
      // 频道名不做 Markdown 转义（Pri_x 的下划线转义会把链接频道改错）。
      var inviter = messageSender(args) || asString(extra.nick) ||
        asString(args.nick);
      if (isValidChannelName(extra.channel)) {
        text = (inviter ? escapeMarkdown(inviter) + ' ' : '') +
          '邀请您加入 ?' + extra.channel + ' 聊天室。';
      } else if (!text) {
        text = (inviter ? escapeMarkdown(inviter) + ' ' : '') +
          '邀请您加入一个聊天室。';
      }
      args.text = text;
      if (inviter) { args.from = inviter; }
      args.nick = '*';
      args.type = 'invite';
      pushMessage(args); // isMentioned 对 INVITE 触发 notify
      return;
    }
    if (args.code === 'INVITE_SENT') {
      if (isValidChannelName(extra.channel)) {
        text = '您邀请了 ' +
          (isNonEmptyString(extra.target)
            ? escapeMarkdown(extra.target) + ' ' : '') +
          '加入 ?' + extra.channel + ' 聊天室。';
      }
      if (!text) {
        return;
      }
      args.text = text;
      args.nick = '*';
      args.type = 'info'; // 自己发出的邀请不算提及/未读
      pushMessage(args);
      return;
    }
    if (!text) {
      return;
    }
    args.text = text;
    if (!isNonEmptyString(args.nick)) {
      args.nick = '*';
    }
    args.type = args.type || (args.code === 'EMOTE' ? 'emote' : 'info');
    pushMessage(args);
    if (args.code === 'KICKED_BY_SELF') {
      // /kickme 踢掉自己后不要自动重连重加入（那会抵消 kickme）；
      // 停在手动重新加入，旧 join 载荷一并清掉，点击后重新填昵称。
      joined = false;
      joinPayload = null;
      pendingManualJoin = false;
      awaitingManualRejoin = true;
      suppressReconnect = true;
      showRejoinButton();
    }
  },

  warn: function (args) {
    var text = asString(args.text);
    if (!text) {
      return;
    }
    args.text = text;
    args.nick = '!';
    pushMessage(args);
    if (args.code === 'ALREADY_JOINED') {
      // 服务端认为已加入（重复 join 的回执）：不是加入失败，
      // 不能清载荷弹重新加入，否则会和服务端互相等死。
      joined = true;
      awaitingManualRejoin = false;
      suppressReconnect = false;
      removeRejoinButton();
      startHeartbeat();
      return;
    }
    if (!joined && !homepageMode) {
      // 加入前收到 warn 视为加入失败：不自动用同一载荷死循环重连
      joinPayload = null;
      pendingManualJoin = false;
      awaitingManualRejoin = true;
      showRejoinButton();
    }
  },

  onlineSet: function (args) {
    joined = true;
    recordPrevChannel(myChannel);
    var ownColor = validColor(args.color);
    if (ownColor) {
      localStorageSet('saved-color', ownColor);
    }
    awaitingManualRejoin = false;
    suppressReconnect = false;
    reconnectAttempts = 0;
    removeRejoinButton();
    startHeartbeat();

    if (typeof args.level === 'number') { myLevel = args.level; }
    if (isNonEmptyString(args.utype)) { myUtype = args.utype; }

    // 新后端：users 为含自身在内的结构化列表 [{nick,trip,level,utype}]，
    // 顶层 level/utype 为自身身份；旧后端只有 nicks（不含自身）。
    // 两者都消费，nicks 元素为对象时同样容错。
    var entries = [];
    var seenNicks = [];
    function addEntry(nick, meta) {
      if (isNonEmptyString(nick) && seenNicks.indexOf(nick) === -1) {
        seenNicks.push(nick);
        entries.push({ nick: nick, meta: meta || {} });
      }
    }
    if (Array.isArray(args.users)) {
      args.users.forEach(function (user) {
        if (user && typeof user === 'object') {
          addEntry(asString(user.nick) || asString(user.name), user);
        } else {
          addEntry(asString(user), {});
        }
      });
    }
    if (entries.length === 0 && Array.isArray(args.nicks)) {
      args.nicks.forEach(function (nick) {
        if (nick && typeof nick === 'object') {
          addEntry(asString(nick.nick) || asString(nick.name), nick);
        } else {
          addEntry(asString(nick), {});
        }
      });
    }
    if (myNick && seenNicks.indexOf(myNick) === -1) {
      addEntry(myNick, {
        nick: myNick, trip: args.trip, level: args.level, utype: args.utype,
        color: args.color || mySavedColor()
      });
    }
    var nicks = entries.map(function (entry) { return entry.nick; });

    usersClear();
    entries.forEach(function (entry) { userAdd(entry.nick, entry.meta); });

    var trip = normalizeTrip(args.trip);
    var key = isNonEmptyString(args.key) ? args.key : '';
    if (trip && key) {
      accountStr = '[' + trip + '] ' + myNick;
    } else if (!accountStr) {
      accountStr = myNick;
    }
    var accountEl = document.getElementById('account-name');
    if (accountEl) {
      accountEl.textContent = accountStr;
    }

    // URL 指定后端时不把凭证写入 localStorage，避免发给/存下来自第三方的身份。
    if (wsSource !== 'url') {
      if (trip && key) {
        localStorageSet('saved-stats', 'ok-with-trip');
        localStorageSet('saved-nick', myNick);
        localStorageSet('saved-trip', trip);
        localStorageSet('saved-key', key);
      } else if (pendingManualJoin ||
          (localStorageGet('saved-stats') !== 'ok-with-trip' &&
           localStorageGet('saved-stats') !== 'ok-without-trip')) {
        // 手动加入成功后才清旧凭证，再保存当前昵称
        removeStoredInfo();
        localStorageSet('saved-stats', 'ok-without-trip');
        localStorageSet('saved-nick', myNick);
      }
    }
    pendingManualJoin = false;

    var versionEl = document.getElementById('version-text');
    if (versionEl) {
      versionEl.textContent = asString(args.ver);
    }

    if (accountEl && (myUtype || myLevel !== null)) {
      accountEl.title = '身份：' + (myUtype || '-') +
        (myLevel !== null ? '；level：' + myLevel : '');
    }

    pushMessage({
      nick: '*',
      text: '在线的用户：' + nicks.map(escapeMarkdown).join(', ')
    });

    if (!hasJoinedOnce) {
      hasJoinedOnce = true;
      // 桌面端加入后直接聚焦输入框可打字；触屏不抢焦点以免弹键盘。
      var input = $('#chatinput');
      if (input && window.matchMedia &&
          window.matchMedia('(pointer: fine)').matches) {
        input.focus();
      }
    }
  },

  onlineAdd: function (args) {
    var nick = asString(args.nick);
    if (!isNonEmptyString(nick)) {
      return;
    }
    userAdd(nick, args);
    if (nick !== myNick && joinedLeftEnabled()) {
      var client = normalizeClient(args.client);
      pushMessage({
        nick: '*',
        trip: normalizeTrip(args.trip),
        type: 'join',
        from: nick,
        time: args.time,
        text: escapeMarkdown(nick) + ' 加入聊天室' +
          (client ? '\n###### 来自 ' + escapeMarkdown(client) : '')
      });
    }
  },

  onlineRemove: function (args) {
    var nick = asString(args.nick);
    if (!isNonEmptyString(nick)) {
      return;
    }
    userRemove(nick);
    if (nick !== myNick && joinedLeftEnabled()) {
      pushMessage({
        nick: '*', type: 'leave', from: nick, time: args.time,
        text: escapeMarkdown(nick) + ' 离开聊天室'
      });
    }
  },

  infoInvalid: function (args) {
    removeStoredInfo();
    localStorageSet('auto-login', 'false');
    var autoLoginEl = $('#auto-login');
    if (autoLoginEl) {
      autoLoginEl.checked = false;
    }
    joined = false;
    joinPayload = null;
    pendingManualJoin = false;
    awaitingManualRejoin = true;
    pushMessage({ nick: '!', text: '账号信息验证失败，请重新填写昵称。' });
    showRejoinButton();
  },

  setinfo: function (args) {
    handleHomepageInfo(args);
  },

  pong: function () {
    /* lastSeen 已在 onmessage 统一刷新 */
  },

  html: function (args) {
    // HTML 消息功能已删除：内容只以转义文本显示，永不 innerHTML 注入。
    var sender = isNonEmptyString(args.nick) ? escapeMarkdown(args.nick) : '有人';
    var text = asString(args.text);
    pushMessage({
      nick: '*',
      text: sender + ' 发送了一条 HTML 消息，出于安全原因已转义显示：\n' +
        escapeMarkdown(text)
    });
  }
};

/* ---------- 斜杠命令表 / 补全 / 本地 /help ---------- */

/* 命令与等级按后端 ETC-main 的 requiredLevel 对齐（member>=2, admin>=4,
   root>=10）；/help 由前端本地拦截即时展示（后端亦有 /help 兜底）。
   补全列表借 hack.chat 的形制自行实现。 */
var SLASH_COMMANDS = [
  { name: 'help', args: '', desc: '显示命令帮助（本地）', level: 0 },
  { name: 'w', args: '昵称 内容', desc: '私聊指定用户', level: 1 },
  { name: 'r', args: '内容', desc: '回复最近一次私聊', level: 1 },
  { name: 'me', args: '动作', desc: '以动作形式发言', level: 1 },
  { name: 'kickme', args: '昵称', desc: '把卡住的同名连接踢出本频道', level: 1 },
  { name: 'elevate', args: '口令', desc: '用口令提升权限', level: 1 },
  { name: 'stats', args: '', desc: '查看服务器统计（member）', level: 2 },
  { name: 'ban', args: '昵称', desc: '封禁用户（admin）', level: 4 },
  { name: 'unban', args: '昵称', desc: '解除封禁（admin）', level: 4 },
  { name: 'banip', args: 'IP', desc: '封禁 IP（admin）', level: 4 },
  { name: 'unbanall', args: '', desc: '解除全部封禁（admin）', level: 4 },
  { name: 'mute', args: '昵称 [分钟]', desc: '禁言用户（admin）', level: 4 },
  { name: 'unmute', args: '昵称', desc: '解除禁言（admin）', level: 4 },
  { name: 'broadcast', args: '内容', desc: '全站广播（admin）', level: 4 },
  { name: 'roomlist', args: '', desc: '列出房间（admin）', level: 4 },
  { name: 'ipcheck', args: '规则 [类型]', desc: '查询 IP 规则（admin）', level: 4 },
  { name: 'lockroom', args: '', desc: '锁定当前房间（admin）', level: 4 },
  { name: 'unlockroom', args: '', desc: '解锁当前房间（admin）', level: 4 },
  { name: 'locksite', args: '', desc: '锁定全站（admin）', level: 4 },
  { name: 'unlocksite', args: '', desc: '解锁全站（admin）', level: 4 },
  { name: 'addmem', args: 'trip', desc: '按 trip 添加 member（admin）', level: 4 },
  { name: 'delmem', args: 'trip', desc: '按 trip 移除 member（admin）', level: 4 },
  { name: 'addadmin', args: 'trip', desc: '按 trip 添加 admin（root）', level: 10 },
  { name: 'deladmin', args: 'trip', desc: '按 trip 移除 admin（root）', level: 10 },
  { name: 'reload', args: '', desc: '重载服务端模块（root）', level: 10 }
];

function visibleSlashCommands() {
  // 已知等级时按等级过滤；未知（未加入）只露普通命令 + /help。
  var cap = (typeof myLevel === 'number') ? myLevel : 1;
  return SLASH_COMMANDS.filter(function (cmd) { return cmd.level <= cap; });
}

function showHelpMessage() {
  var lines = ['### 命令帮助', '', '| 命令 | 参数 | 说明 |', '| --- | --- | --- |'];
  visibleSlashCommands().forEach(function (cmd) {
    lines.push('| `/' + cmd.name + '` | ' + (cmd.args || '—') +
      ' | ' + cmd.desc + ' |');
  });
  lines.push(
    '',
    '### 手势与快捷键',
    '- 点消息昵称：引用回复；右键/长按昵称或点在线用户：用户菜单（@他/私聊/邀请/忽略）。',
    '- 输入 `#ban` 后点昵称：封禁（需管理员权限）。',
    '- 输入 `/` 弹出命令补全：↑↓ 选择、Tab/Enter 补全、Esc 关闭。',
    '- Tab 补全 @昵称；↑↓ 翻发送历史；Esc 清空输入。',
    '- 「预览」按钮查看 Markdown 渲染效果；支持 `:smile:`、`:heart:`、`:+1:` 等 emoji 短代码（代码块内不转换）。',
    '- 消息支持 Markdown 与（侧栏开启后）LaTeX；`?频道名` 会自动变成频道链接。'
  );
  pushMessage({ nick: '*', type: 'info', text: lines.join('\n') });
}

var commandPopupItems = [];
var commandPopupIndex = 0;

function closeCommandPopup() {
  var popup = $('#command-popup');
  if (popup) {
    popup.classList.add('hidden');
    popup.innerHTML = '';
  }
  commandPopupItems = [];
  commandPopupIndex = 0;
}

function commandPopupOpen() {
  var popup = $('#command-popup');
  return !!(popup && !popup.classList.contains('hidden') &&
    commandPopupItems.length > 0);
}

function renderCommandPopup() {
  var popup = $('#command-popup');
  if (!popup) {
    return;
  }
  popup.innerHTML = '';
  commandPopupItems.forEach(function (cmd, idx) {
    var item = document.createElement('div');
    item.className = 'command-item' +
      (idx === commandPopupIndex ? ' selected' : '');
    item.setAttribute('role', 'option');
    var name = document.createElement('span');
    name.className = 'command-name';
    name.textContent = '/' + cmd.name;
    var args = document.createElement('span');
    args.className = 'command-args';
    args.textContent = cmd.args;
    var desc = document.createElement('span');
    desc.className = 'command-desc';
    desc.textContent = cmd.desc;
    item.appendChild(name);
    item.appendChild(args);
    item.appendChild(desc);
    item.onmousedown = function (e) {
      e.preventDefault(); // 不抢输入框焦点
      completeCommand(cmd);
    };
    popup.appendChild(item);
  });
  popup.classList.toggle('hidden', commandPopupItems.length === 0);
}

/* 输入以 / 开头且还没打空格时，按前缀过滤命令。 */
function updateCommandPopup() {
  var input = $('#chatinput');
  if (!input) {
    return;
  }
  var match = /^\/([a-z]*)$/i.exec(input.value);
  if (!match) {
    closeCommandPopup();
    return;
  }
  var prefix = match[1].toLowerCase();
  commandPopupItems = visibleSlashCommands().filter(function (cmd) {
    return cmd.name.indexOf(prefix) === 0;
  });
  commandPopupIndex = 0;
  renderCommandPopup();
}

function moveCommandPopup(delta) {
  if (!commandPopupOpen()) {
    return;
  }
  var count = commandPopupItems.length;
  commandPopupIndex = (commandPopupIndex + delta + count) % count;
  renderCommandPopup();
}

function completeCommand(cmd) {
  var input = $('#chatinput');
  if (!input || !cmd) {
    return;
  }
  input.value = '/' + cmd.name + ' '; // 尾随空格使补全弹窗不再重开
  input.selectionStart = input.selectionEnd = input.value.length;
  closeCommandPopup();
  updateInputSize();
  updatePreview();
  input.focus();
}

/* ---------- 发送前预览（借 hack.chat 眼睛预览形制） ---------- */

var previewVisible = false;

function updatePreview() {
  var input = $('#chatinput');
  var preview = $('#preview');
  var button = $('#preview-button');
  var hasContent = !!(input && input.value.trim() !== '');
  if (button) {
    button.disabled = !hasContent;
  }
  if (!preview) {
    return;
  }
  if (!previewVisible || !hasContent) {
    preview.classList.add('hidden');
    preview.innerHTML = '';
    return;
  }
  // 与消息渲染同一管线（含图片白名单/链接校验/emoji），同等净化。
  preview.innerHTML = renderMarkdown(input.value);
  preview.classList.remove('hidden');
  updateInputSize();
}

/* ---------- 首页 ---------- */

/* 首页一屏加入（借 hack.chat JoinMenu + crosst 首页信息架构的形制，
   自行实现）：公告、公共频道实时人数、最近访问、在线人数/版本号。 */
function renderChannelList(listEl, channels, emptyText) {
  if (!listEl) {
    return;
  }
  listEl.innerHTML = '';
  if (!channels.length) {
    var empty = document.createElement('li');
    empty.className = 'channel-empty';
    empty.textContent = emptyText;
    listEl.appendChild(empty);
    return;
  }
  channels.forEach(function (entry) {
    var li = document.createElement('li');
    var nameLink = document.createElement('a');
    nameLink.textContent = entry.name;
    nameLink.title = '填入频道名';
    nameLink.onclick = function () {
      var channelInput = $('#home-channel');
      if (channelInput) {
        channelInput.value = entry.name;
        hideJoinError('#home-error');
        var nickInput = $('#home-nick');
        if (nickInput && !nickInput.value) {
          nickInput.focus();
        }
      }
    };
    li.appendChild(nameLink);
    if (typeof entry.count === 'number') {
      var count = document.createElement('span');
      count.className = 'channel-count';
      count.textContent = '（' + entry.count + ' 人在线）';
      li.appendChild(count);
    }
    var enter = document.createElement('a');
    enter.className = 'channel-enter';
    enter.textContent = '进入';
    enter.href = channelHref(entry.name);
    li.appendChild(enter);
    listEl.appendChild(li);
  });
}

function normalizePublicChannels(raw) {
  if (!Array.isArray(raw)) {
    return [];
  }
  var out = [];
  raw.forEach(function (entry) {
    if (entry && typeof entry === 'object' &&
        isValidChannelName(asString(entry.name)) &&
        asString(entry.name).indexOf('Pri_') !== 0) {
      out.push({
        name: asString(entry.name),
        count: (typeof entry.count === 'number' && isFinite(entry.count))
          ? entry.count : null
      });
    } else if (isValidChannelName(asString(entry)) &&
        asString(entry).indexOf('Pri_') !== 0) {
      out.push({ name: asString(entry), count: null });
    }
  });
  return out;
}

function renderHomeNotice(notice) {
  var noticeEl = $('#home-notice');
  if (!noticeEl) {
    return;
  }
  if (isNonEmptyString(notice)) {
    // 公告走与消息相同的 Markdown 净化管线（原始 HTML 转义、链接白名单）。
    noticeEl.innerHTML = renderMarkdown(notice);
    noticeEl.classList.remove('hidden');
  } else {
    noticeEl.innerHTML = '';
    noticeEl.classList.add('hidden');
  }
}

function handleHomepageInfo(args) {
  if (!homepageMode) {
    return;
  }
  homeBannerShown = true;
  var ver = asString(args.ver);
  var online = asString(args.online);
  var statusEl = $('#home-status');
  if (statusEl) {
    statusEl.textContent =
      (ver ? '版本 ' + ver + ' · ' : '') +
      '在线人数：' + (online || '获取失败') +
      ' —— 一个简洁轻小的聊天室网站';
  }
  var versionEl = document.getElementById('version-text');
  if (versionEl && ver) {
    versionEl.textContent = ver;
  }
  renderHomeNotice(args.notice);
  renderChannelList($('#home-channels'),
    normalizePublicChannels(args.channels),
    '暂无公共频道（或后端未提供频道列表），在上方填个频道名即可创建。');
}

/* getchannels 的回执：只刷新公共频道/公告，不关连接。 */
function handlePublicChannels(args) {
  if (!homepageMode) {
    return;
  }
  renderHomeNotice(args.notice);
  renderChannelList($('#home-channels'),
    normalizePublicChannels(args.channels),
    '暂无公共频道（或后端未提供频道列表），在上方填个频道名即可创建。');
}

function handleHomepageWarn(args) {
  var text = asString(args.text);
  if (!text) {
    return;
  }
  var statusEl = $('#home-status');
  if (statusEl) {
    statusEl.textContent = text;
  }
  pushMessage({ nick: '!', text: text });
}

function randomChannelName() {
  var chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  var name = '';
  for (var i = 0; i < 8; i++) {
    name += chars[Math.floor(Math.random() * chars.length)];
  }
  return name;
}

function showJoinError(selector, message) {
  var el = $(selector);
  if (el) {
    el.textContent = message;
    el.classList.remove('hidden');
  }
}

function hideJoinError(selector) {
  var el = $(selector);
  if (el) {
    el.textContent = '';
    el.classList.add('hidden');
  }
}

/* 首页表单预填：保存的昵称/颜色/记住我（密码永不预填）。
   URL 指定后端时不预填保存昵称，避免把身份信息带给第三方后端页面。 */
function initHomePanel() {
  var panel = $('#home-panel');
  if (panel) {
    panel.classList.remove('hidden');
  }
  var nickInput = $('#home-nick');
  if (nickInput && wsSource !== 'url') {
    nickInput.value = asString(localStorageGet('saved-nick'));
  }
  var remember = $('#home-remember');
  if (remember) {
    remember.checked = localStorageGet('auto-login') === 'true';
  }
  var colorInput = $('#home-color');
  if (colorInput) {
    colorInput.value = mySavedColor();
  }
  var wsWarning = $('#home-ws-warning');
  if (wsWarning && wsSource === 'url') {
    wsWarning.classList.remove('hidden');
  }
  renderChannelList($('#home-channels'), [],
    '正在获取公共频道……');
  renderChannelList($('#home-prev-channels'),
    loadPrevChannels().map(function (name) {
      return { name: name, count: null };
    }),
    '还没有最近访问的频道。');

  var dice = $('#home-dice');
  if (dice) {
    dice.onclick = function () {
      var channelInput = $('#home-channel');
      if (channelInput) {
        channelInput.value = randomChannelName();
        hideJoinError('#home-error');
      }
    };
  }

  var form = $('#home-join-form');
  if (form) {
    form.onsubmit = function (e) {
      e.preventDefault();
      var channel = ($('#home-channel') || {}).value || '';
      var nick = (($('#home-nick') || {}).value || '').trim();
      var password = ($('#home-password') || {}).value || '';
      var color = validColor(($('#home-color') || {}).value) ||
        mySavedColor();
      var rememberMe = !!(($('#home-remember') || {}).checked);
      var error = channelValidationError(channel) || nickValidationError(nick);
      if (error) {
        showJoinError('#home-error', error);
        return;
      }
      hideJoinError('#home-error');
      localStorageSet('saved-color', color);
      localStorageSet('auto-login', rememberMe ? 'true' : 'false');
      // 昵称/密码/颜色经 sessionStorage 带到频道页（不进 URL、关标签页即清），
      // 频道页读一次即删。密码不写 localStorage。
      try {
        window.sessionStorage.setItem('eto-pending-join', JSON.stringify({
          channel: channel, nick: nick, password: password,
          color: color, remember: rememberMe
        }));
      } catch (err) { /* sessionStorage 不可用时频道页会再弹加入表单 */ }
      window.location.href = channelHref(channel);
    };
  }
}

/* ---------- 加入流程（弹窗，替代原生 prompt/confirm） ---------- */

function readPendingJoin(channel) {
  var raw = null;
  try {
    raw = window.sessionStorage.getItem('eto-pending-join');
    if (raw) {
      window.sessionStorage.removeItem('eto-pending-join');
    }
  } catch (e) { /* 读不到就走弹窗 */ }
  if (!raw) {
    return null;
  }
  try {
    var parsed = JSON.parse(raw);
    if (parsed && parsed.channel === channel &&
        !nickValidationError(asString(parsed.nick))) {
      return {
        nick: asString(parsed.nick),
        password: asString(parsed.password),
        color: validColor(parsed.color) || mySavedColor(),
        remember: parsed.remember === true
      };
    }
  } catch (e) { /* 畸形数据忽略 */ }
  return null;
}

/* 用表单信息发起 join（连接未就绪时先存 pendingFormJoin 等重连）。 */
function submitJoinForm(channel, form) {
  myNick = form.nick;
  accountStr = form.nick;
  pendingManualJoin = true;
  localStorageSet('saved-color', form.color);
  localStorageSet('auto-login', form.remember ? 'true' : 'false');
  var autoLoginEl = $('#auto-login');
  if (autoLoginEl) {
    autoLoginEl.checked = form.remember;
  }
  joinPayload = {
    cmd: 'join', channel: channel, nick: form.nick,
    clientName: clientName, color: form.color
  };
  if (form.password) {
    joinPayload.password = form.password;
  }
  if (ws && ws.readyState === WebSocket.OPEN) {
    send(joinPayload);
  } else {
    pendingFormJoin = form;
    connect();
  }
}

function closeJoinModal() {
  var modal = $('#join-modal');
  if (modal) {
    modal.classList.add('hidden');
  }
}

/* 取消加入：明确给出「重新加入」按钮，不再无入口（修 crosst 摩擦点）。 */
function cancelJoin() {
  closeJoinModal();
  awaitingManualRejoin = true;
  suppressReconnect = true;
  showRejoinButton();
}

function openJoinModal(channel, savedAccount, savedPayload) {
  var modal = $('#join-modal');
  if (!modal) {
    cancelJoin();
    return;
  }
  var title = $('#join-modal-title');
  if (title) {
    title.textContent = '加入「' + channel + '」';
  }
  var savedSection = $('#join-saved');
  var form = $('#join-form');
  var wsWarning = $('#join-ws-warning');
  if (wsWarning) {
    wsWarning.classList.toggle('hidden', wsSource !== 'url');
  }
  hideJoinError('#join-error');
  modal.classList.remove('hidden');

  function showManualForm() {
    if (savedSection) { savedSection.classList.add('hidden'); }
    if (form) { form.classList.remove('hidden'); }
    var nickInput = $('#join-nick');
    if (nickInput && wsSource !== 'url' && !nickInput.value) {
      nickInput.value = asString(localStorageGet('saved-nick'));
    }
    var remember = $('#join-remember');
    if (remember) {
      remember.checked = localStorageGet('auto-login') === 'true';
    }
    var colorInput = $('#join-color');
    if (colorInput) {
      colorInput.value = mySavedColor();
    }
    if (nickInput) {
      nickInput.focus();
    }
  }

  if (savedAccount && savedPayload) {
    if (form) { form.classList.add('hidden'); }
    if (savedSection) { savedSection.classList.remove('hidden'); }
    var accountEl = $('#join-saved-account');
    if (accountEl) {
      accountEl.textContent = savedAccount;
    }
    var yes = $('#join-saved-yes');
    if (yes) {
      yes.onclick = function () {
        closeJoinModal();
        myNick = savedPayload.nick;
        accountStr = savedAccount;
        joinPayload = savedPayload;
        if (!send(joinPayload)) {
          pendingFormJoin = null;
          connect();
        }
      };
      yes.focus();
    }
    var other = $('#join-saved-other');
    if (other) {
      other.onclick = showManualForm;
    }
    var savedCancel = $('#join-saved-cancel');
    if (savedCancel) {
      savedCancel.onclick = cancelJoin;
    }
  } else {
    showManualForm();
  }

  if (form) {
    form.onsubmit = function (e) {
      e.preventDefault();
      var nick = (($('#join-nick') || {}).value || '').trim();
      var password = ($('#join-password') || {}).value || '';
      var color = validColor(($('#join-color') || {}).value) ||
        mySavedColor();
      var rememberMe = !!(($('#join-remember') || {}).checked);
      var error = nickValidationError(nick);
      if (error) {
        showJoinError('#join-error', error);
        return;
      }
      hideJoinError('#join-error');
      closeJoinModal();
      submitJoinForm(channel, {
        nick: nick, password: password, color: color, remember: rememberMe
      });
    };
  }
  var cancel = $('#join-cancel');
  if (cancel) {
    cancel.onclick = cancelJoin;
  }
}

function startJoinFlow(channel) {
  // 重连时优先用内存中的 join 载荷重加入，不再弹框。
  if (joinPayload) {
    send(joinPayload);
    return;
  }
  if (pendingFormJoin) {
    var form = pendingFormJoin;
    pendingFormJoin = null;
    submitJoinForm(channel, form);
    return;
  }
  // 首页表单带过来的加入信息（用户刚亲手填的，含 ?ws= 场景）。
  var pending = readPendingJoin(channel);
  if (pending) {
    submitJoinForm(channel, pending);
    return;
  }

  // URL 指定后端时不自动发送保存的 saved-key/trip，强制手动填写昵称。
  if (wsSource !== 'url') {
    var stats = localStorageGet('saved-stats');
    var savedNick = localStorageGet('saved-nick');
    if ((stats === 'ok-with-trip' || stats === 'ok-without-trip') &&
        isNonEmptyString(savedNick)) {
      var payload = {
        cmd: 'join', channel: channel,
        nick: savedNick.trim(), clientName: clientName,
        color: mySavedColor()
      };
      var savedAccount = payload.nick;
      if (stats === 'ok-with-trip') {
        var trip = localStorageGet('saved-trip');
        var key = localStorageGet('saved-key');
        if (!isNonEmptyString(trip) || !isNonEmptyString(key)) {
          removeStoredInfo(); // 凭证不完整，绝不发出 null 导致后端断连
          payload = null;
        } else {
          payload.trip = trip;
          payload.key = key;
          savedAccount = '[' + trip + '] ' + payload.nick;
        }
      }
      if (payload) {
        if (localStorageGet('auto-login') === 'true') {
          myNick = payload.nick;
          accountStr = savedAccount;
          joinPayload = payload;
          send(joinPayload);
          return;
        }
        // 未开自动登录：弹窗确认（按钮替代 confirm），可换昵称/取消。
        openJoinModal(channel, savedAccount, payload);
        return;
      }
    } else if (stats === 'ok-with-trip' || stats === 'ok-without-trip') {
      removeStoredInfo();
    }
  }

  openJoinModal(channel, null, null);
}

/* ---------- 连接管理：重连 + 心跳 ---------- */

function stopHeartbeat() {
  if (heartbeatTimer !== null) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
}

function startHeartbeat() {
  stopHeartbeat();
  lastPingSent = Date.now();
  heartbeatTimer = setInterval(function () {
    if (!joined) {
      return;
    }
    var now = Date.now();
    if (lastSeen && now - lastSeen > 75000) {
      if (ws) {
        try { ws.close(); } catch (e) { /* 触发 onclose 走重连 */ }
      }
      return;
    }
    if (now - lastPingSent >= 30000) {
      lastPingSent = now;
      send({ cmd: 'ping' });
    }
  }, 5000);
}

function scheduleReconnect() {
  if (suppressReconnect || awaitingManualRejoin || reconnectTimer !== null) {
    return;
  }
  if (homepageMode && homeBannerShown) {
    return; // 首页 getinfo 后服务端主动断开是正常流程，不重连刷屏
  }
  var delay = Math.min(30000, 1000 * Math.pow(2, reconnectAttempts));
  delay += Math.floor(Math.random() * 1000); // jitter
  if (delay > 30000) {
    delay = 30000;
  }
  reconnectAttempts += 1;
  pushMessage({
    nick: '*',
    text: '与服务器的连接已断开，' + Math.round(delay / 1000) + ' 秒后自动重连……'
  });
  reconnectTimer = setTimeout(function () {
    reconnectTimer = null;
    connect();
  }, delay);
}

function connect() {
  if (ws && (ws.readyState === WebSocket.OPEN ||
      ws.readyState === WebSocket.CONNECTING)) {
    return; // 已有连接/正在连接：不叠第二个 socket（会双弹昵称框/双 join）
  }
  if (reconnectTimer !== null) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  var socket;
  try {
    socket = new WebSocket(wsAddress);
  } catch (e) {
    pushConnectionFailure();
    scheduleReconnect();
    return;
  }
  ws = socket;
  joined = false;

  socket.onopen = function () {
    if (ws !== socket) { return; } // 过期 socket 的事件一律忽略
    lastSeen = Date.now();
    if (homepageMode) {
      send({ cmd: 'getinfo' });
    } else {
      startJoinFlow(myChannel);
    }
  };

  socket.onmessage = function (message) {
    if (ws !== socket) { return; }
    lastSeen = Date.now(); // 任何消息都刷新存活时间
    var args;
    try {
      args = JSON.parse(message.data);
    } catch (e) {
      return;
    }
    if (!args || typeof args !== 'object' || typeof args.cmd !== 'string') {
      return;
    }
    if (homepageMode) {
      if (args.cmd === 'setinfo') {
        handleHomepageInfo(args);
      } else if (args.cmd === 'publicchannels') {
        handlePublicChannels(args);
      } else if (args.cmd === 'warn') {
        handleHomepageWarn(args);
      }
      return;
    }
    if (Object.prototype.hasOwnProperty.call(COMMANDS, args.cmd)) {
      COMMANDS[args.cmd](args);
    }
    // 未知 cmd 直接忽略
  };

  socket.onerror = function () {
    if (ws !== socket) { return; }
    pushConnectionFailure();
  };

  socket.onclose = function () {
    if (ws !== socket) { return; }
    joined = false;
    stopHeartbeat();
    ws = null;
    usersClear(); // 断线后在线列表即失效，不留可点的旧名单
    if (homepageMode && homeBannerShown) {
      return; // 首页信息已拿到，服务端断开属正常，不重连
    }
    if (suppressReconnect || awaitingManualRejoin) {
      return; // 手动取消/等待手动重新加入，不死循环
    }
    // 含首次连接就失败的情况：自动重连，join 载荷或加入流程会在重连后重走
    scheduleReconnect();
  };
}

/* ---------- 输入与提交 ---------- */

function pushSendFailure(text) {
  var now = Date.now();
  if (now - sendFailureNoticeAt < 3000) {
    return;
  }
  sendFailureNoticeAt = now;
  pushMessage({
    nick: '!',
    text: text || '尚未连接到服务器，消息未发送（输入内容已保留）。'
  });
}

function submitChat() {
  var input = $('#chatinput');
  if (!input) {
    return;
  }
  var text = input.value;
  if (text.trim() === '') {
    return; // 纯空白不发
  }
  if (/^\/help(\s|$)/i.test(text.trim())) {
    input.value = '';
    lastSent[0] = text;
    lastSent.unshift('');
    if (lastSent.length > 100) {
      lastSent.length = 100;
    }
    lastSentPos = 0;
    closeCommandPopup();
    previewVisible = false;
    updatePreview();
    updateInputSize();
    showHelpMessage();
    return;
  }
  if (text.length > 16000) {
    pushMessage({
      nick: '!',
      text: '消息过长（' + text.length + ' 字，上限 16000 字），未发送。'
    });
    return;
  }
  if (!homepageMode && !joined) {
    // 未加入时后端会以权限不足拒绝并丢弃消息；本地先拦下并保留输入。
    pushSendFailure('尚未加入聊天室，消息未发送（输入内容已保留）。' +
      '请先完成昵称加入，或点击「重新加入」。');
    return;
  }
  if (!send({ cmd: 'chat', text: text })) {
    pushSendFailure();
    return; // 失败保留输入
  }
  input.value = '';
  lastSent[0] = text;
  lastSent.unshift('');
  if (lastSent.length > 100) {
    lastSent.length = 100; // 历史封顶 100
  }
  lastSentPos = 0;
  closeCommandPopup();
  previewVisible = false;
  updatePreview();
  updateInputSize();
}

function updateInputSize() {
  var input = $('#chatinput');
  var footer = $('#footer');
  if (!input || !footer) {
    return;
  }
  var atBottom = isAtBottom();
  input.style.height = '0px';
  input.style.height = (input.scrollHeight + 1) + 'px';
  document.body.style.marginBottom = footer.offsetHeight + 'px';
  if (atBottom) {
    window.scrollTo(0, document.body.scrollHeight);
  }
}

/* ---------- 侧边栏与设置 ---------- */

function isSidebarPinned() {
  var pin = $('#pin-sidebar');
  return !!(pin && pin.checked);
}

function syncSidebarToggle() {
  var toggle = $('#sidebar-toggle');
  var content = $('#sidebar-content');
  if (toggle && content) {
    toggle.setAttribute('aria-expanded',
      content.classList.contains('hidden') ? 'false' : 'true');
  }
}

function openSidebar() {
  var content = $('#sidebar-content');
  var sidebar = $('#sidebar');
  if (content) {
    content.classList.remove('hidden');
  }
  if (sidebar) {
    sidebar.classList.add('expand');
  }
  syncSidebarToggle();
}

function closeSidebar(force) {
  if (!force && isSidebarPinned()) {
    return;
  }
  var content = $('#sidebar-content');
  var sidebar = $('#sidebar');
  if (content) {
    content.classList.add('hidden');
  }
  if (sidebar) {
    sidebar.classList.remove('expand');
  }
  syncSidebarToggle();
}

function bindCheckbox(id, storageKey, onChange) {
  var el = document.getElementById(id);
  if (!el) {
    return null;
  }
  el.onchange = function (e) {
    var enabled = !!e.target.checked;
    if (storageKey) {
      localStorageSet(storageKey, enabled);
    }
    if (onChange) {
      onChange(enabled);
    }
  };
  return el;
}

function restoreCheckbox(id, storageKey, defaultChecked) {
  var el = document.getElementById(id);
  if (!el) {
    return null;
  }
  var stored = localStorageGet(storageKey);
  el.checked = stored === null ? !!defaultChecked : stored === 'true';
  return el;
}

/* ---------- 主题 ---------- */

var schemes = [
  '黑色系 - 寒夜',
  '黑色系 - 都市',
  '黑色系 - 荧黄',
  '黑色系 - 晨雾',
  '黑色系 - 新春',
  '黑色系 - 纯黑',
  '黑色系 - 终端',
  '青色系 - 初夏',
  '白色系 - 入冬',
  '白色系 - 晨光'
];

var highlights = [
  'agate',
  'androidstudio',
  'atom-one-dark',
  'darcula',
  'github',
  'rainbow',
  'tomorrow',
  'xcode',
  'zenburn'
];

var schemeHighlights = {
  '黑色系 - 寒夜': 'rainbow',
  '黑色系 - 都市': 'atom-one-dark',
  '黑色系 - 荧黄': 'zenburn',
  '黑色系 - 晨雾': 'rainbow',
  '黑色系 - 新春': 'zenburn',
  '黑色系 - 纯黑': 'atom-one-dark',
  '黑色系 - 终端': 'zenburn',
  '青色系 - 初夏': 'tomorrow',
  '白色系 - 入冬': 'xcode',
  '白色系 - 晨光': 'github'
};

var DEFAULT_SCHEME = '黑色系 - 寒夜';
var DEFAULT_HIGHLIGHT = 'rainbow';
var currentScheme = DEFAULT_SCHEME;
var currentHighlight = DEFAULT_HIGHLIGHT;

function setScheme(scheme) {
  if (schemes.indexOf(scheme) === -1) {
    scheme = DEFAULT_SCHEME; // 白名单外一律回退，不拼路径
  }
  var link = $('#scheme-link');
  currentScheme = scheme;
  if (link) {
    link.onload = function () {
      localStorageSet('scheme', scheme); // 加载成功才持久化
    };
    link.onerror = function () {
      // 回退寒夜且不持久化坏选择
      if (localStorageGet('scheme') === scheme) {
        localStorageRemove('scheme');
      }
      if (scheme !== DEFAULT_SCHEME) {
        currentScheme = DEFAULT_SCHEME;
        var selector = $('#scheme-selector');
        if (selector) {
          selector.value = DEFAULT_SCHEME;
        }
        link.onerror = null;
        link.href = 'schemes/' + encodeURIComponent(DEFAULT_SCHEME) + '.css';
      }
    };
    link.href = 'schemes/' + encodeURIComponent(scheme) + '.css';
  } else {
    localStorageSet('scheme', scheme);
  }
  if (schemeHighlights[scheme]) {
    setHighlight(schemeHighlights[scheme]);
  }
}

function setHighlight(highlight) {
  if (highlights.indexOf(highlight) === -1) {
    highlight = DEFAULT_HIGHLIGHT;
  }
  var link = $('#highlight-link');
  currentHighlight = highlight;
  if (link) {
    link.onload = function () {
      localStorageSet('highlight', highlight);
    };
    link.onerror = function () {
      if (localStorageGet('highlight') === highlight) {
        localStorageRemove('highlight');
      }
      if (highlight !== DEFAULT_HIGHLIGHT) {
        currentHighlight = DEFAULT_HIGHLIGHT;
        var selector = $('#highlight-selector');
        if (selector) {
          selector.value = DEFAULT_HIGHLIGHT;
        }
        link.onerror = null;
        link.href = 'vendor/hljs/styles/' +
          encodeURIComponent(DEFAULT_HIGHLIGHT) + '.min.css';
      }
    };
    link.href = 'vendor/hljs/styles/' + encodeURIComponent(highlight) + '.min.css';
  } else {
    localStorageSet('highlight', highlight);
  }
}

function initSchemes() {
  var schemeSelector = $('#scheme-selector');
  if (schemeSelector) {
    schemes.forEach(function (scheme) {
      var option = document.createElement('option');
      option.textContent = scheme;
      option.value = scheme;
      schemeSelector.appendChild(option);
    });
    schemeSelector.onchange = function (e) {
      setScheme(e.target.value);
    };
  }
  var highlightSelector = $('#highlight-selector');
  if (highlightSelector) {
    highlights.forEach(function (highlight) {
      var option = document.createElement('option');
      option.textContent = highlight;
      option.value = highlight;
      highlightSelector.appendChild(option);
    });
    highlightSelector.onchange = function (e) {
      setHighlight(e.target.value);
    };
  }

  var storedScheme = localStorageGet('scheme');
  setScheme(schemes.indexOf(storedScheme) !== -1 ? storedScheme : DEFAULT_SCHEME);
  var storedHighlight = localStorageGet('highlight');
  if (highlights.indexOf(storedHighlight) !== -1) {
    setHighlight(storedHighlight);
  }
  if (schemeSelector) {
    schemeSelector.value = currentScheme;
  }
  if (highlightSelector) {
    highlightSelector.value = currentHighlight;
  }
}

/* ---------- 事件绑定（全部 null 守卫） ---------- */

function bindUi() {
  var sendButton = $('#send-button');
  if (sendButton) {
    sendButton.onclick = function () {
      submitChat();
      var input = $('#chatinput');
      if (input) {
        input.focus();
      }
    };
  }

  var sidebarToggle = $('#sidebar-toggle');
  if (sidebarToggle) {
    sidebarToggle.onclick = function (e) {
      e.stopPropagation();
      var content = $('#sidebar-content');
      if (content && content.classList.contains('hidden')) {
        openSidebar();
      } else {
        closeSidebar(true); // toggle 明确切换，pin 也不拦
      }
    };
  }

  document.addEventListener('click', function (e) {
    var sidebar = $('#sidebar');
    var toggle = $('#sidebar-toggle');
    if (!sidebar) {
      return;
    }
    if (sidebar.contains(e.target) || (toggle && toggle.contains(e.target))) {
      return;
    }
    closeSidebar(); // 点外部关闭，pin 时 closeSidebar 内部不关
  });

  var sidebar = $('#sidebar');
  if (sidebar) {
    sidebar.onmouseenter = function () {
      openSidebar();
    };
    sidebar.onmouseleave = function () {
      closeSidebar();
    };
  }

  var footer = $('#footer');
  if (footer) {
    footer.onclick = function (e) {
      if (e.target && e.target.id === 'send-button') {
        return;
      }
      var input = $('#chatinput');
      if (input) {
        input.focus();
      }
    };
  }

  var chatForm = $('#chatform');
  if (chatForm) {
    chatForm.onsubmit = function (e) {
      e.preventDefault();
      submitChat();
    };
  }

  var input = $('#chatinput');
  if (input) {
    input.oninput = function () {
      updateInputSize();
      updateCommandPopup();
      updatePreview();
    };
    input.onkeydown = function (e) {
      var key = e.key || '';
      if (!key) {
        var keyMap = {
          13: 'Enter', 38: 'ArrowUp', 40: 'ArrowDown',
          27: 'Escape', 9: 'Tab'
        };
        key = keyMap[e.keyCode] || '';
      }

      if (commandPopupOpen() && key === 'ArrowDown') {
        e.preventDefault();
        moveCommandPopup(1);
      } else if (commandPopupOpen() && key === 'ArrowUp') {
        e.preventDefault();
        moveCommandPopup(-1);
      } else if (commandPopupOpen() && (key === 'Tab' ||
          (key === 'Enter' && !e.shiftKey &&
           !(e.isComposing || e.keyCode === 229)))) {
        e.preventDefault();
        completeCommand(commandPopupItems[commandPopupIndex]);
      } else if (commandPopupOpen() && key === 'Escape') {
        e.preventDefault();
        closeCommandPopup();
      } else if (key === 'Enter' && !e.shiftKey) {
        if (e.isComposing || e.keyCode === 229) {
          return; // IME 选词回车不发送
        }
        e.preventDefault();
        submitChat();
      } else if (key === 'ArrowUp') {
        if (e.target.selectionStart === 0 && lastSentPos < lastSent.length - 1) {
          e.preventDefault();
          if (lastSentPos === 0) {
            lastSent[0] = e.target.value;
          }
          lastSentPos += 1;
          e.target.value = lastSent[lastSentPos];
          e.target.selectionStart = e.target.selectionEnd = e.target.value.length;
          updateInputSize();
        }
      } else if (key === 'ArrowDown') {
        if (e.target.selectionStart === e.target.value.length && lastSentPos > 0) {
          e.preventDefault();
          lastSentPos -= 1;
          e.target.value = lastSent[lastSentPos];
          e.target.selectionStart = e.target.selectionEnd = e.target.value.length;
          updateInputSize();
        }
      } else if (key === 'Escape') {
        e.preventDefault();
        e.target.value = '';
        lastSentPos = 0;
        lastSent[0] = '';
        updateInputSize();
      } else if (key === 'Tab') {
        if (e.ctrlKey) {
          return;
        }
        e.preventDefault();
        var pos = e.target.selectionStart || 0;
        var text = e.target.value;
        var index = text.lastIndexOf('@', pos);
        var autocompleted = false;
        if (index >= 0) {
          var stub = text.substring(index + 1, pos).toLowerCase();
          var matches = onlineUsers.filter(function (nick) {
            return nick.toLowerCase().indexOf(stub) === 0;
          });
          if (matches.length > 0) {
            autocompleted = true;
            if (matches.length === 1) {
              insertAtCursor(matches[0].substr(stub.length) + ' ');
            }
          }
        }
        if (!autocompleted) {
          insertAtCursor('\t');
        }
      }
      updateCommandPopup();
      updatePreview();
    };
  }

  var clearMessages = $('#clear-messages');
  if (clearMessages) {
    clearMessages.onclick = function () {
      var messages = $('#messages');
      if (messages) {
        messages.innerHTML = '';
      }
      if (awaitingManualRejoin) {
        showRejoinButton(); // 清空不能把唯一的重新加入入口也清掉
      }
    };
  }

  var clearAccount = $('#clear-account');
  if (clearAccount) {
    clearAccount.onclick = function () {
      removeStoredInfo();
      accountStr = '';
      var accountEl = document.getElementById('account-name');
      if (accountEl) {
        accountEl.textContent = '未保存';
      }
      var autoLoginEl = $('#auto-login');
      if (autoLoginEl) {
        autoLoginEl.checked = false;
        autoLoginEl.disabled = false; // 恢复 auto-login 可用，不再禁用
      }
      localStorageSet('auto-login', 'false');
      pushMessage({ nick: '*', text: '记录的账号信息已删除。' });
    };
  }

  /* 后端地址设置 */
  var wsAddressInput = $('#ws-address');
  if (wsAddressInput) {
    wsAddressInput.value = wsAddress; // 显示当前实际地址
  }
  // 保存/清除后去掉 URL 里的 ?ws= 再跳转：否则 URL 参数优先级最高，
  // 侧边栏改的地址永远不生效。频道名保留。
  function reloadWithoutWsParam() {
    var search = myChannel ? '?' + encodeURIComponent(myChannel) : '';
    window.location.href = window.location.pathname + search;
  }
  var wsApply = $('#ws-address-apply');
  if (wsApply) {
    wsApply.onclick = function () {
      var value = wsAddressInput ? wsAddressInput.value.trim() : '';
      if (!isValidWsAddress(value)) {
        pushMessage({
          nick: '!',
          text: '后端地址无效：只允许 ws:// 或 wss:// 且不能包含用户名/密码，未保存。'
        });
        return;
      }
      localStorageSet('eto-ws-address', value);
      reloadWithoutWsParam();
    };
  }
  var wsClear = $('#ws-address-clear');
  if (wsClear) {
    wsClear.onclick = function () {
      localStorageRemove('eto-ws-address');
      reloadWithoutWsParam();
    };
  }

  /* 设置项恢复与持久化 */
  restoreCheckbox('auto-login', 'auto-login', false);
  bindCheckbox('auto-login', 'auto-login');

  var pinEl = restoreCheckbox('pin-sidebar', 'pin-sidebar', false);
  if (pinEl && pinEl.checked) {
    openSidebar();
  }
  bindCheckbox('pin-sidebar', 'pin-sidebar', function (enabled) {
    if (enabled) {
      openSidebar();
    }
  });

  restoreCheckbox('sound-switch', 'sound-switch', false);
  bindCheckbox('sound-switch', 'sound-switch');

  restoreCheckbox('joined-left', 'joined-left', true);
  bindCheckbox('joined-left', 'joined-left');

  var latexEl = restoreCheckbox('parse-latex', 'parse-latex', false);
  setLatexEnabled(!!(latexEl && latexEl.checked));
  bindCheckbox('parse-latex', 'parse-latex', setLatexEnabled);

  var highlightEl = restoreCheckbox('syntax-highlight', 'syntax-highlight', true);
  markdownOptions.doHighlight = !highlightEl || !!highlightEl.checked;
  bindCheckbox('syntax-highlight', 'syntax-highlight', function (enabled) {
    markdownOptions.doHighlight = enabled;
  });

  var previewButton = $('#preview-button');
  if (previewButton) {
    previewButton.onclick = function () {
      previewVisible = !previewVisible;
      updatePreview();
      focusChatInput();
    };
  }

  var showHelp = $('#show-help');
  if (showHelp) {
    showHelp.onclick = function () {
      closeSidebar(true);
      showHelpMessage();
      window.scrollTo(0, document.body.scrollHeight);
    };
  }

  restoreCheckbox('desktop-notify', 'desktop-notify', false);
  bindCheckbox('desktop-notify', 'desktop-notify', function (enabled) {
    if (!enabled) {
      return;
    }
    if (typeof Notification === 'undefined') {
      pushMessage({ nick: '!', text: '当前浏览器不支持桌面通知。' });
      var el = $('#desktop-notify');
      if (el) { el.checked = false; }
      localStorageSet('desktop-notify', 'false');
      return;
    }
    if (Notification.permission === 'default') {
      Notification.requestPermission().then(function (permission) {
        if (permission !== 'granted') {
          var el2 = $('#desktop-notify');
          if (el2) { el2.checked = false; }
          localStorageSet('desktop-notify', 'false');
          pushMessage({
            nick: '!',
            text: '桌面通知权限未授予，已关闭该开关。'
          });
        }
      });
    } else if (Notification.permission === 'denied') {
      var el3 = $('#desktop-notify');
      if (el3) { el3.checked = false; }
      localStorageSet('desktop-notify', 'false');
      pushMessage({
        nick: '!',
        text: '桌面通知已被浏览器拒绝，请在浏览器站点设置中允许后再开启。'
      });
    }
  });

  document.addEventListener('click', function (e) {
    var menu = $('#user-menu');
    if (menu && !menu.classList.contains('hidden') &&
        !menu.contains(e.target)) {
      closeUserMenu();
    }
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      closeUserMenu();
    }
  });
  window.addEventListener('scroll', closeUserMenu, { passive: true });

  showUsersEmptyPlaceholder();

  var imagesEl = restoreCheckbox('allow-imgur', 'allow-imgur', true);
  allowImages = !imagesEl || !!imagesEl.checked;
  bindCheckbox('allow-imgur', 'allow-imgur', function (enabled) {
    allowImages = enabled;
  });
}

window.onfocus = function () {
  windowActive = true;
  updateTitle();
};

window.onblur = function () {
  windowActive = false;
};

document.addEventListener('visibilitychange', function () {
  windowActive = !document.hidden;
  if (windowActive) {
    updateTitle();
  }
});

window.onscroll = function () {
  if (isAtBottom()) {
    updateTitle();
  }
};

/* ---------- main ---------- */

bindUi();
initSchemes();
updateInputSize();
updateTitle();

if (myChannel === '') {
  homepageMode = true;
  var footerEl = $('#footer');
  if (footerEl) {
    footerEl.classList.add('hidden');
  }
  // 首页也要能打开侧栏改设置/后端地址：侧栏与 ☰ 开关保持可见。
  initHomePanel();
  connect();
} else {
  connect();
}
