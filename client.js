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
    return escapeHtmlText(text).replace(/\n/g, '<br>');
  }
  try {
    return md.render(text);
  } catch (e) {
    return escapeHtmlText(text).replace(/\n/g, '<br>');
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
    var content = Remarkable.utils.escapeHtml(tokens[idx].content);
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

  if (isMentioned(args)) {
    notify();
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

    nickLinkEl.oncontextmenu = function (e) {
      if (args.type === 'whisper' || nick === '*' || nick === '!') {
        return true;
      }
      e.preventDefault();
      insertAtCursor('@' + nick + ' ');
      var input = $('#chatinput');
      if (input) {
        input.focus();
      }
      return false;
    };

    nickLinkEl.title = messageDate.toLocaleString();
    nickSpanEl.appendChild(nickLinkEl);
  }

  var textEl = document.createElement('p');
  textEl.classList.add('text');
  textEl.innerHTML = renderMarkdown(text);
  messageEl.appendChild(textEl);

  var messagesEl = $('#messages');
  if (!messagesEl) {
    return messageEl;
  }
  var atBottom = isAtBottom();
  messagesEl.appendChild(messageEl);
  if (atBottom) {
    window.scrollTo(0, document.body.scrollHeight);
  }

  if (countsAsUnread(args)) {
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
      if (!getNickToJoin(myChannel)) {
        awaitingManualRejoin = true;
        showRejoinButton();
      }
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
var ignoredUsers = [];

function userAdd(nick, meta) {
  if (!isNonEmptyString(nick)) {
    return;
  }
  var usersEl = $('#users');
  var role = deriveRole(meta && typeof meta === 'object' ? meta : {});
  var titleParts = [nick === myNick
    ? '这是你自己'
    : '点击邀请 ' + nick + ' 到一个随机生成的聊天室'];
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
        }
      });
    }
    return;
  }
  onlineUsers.push(nick);
  if (!usersEl) {
    return;
  }
  var user = document.createElement('a');
  user.textContent = nick; // textContent 必须恰为昵称，userRemove 按它匹配
  user.dataset.nick = nick;
  user.onclick = function () {
    userInvite(nick);
  };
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
}

function usersClear() {
  var usersEl = $('#users');
  if (usersEl) {
    while (usersEl.firstChild) {
      usersEl.removeChild(usersEl.firstChild);
    }
  }
  onlineUsers.length = 0;
}

function userInvite(nick) {
  if (!nick || nick === myNick) {
    return; // 点自己不 invite
  }
  if (!joined) {
    pushSendFailure('尚未加入聊天室，邀请未发送。');
    return;
  }
  if (!window.confirm('邀请 ' + nick + ' 到一个随机生成的聊天室？')) {
    return;
  }
  if (!send({ cmd: 'invite', nick: nick })) {
    pushSendFailure();
  }
}

function userIgnore(nick) {
  if (nick && ignoredUsers.indexOf(nick) === -1) {
    ignoredUsers.push(nick);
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
        nick: myNick, trip: args.trip, level: args.level, utype: args.utype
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

/* ---------- 首页 ---------- */

function handleHomepageInfo(args) {
  if (!homepageMode || homeBannerShown) {
    return; // 防重复横幅（含重连后再次收到 setinfo）
  }
  var ver = asString(args.ver) || '获取失败';
  var online = asString(args.online) || '获取失败';
  homeBannerShown = true;
  var homeContent =
    '# ETO-Chat\n' +
    '##### ' + escapeMarkdown(ver) + ' 在线人数：' + escapeMarkdown(online) + '\n' +
    '-----\n' +
    '### 欢迎来到 ETO-Chat，这是一个简洁轻小的聊天室网站。\n' +
    '\\>\\> 第一次来？来[公共聊天室](' + channelHref('公共聊天室') +
    ')看看吧！<<\n' +
    '你也可以创建自己的聊天室：在地址后加上 `?频道名` 即可。\n' +
    '-----\n' +
    '基于十字街 [CrosSt-Chat/CSC-main](https://github.com/CrosSt-Chat/CSC-main/)' +
    ' 与 [hack.chat](https://github.com/hack-chat/main) 修改，保留上游归属。\n' +
    '在使用本网站时，您应当遵守中华人民共和国的有关规定。\n' +
    '如果您不在中国大陆范围内居住，您还应当同时遵守当地的法律规定。\n' +
    'Have a nice chat!';
  pushMessage({ text: homeContent });
}

function handleHomepageWarn(args) {
  var text = asString(args.text);
  if (!text) {
    return;
  }
  pushMessage({ nick: '!', text: text });
}

/* ---------- 加入流程 ---------- */

function getNickToJoin(channel) {
  var input = window.prompt(
    '请设置一个昵称：\n' +
    '可使用 nick#password 形式设置带密码的昵称（# 后为密码，可包含 #）。');
  if (input === null) {
    return false;
  }
  input = input.trim();
  if (!input) {
    return false;
  }
  var hashIndex = input.indexOf('#');
  var nick = hashIndex === -1 ? input : input.slice(0, hashIndex).trim();
  var password = hashIndex === -1 ? '' : input.slice(hashIndex + 1);
  if (!nick) {
    return false;
  }
  myNick = nick;
  accountStr = nick;
  pendingManualJoin = true;
  joinPayload = { cmd: 'join', channel: channel, nick: nick, clientName: clientName };
  if (password) {
    joinPayload.password = password;
  }
  send(joinPayload);
  return true;
}

function startJoinFlow(channel) {
  // 重连时优先用内存中的 join 载荷重加入，不再弹框。
  if (joinPayload) {
    send(joinPayload);
    return;
  }
  if (pendingManualJoin) {
    if (!getNickToJoin(channel)) {
      awaitingManualRejoin = true;
      showRejoinButton();
    }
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
        nick: savedNick.trim(), clientName: clientName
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
        if (localStorageGet('auto-login') === 'true' ||
            window.confirm('以上次的昵称登入聊天室？\n' + savedAccount)) {
          myNick = payload.nick;
          accountStr = savedAccount;
          joinPayload = payload;
          send(joinPayload);
          return;
        }
        // 用户拒绝使用保存账号，转手动填写（旧凭证在手动成功后才清）
      }
    } else if (stats === 'ok-with-trip' || stats === 'ok-without-trip') {
      removeStoredInfo();
    }
  }

  if (!getNickToJoin(channel)) {
    awaitingManualRejoin = true;
    suppressReconnect = true;
    showRejoinButton();
  }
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
  '青色系 - 初夏',
  '白色系 - 入冬'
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
  '青色系 - 初夏': 'tomorrow',
  '白色系 - 入冬': 'xcode'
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

      if (key === 'Enter' && !e.shiftKey) {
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
  var sidebarEl = $('#sidebar');
  if (sidebarEl) {
    sidebarEl.classList.add('hidden');
  }
  var toggleEl = $('#sidebar-toggle');
  if (toggleEl) {
    toggleEl.classList.add('hidden');
  }
  connect();
} else {
  connect();
}
