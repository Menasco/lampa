/**
 * Kas plugin — плагин онлайн-просмотра для Lampa.
 * Основан на официальном фронтенде Lampac (интерфейс как у BwaRC/online_mod:
 * сверху фильтр «Источник», справа выбор озвучки, сезоны/серии списком).
 * Бэкенд настраивается: Настройки → Kas plugin (Lumio; Filmix, Kodik, Rutube через WTCH).
 * Установка: https://menasco.github.io/lampa/kas_plugin.js
 */
(function() {
  'use strict';

  if (window.kas_plugin_loaded) return;
  var OU_VERSION = '2.2.3';
  var OU_DEFAULT = 'https://beta.mitsu.tv/api/';
  var OU_FILMIX = 'http://wtch.ch/';
  var OU_BWA = 'https://api.bwa.ad/';
  var OU_BWA_RESERVE = 'https://rust.bwa.ad/';
  var OU_COLLAPS = OU_BWA + 'lite/collaps';
  var ouCatalogCache = []; // Per-card memory cache; never persist signed stream URLs.
  function ouBackend(value) {
    value = String(value || '').trim();
    if (!/^https?:\/\/[^\s/?#]+(?:\/[^?#]*)?$/i.test(value)) return OU_DEFAULT;
    return value.replace(/\/+$/, '') + '/';
  }
  var OU_BASE = (function () {
    var saved = Lampa.Storage.get('ou_backend', OU_DEFAULT) || OU_DEFAULT;
    // Migrate only the former default, retaining a way to restore it.
    if (!Lampa.Storage.get('ou_backend_migration_v2', false) && /^https?:\/\/akter-black\.com\/?$/i.test(String(saved).trim())) {
      Lampa.Storage.set('ou_backend_previous', saved);
      Lampa.Storage.set('ou_backend', OU_DEFAULT);
      saved = OU_DEFAULT;
    }
    Lampa.Storage.set('ou_backend_migration_v2', true);
    // WTCH has disabled Zetflix. Preserve explicit custom servers and allow
    // restoring the former default after this one-time migration.
    if (!Lampa.Storage.get('ou_backend_migration_v21', false) && /^https?:\/\/wtch\.ch\/?$/i.test(String(saved).trim())) {
      Lampa.Storage.set('ou_backend_previous', saved);
      Lampa.Storage.set('ou_backend', OU_DEFAULT);
      saved = OU_DEFAULT;
    }
    Lampa.Storage.set('ou_backend_migration_v21', true);
    return ouBackend(saved);
  })();
  var OU_HOST = OU_BASE.slice(0, -1);
  var OU_ANI = 'https://aniliberty.top/api/v1/';

  function ouEscape(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c];
    });
  }
  function ouLocalSources() {
    return [
      {balanser: 'kas_aniliberty', name: 'AniLiberty / AniLibria · напрямую', url: 'kas:anime'}
    ];
  }
  function ouPreferredSources(rows) {
    var order = ['filmix', 'filmixtv', 'fxapi', 'hdvb', 'videodb', 'phantom', 'zetflix', 'cdnvideohub', 'kodik', 'veoveo', 'collaps', 'kinotochka', 'vibix', 'rutubemovie', 'rutube', 'vkmovie', 'vkvideo'];
    return (Array.isArray(rows) ? rows : []).filter(function (row) {
      return row && row.show !== false && order.indexOf(String(row.balanser || '').toLowerCase()) !== -1 && /^https?:\/\//i.test(row.url || '');
    }).sort(function (a, b) {
      return order.indexOf(a.balanser.toLowerCase()) - order.indexOf(b.balanser.toLowerCase());
    }).concat(ouLocalSources());
  }
  function ouDefaultSources() {
    return ouPreferredSources([
      {balanser: 'fxapi', name: 'Filmix', url: OU_FILMIX + 'lite/fxapi'},
      {balanser: 'hdvb', name: 'HDVB', url: OU_FILMIX + 'lite/hdvb'},
      {balanser: 'videodb', name: 'VideoDB', url: OU_BWA + 'lite/videodb'},
      {balanser: 'phantom', name: 'Phantom', url: OU_BASE + 'lite/phantom'},
      {balanser: 'zetflix', name: 'Zetflix', url: OU_BASE + 'lite/zetflix'},
      {balanser: 'cdnvideohub', name: 'VideoHUB', url: OU_BASE + 'lite/cdnvideohub'},
      {balanser: 'kodik', name: 'Kodik', url: OU_FILMIX + 'lite/kodik'},
      {balanser: 'veoveo', name: 'VeoVeo', url: OU_BASE + 'lite/veoveo'},
      {balanser: 'collaps', name: 'Collaps', url: OU_COLLAPS},
      {balanser: 'kinotochka', name: 'Kinotochka', url: OU_BASE + 'lite/kinotochka'},
      {balanser: 'rutubemovie', name: 'Rutube', url: OU_FILMIX + 'lite/rutubemovie'},
      {balanser: 'vkmovie', name: 'VK Видео', url: OU_BASE + 'lite/vkmovie'}
    ]);
  }
  function ouSourceBase(url) {
    if (String(url).indexOf(OU_BWA) === 0) return OU_BWA;
    if (String(url).indexOf(OU_FILMIX) === 0) return OU_FILMIX;
    return OU_BASE;
  }
  function ouUrl(value, base) {
    if (value && typeof value === 'object') value = value.url || value.link || value.file || value.src;
    if (typeof value !== 'string') return '';
    value = value.trim();
    if (!value) return '';
    base = base || OU_BASE;
    value = value.replace(/^https?:\/\/(?:127\.0\.0\.1|localhost):9118(?=\/|$)/i, base.replace(/\/$/, ''));
    if (value.indexOf('//') === 0) value = base.split(':')[0] + ':' + value;
    if (value.charAt(0) === '/') {
      var origin = /^(https?:\/\/[^/]+)/i.exec(base)[1];
      value = value.indexOf('/api/') === 0 ? origin + value : base + value.slice(1);
    } else if (!/^[a-z][a-z0-9+.-]*:/i.test(value)) value = base + value;
    return /^https?:\/\/[^\s]+$/i.test(value) ? value : '';
  }
  function ouStream(data, base) {
    var result = {};
    if (!data || typeof data !== 'object') return result;
    Object.keys(data).forEach(function (key) { result[key] = data[key]; });
    ['url', 'stream', 'url_reserve', 'subtitle', 'subtitles_call'].forEach(function (key) {
      if (data[key]) result[key] = String(data[key]).split(' or ').map(function (url) { return ouUrl(url, base); }).filter(Boolean).join(' or ');
    });
    if (data.quality && typeof data.quality === 'object') {
      result.quality = {};
      Object.keys(data.quality).forEach(function (key) {
        var value = data.quality[key];
        var url = typeof value === 'string' ? value.split(' or ').map(function (part) { return ouUrl(part, base); }).filter(Boolean).join(' or ') : ouUrl(value, base);
        if (url) result.quality[key] = url;
      });
    } else delete result.quality;
    if (Array.isArray(data.subtitles)) result.subtitles = data.subtitles.filter(function (sub) { return sub && typeof sub === 'object'; }).map(function (sub) {
      var copy = {};
      Object.keys(sub).forEach(function (key) { copy[key] = sub[key]; });
      copy.url = ouUrl(sub.url, base);
      return copy;
    }).filter(function (sub) { return !!sub.url; });
    return result;
  }
  function ouAnimeVideos(release) {
    return (Array.isArray(release.episodes) ? release.episodes : []).slice().sort(function (a, b) {
      return Number(a.ordinal) - Number(b.ordinal);
    }).map(function (ep) {
      var quality = {};
      [1080, 720, 480].forEach(function (q) {
        if (/^https?:\/\//i.test(ep['hls_' + q] || '')) quality[q + 'p'] = ep['hls_' + q];
      });
      return {
        method: 'play', url: quality[Object.keys(quality)[0]], quality: quality,
        text: ouEscape('Серия ' + ep.ordinal + (ep.name ? ' · ' + ep.name : '')),
        season: 1, episode: Number(ep.ordinal), voice_name: 'AniLiberty',
        kas_release: release.id
      };
    }).filter(function (ep) { return !!ep.url; });
  }

  function ouTitle(value) {
    return String(value || '').toLowerCase().replace(/ё/g, 'е').replace(/\[[^\]]*\]|\([^)]*\)/g, '')
      .replace(/[^a-zа-я0-9\u3040-\u9fff]+/g, ' ').trim();
  }
  function ouMatches(row, movie, search) {
    var titles = [search || movie.title || movie.name, movie.original_title || movie.original_name];
    var names = [row.title || row.text || '', row.name && row.name.main, row.name && row.name.english];
    var year = String(movie.release_date || movie.first_air_date || '').slice(0, 4);
    var parts = /\[тв-\d+|часть\s*\d+/i.test(names[0]);
    if (!search && row.year && year && String(row.year) !== year && !(movie.name && parts)) return false;
    return names.some(function (name) {
      return String(name || '').split(' / ').some(function (variant) {
        return titles.some(function (title) {
          if (!title) return false;
          var a = ouTitle(variant), b = ouTitle(title);
          return a && (a === b || (movie.name && ouTitle(variant.split(':')[0]) === ouTitle(title.split(':')[0])));
        });
      });
    });
  }
  function ouKodikParts(items, movie) {
    var seasons = {};
    items.forEach(function (row) {
      var match = /\[ТВ-(\d+),?\s*часть\s*(\d+)\]/i.exec(row.title || row.text || '');
      if (!match || !ouMatches(row, movie) || !row.url) return;
      var season = Number(match[1]), part = Number(match[2]);
      if (!seasons[season]) seasons[season] = [];
      if (!seasons[season].some(function (item) { return item.part === part; })) seasons[season].push({part: part, url: row.url});
    });
    Object.keys(seasons).forEach(function (key) { seasons[key].sort(function (a, b) { return a.part - b.part; }); });
    return seasons;
  }
  function ouBwaStreams(json, voice) {
    var groups = [];
    (json && Array.isArray(json.streams) ? json.streams : []).forEach(function (stream) {
      if (!stream) return;
      var url = ouUrl(stream.url, OU_BWA);
      if (!url || (stream.kind && stream.kind !== 'hls' && stream.kind !== 'mp4')) return;
      var name = stream.voice || 'Оригинал';
      var group = groups.filter(function (item) { return item.voice_name === name; })[0];
      if (!group) { group = {method: 'play', url: url, voice_name: name, text: name, quality: {}}; groups.push(group); }
      if (stream.quality) group.quality[stream.quality] = url;
      if (stream.hls === 'hlsjs' || stream.hls === 'demuxed') {
        group.hls_type = 'hlsjs';
        group.kas_bwa_hls = true;
      }
    });
    return voice ? groups.filter(function (group) { return group.voice_name === voice; }) : groups;
  }
  function ouQuery(url, key, value) {
    var pattern = new RegExp('([?&])' + key + '=[^&]*');
    return pattern.test(url) ? url.replace(pattern, '$1' + key + '=' + encodeURIComponent(value)) :
      url + (url.indexOf('?') >= 0 ? '&' : '?') + key + '=' + encodeURIComponent(value);
  }

  function ouTizenHlsSupported() {
    return Lampa.Platform.is('tizen') && Lampa.PlayerVideo && Lampa.PlayerVideo.registerTube &&
      window.Hls && window.Hls.isSupported && window.Hls.isSupported();
  }
  // Use the device's HLS adapter for stream formats that need hls.js on Tizen.
  function ouInstallTizenHls() {
    if (!Lampa.PlayerVideo || !Lampa.PlayerVideo.registerTube) return;
    Lampa.PlayerVideo.registerTube({
      name: 'kas_phantom_hls',
      verify: function (url) {
        var data = Lampa.Player.playdata && Lampa.Player.playdata();
        if (!data || !(data.kas_phantom_hls || data.kas_bwa_hls) || !ouTizenHlsSupported()) return false;
        if (data.url === url) return true;
        return Object.keys(data.quality || {}).some(function (key) { return data.quality[key] === url; });
      },
      create: function (ready) {
        var box = $('<video class="player-video__video" playsinline crossorigin="anonymous"></video>');
        var video = box[0], hls = null, stopped = false, failed = false, timer = null;
        var nativeLoad = video.load.bind(video);
        var nativePlay = video.play.bind(video);
        var src = Object.getOwnPropertyDescriptor(window.HTMLMediaElement.prototype, 'src');
        var data = Lampa.Player.playdata() || {};
        function fail(detail) {
          if (stopped || failed) return;
          failed = true;
          clearTimeout(timer);
          if (hls) { hls.destroy(); hls = null; }
          // Only an error code, never a signed URL or a server response body.
          var code = String(detail || 'playbackError').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 60);
          var provider = data.kas_bwa_hls ? 'BWA' : 'Phantom';
          var message = provider + ' (Tizen): видео не запустилось [' + code + ']. Попробуйте другую озвучку или качество.';
          Lampa.Noty.show(message);
          Lampa.PlayerVideo.listener.send('error', {error: message, fatal: true});
        }
        function play() {
          var promise = nativePlay();
          if (promise && promise.catch) promise.catch(function () {});
        }
        video.addEventListener('playing', function () { clearTimeout(timer); });
        video.addEventListener('error', function () { fail('mediaError'); });
        Object.defineProperty(video, 'src', {
          configurable: true,
          get: function () { return src.get.call(video); },
          set: function (url) {
            // hls.js itself assigns a MediaSource blob URL to this same element.
            if (!url || /^blob:/i.test(url)) return src.set.call(video, url);
            if (stopped) return;
            failed = false;
            if (hls) hls.destroy();
            clearTimeout(timer);
            timer = setTimeout(function () { fail('startTimeout'); }, 45000);
            try {
              hls = new window.Hls({
                enableWorker: false,
                maxBufferLength: 20,
                maxMaxBufferLength: 40,
                manifestLoadTimeout: data.hls_manifest_timeout || 15000,
                xhrSetup: function (xhr) {
                  Object.keys(data.headers || {}).forEach(function (key) { xhr.setRequestHeader(key, data.headers[key]); });
                }
              });
              var current = hls;
              current.on(window.Hls.Events.MEDIA_ATTACHED, function () {
                if (!stopped && hls === current) current.loadSource(url);
              });
              current.on(window.Hls.Events.MANIFEST_PARSED, function () {
                if (!stopped && hls === current) play();
              });
              current.on(window.Hls.Events.ERROR, function (_, error) {
                if (!stopped && hls === current && error.fatal) fail(error.details || error.type);
              });
              current.attachMedia(video);
            } catch (error) { fail('initError'); }
          }
        });
        // Lampa calls load() after assigning src; reloading would detach MSE.
        video.load = function () { if (!hls) nativeLoad(); };
        video.destroy = function () {
          if (stopped) return;
          stopped = true;
          clearTimeout(timer);
          if (hls) { hls.destroy(); hls = null; }
          video.removeAttribute('src');
          nativeLoad();
          box.remove();
        };
        ready(video);
        return box;
      }
    });
  }
  function ouSortItems(sources, names, selected) {
    return names.map(function (id) {
      var item = {title: ouEscape(sources[id].name || id), source: id, selected: id === selected};
      if (sources[id].unchecked) item.subtitle = 'Не удалось проверить';
      return item;
    });
  }

  var Defined = {
    api: 'lampac',
    localhost: OU_BASE,
    apn: ''
  };

  var balansers_with_search;

  var unic_id = Lampa.Storage.get('lampac_unic_id', '');
  if (!unic_id) {
    unic_id = Lampa.Utils.uid(8).toLowerCase();
    Lampa.Storage.set('lampac_unic_id', unic_id);
  }

    function getAndroidVersion() {
  if (Lampa.Platform.is('android')) {
    try {
      var current = AndroidJS.appVersion().split('-');
      return parseInt(current.pop());
    } catch (e) {
      return 0;
    }
  } else {
    return 0;
  }
}

