/*
 * ETO-Chat WebSocket 地址解析（纯函数，无副作用）。
 *
 * 优先级：URL ?ws= 参数 > localStorage 保存的地址（由调用方传入 stored）
 *        > 同源推导（https->wss://host/chat-ws，http->ws://host/chat-ws）
 *        > ws://127.0.0.1:52764（本地后端默认端口）
 *
 * 频道来自 location.search：形如 ?频道&ws=<encoded> 或 ?ws=<encoded>，
 * 剥离 ws 参数后剩余部分即频道名。
 *
 * 浏览器中挂到 window.ETOWsConfig / window.resolveWsAddress；
 * Node 中通过 module.exports 导出（便于测试）。
 */
(function (global) {
  'use strict';

  var LOCAL_ADDRESS = 'ws://127.0.0.1:52764';

  function isValidWsAddress(address) {
    if (typeof address !== 'string') {
      return false;
    }
    var trimmed = address.trim();
    if (!trimmed) {
      return false;
    }
    var url;
    try {
      url = new URL(trimmed);
    } catch (e) {
      return false;
    }
    if (url.protocol !== 'ws:' && url.protocol !== 'wss:') {
      return false;
    }
    if (!url.hostname) {
      return false;
    }
    // 不允许在地址里夹带 userinfo，避免凭据被发往第三方或造成混淆。
    if (url.username || url.password) {
      return false;
    }
    return true;
  }

  function safeDecode(text) {
    try {
      return decodeURIComponent(text);
    } catch (e) {
      return text;
    }
  }

  function parseSearch(search) {
    var result = { channel: '', ws: null };
    if (typeof search !== 'string') {
      return result;
    }
    var query = search.replace(/^\?/, '');
    if (!query) {
      return result;
    }
    var remaining = [];
    query.split('&').forEach(function (part) {
      if (part.indexOf('ws=') === 0 && result.ws === null) {
        result.ws = safeDecode(part.slice(3));
      } else if (part !== '') {
        remaining.push(part);
      }
    });
    result.channel = safeDecode(remaining.join('&'));
    return result;
  }

  function hostnameFromHost(host) {
    if (typeof host !== 'string' || !host) {
      return '';
    }
    if (host.charAt(0) === '[') {
      var end = host.indexOf(']');
      return end === -1 ? host : host.slice(1, end);
    }
    var colon = host.lastIndexOf(':');
    return colon === -1 ? host : host.slice(0, colon);
  }

  function portFromHost(host) {
    if (typeof host !== 'string' || !host) {
      return '';
    }
    if (host.charAt(0) === '[') {
      var end = host.indexOf(']');
      if (end !== -1 && host.charAt(end + 1) === ':') {
        return host.slice(end + 2);
      }
      return '';
    }
    var colon = host.lastIndexOf(':');
    return colon === -1 ? '' : host.slice(colon + 1);
  }

  function isLoopback(hostname) {
    if (typeof hostname !== 'string') {
      return false;
    }
    var name = hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
    return name === 'localhost' || name === '127.0.0.1' || name === '::1';
  }

  /*
   * resolveWsAddress({ search, stored, protocol, host, hostname })
   *   -> { address, source, channel }
   * source 取值：'url' | 'stored' | 'same-origin' | 'local'
   */
  function resolveWsAddress(options) {
    var opts = options || {};
    var parsed = parseSearch(opts.search);
    var channel = parsed.channel;

    if (isValidWsAddress(parsed.ws)) {
      return { address: parsed.ws.trim(), source: 'url', channel: channel };
    }

    if (isValidWsAddress(opts.stored)) {
      return { address: opts.stored.trim(), source: 'stored', channel: channel };
    }

    var protocol = typeof opts.protocol === 'string'
      ? opts.protocol.toLowerCase().replace(/:$/, '')
      : '';
    var host = typeof opts.host === 'string' ? opts.host.trim() : '';
    var hostname = typeof opts.hostname === 'string' && opts.hostname
      ? opts.hostname
      : hostnameFromHost(host);

    // file: 打开或没有 host 时无法同源推导，直接连本地后端。
    // 本机静态服务器（loopback 且端口不是后端端口 52764）同理：
    // 同源 /chat-ws 多半不存在，跳过推导直达本地后端。
    if ((protocol === 'http' || protocol === 'https') && host) {
      var skipSameOrigin = isLoopback(hostname) && portFromHost(host) !== '52764';
      if (!skipSameOrigin) {
        var scheme = protocol === 'https' ? 'wss' : 'ws';
        return {
          address: scheme + '://' + host + '/chat-ws',
          source: 'same-origin',
          channel: channel
        };
      }
    }

    return { address: LOCAL_ADDRESS, source: 'local', channel: channel };
  }

  var api = {
    resolveWsAddress: resolveWsAddress,
    isValidWsAddress: isValidWsAddress,
    LOCAL_ADDRESS: LOCAL_ADDRESS
  };

  if (global) {
    global.ETOWsConfig = api;
    global.resolveWsAddress = resolveWsAddress;
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof window !== 'undefined' ? window
  : (typeof globalThis !== 'undefined' ? globalThis : this));