var hostkey = OU_HOST.replace('http://', '').replace('https://', '');

if (!window.rch_nws || !window.rch_nws[hostkey]) {
  if (!window.rch_nws) window.rch_nws = {};

  window.rch_nws[hostkey] = {
    type: Lampa.Platform.is('android') ? 'apk' : Lampa.Platform.is('tizen') ? 'cors' : undefined,
    startTypeInvoke: false,
    rchRegistry: false,
    apkVersion: getAndroidVersion()
  };
}

window.rch_nws[hostkey].typeInvoke = function rchtypeInvoke(host, call) {
  if (!window.rch_nws[hostkey].startTypeInvoke) {
    window.rch_nws[hostkey].startTypeInvoke = true;

    var check = function check(good) {
      window.rch_nws[hostkey].type = Lampa.Platform.is('android') ? 'apk' : good ? 'cors' : 'web';
      call();
    };

    if (Lampa.Platform.is('android') || Lampa.Platform.is('tizen')) check(true);
    else {
      var net = new Lampa.Reguest();
      net.silent(OU_HOST.indexOf(location.host) >= 0 ? 'https://github.com/' : host + '/cors/check', function() {
        check(true);
      }, function() {
        check(false);
      }, false, {
        dataType: 'text'
      });
    }
  } else call();
};

window.rch_nws[hostkey].Registry = function RchRegistry(client, startConnection) {
  window.rch_nws[hostkey].typeInvoke(OU_HOST, function() {

    client.invoke("RchRegistry", {
      host: location.host,
      rchtype: Lampa.Platform.is('android') ? 'apk' : Lampa.Platform.is('tizen') ? 'cors' : (window.rch_nws[hostkey].type || 'web'),
      apkVersion: Lampa.Platform.is('android') ? (window.rch_nws[hostkey].apkVersion || 0) : 0,
      player: Lampa.Storage.field('player')
    });

    if (window.rch_nws[hostkey].rchRegistry)
      return;

    window.rch_nws[hostkey].rchRegistry = true;

    var handled = false;
    client.on('RchRegistry', function (clientIp, connectionId, rchtype) {
      if (startConnection && !handled) {
	    handled = true;
	    startConnection();
      }
    });

    client.on("RchClient", function(rchId, url, data, headers, returnHeaders) {
      var network = new Lampa.Reguest();
	  
	  function sendResult(uri, html) {
	    $.ajax({
	      url: OU_BASE + 'rch/' + uri + '?id=' + rchId,
	      type: 'POST',
	      data: html,
	      async: true,
	      cache: false,
	      contentType: false,
	      processData: false,
	      success: function(j) {},
	      error: function() {
	        client.invoke("RchResult", rchId, '');
	      }
	    });
	  }

      function result(html) {
        if (Lampa.Arrays.isObject(html) || Lampa.Arrays.isArray(html)) {
          html = JSON.stringify(html);
        }

        if (typeof CompressionStream !== 'undefined' && html && html.length > 1000) {
          var compressionStream = new CompressionStream('gzip');
          var encoder = new TextEncoder();
          var readable = new ReadableStream({
            start: function(controller) {
              controller.enqueue(encoder.encode(html));
              controller.close();
            }
          });
          var compressedStream = readable.pipeThrough(compressionStream);
          new Response(compressedStream).arrayBuffer()
            .then(function(compressedBuffer) {
              var compressedArray = new Uint8Array(compressedBuffer);
              if (compressedArray.length > html.length) {
                sendResult('result', html);
              } else {
                sendResult('gzresult', compressedArray);
              }
            })
            .catch(function() {
              sendResult('result', html);
            });

        } else {
          sendResult('result', html);
        }
      }

      if (url == 'eval') {
        console.log('RCH', url, data);
        result(eval(data));
      } else if (url == 'evalrun') {
        console.log('RCH', url, data);
        eval(data);
      } else if (url == 'ping') {
        result('pong');
      } else {
        console.log('RCH', url);
        network["native"](url, result, function(e) {
          console.log('RCH', 'result empty, ' + e.status);
          result('');
        }, data, {
          dataType: 'text',
          timeout: 1000 * 8,
          headers: headers,
          returnHeaders: returnHeaders
        });
      }
    });

    client.on('Connected', function(connectionId) {
      console.log('RCH', 'ConnectionId: ' + connectionId);
      window.rch_nws[hostkey].connectionId = connectionId;
    });
    client.on('Closed', function() {
      console.log('RCH', 'Connection closed');
    });
    client.on('Error', function(err) {
      console.log('RCH', 'error:', err);
    });
  });
};



  function rchInvoke(json, call) {
    if (!window.nwsClient) 
      window.nwsClient = {};

    var client = window.nwsClient[hostkey];
    if (client && client.connectionId != null) {
      call();
    }
    else if (client) {
      console.log('RCH', 'Reconnecting...');
      client.reconnect(function() {
        call();
      });
    }
    else {
      window.nwsClient[hostkey] = new NativeWsClient(json.nws, {
        autoReconnect: true
      });

      window.nwsClient[hostkey].on('Connected', function(connectionId) {
        window.rch_nws[hostkey].Registry(window.nwsClient[hostkey], function() {
          call();
        });
      });

      window.nwsClient[hostkey].connect();
    }
  }

  function rchRun(json, call) {
    if (typeof NativeWsClient == 'undefined') {
      Lampa.Utils.putScript([OU_BASE + "js/nws-client-es5.js?v21042026"], function() {}, false, function() {
        rchInvoke(json, call);
      }, true);
    } else {
      rchInvoke(json, call);
    }
  }

  function account(url) {
    url = url + '';
    if (url.indexOf(OU_BWA) === 0) return url;
    if (url.indexOf(OU_BASE) !== 0 && url.indexOf(OU_FILMIX) !== 0) return url;
    if (url.indexOf(OU_DEFAULT) !== 0 && url.indexOf('account_email=') == -1) {
      var email = Lampa.Storage.get('account_email');
      if (email) url = Lampa.Utils.addUrlComponent(url, 'account_email=' + encodeURIComponent(email));
    }
    if (url.indexOf('uid=') == -1) {
      var uid = Lampa.Storage.get('lampac_unic_id', '');
      if (uid) url = Lampa.Utils.addUrlComponent(url, 'uid=' + encodeURIComponent(uid));
    }
    if (url.indexOf('token=') == -1) {
      var token = '';
      if (token != '') url = Lampa.Utils.addUrlComponent(url, 'token=');
    }
    if (url.indexOf('nws_id=') == -1) {
      var nws_id = Lampa.Storage.get('lampac_nws_id', '');
      if (nws_id) url = Lampa.Utils.addUrlComponent(url, 'nws_id=' + encodeURIComponent(nws_id));
    }
    return url;
  }

  function addHeaders(url) {
    if (url && url.indexOf(OU_BASE) !== 0) return {};
    var kit_aesgcmkey = Lampa.Storage.get('kit_aesgcmkey', '');
    if (kit_aesgcmkey) return { 'X-Kit-AesGcm': Lampa.Storage.get('kit_aesgcmkey', '') };
    return {};
  }

  function formatEpisodeNumber(episodeNumber) {
    return (episodeNumber < 10 ? '0' : '') + episodeNumber;
  }

  var Network = Lampa.Reguest;

  // BWA can ask the device to fetch the Collaps embed for the current card.
  // The session accepts only that exact public GET, including its Kinopoisk ID.
  function ouCollapsRequest(url, network, receive, fail, timeout) {
    var kp = /[?&]kinopoisk_id=(\d+)(?:&|$)/.exec(url);
    var embed = kp && 'https://api.luxembd.ws/embed/kp/' + kp[1];
    var socket, embedRequest, resultRequest, ended = false, started = false;
    var servers = [OU_BWA, OU_BWA_RESERVE];
    var base = OU_BWA;
    var connectTimer, deadline;
    var bytes = new Uint8Array(16);
    var crypto = window.crypto || window.msCrypto;
    if (crypto && crypto.getRandomValues) crypto.getRandomValues(bytes);
    else for (var i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
    var id = Array.prototype.map.call(bytes, function (byte) { return ('0' + byte.toString(16)).slice(-2); }).join('');
    function closeSocket() {
      if (socket) {
        socket.onopen = socket.onmessage = socket.onclose = socket.onerror = null;
        socket.close();
        socket = null;
      }
    }
    function cleanup() {
      ended = true;
      clearTimeout(connectTimer);
      clearTimeout(deadline);
      closeSocket();
      if (embedRequest) embedRequest.abort();
      if (resultRequest) resultRequest.abort();
    }
    function finish(callback, data) {
      if (ended) return;
      cleanup();
      callback(data);
    }
    function start(connected) {
      if (ended || started) return;
      started = true;
      clearTimeout(connectTimer);
      var target = connected ? ouQuery(ouQuery(base + url.slice(OU_BWA.length), 'rchtype', 'cors'), 'nws_id', id) : url;
      network.timeout(timeout);
      network.native(target, function (data) {
        finish(receive, data);
      }, function (error) {
        finish(fail, error);
      }, false, {dataType: 'text'});
    }
    function send(method, args) {
      if (socket && socket.readyState === 1) socket.send(JSON.stringify({method: method, args: args}));
    }
    function submit(job, data) {
      if (ended) return;
      resultRequest = new XMLHttpRequest();
      resultRequest.open('POST', base + 'rch/result?id=' + encodeURIComponent(job), true);
      resultRequest.onerror = function () { send('RchResult', [job, '']); };
      resultRequest.send(data);
    }
    deadline = setTimeout(function () {
      cleanup();
      network.clear();
      fail({msg: 'Collaps не ответил вовремя.'});
    }, timeout);
    function nextServer() {
      if (ended || started) return;
      clearTimeout(connectTimer);
      closeSocket();
      if (!servers.length) return start(false);
      base = servers.shift();
      try {
        socket = new WebSocket(base.replace(/^https:/, 'wss:') + 'nws?id=' + encodeURIComponent(id));
        connectTimer = setTimeout(nextServer, 2500);
        socket.onopen = function () {
          send('RchRegistry', [{rchtype: 'cors', host: location.host, apkVersion: 0, player: '', unic_id: id}]);
        };
        socket.onerror = socket.onclose = nextServer;
        socket.onmessage = function (event) {
          if (ended) return;
          var message = Lampa.Arrays.decodeJson(event.data, {});
          if (!message) return;
          if (message.method === 'RchRegistry') return start(true);
          if (!started || message.method !== 'RchClient' || !Array.isArray(message.args)) return;
          var job = message.args[0], target = message.args[1], data = message.args[2];
          if ((typeof job !== 'string' && typeof job !== 'number') || !/^[\w-]{1,128}$/.test(String(job))) return;
          if (target !== embed || data || embedRequest) return send('RchResult', [job, '']);
          embedRequest = new XMLHttpRequest();
          embedRequest.open('GET', embed, true);
          embedRequest.timeout = 6500;
          embedRequest.onload = function () {
            var valid = embedRequest.status === 200 && (!embedRequest.responseURL || embedRequest.responseURL === embed);
            submit(job, valid ? embedRequest.responseText : '');
          };
          embedRequest.onerror = embedRequest.ontimeout = function () { submit(job, ''); };
          embedRequest.send();
        };
      } catch (e) {
        nextServer();
      }
    }
    if (embed && typeof WebSocket !== 'undefined' && typeof XMLHttpRequest !== 'undefined') nextServer();
    else start(false);
    return function () {
      if (ended) return;
      cleanup();
      network.clear();
    };
  }

  function component(object) {
    // Explorer inserts a placeholder title into series cards containing only
    // name/original_name. Normalize a copy before it can corrupt title searches.
    var movie = {};
    Object.keys(object.movie || {}).forEach(function (key) { movie[key] = object.movie[key]; });
    if (movie.name && (!movie.title || movie.title === 'Фильм не найден')) movie.title = movie.name;
    if (movie.original_name && !movie.original_title) movie.original_title = movie.original_name;
    object.movie = movie;
    var network = new Network();
    var scroll = new Lampa.Scroll({
      mask: true,
      over: true
    });
    var files = new Lampa.Explorer(object);
    var filter = new Lampa.Filter(object);
    var sources = {};
    var last;
    var source;
    var balanser;
    var initialized;
    var images = [];
    var number_of_requests = 0;
    var number_of_requests_timer;
    var filter_sources = [];
    var destroyed = false;
    var requestEpoch = 0;
    var lastRequestedUrl;
    var lastRchAttempt;
    var catalogEpoch = 0;
    var catalogScan = {stopped: false};
    var catalogRequests = [];
    var collapsRequests = [];
    var catalogPages = {};
    var catalogRows = [];
    var catalogKey = '';
    var kodikParts = {};
    var idsResolved = false;
    var filter_translate = {
      season: Lampa.Lang.translate('torrent_serial_season'),
      voice: Lampa.Lang.translate('torrent_parser_voice'),
      source: Lampa.Lang.translate('settings_rest_source')
    };
    var filter_find = {
      season: [],
      voice: []
    };

    balansers_with_search = ['fxapi', 'filmix', 'hdvb', 'videodb', 'phantom', 'zetflix', 'cdnvideohub', 'kodik', 'veoveo', 'collaps', 'kinotochka', 'rutube', 'vk', 'kas_aniliberty'];

    function balanserName(j) {
      var bals = j.balanser;
      var name = String(j.name || j.balanser || '').split(' ')[0];
      return (bals || name).toLowerCase();
    }

	function clarificationSearchAdd(value){
		var id = Lampa.Utils.hash(object.movie.number_of_seasons ? object.movie.original_name : object.movie.original_title);
		var all = Lampa.Storage.get('clarification_search','{}');

		all[id] = value;

		Lampa.Storage.set('clarification_search',all);
	}

    function requestOnline(request, url, receive, fail, timeout) {
      if (url.split('?')[0] !== OU_COLLAPS) {
        request.timeout(timeout);
        request.native(account(url), receive, fail, false, {dataType: 'text', headers: addHeaders(url)});
        return function () { request.clear(); };
      }
      function untrack() {
        var index = collapsRequests.indexOf(cancel);
        if (index >= 0) collapsRequests.splice(index, 1);
      }
      function cancel() {
        untrack();
        stop();
      }
      var stop = ouCollapsRequest(url, request, function (data) {
        untrack();
        receive(data);
      }, function (error) {
        untrack();
        fail(error);
      }, timeout);
      collapsRequests.push(cancel);
      return cancel;
    }

    // Some native transports never call either callback after a network failure.
    function readCatalog(url, timeout, done, silent) {
      var request = new Network();
      var finished = false;
      var stop = function () { request.clear(); };
      function finish(data, error, abort) {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        var index = catalogRequests.indexOf(cancel);
        if (index !== -1) catalogRequests.splice(index, 1);
        if (abort) {
          try { stop(); } catch (e) {}
        }
        done(data, error);
      }
      function cancel() { finish(null, {cancelled: true}, true); }
      function receive(data) { finish(data); }
      function fail(error) { finish(null, error); }
      var timer = setTimeout(function () {
        finish(null, {msg: 'Источник не ответил вовремя.'}, true);
      }, timeout);
      catalogRequests.push(cancel);
      try {
        if (silent) {
          request.timeout(timeout);
          request.silent(url, receive, fail, false, silent);
        } else stop = requestOnline(request, url, receive, fail, timeout);
      } catch (error) { finish(null, error, true); }
    }

    this.initialize = function() {
      var _this = this;
      var initialEpoch = catalogEpoch;
      this.loading(true);
      filter.onSearch = function(value) {

		clarificationSearchAdd(value);

        Lampa.Activity.replace({
          search: value,
          clarification: true,
          similar: true
        });
      };
      filter.onBack = function() {
        _this.start();
      };
      filter.render().find('.filter--search').appendTo(filter.render().find('.torrent-filter'));
      filter.onSelect = function(type, a, b) {
        if (type == 'filter') {
          if (a.stype === 'source') return filter.show(Lampa.Lang.translate('lampac_balanser'), 'sort');
          if (b && filter_find[a.stype] && filter_find[a.stype][b.index]) {
            var url = filter_find[a.stype][b.index].url;
            var choice = _this.getChoice();
            if (a.stype == 'voice') {
              choice.voice_name = filter_find.voice[b.index].title;
              choice.voice_url = url;
            }
            choice[a.stype] = b.index;
            _this.saveChoice(choice);
            _this.reset();
            _this.request(url);
            setTimeout(Lampa.Select.close, 10);
          }
        } else if (type == 'sort') {
          Lampa.Select.close();
          object.lampac_custom_select = a.source;
          _this.changeBalanser(a.source);
        }
      };
      if (filter.addButtonBack) filter.addButtonBack();
      filter.render().find('.filter--sort span').text(Lampa.Lang.translate('lampac_balanser'));
      scroll.body().addClass('torrent-list');
      files.appendFiles(scroll.render());
      files.appendHead(filter.render());
      scroll.minus(files.render().find('.explorer__files-head'));
      scroll.body().append(Lampa.Template.get('lampac_content_loading'));
      Lampa.Controller.enable('content');
      this.loading(false);
	  if(object.balanser){
		  files.render().find('.filter--search').remove();
		  sources = {};
		  sources[object.balanser] = {name: object.balanser};
		  balanser = object.balanser;
		  filter_sources = [];

          return readCatalog(object.url.replace('rjson=', 'nojson='), 10000, function (data, error) {
            if (destroyed || initialEpoch !== catalogEpoch) return;
            if (data == null) return _this.doesNotAnswer(error);
            _this.parse(data);
          });
	  }
      this.createSource().then(function(json) {
        if (destroyed || initialEpoch !== catalogEpoch) return [];
        catalogRows = json;
        return _this.externalids().then(function () { return destroyed || initialEpoch !== catalogEpoch ? [] : _this.checkSources(json); });
      }).then(function(json) {
        if (destroyed || initialEpoch !== catalogEpoch) return;
        if (!json.length) return _this.noSources();
        if (!balansers_with_search.find(function(b) {
            return balanser.slice(0, b.length) == b;
          })) {
          filter.render().find('.filter--search').addClass('hide');
        }
        _this.search();
      })["catch"](function(e) {
        if (!destroyed && initialEpoch === catalogEpoch) _this.noConnectToServer(e);
      });
    };
    this.rch = function(json, noreset) {
      if (noreset) return rchRun(json, noreset);
      if (lastRchAttempt && lastRchAttempt === lastRequestedUrl) return this.doesNotAnswer({msg: 'Источник не завершил подключение.'});
      lastRchAttempt = lastRequestedUrl;
      var self = this, epoch = requestEpoch;
      function finish(connected) {
        if (timer === null) return;
        clearTimeout(timer);
        timer = null;
        var index = catalogRequests.indexOf(cancel);
        if (index !== -1) catalogRequests.splice(index, 1);
        if (destroyed || epoch !== requestEpoch) return;
        if (connected) self.find();
        else self.doesNotAnswer({msg: 'Источник не ответил при подключении. Выберите другой источник.'});
      }
      function cancel() { finish(false); }
      var timer = setTimeout(cancel, 8000);
      catalogRequests.push(cancel);
      try { rchRun(json, function () { finish(true); }); }
      catch (error) { finish(false); }
    };
    this.externalids = function() {
      return new Promise(function(resolve, reject) {
        if (idsResolved) return resolve();
        object.movie.imdb_id = object.movie.imdb_id || object.movie.imdbid;
        object.movie.kinopoisk_id = object.movie.kinopoisk_id || object.movie.kinopoiskid || object.movie.kp_id;
        if (!object.movie.imdb_id || !object.movie.kinopoisk_id) {
          var query = [];
          query.push('id=' + encodeURIComponent(object.movie.id));
          query.push('serial=' + (object.movie.name ? 1 : 0));
          if (object.movie.imdb_id) query.push('imdb_id=' + (object.movie.imdb_id || ''));
          if (object.movie.kinopoisk_id) query.push('kinopoisk_id=' + (object.movie.kinopoisk_id || ''));
          // The BWA API has no externalids route. Use the usual Lampac backend
          // so IDs are available even when the saved choice is a BWA source.
          var base = ouSourceBase(source);
          if (base === OU_BWA) base = OU_BASE === OU_BWA ? OU_DEFAULT : OU_BASE;
          var url = base + 'externalids?' + query.join('&');
          readCatalog(account(url), 2500, function(json) {
            if (typeof json === 'string') {
              try { json = JSON.parse(json); } catch (e) { json = null; }
            }
            if (json && typeof json === 'object' && !json.accsdb) {
              json.imdb_id = json.imdb_id || json.imdbid;
              json.kinopoisk_id = json.kinopoisk_id || json.kinopoiskid || json.kp_id;
              ['imdb_id', 'kinopoisk_id', 'tmdb_id'].forEach(function (key) {
                if (json[key]) object.movie[key] = json[key];
              });
            }
            idsResolved = true; resolve();
          }, {
              headers: addHeaders(url)
          });
        } else resolve();
      });
    };
    this.updateBalanser = function(balanser_name) {
      var last_select_balanser = Lampa.Storage.cache('kas_last_balanser', 3000, {});
      last_select_balanser[object.movie.id] = balanser_name;
      Lampa.Storage.set('kas_last_balanser', last_select_balanser);
    };
    this.changeBalanser = function(balanser_name) {
      this.updateBalanser(balanser_name);
      Lampa.Storage.set('kas_balanser', balanser_name);
      var to = this.getChoice(balanser_name);
      var from = this.getChoice();
      if (from.voice_name && balanser_name !== 'kas_aniliberty' && balanser !== 'kas_aniliberty') to.voice_name = from.voice_name;
      this.saveChoice(to, balanser_name);
      Lampa.Activity.replace({kasReuseSources: true, lampac_custom_select: balanser_name});
    };
    this.requestParams = function(url) {
      var query = [];
      var card_source = object.movie.source || 'tmdb'; //Lampa.Storage.field('source')
      query.push('id=' + encodeURIComponent(object.movie.id));

      if (object.movie.imdb_id) query.push('imdb_id=' + (object.movie.imdb_id || ''));
      if (object.movie.kinopoisk_id) query.push('kinopoisk_id=' + (object.movie.kinopoisk_id || ''));
      if (object.movie.tmdb_id) query.push('tmdb_id=' + (object.movie.tmdb_id || ''));
      if (url.indexOf(OU_BWA) === 0) {
        if (!object.movie.tmdb_id && (card_source === 'tmdb' || card_source === 'cub')) query.push('tmdb_id=' + encodeURIComponent(object.movie.id));
        query.push('dalt=2');
        if (object.movie.name) {
          query.push('season=1');
          query.push('episode=1');
        }
      }

      if (object.movie.keywords && object.movie.keywords.results) {
         for (var i = 0, a = object.movie.keywords.results; i < a.length; i++) {
            if (a[i].name == 'anime') {
                query.push('anime=1');
                break;
            }
         }
      }

      query.push('title=' + encodeURIComponent(object.clarification ? object.search : object.movie.title || object.movie.name));
      query.push('original_title=' + encodeURIComponent(object.movie.original_title || object.movie.original_name || ''));
      query.push('serial=' + (object.movie.name ? 1 : 0));
      query.push('original_language=' + (object.movie.original_language || ''));
      query.push('year=' + ((object.movie.release_date || object.movie.first_air_date || '0000') + '').slice(0, 4));
      query.push('source=' + card_source);
      query.push('clarification=' + (object.clarification ? 1 : 0));
      query.push('similar=' + (object.similar ? true : false));
      query.push('rchtype=' + (((window.rch_nws && window.rch_nws[hostkey]) ? window.rch_nws[hostkey].type : (window.rch && window.rch[hostkey]) ? window.rch[hostkey].type : '') || ''));
      if (url.indexOf(OU_BWA) !== 0 && url.indexOf(OU_DEFAULT) !== 0 && Lampa.Storage.get('account_email', '')) query.push('cub_id=' + Lampa.Utils.hash(Lampa.Storage.get('account_email', '')));
      return url + (url.indexOf('?') >= 0 ? '&' : '?') + query.join('&');
    };
    this.getLastChoiceBalanser = function() {
      var last_select_balanser = Lampa.Storage.cache('kas_last_balanser', 3000, {});
      if (last_select_balanser[object.movie.id]) {
        return last_select_balanser[object.movie.id];
      } else {
        return Lampa.Storage.get('kas_balanser', filter_sources.length ? filter_sources[0] : '');
      }
    };
    this.startSource = function(json) {
      return new Promise(function(resolve, reject) {
        sources = {};
        json.forEach(function(j) {
          var name = balanserName(j);
          sources[name] = {
            url: j.url,
            name: j.name || name,
            unchecked: !!j.unchecked,
            show: typeof j.show == 'undefined' ? true : j.show
          };
        });
        filter_sources = Lampa.Arrays.getKeys(sources);
        if (filter_sources.length) {
          var last_select_balanser = Lampa.Storage.cache('kas_last_balanser', 3000, {});
          if (last_select_balanser[object.movie.id]) {
            balanser = last_select_balanser[object.movie.id];
          } else {
            balanser = Lampa.Storage.get('kas_balanser', filter_sources[0]);
          }
          if (balanser === 'zetflixdb' && sources.zetflix) balanser = 'zetflix';
          if (!sources[balanser]) balanser = filter_sources[0];
          if (!sources[balanser].show && !object.lampac_custom_select) balanser = filter_sources[0];
          if (sources[balanser].unchecked && object.lampac_custom_select !== balanser) {
            balanser = filter_sources.find(function (id) { return !sources[id].unchecked; }) || balanser;
          }
          source = sources[balanser].url;
          Lampa.Storage.set('kas_active_balanser', balanser);
          resolve(json);
        } else {
          reject();
        }
      });
    };
    this.createSource = function() {
      var self = this;
      // Keep Filmix and AniLiberty available even if discovery is slow.
      if (OU_BASE === OU_DEFAULT) return this.startSource(ouDefaultSources());
      return new Promise(function (resolve) {
        var url = self.requestParams(OU_BASE + 'lite/events');
        readCatalog(account(url), 3000, function (json, error) {
          if (destroyed || (error && error.cancelled)) return resolve([]);
          if (json == null) {
            Lampa.Noty.show('Бэкенд не ответил. Попробуем AniLiberty.');
            return self.startSource(ouLocalSources()).then(resolve);
          }
          if (!Array.isArray(json)) {
            Lampa.Noty.show(json && json.accsdb ? 'Бэкенд требует авторизацию. Доступны независимые источники.' : 'Бэкенд не вернул список источников.');
          }
          self.startSource(ouPreferredSources(json)).then(resolve);
        }, {headers: addHeaders(url)});
      });
    };
    // Independent requests prevent one provider from cancelling another. Both
    // closing the activity and refreshing invalidate every pending callback.
    this.cancelCatalog = function() {
      catalogEpoch++;
      catalogScan.stopped = true;
      var pending = catalogRequests.slice();
      catalogRequests = [];
      pending.forEach(function (cancel) { cancel(); });
      collapsRequests.slice().forEach(function (cancel) { cancel(); });
    };
    this.catalogFetch = function(url, done) {
      if (Object.prototype.hasOwnProperty.call(catalogPages, url)) return done(catalogPages[url]);
      readCatalog(url, 6000, function (data, error) {
        if (data != null) catalogPages[url] = data;
        done(data, error);
      });
    };
    this.probeSource = function(row, done) {
      var self = this, epoch = catalogEpoch, count = 0, scan = catalogScan;
      var root = row.url === 'kas:anime' ? OU_ANI + 'app/search/releases?query=' + encodeURIComponent(object.clarification ? object.search : object.movie.title || object.movie.name || '') : this.requestParams(row.url);
      var visited = {};
      function inspect(url, depth, complete) {
        if (destroyed || scan.stopped || epoch !== catalogEpoch) return complete('unchecked');
        if (visited[url] || count >= 7 || depth > 3) return complete('unchecked');
        visited[url] = true; count++;
        self.catalogFetch(url, function (data, error) {
          if (destroyed || scan.stopped || epoch !== catalogEpoch) return complete('unchecked');
          if (data == null) return complete(error && (error.status === 404 || error.status === 410) ? 'empty' : 'unchecked');
          var json = typeof data === 'object' ? data : Lampa.Arrays.decodeJson(data, null);
          if (json && (json.accsdb || json.rch || json.error || json.msg)) return complete('unchecked');
          if (row.url.indexOf(OU_BWA) === 0) {
            if (!json || !Array.isArray(json.streams)) return complete('unchecked');
            return complete(ouBwaStreams(json).length ? 'available' : 'empty');
          }
          if (row.url === 'kas:anime') {
            if (!Array.isArray(json)) {
              if (!json || !Array.isArray(json.episodes)) return complete('unchecked');
              return complete(ouAnimeVideos(json).length ? 'available' : 'empty');
            }
            var releases = json.filter(function (item) { return item && /^\d+$/.test(String(item.id)) && ouMatches(item, object.movie, object.clarification && object.search); });
            catalogPages[root] = releases;
            return next(releases.map(function (item) { return OU_ANI + 'anime/releases/' + item.id; }), depth, 'empty', complete);
          }
          var items = self.parseJsonDate(data, '.videos__item', ouSourceBase(row.url));
          if (items.some(function (item) { return (item.method === 'play' || item.method === 'call') && !!item.url; })) return complete('available');
          var links = items.filter(function (item) {
            return item.method === 'link' && item.url && (!item.similar || ouMatches(item, object.movie, object.clarification && object.search));
          });
          // Blank responses and valid lists without a match are conclusive.
          // An unexpected response, such as a server error page, is not.
          var empty = (typeof data === 'string' && !data.trim()) || items.length ||
            (typeof data === 'string' && /videos__line/.test(data)) || (json && !Object.keys(json).length);
          if (!links.length) return complete(empty ? 'empty' : 'unchecked');
          if (items.some(function (item) { return item.similar; })) catalogPages[url] = self.catalogHtml(links);
          next(links.map(function (item) { return item.url; }), depth, 'empty', complete);
        });
      }
      function next(urls, depth, result, complete) {
        if (!urls.length || scan.stopped) return complete(result);
        inspect(urls.shift(), depth + 1, function (found) {
          if (found === 'available') complete(found);
          else next(urls, depth, found === 'unchecked' ? found : result, complete);
        });
      }
      inspect(root, 0, function (found) {
        if (destroyed || scan.stopped || epoch !== catalogEpoch) return done(found);
        // ID-based anime catalogs frequently omit a second cour. Discover only
        // explicitly numbered parts of this title, never arbitrary search hits.
        if (row.balanser !== 'kodik' || !object.movie.name || object.clarification || row.url.indexOf(OU_FILMIX) !== 0) return done(found);
        var title = String(object.movie.name).split(':')[0].trim();
        self.catalogFetch(row.url + '?title=' + encodeURIComponent(title) + '&clarification=1', function (data, error) {
          if (destroyed || scan.stopped || epoch !== catalogEpoch) return done(found);
          var parts = ouKodikParts(self.parseJsonDate(data || '', '.videos__item', OU_FILMIX), object.movie);
          if (Object.keys(parts).some(function (key) { return parts[key].length > 1; })) kodikParts = parts;
          if (found === 'available') return done(found);
          if (!Object.keys(parts).length) return done(data == null && (!error || error.status !== 404) ? 'unchecked' : found);
          inspect(parts[Object.keys(parts)[0]][0].url, 0, function (status) {
            done(status === 'empty' ? found : status);
          });
        });
      });
    };
    this.catalogHtml = function(items) {
      return items.map(function (item) {
        return '<div class="videos__item" data-json="' + ouEscape(JSON.stringify(item)) + '">' + ouEscape(item.text || item.title) + '</div>';
      }).join('');
    };
    this.checkSources = function(rows) {
      var self = this, epoch = catalogEpoch;
      catalogRows = rows;
      catalogScan = {stopped: false};
      var scan = catalogScan;
      var candidates = rows;
      catalogKey = JSON.stringify([OU_BASE, object.movie.source, object.movie.id, object.movie.name ? 1 : 0,
        object.movie.imdb_id, object.movie.kinopoisk_id, object.movie.title || object.movie.name,
        object.clarification ? object.search : '', !!object.similar, candidates.map(function (row) { return row.url; })]);
      var cached = object.kasReuseSources && ouCatalogCache.filter(function (entry) { return entry.key === catalogKey && Date.now() - entry.time < 120000; })[0];
      object.kasReuseSources = false;
      function apply(available) {
        if (destroyed || epoch !== catalogEpoch) return [];
        if (!available.length) { sources = {}; filter_sources = []; source = ''; balanser = ''; return []; }
        return self.startSource(available);
      }
      if (cached) {
        catalogPages = cached.pages; kodikParts = cached.parts;
        return Promise.resolve(apply(cached.rows));
      }
      this.loading(true);
      scroll.clear();
      scroll.append($('<div class="empty"><div class="empty__title">Ищем источники для этой карточки…</div></div>'));
      return new Promise(function (resolve) {
        var cursor = 0, active = 0, finished = 0, results = {}, completed = false;
        var deadline = setTimeout(finish, 10000);
        function finish() {
          if (completed) return;
          completed = true; scan.stopped = true; clearTimeout(deadline);
          // Bound the entire scan, including providers with many empty folders.
          catalogRequests.slice().forEach(function (cancel) { cancel(); });
          if (destroyed || epoch !== catalogEpoch) return resolve([]);
          var available = candidates.filter(function (row) { return results[row.balanser] === 'available'; });
          candidates.forEach(function (row) {
            var status = results[row.balanser];
            if (!status || status === 'unchecked') {
              available.push({balanser: row.balanser, name: row.name, url: row.url, show: row.show, unchecked: true});
            }
          });
          ouCatalogCache = ouCatalogCache.filter(function (entry) { return entry.key !== catalogKey && Date.now() - entry.time < 120000; }).slice(-7);
          ouCatalogCache.push({key: catalogKey, time: Date.now(), rows: available, pages: catalogPages, parts: kodikParts});
          Promise.resolve(apply(available)).then(resolve);
        }
        function pump() {
          if (completed) return;
          if (destroyed || epoch !== catalogEpoch || finished === candidates.length) return finish();
          while (active < 4 && cursor < candidates.length) {
            (function (row) {
              active++;
              self.probeSource(row, function (status) { results[row.balanser] = status; active--; finished++; pump(); });
            })(candidates[cursor++]);
          }
        }
        pump();
      });
    };
    this.refreshSources = function() {
      var self = this;
      this.reset();
      var epoch = catalogEpoch;
      ouCatalogCache = ouCatalogCache.filter(function (entry) { return entry.key !== catalogKey; });
      catalogPages = {}; kodikParts = {}; lastRequestedUrl = '';
      this.checkSources(catalogRows).then(function (rows) {
        if (destroyed || epoch !== catalogEpoch) return;
        if (rows.length) self.search(); else self.noSources();
      });
    };
    this.noSources = function() {
      this.filter({source: []}, this.getChoice());
      this.doesNotAnswer({catalog: true, msg: 'Для этой карточки пока не найдены источники с видео.'});
    };
    this.requestAnime = function(url) {
      var self = this;
      var epoch = ++requestEpoch;
      var match = /^kas:anime\/(\d+)$/.exec(url);
      var query = object.clarification ? object.search : object.movie.title || object.movie.name || object.movie.original_title || object.movie.original_name;
      var path = match ? 'anime/releases/' + match[1] : 'app/search/releases?query=' + encodeURIComponent(query || '');
      var receive = function (json) {
        if (typeof json === 'string') json = Lampa.Arrays.decodeJson(json, null);
        if (destroyed || epoch !== requestEpoch) return;
        self.activity.loader(false);
        filter_find.season = [];
        filter_find.voice = [];
        if (match) {
          if (!json || !Array.isArray(json.episodes)) return self.doesNotAnswer({msg: 'AniLiberty вернула неожиданный ответ.'});
          var videos = ouAnimeVideos(json);
          if (!videos.length) return self.doesNotAnswer({msg: 'В этом релизе AniLiberty нет доступных видеосерий.'});
          self.display(videos);
        } else {
          if (!Array.isArray(json)) return self.doesNotAnswer({msg: 'AniLiberty вернула неожиданный ответ.'});
          if (!json.length) return self.doesNotAnswer({msg: 'AniLiberty: релиз не найден. Попробуйте оригинальное название через поиск.'});
          self.similars(json.filter(function (release) { return /^\d+$/.test(String(release.id)); }).map(function (release) {
            return {text: ouEscape(release.name && (release.name.main || release.name.english) || 'Релиз ' + release.id),
              url: 'kas:anime/' + release.id, year: release.year,
              details: ouEscape(release.type && release.type.description || '')};
          }));
        }
      };
      if (Object.prototype.hasOwnProperty.call(catalogPages, OU_ANI + path)) return receive(catalogPages[OU_ANI + path]);
      readCatalog(OU_ANI + path, 10000, function (data) {
        if (destroyed || epoch !== requestEpoch) return;
        if (data == null) return self.doesNotAnswer({msg: 'AniLiberty не ответила. Повторите запрос или выберите другой источник.'});
        receive(data);
      }, {});
    };
    /**
     * Подготовка
     */
    this.create = function() {
      return this.render();
    };
    /**
     * Начать поиск
     */
    this.search = function() {
      this.filter({
        source: filter_sources
      }, this.getChoice());
      if (sources[balanser] && sources[balanser].unchecked) {
        if (object.lampac_custom_select !== balanser) {
          return this.doesNotAnswer({
            unchecked: true,
            msg: 'Не удалось проверить источники. Выберите источник, чтобы попробовать открыть его.'
          });
        }
        // A manual retry of an unchecked source must make a fresh request.
        catalogPages = {};
      }
      scroll.clear();
      scroll.body().append(Lampa.Template.get('lampac_content_loading'));
      this.loading(false);
      this.find();
    };
    this.find = function() {
      var self = this;
      if (balanser === 'kodik' && Object.keys(kodikParts).length) {
        var root = catalogPages[this.requestParams(source)] || '';
        var seasons = {};
        this.parseJsonDate(root, '.videos__item').forEach(function (item) {
          var match = /^(\d+)\s*сезон/i.exec(item.text || '');
          if (match) seasons[Number(match[1])] = {title: item.text, url: item.url};
        });
        Object.keys(kodikParts).forEach(function (key) { seasons[key] = {title: key + ' сезон', url: 'kas:kodik/' + key}; });
        filter_find.season = Object.keys(seasons).sort(function (a, b) { return Number(a) - Number(b); }).map(function (key) { return seasons[key]; });
        var choice = this.getChoice();
        return this.request((filter_find.season[choice.season] || filter_find.season[0]).url);
      }
      if (source.indexOf('kas:') === 0) return this.request(source);
      this.externalids().then(function () {
        if (!destroyed) self.request(self.requestParams(source));
      });
    };
    this.request = function(url) {
      lastRequestedUrl = url;
      if (url.indexOf('kas:anime') === 0) return this.requestAnime(url);
      if (url.indexOf('kas:kodik/') === 0) return this.requestKodikSeason(url);
      var self = this;
      var epoch = ++requestEpoch;
      url = ouUrl(url, ouSourceBase(source));
      if (!url) return this.doesNotAnswer({msg: 'Источник вернул некорректную ссылку.'});
      lastRequestedUrl = url;
      if (Object.prototype.hasOwnProperty.call(catalogPages, url)) return this.parse(catalogPages[url]);
      number_of_requests++;
      if (number_of_requests < 10) {
        readCatalog(url, 10000, function (data, error) {
          if (destroyed || epoch !== requestEpoch) return;
          if (data == null) return self.doesNotAnswer(error);
          self.parse(data);
        });
        clearTimeout(number_of_requests_timer);
        number_of_requests_timer = setTimeout(function() {
          number_of_requests = 0;
        }, 4000);
      } else this.empty();
    };
    this.kodikPage = function(url, voice, depth, callback) {
      var self = this, epoch = catalogEpoch;
      if (depth > 3) return callback(null);
      this.catalogFetch(url, function (data) {
        if (destroyed || epoch !== catalogEpoch || data == null) return callback(null);
        var items = self.parseJsonDate(data, '.videos__item', OU_FILMIX);
        var buttons = self.parseJsonDate(data, '.videos__button', OU_FILMIX);
        var videos = items.filter(function (item) { return item.url && (item.method === 'call' || item.method === 'play'); });
        if (!videos.length) {
          var folder = items.filter(function (item) { return item.method === 'link' && !item.similar; })[0];
          return folder ? self.kodikPage(folder.url, voice, depth + 1, callback) : callback(null);
        }
        var selected = buttons.filter(function (button) { return button.text === voice; })[0];
        if (selected && !selected.active) return self.kodikPage(selected.url, '', depth + 1, callback);
        callback({videos: videos, buttons: buttons, url: url});
      });
    };
    this.requestKodikSeason = function(url) {
      var self = this, epoch = ++requestEpoch;
      var match = /^kas:kodik\/(\d+)(?:\?voice=(.*))?$/.exec(url);
      if (!match || !kodikParts[match[1]]) return this.doesNotAnswer({msg: 'Сезон Kodik не найден. Обновите источники.'});
      var season = Number(match[1]);
      var voice = match[2] ? decodeURIComponent(match[2]) : this.getChoice().voice_name;
      var parts = kodikParts[season];
      this.loading(true);
      function load(part, selected) {
        return new Promise(function (resolve) { self.kodikPage(part.url, selected, 0, resolve); });
      }
      Promise.all(parts.map(function (part) { return load(part, ''); })).then(function (pages) {
        if (destroyed || epoch !== requestEpoch) return;
        if (pages.some(function (page) { return !page; })) return self.doesNotAnswer({msg: 'Не удалось загрузить одну из частей сезона Kodik. Повторите запрос.'});
        var voices = pages[0].buttons.map(function (button) { return button.text; }).filter(function (name) {
          return pages.every(function (page) { return page.buttons.some(function (button) { return button.text === name; }); });
        });
        // Offer only translations shared by every part; no hidden voice switch
        // in the middle of an automatically continued playlist.
        if (!voices.length && pages.length > 1) return self.doesNotAnswer({msg: 'У частей сезона нет общей озвучки. Откройте нужную часть через поиск Kodik.'});
        if (voices.indexOf(voice) < 0) voice = voices[0] || '';
        return Promise.all(pages.map(function (page) { return load(page, voice); })).then(function (selected) {
          if (destroyed || epoch !== requestEpoch) return;
          if (selected.some(function (page) { return !page; })) return self.doesNotAnswer({msg: 'Kodik не загрузил выбранную озвучку для всех частей сезона.'});
          var videos = [], offset = 0;
          selected.forEach(function (page, partIndex) {
            var episodes = page.videos.filter(function (item) { return partIndex === 0 || item.episode > 0; }).sort(function (a, b) { return a.episode - b.episode; });
            var shift = episodes[0].episode <= offset ? offset : 0;
            episodes.forEach(function (item) {
              var video = ouStream(item, OU_FILMIX);
              video.season = season;
              video.episode = Number(item.episode) + shift;
              video.text = 'Серия ' + video.episode;
              video.title = (object.movie.name || '') + ' · ' + season + ' сезон · ' + video.text;
              video.voice_name = voice;
              videos.push(video);
            });
            offset = Math.max(videos[videos.length - 1].episode, shift + Math.max.apply(null, pages[partIndex].videos.map(function (item) { return Number(item.episode) || 0; })));
          });
          filter_find.voice = voices.map(function (name) { return {title: name, url: 'kas:kodik/' + season + '?voice=' + encodeURIComponent(name)}; });
          self.replaceChoice({voice: Math.max(0, voices.indexOf(voice)), voice_name: voice,
            voice_url: 'kas:kodik/' + season + '?voice=' + encodeURIComponent(voice)});
          self.activity.loader(false);
          self.display(videos);
        });
      });
    };
    this.parseJsonDate = function(str, name, base) {
      try {
        var html = $('<div>' + str + '</div>');
        var elems = [];
        html.find(name).each(function() {
          var item = $(this);
          var data;
          try { data = JSON.parse(item.attr('data-json')); } catch (e) { return; }
          if (!data || typeof data !== 'object') return;
          data = ouStream(data, base || ouSourceBase(source));
          var season = item.attr('s');
          var episode = item.attr('e');
          var text = item.text();
          if (!object.movie.name) {
            if (text.match(/\d+p/i)) {
              if (!data.quality) {
                data.quality = {};
                data.quality[text] = data.url;
              }
              text = object.movie.title;
            }
            if (text == 'По умолчанию') {
              text = object.movie.title;
            }
          }
          if (episode) data.episode = parseInt(episode);
          if (season) data.season = parseInt(season);
          if (text) data.text = text;
          data.active = item.hasClass('active');
          elems.push(data);
        });
        return elems;
      } catch (e) {
        return [];
      }
    };
    this.getFileUrl = function(file, call, waiting_rch) {
      var self = this;
      var epoch = requestEpoch;
      if (!file || destroyed) return;
      file = ouStream(file, ouSourceBase(source));
      if (file.qualitys) file.quality = ouStream({quality: file.qualitys}, ouSourceBase(source)).quality;
      if (Lampa.Platform.is('apple') && Lampa.Storage.field('player') !== 'inner' && file.stream) {
        file.url = file.stream;
        file.method = 'play';
      }
      if (file.method === 'play') return this.prepareStream(file, call, epoch);
      if (!file.url) return call(false, {});
      Lampa.Loading.start(function () {
        requestEpoch++;
        Lampa.Loading.stop();
        Lampa.Controller.toggle('content');
        network.clear();
        collapsRequests.slice().forEach(function (cancel) { cancel(); });
      });
      requestOnline(network, file.url, function (json) {
        if (destroyed || epoch !== requestEpoch) return;
        if (typeof json === 'string') {
          try { json = JSON.parse(json); } catch (e) { json = null; }
        }
        if (file.kas_bwa_voice && json && Array.isArray(json.streams)) {
          json = ouBwaStreams(json, file.kas_bwa_voice)[0] || {msg: 'Этой серии нет в выбранной озвучке.'};
        }
        if (json && json.rch && !waiting_rch) {
          return self.rch(json, function () {
            if (!destroyed && epoch === requestEpoch) self.getFileUrl(file, call, true);
          });
        }
        Lampa.Loading.stop();
        if (!json || json.accsdb || json.rch || !json.url) return call(false, json || {});
        json = ouStream(json, ouSourceBase(source));
        if (!json.url) return call(false, {});
        self.prepareStream(json, call, epoch);
      }, function () {
        if (destroyed || epoch !== requestEpoch) return;
        Lampa.Loading.stop();
        call(false, {});
      }, 35000);
    };
    this.prepareStream = function(stream, call, epoch) {
      if (!stream || !stream.url) return call(false, {});
      this.orUrlReserve(stream);
      var tizenPhantom = balanser === 'phantom' && ouTizenHlsSupported();
      if (tizenPhantom && stream.quality) {
        var hd = {};
        Object.keys(stream.quality).forEach(function (key) {
          if (parseInt(key) > 0 && parseInt(key) <= 1080) hd[key] = stream.quality[key];
        });
        var keys = Object.keys(hd).sort(function (a, b) { return parseInt(b) - parseInt(a); });
        // MSE on older Samsung models is limited to Full HD.
        if (keys.length) { stream.quality = hd; stream.url = hd[keys[0]]; }
      }
      this.setDefaultQuality(stream);
      // Public Lampac proxies sometimes return HTTP 200 with an empty body.
      // Check only same-backend HLS (known CORS support), not arbitrary CDNs.
      if (stream.url.indexOf(OU_BASE + 'proxy/') !== 0 || !/\.m3u8(?:[?#]|$)/i.test(stream.url)) return call(stream, stream);
      network.timeout(12000);
      Lampa.Loading.start(function () {
        requestEpoch++;
        network.clear();
        Lampa.Loading.stop();
        Lampa.Controller.toggle('content');
      });
      var initial = stream.url;
      var candidates = [initial];
      var initialHeight = 0;
      var qualityKeys = Object.keys(stream.quality || {});
      qualityKeys.forEach(function (key) {
        if (stream.quality[key] === initial) initialHeight = parseInt(key) || 0;
      });
      qualityKeys.sort(function (a, b) {
        var ah = parseInt(a) || 0, bh = parseInt(b) || 0;
        // A failed 1080p stream must reach 720p/480p before trying 4K.
        var ar = ah > 0 && ah <= 1080 && (!initialHeight || ah < initialHeight) ? 0 : 1;
        var br = bh > 0 && bh <= 1080 && (!initialHeight || bh < initialHeight) ? 0 : 1;
        return ar - br || (ar === 0 ? bh - ah : ah - bh);
      }).forEach(function (key) {
        var url = stream.quality[key];
        if (candidates.indexOf(url) === -1) candidates.push(url);
      });
      // Retry another quality of the same voice, with a bounded wait.
      candidates = candidates.slice(0, 3);
      function finish(ok) {
        if (destroyed || epoch !== requestEpoch) return;
        Lampa.Loading.stop();
        if (ok && stream.url !== initial) Lampa.Noty.show('Выбранное качество недоступно. Включён другой вариант той же озвучки.');
        call(ok ? stream : false, ok ? stream : {msg: 'Источник не отдал видеоплейлист. Выберите другую озвучку или источник.'});
      }
      function probe(url, depth, done) {
        network.native(url, function (body) {
          if (destroyed || epoch !== requestEpoch) return;
          if (typeof body !== 'string' || !/^\s*#EXTM3U/.test(body)) return done(false);
          var lines = body.split(/\r?\n/);
          var media = lines.filter(function (line) { return line.trim() && line.trim().charAt(0) !== '#'; });
          if (!media.length) return done(false);
          if (/#EXTINF:/.test(body)) {
            stream.kas_phantom_hls = !!(tizenPhantom && /#EXT-X-MAP:/.test(body));
            return done(true);
          }
          if (!/#EXT-X-STREAM-INF:/.test(body) || depth >= 1) return done(false);
          var child = media[0].trim();
          if (!/^https?:\/\//i.test(child) && child.charAt(0) !== '/') child = url.split('?')[0].replace(/[^/]*$/, '') + child;
          else if (child.charAt(0) === '/') child = ouUrl(child);
          // A cross-origin child may require the player's native transport.
          if (child.indexOf(OU_BASE + 'proxy/') !== 0) return done(true);
          probe(child, depth + 1, done);
        }, function () {
          if (!destroyed && epoch === requestEpoch) done(false);
        }, false, {dataType: 'text', headers: stream.headers || {}});
      }
      function next() {
        if (destroyed || epoch !== requestEpoch) return;
        var url = candidates.shift();
        if (!url) return finish(false);
        stream.url = url;
        if (url.indexOf(OU_BASE + 'proxy/') !== 0 || !/\.m3u8(?:[?#]|$)/i.test(url)) return finish(true);
        probe(url, 0, function (ok) {
          if (ok) return finish(true);
          Object.keys(stream.quality || {}).forEach(function (key) {
            if (stream.quality[key] === url) delete stream.quality[key];
          });
          next();
        });
      }
      next();
    };
    this.toPlayElement = function(file) {
      var play = ouStream(file, ouSourceBase(source));
      play.quality = file.qualitys ? ouStream({quality: file.qualitys}, ouSourceBase(source)).quality : play.quality;
      play.callback = file.mark;
      play.card = object.movie;
      return play;
    };
    this.applyStream = function(play, stream) {
      // A resolved episode can require its own headers, subtitles and timeout.
      ['url', 'quality', 'headers', 'subtitles', 'subtitle', 'subtitles_call',
        'segments', 'hls_manifest_timeout', 'hls_type', 'url_reserve', 'thumbnail', 'kas_phantom_hls', 'kas_bwa_hls'].forEach(function (key) {
        if (typeof stream[key] !== 'undefined') play[key] = stream[key];
      });
      if (stream.vast && stream.vast.url) {
        ['url', 'msg', 'region', 'platform', 'screen'].forEach(function (key) {
          play['vast_' + key] = stream.vast[key];
        });
      }
      this.orUrlReserve(play);
      this.setDefaultQuality(play);
      return play;
    };
    this.orUrlReserve = function(data) {
      if (data.url && typeof data.url == 'string' && data.url.indexOf(" or ") !== -1) {
        var urls = data.url.split(" or ");
        data.url = urls[0];
        data.url_reserve = urls[1];
      }
    };
    this.setDefaultQuality = function(data) {
      if (data.quality && Lampa.Arrays.getKeys(data.quality).length) {
        for (var q in data.quality) {
          if (typeof data.quality[q] !== 'string') continue;
          if (parseInt(q) == Lampa.Storage.field('video_quality_default')) {
            data.url = data.quality[q];
            this.orUrlReserve(data);
          }
          if (data.quality[q].indexOf(" or ") !== -1)
            data.quality[q] = data.quality[q].split(" or ")[0];
        }
      }
    };
    this.display = function(videos) {
      var _this5 = this;
      this.draw(videos, {
        onEnter: function onEnter(item, html) {
          _this5.getFileUrl(item, function(json, json_call) {
            if (json && json.url) {
              var playlist = [];
              var first = _this5.toPlayElement(item);
              _this5.applyStream(first, json);
              if (item.season) {
                videos.forEach(function(elem) {
                  var cell = _this5.toPlayElement(elem);
                  if (elem == item) _this5.applyStream(cell, json);
                  else if (elem.method === 'call') {
                    if (!Lampa.Platform.is('tizen') && Lampa.Storage.field('player') !== 'inner' && elem.stream) {
                      cell.url = elem.stream;
                      delete cell.quality;
                    } else {
                      cell.url = function (call) {
                        _this5.getFileUrl(elem, function (stream) {
                          if (stream && stream.url) {
                            _this5.applyStream(cell, stream);
                            if (elem.mark) elem.mark();
                          } else {
                            cell.url = '';
                            Lampa.Noty.show(Lampa.Lang.translate('lampac_nolink'));
                          }
                          call();
                        });
                      };
                      // Do not replace the resolver with a listing's quality URL.
                      delete cell.quality;
                    }
                  }
                  _this5.orUrlReserve(cell);
                  _this5.setDefaultQuality(cell);
                  playlist.push(cell);
                }); //Lampa.Player.playlist(playlist)
              } else {
                playlist.push(first);
              }
              if (playlist.length > 1) first.playlist = playlist;
              if (first.url) {
                var element = first;
				element.isonline = true;
                try {
                  Lampa.Player.play(element);
                  Lampa.Player.playlist(playlist);
                } catch (error) {
                  Lampa.Loading.stop();
                  Lampa.Noty.show('Не удалось открыть плеер: ' + ouEscape(error && error.message || 'ошибка запуска'));
                  return;
                }
				if(element.subtitles_call) _this5.loadSubtitles(element.subtitles_call)
                item.mark();
                _this5.updateBalanser(balanser);
              } else {
                Lampa.Noty.show(Lampa.Lang.translate('lampac_nolink'));
              }
            } else { Lampa.Noty.show(json_call && json_call.msg || Lampa.Lang.translate('lampac_nolink')); }
          });
        },
        onContextMenu: function onContextMenu(item, html, data, call) {
          _this5.getFileUrl(item, function(stream) {
            call({
              file: stream && stream.url || '',
              quality: stream && stream.quality || item.qualitys
            });
          });
        }
      });
      this.filter({
        season: filter_find.season.map(function(s) {
          return s.title;
        }),
        voice: filter_find.voice.map(function(b) {
          return b.title;
        })
      }, this.getChoice());
    };
	this.loadSubtitles = function(link){
		network.silent(account(link), function(subs){
			Lampa.Player.subtitles(subs)
		}, function() {},false, {
            headers: addHeaders()
		  })
	}
    this.parseBwa = function(json) {
      var self = this, epoch = requestEpoch;
      var voices = ouBwaStreams(json);
      if (!voices.length) return this.doesNotAnswer({msg: 'Источник не вернул видео для этой серии или фильма.'});
      if (!object.movie.name) {
        filter_find.season = []; filter_find.voice = [];
        return this.display(voices);
      }
      var root = this.requestParams(source);
      var match = /[?&]season=(\d+)/.exec(lastRequestedUrl || '');
      var season = match ? Number(match[1]) : 1;
      var selectedVoice = /[?&]kas_voice=([^&]*)/.exec(lastRequestedUrl || '');
      var voice = selectedVoice ? decodeURIComponent(selectedVoice[1]) : this.getChoice().voice_name;
      if (!voices.some(function (item) { return item.voice_name === voice; })) voice = voices[0].voice_name;
      var seasons = Array.isArray(object.movie.seasons) ? object.movie.seasons.filter(function (item) { return item.season_number > 0 && item.episode_count; }).map(function (item) { return item.season_number; }) : [];
      if (!seasons.length && Array.isArray(json.src_seasons)) seasons = json.src_seasons.map(function (item) { return Number(item[0]); }).filter(function (n) { return n > 0; });
      if (!seasons.length) {
        for (var number = 1; number <= Math.min(100, Number(object.movie.number_of_seasons) || 1); number++) seasons.push(number);
      }
      filter_find.season = seasons.map(function (number) { return {title: number + ' сезон', url: ouQuery(ouQuery(root, 'season', number), 'episode', 1)}; });
      filter_find.voice = voices.map(function (item) { return {title: item.voice_name, url: ouQuery(ouQuery(root, 'season', season), 'kas_voice', item.voice_name)}; });
      this.replaceChoice({season: Math.max(0, seasons.indexOf(season)), voice: voices.map(function (item) { return item.voice_name; }).indexOf(voice), voice_name: voice});
      function show(episodes) {
        if (destroyed || epoch !== requestEpoch) return;
        var nums = Array.isArray(json.episodes) && json.episodes.length ? json.episodes.map(Number).filter(function (n) { return n > 0; }) : episodes.filter(function (item) {
          return !item.air_date || item.air_date <= new Date().toISOString().slice(0, 10);
        }).map(function (item) { return item.episode_number; });
        if (!nums.length) nums = [1];
        self.activity.loader(false);
        self.display(nums.map(function (episode) {
          return {method: 'call', url: ouQuery(ouQuery(root, 'season', season), 'episode', episode),
            season: season, episode: episode, text: 'Серия ' + episode, voice_name: voice, kas_bwa_voice: voice};
        }));
      }
      if (Array.isArray(json.episodes) && json.episodes.length) show([]); else this.getEpisodes(season, show);
    };
    this.parse = function(str) {
      var json = Lampa.Arrays.isObject(str) ? str : Lampa.Arrays.decodeJson(str, {});
      json = json || {};
      try {
        if (Array.isArray(json.streams)) return this.parseBwa(json);
        if (json.error) return this.doesNotAnswer({msg: json.error});
        if (json.accsdb) return this.doesNotAnswer(json);
        if (json.rch) return this.rch(json);
        var items = this.parseJsonDate(str, '.videos__item');
        var buttons = this.parseJsonDate(str, '.videos__button');
        if (items.length == 1 && items[0].method == 'link' && !items[0].similar) {
          filter_find.season = items.map(function(s) {
            return {
              title: s.text,
              url: s.url
            };
          });
          this.replaceChoice({
            season: 0
          });
          this.request(items[0].url);
        } else {
          this.activity.loader(false);
          var videos = items.filter(function(v) {
            return v.method == 'play' || v.method == 'call';
          });
          var similar = items.filter(function(v) {
            return v.similar;
          });
          if (videos.length) {
            if (buttons.length) {
              filter_find.voice = buttons.map(function(b) {
                return {
                  title: b.text,
                  url: b.url
                };
              });
              var select_voice_url = this.getChoice(balanser).voice_url;
              var select_voice_name = this.getChoice(balanser).voice_name;
              var find_voice_url = buttons.find(function(v) {
                return v.url == select_voice_url;
              });
              var find_voice_name = buttons.find(function(v) {
                return v.text == select_voice_name;
              });
              var find_voice_active = buttons.find(function(v) {
                return v.active;
              }); ////console.log('b',buttons)
              ////console.log('u',find_voice_url)
              ////console.log('n',find_voice_name)
              ////console.log('a',find_voice_active)
              if (find_voice_url && !find_voice_url.active) {
                //console.log('Lampac', 'go to voice', find_voice_url);
                this.replaceChoice({
                  voice: buttons.indexOf(find_voice_url),
                  voice_name: find_voice_url.text
                });
                this.request(find_voice_url.url);
              } else if (find_voice_name && !find_voice_name.active) {
                //console.log('Lampac', 'go to voice', find_voice_name);
                this.replaceChoice({
                  voice: buttons.indexOf(find_voice_name),
                  voice_name: find_voice_name.text
                });
                this.request(find_voice_name.url);
              } else {
                if (find_voice_active) {
                  this.replaceChoice({
                    voice: buttons.indexOf(find_voice_active),
                    voice_name: find_voice_active.text
                  });
                }
                this.display(videos);
              }
            } else {
              this.replaceChoice({
                voice: 0,
                voice_url: '',
                voice_name: ''
              });
              this.display(videos);
            }
          } else if (items.length) {
            if (similar.length) {
              this.similars(similar);
              this.activity.loader(false);
            } else { //this.activity.loader(true)
              filter_find.season = items.map(function(s) {
                return {
                  title: s.text,
                  url: s.url
                };
              });
              var select_season = this.getChoice(balanser).season;
              var season = filter_find.season[select_season];
              if (!season) season = filter_find.season[0];
              //console.log('Lampac', 'go to season', season);
              this.request(season.url);
            }
          } else {
            this.doesNotAnswer(json);
          }
        }
      } catch (e) {
        //console.log('Lampac', 'error', e.stack);
        this.doesNotAnswer(e);
      }
    };
    this.similars = function(json) {
      var _this6 = this;
      scroll.clear();
      json.forEach(function(elem) {
        elem.title = elem.text;
        elem.info = '';
        var info = [];
        var year = ((elem.start_date || elem.year || object.movie.release_date || object.movie.first_air_date || '') + '').slice(0, 4);
        if (year) info.push(year);
        if (elem.details) info.push(elem.details);
        var name = elem.title || elem.text;
        elem.title = name;
        elem.time = elem.time || '';
        elem.info = info.join('<span class="online-prestige-split">●</span>');
        var item = Lampa.Template.get('lampac_prestige_folder', elem);
		if (elem.img) {
		  var image = $('<img style="height: 7em; width: 7em; border-radius: 0.3em;"/>');
		  item.find('.online-prestige__folder').empty().append(image);

		  if (elem.img !== undefined) {
		    if (elem.img.charAt(0) === '/')
		      elem.img = Defined.localhost + elem.img.substring(1);
		    if (elem.img.indexOf('/proxyimg') !== -1)
		      elem.img = account(elem.img);
		  }

		  Lampa.Utils.imgLoad(image, elem.img);
		}
        item.on('hover:enter', function() {
          _this6.reset();
          _this6.request(elem.url);
        }).on('hover:focus', function(e) {
          last = e.target;
          scroll.update($(e.target), true);
        });
        scroll.append(item);
      });
	  this.filter({
        season: filter_find.season.map(function(s) {
          return s.title;
        }),
        voice: filter_find.voice.map(function(b) {
          return b.title;
        })
      }, this.getChoice());
      Lampa.Controller.enable('content');
    };
    this.getChoice = function(for_balanser) {
      var data = Lampa.Storage.cache('online_choice_' + (for_balanser || balanser), 3000, {});
      var save = data[object.movie.id] || {};
      Lampa.Arrays.extend(save, {
        season: 0,
        voice: 0,
        voice_name: '',
        voice_id: 0,
        episodes_view: {},
        movie_view: ''
      });
      return save;
    };
    this.saveChoice = function(choice, for_balanser) {
      var data = Lampa.Storage.cache('online_choice_' + (for_balanser || balanser), 3000, {});
      data[object.movie.id] = choice;
      Lampa.Storage.set('online_choice_' + (for_balanser || balanser), data);
      this.updateBalanser(for_balanser || balanser);
    };
    this.replaceChoice = function(choice, for_balanser) {
      var to = this.getChoice(for_balanser);
      Lampa.Arrays.extend(to, choice, true);
      this.saveChoice(to, for_balanser);
    };
    this.clearImages = function() {
      images.forEach(function(img) {
        img.onerror = function() {};
        img.onload = function() {};
        img.src = '';
      });
      images = [];
    };
    /**
     * Очистить список файлов
     */
    this.reset = function() {
      requestEpoch++;
      lastRchAttempt = '';
      this.cancelCatalog();
      last = false;
      network.clear();
      this.clearImages();
      scroll.render().find('.empty').remove();
      scroll.clear();
      scroll.reset();
      scroll.body().append(Lampa.Template.get('lampac_content_loading'));
    };
    /**
     * Загрузка
     */
    this.loading = function(status) {
      if (status) this.activity.loader(true);
      else {
        this.activity.loader(false);
        this.activity.toggle();
      }
    };
    /**
     * Построить фильтр
     */
    this.filter = function(filter_items, choice) {
      var _this7 = this;
      var select = [];
      var add = function add(type, title) {
        var need = _this7.getChoice();
        var items = filter_items[type];
        var subitems = [];
        var value = need[type];
        items.forEach(function(name, i) {
          subitems.push({
            title: name,
            selected: value == i,
            index: i
          });
        });
        select.push({
          title: title,
          subtitle: items[value],
          items: subitems,
          stype: type
        });
      };
      if (filter_sources.length) select.push({
        title: Lampa.Lang.translate('lampac_balanser'),
        subtitle: sources[balanser].name,
        stype: 'source',
        noselect: true
      });
      this.saveChoice(choice);
      if (filter_items.voice && filter_items.voice.length) add('voice', Lampa.Lang.translate('torrent_parser_voice'));
      if (filter_items.season && filter_items.season.length) add('season', Lampa.Lang.translate('torrent_serial_season'));
      filter.set('filter', select);
      filter.set('sort', ouSortItems(sources, filter_sources, balanser));
      this.selected(filter_items);
    };
    /**
     * Показать что выбрано в фильтре
     */
    this.selected = function(filter_items) {
      var need = this.getChoice(),
        select = [];
      for (var i in need) {
        if (filter_items[i] && filter_items[i].length) {
          if (i == 'voice') {
            select.push(filter_translate[i] + ': ' + filter_items[i][need[i]]);
          } else if (i !== 'source') {
            if (filter_items.season.length >= 1) {
              select.push(filter_translate.season + ': ' + filter_items[i][need[i]]);
            }
          }
        }
      }
      filter.chosen('filter', select);
      filter.chosen('sort', sources[balanser] ? [sources[balanser].name] : []);
    };
    this.getEpisodes = function(season, call) {
      var tmdb_id = object.movie.id;
      if (['cub', 'tmdb'].indexOf(object.movie.source || 'tmdb') == -1)
        tmdb_id = object.movie.tmdb_id;
      if (balanser === 'kas_aniliberty' || typeof tmdb_id !== 'number' || !object.movie.name) return call([]);
      var finished = false;
      function done(data) {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        call(data && Array.isArray(data.episodes) ? data.episodes : []);
      }
      var timer = setTimeout(done, 2500);
      try { Lampa.Api.sources.tmdb.get('tv/' + tmdb_id + '/season/' + season, {}, done, function () { done(); }); }
      catch (error) { done(); }
    };
    this.watched = function(set) {
      var file_id = Lampa.Utils.hash(object.movie.number_of_seasons ? object.movie.original_name : object.movie.original_title);
      var watched = Lampa.Storage.cache('online_watched_last', 5000, {});
      if (set) {
        if (!watched[file_id]) watched[file_id] = {};
        Lampa.Arrays.extend(watched[file_id], set, true);
        Lampa.Storage.set('online_watched_last', watched);
        this.updateWatched();
      } else {
        return watched[file_id];
      }
    };
    this.updateWatched = function() {
      var watched = this.watched();
      var body = scroll.body().find('.online-prestige-watched .online-prestige-watched__body').empty();
      if (watched) {
        var line = [];
        if (watched.balanser_name) line.push(watched.balanser_name);
        if (watched.voice_name) line.push(watched.voice_name);
        if (watched.season) line.push(Lampa.Lang.translate('torrent_serial_season') + ' ' + watched.season);
        if (watched.episode) line.push(Lampa.Lang.translate('torrent_serial_episode') + ' ' + watched.episode);
        line.forEach(function(n) {
          body.append('<span>' + n + '</span>');
        });
      } else body.append('<span>' + Lampa.Lang.translate('lampac_no_watch_history') + '</span>');
    };
    /**
     * Отрисовка файлов
     */
    this.draw = function(items) {
      var _this8 = this;
      var epoch = requestEpoch;
      var params = arguments.length > 1 && arguments[1] !== undefined ? arguments[1] : {};
      if (!items.length) return this.empty();
      scroll.clear();
      if(!object.balanser)scroll.append(Lampa.Template.get('lampac_prestige_watched', {}));
      this.updateWatched();
      this.getEpisodes(items[0].season, function(episodes) {
        if (destroyed || epoch !== requestEpoch) return;
        var viewed = Lampa.Storage.cache('online_view', 5000, []);
        var serial = object.movie.name ? true : false;
        var choice = _this8.getChoice();
        var fully = window.innerWidth > 480;
        var scroll_to_element = false;
        var scroll_to_mark = false;
        items.forEach(function(element, index) {
          var episode = serial && episodes.length && !params.similars ? episodes.find(function(e) {
            return e.episode_number == element.episode;
          }) : false;
          var episode_num = typeof element.episode === 'number' ? element.episode : index + 1;
          var episode_last = choice.episodes_view[element.season];
          var voice_name = choice.voice_name || (filter_find.voice[0] ? filter_find.voice[0].title : false) || element.voice_name || (serial ? 'Неизвестно' : element.text) || 'Неизвестно';
          if (element.quality) {
            element.qualitys = element.quality;
            element.quality = Lampa.Arrays.getKeys(element.quality)[0];
          }
          Lampa.Arrays.extend(element, {
            voice_name: voice_name,
            info: voice_name.length > 60 ? voice_name.substr(0, 60) + '...' : voice_name,
            quality: '',
            time: Lampa.Utils.secondsToTime((episode ? episode.runtime : object.movie.runtime) * 60, true)
          });
          var hash_timeline = Lampa.Utils.hash(element.kas_release ? ['kas_aniliberty', element.kas_release, element.episode].join(':') : element.season ? [element.season, element.season > 10 ? ':' : '', element.episode, object.movie.original_title].join('') : object.movie.original_title);
          var hash_behold = Lampa.Utils.hash(element.kas_release ? ['kas_aniliberty', element.kas_release, element.episode, element.voice_name].join(':') : element.season ? [element.season, element.season > 10 ? ':' : '', element.episode, object.movie.original_title, element.voice_name].join('') : object.movie.original_title + element.voice_name);
          var data = {
            hash_timeline: hash_timeline,
            hash_behold: hash_behold
          };
          var info = [];
          if (element.season) {
            element.translate_episode_end = _this8.getLastEpisode(items);
            element.translate_voice = element.voice_name;
          }
          if (element.text && !episode) element.title = element.text;
          element.timeline = Lampa.Timeline.view(hash_timeline);
          if (episode) {
            element.title = episode.name;
            if (element.info.length < 30 && episode.vote_average) info.push(Lampa.Template.get('lampac_prestige_rate', {
              rate: parseFloat(episode.vote_average + '').toFixed(1)
            }, true));
            if (episode.air_date && fully) info.push(Lampa.Utils.parseTime(episode.air_date).full);
          } else if (object.movie.release_date && fully) {
            info.push(Lampa.Utils.parseTime(object.movie.release_date).full);
          }
          if (!serial && object.movie.tagline && element.info.length < 30) info.push(object.movie.tagline);
          if (element.info) info.push(element.info);
          if (info.length) element.info = info.map(function(i) {
            return '<span>' + i + '</span>';
          }).join('<span class="online-prestige-split">●</span>');
          var html = Lampa.Template.get('lampac_prestige_full', element);
          var loader = html.find('.online-prestige__loader');
          var image = html.find('.online-prestige__img');
		  if(object.balanser) image.hide();
          if (!serial) {
            if (choice.movie_view == hash_behold) scroll_to_element = html;
          } else if (typeof episode_last !== 'undefined' && episode_last == episode_num) {
            scroll_to_element = html;
          }
          if (serial && !episode) {
            image.append('<div class="online-prestige__episode-number">' + formatEpisodeNumber(element.episode || index + 1) + '</div>');
            loader.remove();
          }
		  else if (!serial && object.movie.backdrop_path == 'undefined') loader.remove();
          else {
            var img = html.find('img')[0];
            img.onerror = function() {
              img.src = './img/img_broken.svg';
            };
            img.onload = function() {
              image.addClass('online-prestige__img--loaded');
              loader.remove();
              if (serial) image.append('<div class="online-prestige__episode-number">' + formatEpisodeNumber(element.episode || index + 1) + '</div>');
            };
            img.src = Lampa.TMDB.image('t/p/w300' + (episode ? episode.still_path : object.movie.backdrop_path));
            images.push(img);
			element.thumbnail = img.src
          }
          html.find('.online-prestige__timeline').append(Lampa.Timeline.render(element.timeline));
          if (viewed.indexOf(hash_behold) !== -1) {
            scroll_to_mark = html;
            html.find('.online-prestige__img').append('<div class="online-prestige__viewed">' + Lampa.Template.get('icon_viewed', {}, true) + '</div>');
          }
          element.mark = function() {
            viewed = Lampa.Storage.cache('online_view', 5000, []);
            if (viewed.indexOf(hash_behold) == -1) {
              viewed.push(hash_behold);
              Lampa.Storage.set('online_view', viewed);
              if (html.find('.online-prestige__viewed').length == 0) {
                html.find('.online-prestige__img').append('<div class="online-prestige__viewed">' + Lampa.Template.get('icon_viewed', {}, true) + '</div>');
              }
            }
            choice = _this8.getChoice();
            if (!serial) {
              choice.movie_view = hash_behold;
            } else {
              choice.episodes_view[element.season] = episode_num;
            }
            _this8.saveChoice(choice);
            var voice_name_text = choice.voice_name || element.voice_name || element.title;
            if (voice_name_text.length > 30) voice_name_text = voice_name_text.slice(0, 30) + '...';
            _this8.watched({
              balanser: balanser,
              balanser_name: Lampa.Utils.capitalizeFirstLetter(sources[balanser] ? sources[balanser].name.split(' ')[0] : balanser),
              voice_id: choice.voice_id,
              voice_name: voice_name_text,
              episode: element.episode,
              season: element.season
            });
          };
          element.unmark = function() {
            viewed = Lampa.Storage.cache('online_view', 5000, []);
            if (viewed.indexOf(hash_behold) !== -1) {
              Lampa.Arrays.remove(viewed, hash_behold);
              Lampa.Storage.set('online_view', viewed);
              Lampa.Storage.remove('online_view', hash_behold);
              html.find('.online-prestige__viewed').remove();
            }
          };
          element.timeclear = function() {
            element.timeline.percent = 0;
            element.timeline.time = 0;
            element.timeline.duration = 0;
            Lampa.Timeline.update(element.timeline);
          };
          html.on('hover:enter', function() {
            if (object.movie.id) Lampa.Favorite.add('history', object.movie, 100);
            if (params.onEnter) params.onEnter(element, html, data);
          }).on('hover:focus', function(e) {
            last = e.target;
            if (params.onFocus) params.onFocus(element, html, data);
            scroll.update($(e.target), true);
          });
          if (params.onRender) params.onRender(element, html, data);
          _this8.contextMenu({
            html: html,
            element: element,
            onFile: function onFile(call) {
              if (params.onContextMenu) params.onContextMenu(element, html, data, call);
            },
            onClearAllMark: function onClearAllMark() {
              items.forEach(function(elem) {
                elem.unmark();
              });
            },
            onClearAllTime: function onClearAllTime() {
              items.forEach(function(elem) {
                elem.timeclear();
              });
            }
          });
          scroll.append(html);
        });
        if (scroll_to_element) {
          last = scroll_to_element[0];
        } else if (scroll_to_mark) {
          last = scroll_to_mark[0];
        }
        Lampa.Controller.enable('content');
      });
    };
    /**
     * Меню
     */
    this.contextMenu = function(params) {
      params.html.on('hover:long', function() {
        function show(extra) {
          var enabled = Lampa.Controller.enabled().name;
          var menu = [];
          if (Lampa.Platform.is('webos')) {
            menu.push({
              title: Lampa.Lang.translate('player_lauch') + ' - Webos',
              player: 'webos'
            });
          }
          if (Lampa.Platform.is('android')) {
            menu.push({
              title: Lampa.Lang.translate('player_lauch') + ' - Android',
              player: 'android'
            });
          }
          menu.push({
            title: Lampa.Lang.translate('player_lauch') + ' - Lampa',
            player: 'lampa'
          });
          menu.push({
            title: Lampa.Lang.translate('lampac_video'),
            separator: true
          });
          menu.push({
            title: Lampa.Lang.translate('torrent_parser_label_title'),
            mark: true
          });
          menu.push({
            title: Lampa.Lang.translate('torrent_parser_label_cancel_title'),
            unmark: true
          });
          menu.push({
            title: Lampa.Lang.translate('time_reset'),
            timeclear: true
          });
          if (extra) {
            menu.push({
              title: Lampa.Lang.translate('copy_link'),
              copylink: true
            });
          }
          if (window.lampac_online_context_menu)
            window.lampac_online_context_menu.push(menu, extra, params);
          menu.push({
            title: Lampa.Lang.translate('more'),
            separator: true
          });
          if (Lampa.Account.logged() && params.element && typeof params.element.season !== 'undefined' && params.element.translate_voice) {
            menu.push({
              title: Lampa.Lang.translate('lampac_voice_subscribe'),
              subscribe: true
            });
          }
          menu.push({
            title: Lampa.Lang.translate('lampac_clear_all_marks'),
            clearallmark: true
          });
          menu.push({
            title: Lampa.Lang.translate('lampac_clear_all_timecodes'),
            timeclearall: true
          });
          Lampa.Select.show({
            title: Lampa.Lang.translate('title_action'),
            items: menu,
            onBack: function onBack() {
              Lampa.Controller.toggle(enabled);
            },
            onSelect: function onSelect(a) {
              if (a.mark) params.element.mark();
              if (a.unmark) params.element.unmark();
              if (a.timeclear) params.element.timeclear();
              if (a.clearallmark) params.onClearAllMark();
              if (a.timeclearall) params.onClearAllTime();
              if (window.lampac_online_context_menu)
                window.lampac_online_context_menu.onSelect(a, params);
              Lampa.Controller.toggle(enabled);
              if (a.player) {
                Lampa.Player.runas(a.player);
                params.html.trigger('hover:enter');
              }
              if (a.copylink) {
                if (extra.quality) {
                  var qual = [];
                  for (var i in extra.quality) {
                    qual.push({
                      title: i,
                      file: extra.quality[i]
                    });
                  }
                  Lampa.Select.show({
                    title: Lampa.Lang.translate('settings_server_links'),
                    items: qual,
                    onBack: function onBack() {
                      Lampa.Controller.toggle(enabled);
                    },
                    onSelect: function onSelect(b) {
                      Lampa.Utils.copyTextToClipboard(b.file, function() {
                        Lampa.Noty.show(Lampa.Lang.translate('copy_secuses'));
                      }, function() {
                        Lampa.Noty.show(Lampa.Lang.translate('copy_error'));
                      });
                    }
                  });
                } else {
                  Lampa.Utils.copyTextToClipboard(extra.file, function() {
                    Lampa.Noty.show(Lampa.Lang.translate('copy_secuses'));
                  }, function() {
                    Lampa.Noty.show(Lampa.Lang.translate('copy_error'));
                  });
                }
              }
              if (a.subscribe) {
                Lampa.Account.subscribeToTranslation({
                  card: object.movie,
                  season: params.element.season,
                  episode: params.element.translate_episode_end,
                  voice: params.element.translate_voice
                }, function() {
                  Lampa.Noty.show(Lampa.Lang.translate('lampac_voice_success'));
                }, function() {
                  Lampa.Noty.show(Lampa.Lang.translate('lampac_voice_error'));
                });
              }
            }
          });
        }
        params.onFile(show);
      }).on('hover:focus', function() {
        if (Lampa.Helper) Lampa.Helper.show('online_file', Lampa.Lang.translate('helper_online_file'), params.html);
      });
    };
    /**
     * Показать пустой результат
     */
    this.empty = function() {
      var html = Lampa.Template.get('lampac_does_not_answer', {});
      html.find('.online-empty__buttons').remove();
      html.find('.online-empty__title').text(Lampa.Lang.translate('empty_title_two'));
      html.find('.online-empty__time').text(Lampa.Lang.translate('empty_text'));
      scroll.clear();
      scroll.append(html);
      this.loading(false);
    };
    this.noConnectToServer = function(er) {
      this.doesNotAnswer(er || {msg: 'Сервер источников недоступен: ' + OU_HOST});
    };
    this.doesNotAnswer = function(er) {
      var self = this;
      var retryUrl = lastRequestedUrl;
      this.reset();
      var html = Lampa.Template.get('lampac_does_not_answer', {});
      var name = sources[balanser] ? sources[balanser].name : OU_HOST;
      var message = er && er.msg ? String(er.msg).replace(/<[^>]*>/g, '') : 'Источник ' + name + ' не ответил или не нашёл видео.';
      if (er && er.status === 403 && /disable/i.test(er.responseText || '')) message = 'Источник ' + name + ' отключён владельцем сервера. Выберите другой источник.';
      else if (er && (er.status === 401 || er.status === 403)) message = 'Источник ' + name + ' ограничил доступ. Проверьте авторизацию или выберите другой источник.';
      else if (er && er.status >= 500) message = 'Сервер ' + name + ' временно недоступен (HTTP ' + er.status + '). Выберите другой источник или повторите позже.';
      html.find('.online-empty__title').text(message);
      html.find('.online-empty__time').text(er && er.accsdb
        ? 'Этот сервер требует авторизацию. Выберите другой источник или бэкенд в настройках Kas plugin.'
        : er && er.catalog ? 'Можно повторить проверку или уточнить название через поиск.' : 'Повторите запрос или выберите другой источник.');
      html.find('.online-empty__templates').remove();
      html.find('.cancel').text('Повторить').on('hover:enter', function() {
        if (er && (er.catalog || er.unchecked)) return self.refreshSources();
        self.reset();
        if (retryUrl) self.request(retryUrl);
        else self.search();
      });
      if (er && er.catalog) html.find('.change').remove();
      else html.find('.change').on('hover:enter', function() {
        filter.render().find('.filter--sort').trigger('hover:enter');
      });
      scroll.clear();
      scroll.append(html);
      this.loading(false);
    };
    this.getLastEpisode = function(items) {
      var last_episode = 0;
      items.forEach(function(e) {
        if (typeof e.episode !== 'undefined') last_episode = Math.max(last_episode, parseInt(e.episode));
      });
      return last_episode;
    };
    /**
     * Начать навигацию по файлам
     */
    this.start = function() {
      if (Lampa.Activity.active().activity !== this.activity) return;
      if (!initialized) {
        initialized = true;
        this.initialize();
      }
      Lampa.Background.immediately(Lampa.Utils.cardImgBackgroundBlur(object.movie));
      Lampa.Controller.add('content', {
        toggle: function toggle() {
          Lampa.Controller.collectionSet(scroll.render(), files.render());
          Lampa.Controller.collectionFocus(last || false, scroll.render());
        },
        gone: function gone() {
        },
        up: function up() {
          if (Navigator.canmove('up')) {
            Navigator.move('up');
          } else Lampa.Controller.toggle('head');
        },
        down: function down() {
          Navigator.move('down');
        },
        right: function right() {
          if (Navigator.canmove('right')) Navigator.move('right');
          else filter.show(Lampa.Lang.translate('title_filter'), 'filter');
        },
        left: function left() {
          if (Navigator.canmove('left')) Navigator.move('left');
          else Lampa.Controller.toggle('menu');
        },
        back: this.back.bind(this)
      });
      Lampa.Controller.toggle('content');
    };
    this.render = function() {
      return files.render();
    };
    this.back = function() {
      Lampa.Activity.backward();
    };
    this.pause = function() {};
    this.stop = function() {};
    this.destroy = function() {
      destroyed = true;
      requestEpoch++;
      this.cancelCatalog();
      clearTimeout(number_of_requests_timer);
      network.clear();
      this.clearImages();
      files.destroy();
      scroll.destroy();
    };
  }

  function startPlugin() {
    ouInstallTizenHls();
    window.kas_plugin_loaded = true;
    var manifst = {
      type: 'video',
      name: 'Kas plugin',
      version: OU_VERSION,
      description: 'Плагин для просмотра онлайн сериалов и фильмов',
      component: 'kas_plugin',
      onContextMenu: function onContextMenu(object) {
        return {
          name: Lampa.Lang.translate('lampac_watch'),
          description: ''
        };
      },
      onContextLauch: function onContextLauch(object) {
        resetTemplates();
        Lampa.Component.add('kas_plugin', component);

		var id = Lampa.Utils.hash(object.number_of_seasons ? object.original_name : object.original_title);
		var all = Lampa.Storage.get('clarification_search','{}');

        Lampa.Activity.push({
          url: '',
          title: Lampa.Lang.translate('title_online'),
          component: 'kas_plugin',
          search: all[id] ? all[id] : object.title,
          search_one: object.title,
          search_two: object.original_title,
          movie: object,
          page: 1,
		  clarification: all[id] ? true : false
        });
      }
    };
    Lampa.Manifest.plugins = manifst;
    Lampa.Lang.add({
      lampac_watch: { //
        ru: 'Смотреть онлайн',
        en: 'Watch online',
        uk: 'Дивитися онлайн',
        zh: '在线观看'
      },
      lampac_video: { //
        ru: 'Видео',
        en: 'Video',
        uk: 'Відео',
        zh: '视频'
      },
      lampac_no_watch_history: {
        ru: 'Нет истории просмотра',
        en: 'No browsing history',
        ua: 'Немає історії перегляду',
        zh: '没有浏览历史'
      },
      lampac_nolink: {
        ru: 'Не удалось извлечь ссылку',
        uk: 'Неможливо отримати посилання',
        en: 'Failed to fetch link',
        zh: '获取链接失败'
      },
      lampac_balanser: { //
        ru: 'Источник',
        uk: 'Джерело',
        en: 'Source',
        zh: '来源'
      },
      helper_online_file: { //
        ru: 'Удерживайте клавишу "ОК" для вызова контекстного меню',
        uk: 'Утримуйте клавішу "ОК" для виклику контекстного меню',
        en: 'Hold the "OK" key to bring up the context menu',
        zh: '按住“确定”键调出上下文菜单'
      },
      title_online: { //
        ru: 'Онлайн',
        uk: 'Онлайн',
        en: 'Online',
        zh: '在线的'
      },
      lampac_voice_subscribe: { //
        ru: 'Подписаться на перевод',
        uk: 'Підписатися на переклад',
        en: 'Subscribe to translation',
        zh: '订阅翻译'
      },
      lampac_voice_success: { //
        ru: 'Вы успешно подписались',
        uk: 'Ви успішно підписалися',
        en: 'You have successfully subscribed',
        zh: '您已成功订阅'
      },
      lampac_voice_error: { //
        ru: 'Возникла ошибка',
        uk: 'Виникла помилка',
        en: 'An error has occurred',
        zh: '发生了错误'
      },
      lampac_clear_all_marks: { //
        ru: 'Очистить все метки',
        uk: 'Очистити всі мітки',
        en: 'Clear all labels',
        zh: '清除所有标签'
      },
      lampac_clear_all_timecodes: { //
        ru: 'Очистить все тайм-коды',
        uk: 'Очистити всі тайм-коди',
        en: 'Clear all timecodes',
        zh: '清除所有时间代码'
      },
      lampac_change_balanser: { //
        ru: 'Изменить балансер',
        uk: 'Змінити балансер',
        en: 'Change balancer',
        zh: '更改平衡器'
      },
      lampac_balanser_dont_work: { //
        ru: 'Поиск на ({balanser}) не дал результатов',
        uk: 'Пошук на ({balanser}) не дав результатів',
        en: 'Search on ({balanser}) did not return any results',
        zh: '搜索 ({balanser}) 未返回任何结果'
      },
      lampac_balanser_timeout: { //
        ru: 'Источник будет переключен автоматически через <span class="timeout">10</span> секунд.',
        uk: 'Джерело буде автоматично переключено через <span class="timeout">10</span> секунд.',
        en: 'The source will be switched automatically after <span class="timeout">10</span> seconds.',
        zh: '平衡器将在<span class="timeout">10</span>秒内自动切换。'
      },
      lampac_does_not_answer_text: {
        ru: 'Поиск на ({balanser}) не дал результатов',
        uk: 'Пошук на ({balanser}) не дав результатів',
        en: 'Search on ({balanser}) did not return any results',
        zh: '搜索 ({balanser}) 未返回任何结果'
      }
    });
    Lampa.Template.add('lampac_css', "\n        <style>\n        @charset 'UTF-8';.online-prestige{position:relative;-webkit-border-radius:.3em;border-radius:.3em;background-color:rgba(0,0,0,0.3);display:-webkit-box;display:-webkit-flex;display:-moz-box;display:-ms-flexbox;display:flex}.online-prestige__body{padding:1.2em;line-height:1.3;-webkit-box-flex:1;-webkit-flex-grow:1;-moz-box-flex:1;-ms-flex-positive:1;flex-grow:1;position:relative}@media screen and (max-width:480px){.online-prestige__body{padding:.8em 1.2em}}.online-prestige__img{position:relative;width:13em;-webkit-flex-shrink:0;-ms-flex-negative:0;flex-shrink:0;min-height:8.2em}.online-prestige__img>img{position:absolute;top:0;left:0;width:100%;height:100%;-o-object-fit:cover;object-fit:cover;-webkit-border-radius:.3em;border-radius:.3em;opacity:0;-webkit-transition:opacity .3s;-o-transition:opacity .3s;-moz-transition:opacity .3s;transition:opacity .3s}.online-prestige__img--loaded>img{opacity:1}@media screen and (max-width:480px){.online-prestige__img{width:7em;min-height:6em}}.online-prestige__folder{padding:1em;-webkit-flex-shrink:0;-ms-flex-negative:0;flex-shrink:0}.online-prestige__folder>svg{width:4.4em !important;height:4.4em !important}.online-prestige__viewed{position:absolute;top:1em;left:1em;background:rgba(0,0,0,0.45);-webkit-border-radius:100%;border-radius:100%;padding:.25em;font-size:.76em}.online-prestige__viewed>svg{width:1.5em !important;height:1.5em !important}.online-prestige__episode-number{position:absolute;top:0;left:0;right:0;bottom:0;display:-webkit-box;display:-webkit-flex;display:-moz-box;display:-ms-flexbox;display:flex;-webkit-box-align:center;-webkit-align-items:center;-moz-box-align:center;-ms-flex-align:center;align-items:center;-webkit-box-pack:center;-webkit-justify-content:center;-moz-box-pack:center;-ms-flex-pack:center;justify-content:center;font-size:2em}.online-prestige__loader{position:absolute;top:50%;left:50%;width:2em;height:2em;margin-left:-1em;margin-top:-1em;background:url(./img/loader.svg) no-repeat center center;-webkit-background-size:contain;-o-background-size:contain;background-size:contain}.online-prestige__head,.online-prestige__footer{display:-webkit-box;display:-webkit-flex;display:-moz-box;display:-ms-flexbox;display:flex;-webkit-box-pack:justify;-webkit-justify-content:space-between;-moz-box-pack:justify;-ms-flex-pack:justify;justify-content:space-between;-webkit-box-align:center;-webkit-align-items:center;-moz-box-align:center;-ms-flex-align:center;align-items:center}.online-prestige__timeline{margin:.8em 0}.online-prestige__timeline>.time-line{display:block !important}.online-prestige__title{font-size:1.7em;overflow:hidden;-o-text-overflow:ellipsis;text-overflow:ellipsis;display:-webkit-box;-webkit-line-clamp:1;line-clamp:1;-webkit-box-orient:vertical}@media screen and (max-width:480px){.online-prestige__title{font-size:1.4em}}.online-prestige__time{padding-left:2em}.online-prestige__info{display:-webkit-box;display:-webkit-flex;display:-moz-box;display:-ms-flexbox;display:flex;-webkit-box-align:center;-webkit-align-items:center;-moz-box-align:center;-ms-flex-align:center;align-items:center}.online-prestige__info>*{overflow:hidden;-o-text-overflow:ellipsis;text-overflow:ellipsis;display:-webkit-box;-webkit-line-clamp:1;line-clamp:1;-webkit-box-orient:vertical}.online-prestige__quality{padding-left:1em;white-space:nowrap}.online-prestige__scan-file{position:absolute;bottom:0;left:0;right:0}.online-prestige__scan-file .broadcast__scan{margin:0}.online-prestige .online-prestige-split{font-size:.8em;margin:0 1em;-webkit-flex-shrink:0;-ms-flex-negative:0;flex-shrink:0}.online-prestige.focus::after{content:'';position:absolute;top:-0.6em;left:-0.6em;right:-0.6em;bottom:-0.6em;-webkit-border-radius:.7em;border-radius:.7em;border:solid .3em #fff;z-index:-1;pointer-events:none}.online-prestige+.online-prestige{margin-top:1.5em}.online-prestige--folder .online-prestige__footer{margin-top:.8em}.online-prestige-watched{padding:1em}.online-prestige-watched__icon>svg{width:1.5em;height:1.5em}.online-prestige-watched__body{padding-left:1em;padding-top:.1em;display:-webkit-box;display:-webkit-flex;display:-moz-box;display:-ms-flexbox;display:flex;-webkit-flex-wrap:wrap;-ms-flex-wrap:wrap;flex-wrap:wrap}.online-prestige-watched__body>span+span::before{content:' ● ';vertical-align:top;display:inline-block;margin:0 .5em}.online-prestige-rate{display:-webkit-inline-box;display:-webkit-inline-flex;display:-moz-inline-box;display:-ms-inline-flexbox;display:inline-flex;-webkit-box-align:center;-webkit-align-items:center;-moz-box-align:center;-ms-flex-align:center;align-items:center}.online-prestige-rate>svg{width:1.3em !important;height:1.3em !important}.online-prestige-rate>span{font-weight:600;font-size:1.1em;padding-left:.7em}.online-empty{line-height:1.4}.online-empty__title{font-size:1.8em;margin-bottom:.3em}.online-empty__time{font-size:1.2em;font-weight:300;margin-bottom:1.6em}.online-empty__buttons{display:-webkit-box;display:-webkit-flex;display:-moz-box;display:-ms-flexbox;display:flex}.online-empty__buttons>*+*{margin-left:1em}.online-empty__button{background:rgba(0,0,0,0.3);font-size:1.2em;padding:.5em 1.2em;-webkit-border-radius:.2em;border-radius:.2em;margin-bottom:2.4em}.online-empty__button.focus{background:#fff;color:black}.online-empty__templates .online-empty-template:nth-child(2){opacity:.5}.online-empty__templates .online-empty-template:nth-child(3){opacity:.2}.online-empty-template{background-color:rgba(255,255,255,0.3);padding:1em;display:-webkit-box;display:-webkit-flex;display:-moz-box;display:-ms-flexbox;display:flex;-webkit-box-align:center;-webkit-align-items:center;-moz-box-align:center;-ms-flex-align:center;align-items:center;-webkit-border-radius:.3em;border-radius:.3em}.online-empty-template>*{background:rgba(0,0,0,0.3);-webkit-border-radius:.3em;border-radius:.3em}.online-empty-template__ico{width:4em;height:4em;margin-right:2.4em}.online-empty-template__body{height:1.7em;width:70%}.online-empty-template+.online-empty-template{margin-top:1em}\n        </style>\n    ");
    $('body').append(Lampa.Template.get('lampac_css', {}, true));

    function resetTemplates() {
      Lampa.Template.add('lampac_prestige_full', "<div class=\"online-prestige online-prestige--full selector\">\n            <div class=\"online-prestige__img\">\n                <img alt=\"\">\n                <div class=\"online-prestige__loader\"></div>\n            </div>\n            <div class=\"online-prestige__body\">\n                <div class=\"online-prestige__head\">\n                    <div class=\"online-prestige__title\">{title}</div>\n                    <div class=\"online-prestige__time\">{time}</div>\n                </div>\n\n                <div class=\"online-prestige__timeline\"></div>\n\n                <div class=\"online-prestige__footer\">\n                    <div class=\"online-prestige__info\">{info}</div>\n                    <div class=\"online-prestige__quality\">{quality}</div>\n                </div>\n            </div>\n        </div>");
      Lampa.Template.add('lampac_content_loading', "<div class=\"online-empty\">\n            <div class=\"broadcast__scan\"><div></div></div>\n\t\t\t\n            <div class=\"online-empty__templates\">\n                <div class=\"online-empty-template selector\">\n                    <div class=\"online-empty-template__ico\"></div>\n                    <div class=\"online-empty-template__body\"></div>\n                </div>\n                <div class=\"online-empty-template\">\n                    <div class=\"online-empty-template__ico\"></div>\n                    <div class=\"online-empty-template__body\"></div>\n                </div>\n                <div class=\"online-empty-template\">\n                    <div class=\"online-empty-template__ico\"></div>\n                    <div class=\"online-empty-template__body\"></div>\n                </div>\n            </div>\n        </div>");
      Lampa.Template.add('lampac_does_not_answer', "<div class=\"online-empty\">\n            <div class=\"online-empty__title\">\n                #{lampac_balanser_dont_work}\n            </div>\n            <div class=\"online-empty__time\">\n                #{lampac_balanser_timeout}\n            </div>\n            <div class=\"online-empty__buttons\">\n                <div class=\"online-empty__button selector cancel\">#{cancel}</div>\n                <div class=\"online-empty__button selector change\">#{lampac_change_balanser}</div>\n            </div>\n            <div class=\"online-empty__templates\">\n                <div class=\"online-empty-template\">\n                    <div class=\"online-empty-template__ico\"></div>\n                    <div class=\"online-empty-template__body\"></div>\n                </div>\n                <div class=\"online-empty-template\">\n                    <div class=\"online-empty-template__ico\"></div>\n                    <div class=\"online-empty-template__body\"></div>\n                </div>\n                <div class=\"online-empty-template\">\n                    <div class=\"online-empty-template__ico\"></div>\n                    <div class=\"online-empty-template__body\"></div>\n                </div>\n            </div>\n        </div>");
      Lampa.Template.add('lampac_prestige_rate', "<div class=\"online-prestige-rate\">\n            <svg width=\"17\" height=\"16\" viewBox=\"0 0 17 16\" fill=\"none\" xmlns=\"http://www.w3.org/2000/svg\">\n                <path d=\"M8.39409 0.192139L10.99 5.30994L16.7882 6.20387L12.5475 10.4277L13.5819 15.9311L8.39409 13.2425L3.20626 15.9311L4.24065 10.4277L0 6.20387L5.79819 5.30994L8.39409 0.192139Z\" fill=\"#fff\"></path>\n            </svg>\n            <span>{rate}</span>\n        </div>");
      Lampa.Template.add('lampac_prestige_folder', "<div class=\"online-prestige online-prestige--folder selector\">\n            <div class=\"online-prestige__folder\">\n                <svg viewBox=\"0 0 128 112\" fill=\"none\" xmlns=\"http://www.w3.org/2000/svg\">\n                    <rect y=\"20\" width=\"128\" height=\"92\" rx=\"13\" fill=\"white\"></rect>\n                    <path d=\"M29.9963 8H98.0037C96.0446 3.3021 91.4079 0 86 0H42C36.5921 0 31.9555 3.3021 29.9963 8Z\" fill=\"white\" fill-opacity=\"0.23\"></path>\n                    <rect x=\"11\" y=\"8\" width=\"106\" height=\"76\" rx=\"13\" fill=\"white\" fill-opacity=\"0.51\"></rect>\n                </svg>\n            </div>\n            <div class=\"online-prestige__body\">\n                <div class=\"online-prestige__head\">\n                    <div class=\"online-prestige__title\">{title}</div>\n                    <div class=\"online-prestige__time\">{time}</div>\n                </div>\n\n                <div class=\"online-prestige__footer\">\n                    <div class=\"online-prestige__info\">{info}</div>\n                </div>\n            </div>\n        </div>");
      Lampa.Template.add('lampac_prestige_watched', "<div class=\"online-prestige online-prestige-watched selector\">\n            <div class=\"online-prestige-watched__icon\">\n                <svg width=\"21\" height=\"21\" viewBox=\"0 0 21 21\" fill=\"none\" xmlns=\"http://www.w3.org/2000/svg\">\n                    <circle cx=\"10.5\" cy=\"10.5\" r=\"9\" stroke=\"currentColor\" stroke-width=\"3\"/>\n                    <path d=\"M14.8477 10.5628L8.20312 14.399L8.20313 6.72656L14.8477 10.5628Z\" fill=\"currentColor\"/>\n                </svg>\n            </div>\n            <div class=\"online-prestige-watched__body\">\n                \n            </div>\n        </div>");
    }
    // Lampa copies this SVG into the card's source menu.
    var button = '<div class="full-start__button selector view--online oultra--button" data-subtitle="Kas plugin v' + OU_VERSION + '">' +
      '<svg viewBox="0 0 32 32" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
      '<defs><linearGradient id="kas-source-gradient" x1="0" y1="0" x2="1" y2="1">' +
      '<stop stop-color="#ff8a56"/><stop offset=".48" stop-color="#db3f82"/><stop offset="1" stop-color="#6740d4"/>' +
      '</linearGradient></defs>' +
      '<rect x="1" y="1" width="30" height="30" rx="8" fill="#b445ac" style="fill:url(#kas-source-gradient)"/>' +
      '<path d="M12 9.5a1 1 0 0 0-1.5.9v11.2a1 1 0 0 0 1.5.9l9.4-5.6a1 1 0 0 0 0-1.8z" fill="#fff"/>' +
      '<path d="M23 5.5 24.1 8.9 27.5 10 24.1 11.1 23 14.5 21.9 11.1 18.5 10 21.9 8.9Z" fill="#a7ffe5"/>' +
      '</svg><span>Kas plugin</span></div>';
    Lampa.Component.add('kas_plugin', component); //то же самое
    resetTemplates();



    function addButton(e) {
      var container = e.render.find('.buttons--container').first();
      if (!container.length) container = e.render.find('.view--torrent').first().parent();
      if (!container.length || container.children('.oultra--button').length) return;
      var btn = $(button);
      btn.on('hover:enter', function() {
        resetTemplates();
        Lampa.Component.add('kas_plugin', component);

		var id = Lampa.Utils.hash(e.movie.number_of_seasons ? e.movie.original_name : e.movie.original_title);
		var all = Lampa.Storage.get('clarification_search','{}');

        Lampa.Activity.push({
          url: '',
          title: Lampa.Lang.translate('title_online'),
          component: 'kas_plugin',
          search: all[id] ? all[id] : e.movie.title,
          search_one: e.movie.title,
          search_two: e.movie.original_title,
          movie: e.movie,
          page: 1,
		  clarification: all[id] ? true : false
        });
      });
      container.prepend(btn);
      // Other extensions can prepend their buttons after the card event.
      if (typeof MutationObserver !== 'undefined') {
        var observer = new MutationObserver(function () {
          if (btn[0].parentNode !== container[0]) return observer.disconnect();
          if (container[0].firstElementChild !== btn[0]) container.prepend(btn);
        });
        observer.observe(container[0], {childList: true});
      }
    }
    Lampa.Listener.follow('full', function(e) {
      if (e.type == 'complite') {
        addButton({
          render: e.object.activity.render(),
          movie: e.data.movie
        });
      }
    });
    try {
      if (Lampa.Activity.active().component == 'full') {
        addButton({
          render: Lampa.Activity.active().activity.render(),
          movie: Lampa.Activity.active().card
        });
      }
    } catch (e) {}
    if (Lampa.Manifest.app_digital >= 177) {
      var balansers_sync = ['filmix', 'fxapi', 'hdvb', 'videodb', 'phantom', 'zetflix', 'cdnvideohub', 'kodik', 'veoveo', 'collaps', 'kinotochka', 'rutubemovie', 'vkmovie', 'kas_aniliberty'];
      balansers_sync.forEach(function(name) {
        Lampa.Storage.sync('online_choice_' + name, 'object_object');
      });
      Lampa.Storage.sync('online_watched_last', 'object_object');
    }
  }
  if (!window.kas_plugin_loaded) startPlugin();


  // --- Kas plugin: настройки ---
  try {
    if (window.Lampa && Lampa.SettingsApi) {
      Lampa.SettingsApi.addComponent({
        component: 'kas_plugin',
        name: 'Kas plugin',
        icon: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>'
      });
      Lampa.SettingsApi.addParam({
        component: 'kas_plugin',
        param: { name: 'ou_backend', type: 'input', values: '', 'default': OU_DEFAULT },
        field: { name: 'Бэкенд источников (Lampac)', description: 'Lumio (HTTPS): Phantom, Zetflix, VideoHUB, VeoVeo и другие. Filmix, Kodik и Rutube отдельно через WTCH. После смены адреса перезапустите Lampa.' },
        onChange: function () { try { Lampa.Noty.show('Перезапустите Lampa, чтобы применить бэкенд'); } catch (e) {} }
      });
    }
  } catch (e) {}
})();
