var WEATHER_POLL_MINUTES = 30;

var Clay = require('@rebble/clay');
var clayConfig = require('./config');
var clay = new Clay(clayConfig, null, { autoHandleEvents: false });
var nativeCalendar = require('./native-calendar');
var ics = require('./ics');
var weatherGeneration = 0;
var calendarSubscription = null;
var calendarGeneration = 0;
var calendarStarting = false;
var activeCalendarSource = null;
var activeFeedUrl = '';
var lastFeedText = null;
var feedInFlight = false;
var latestCalendarInstances = null;
var displayedCalendarNames = [];

var xhrRequest = function (url, type, callback) {
  var xhr = new XMLHttpRequest();
  xhr.timeout = 15000;
  xhr.onload = function () {
    callback(xhr.status === 200 ? this.responseText : null);
  };
  xhr.onerror = function () { callback(null); };
  xhr.ontimeout = function () { callback(null); };
  xhr.open(type, url);
  xhr.send();
};

// Serialize outgoing AppMessages — weather and calendar sends can otherwise
// race when both fetches resolve at the same time.
var sendQueue = [];
var sending = false;

function drainQueue() {
  if (sending || !sendQueue.length) return;
  sending = true;
  var item = sendQueue.shift();
  Pebble.sendAppMessage(item.msg,
    function () {
      console.log(item.label + ' sent successfully');
      sending = false;
      drainQueue();
    },
    function (e) {
      console.log('Error sending ' + item.label + ': ' + JSON.stringify(e));
      sending = false;
      drainQueue();
    });
}

function enqueueSend(msg, label) {
  sendQueue.push({ msg: msg, label: label });
  drainQueue();
}

function getClaySetting(key) {
  try {
    var settings = JSON.parse(localStorage.getItem('clay-settings'));
    if (settings && settings[key] != null) return settings[key];
  } catch (e) {}
  return null;
}

function getTempUnit() {
  var unit = getClaySetting('TempUnit');
  return unit != null && parseInt(unit, 10) === 1 ? 'celsius' : 'fahrenheit';
}

// WMO weather code -> condition enum shared with main.c:
// 0 clear · 1 partly · 2 overcast · 3 fog · 4 rain · 5 snow · 6 storm
function conditionFromWmo(code) {
  if (code === 0) return 0;
  if (code === 1 || code === 2) return 1;
  if (code === 3) return 2;
  if (code === 45 || code === 48) return 3;
  if (code >= 51 && code <= 67) return 4;   // drizzle + rain + freezing rain
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 5;
  if (code >= 80 && code <= 82) return 4;   // rain showers
  if (code >= 95) return 6;
  return 2;
}

// Unix seconds -> watch/phone local clock minutes.
function localMinutes(seconds) {
  var date = new Date(seconds * 1000);
  return date.getHours() * 60 + date.getMinutes();
}

function locationSuccess(pos, generation) {
  if (generation !== weatherGeneration) return;
  var lat = pos.coords.latitude;
  var lon = pos.coords.longitude;

  var weatherUrl = 'https://api.open-meteo.com/v1/forecast?' +
    'latitude=' + lat + '&longitude=' + lon +
    '&current=temperature_2m,weather_code' +
    '&daily=temperature_2m_max,temperature_2m_min,sunrise,sunset' +
    '&temperature_unit=' + getTempUnit() +
    '&timezone=auto&timeformat=unixtime' +
    '&forecast_days=1';

  xhrRequest(weatherUrl, 'GET', function (weatherResp) {
    if (generation !== weatherGeneration) return;
    if (!weatherResp) {
      console.log('Weather request failed');
      return;
    }
    var w;
    try {
      w = JSON.parse(weatherResp);
      if (!w.current || !w.daily || !w.daily.temperature_2m_max || !w.daily.temperature_2m_min ||
          !w.daily.sunrise || !w.daily.sunset ||
          [w.current.temperature_2m, w.current.weather_code, w.daily.temperature_2m_max[0],
           w.daily.temperature_2m_min[0], w.daily.sunrise[0], w.daily.sunset[0]].some(function (v) {
             return typeof v !== 'number' || !isFinite(v);
           })) return;
      enqueueSend({
        'TEMPERATURE': Math.round(w.current.temperature_2m),
        'TEMP_HIGH': Math.round(w.daily.temperature_2m_max[0]),
        'TEMP_LOW': Math.round(w.daily.temperature_2m_min[0]),
        'CONDITION': conditionFromWmo(w.current.weather_code),
        'SUNRISE_MIN': localMinutes(w.daily.sunrise[0]),
        'SUNSET_MIN': localMinutes(w.daily.sunset[0])
      }, 'weather');
    } catch (e) {
      console.log('Weather parse error: ' + e);
    }
  });
}

function locationError(err) {
  console.log('Error requesting location: ' + err);
}

function getWeather() {
  var generation = ++weatherGeneration;
  var place = String(getClaySetting('WeatherLocation') || '').trim();
  function use(lat, lon) {
    if (generation !== weatherGeneration) return;
    if (typeof lat === 'number' && typeof lon === 'number' &&
        isFinite(lat) && isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
      locationSuccess({coords: {latitude: lat, longitude: lon}}, generation);
    } else console.log('Invalid weather coordinates');
  }
  if (!place) {
    navigator.geolocation.getCurrentPosition(function (pos) {
      use(pos.coords.latitude, pos.coords.longitude);
    }, locationError, {timeout: 15000, maximumAge: WEATHER_POLL_MINUTES * 60 * 1000});
    return;
  }
  var coords = place.match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
  if (coords) { use(Number(coords[1]), Number(coords[2])); return; }
  var cached;
  try { cached = JSON.parse(localStorage.getItem('weather-place')); } catch (e) {}
  if (cached && cached.place === place) { use(cached.lat, cached.lon); return; }
  var compact = place.replace(/\s/g, '').toUpperCase();
  var postcode = /^(?:[A-Z]{1,2}[0-9][0-9A-Z]?[0-9][A-Z]{2}|GIR0AA)$/.test(compact);
  var url = postcode
    ? 'https://api.postcodes.io/postcodes/' + encodeURIComponent(compact)
    : 'https://geocoding-api.open-meteo.com/v1/search?count=10&language=en&name=' + encodeURIComponent(place);
  xhrRequest(url, 'GET', function (resp) {
    if (generation !== weatherGeneration) return;
    try {
      var data = JSON.parse(resp);
      var result = postcode ? data.result : (data.results || [])[0];
      if (!result || !isFinite(result.latitude) || !isFinite(result.longitude)) {
        console.log('Weather location not found'); return;
      }
      localStorage.setItem('weather-place', JSON.stringify({place: place, lat: result.latitude, lon: result.longitude}));
      use(result.latitude, result.longitude);
    } catch (e) { console.log('Weather location lookup failed'); }
  });
}

// ---- Native telephone calendar ----

function utf8ByteLength(s) {
  var bytes = 0;
  for (var i = 0; i < s.length; i++) {
    var c = s.charCodeAt(i);
    if (c < 0x80) bytes += 1;
    else if (c < 0x800) bytes += 2;
    else if (c >= 0xd800 && c <= 0xdbff) { bytes += 4; i++; }  // surrogate pair
    else bytes += 3;
  }
  return bytes;
}

// Truncate by characters AND UTF-8 bytes: the C-side buffers are 28 bytes,
// and cutting mid-character would produce invalid UTF-8 the watch won't draw.
function truncate(s, n, maxBytes) {
  s = String(s || '');
  if (s.length > n) s = s.slice(0, n);
  while (s.length && (utf8ByteLength(s) > maxBytes || /[\uD800-\uDBFF]$/.test(s))) s = s.slice(0, -1);
  return s;
}

function sendEvent(ev) {
  enqueueSend({
    'EVENT_DAY': ev ? ev.day : -1,
    'EVENT_START_MIN': ev ? ev.startMin : 0,
    'EVENT_TITLE': ev ? truncate(ev.title, 24, 27) : '',
    'EVENT_LOCATION': ev ? truncate(ev.location, 24, 27) : '',
    'EVENT_DATE': ev ? ev.date : 0,
    'EVENT_ALL_DAY': ev && ev.allDay ? 1 : 0,
    'EVENT_END': ev ? ev.end : 0
  }, 'event');
}

function readCalendarList(key) {
  try {
    var value = JSON.parse(localStorage.getItem(key));
    return Array.isArray(value) ? value : [];
  } catch (e) { return []; }
}

function getCalendarChoices() {
  return readCalendarList('calendar-choice-by-name').filter(function(c) {
    return c && typeof c.name === 'string' && typeof c.enabled === 'boolean';
  });
}

function includeNewCalendars() {
  var v = getClaySetting('CalendarIncludeNew');
  return !(v === false || v === 0 || v === '0' || v === 'false');
}

function rememberCalendarNames(instances) {
  var previous = readCalendarList('known-calendars');
  var names = nativeCalendar.discoverNames(instances, previous);
  if (JSON.stringify(names) !== JSON.stringify(previous)) {
    localStorage.setItem('known-calendars', JSON.stringify(names));
  }
}

function showAllDayEvents() {
  var v = getClaySetting('ShowAllDay');
  return v === true || v === 1 || v === '1' || v === 'true';
}

function sendFilteredEvent() {
  if (latestCalendarInstances !== null) {
    sendEvent(nativeCalendar.nextEvent(latestCalendarInstances, new Date(),
      getCalendarChoices(), includeNewCalendars(), showAllDayEvents()));
  }
}

function resetCalendarSource() {
  ++calendarGeneration;
  if (calendarSubscription) calendarSubscription.unsubscribe();
  calendarSubscription = null;
  calendarStarting = false;
  latestCalendarInstances = null;
  lastFeedText = null;
  feedInFlight = false;
}

function getFeedUrl() {
  var url = String(getClaySetting('IcsUrl') || '').trim().replace(/^webcal:\/\//i, 'https://');
  // Subscription URLs frequently contain private tokens. Never send them over plain HTTP.
  return /^https:\/\/[^/\s]+(?:\/|$)/i.test(url) && !/\s/.test(url) ? url : '';
}

function sendFeedEvent() {
  if (lastFeedText !== null) {
    try { sendEvent(ics.nextDisplayEvent(lastFeedText, new Date(), showAllDayEvents())); }
    catch (e) { console.log('Unable to parse iCal feed'); sendEvent(null); }
  }
}

function getFeedCalendar(url) {
  if (!url) { sendEvent(null); return; }
  sendFeedEvent();
  if (feedInFlight) return;
  feedInFlight = true;
  var generation = calendarGeneration;
  xhrRequest(url, 'GET', function(resp) {
    if (generation !== calendarGeneration || activeCalendarSource !== 'ics' || activeFeedUrl !== url) return;
    feedInFlight = false;
    if (typeof resp !== 'string' || !/^\s*(?:\uFEFF)?BEGIN:VCALENDAR\s*$/m.test(resp)) {
      console.log('iCal feed unavailable; check the URL and network permission');
      lastFeedText = null;
      sendEvent(null);
      return;
    }
    lastFeedText = resp;
    sendFeedEvent();
  });
}

function getCalendar() {
  var enabled = getClaySetting('CalendarEnabled');
  var source = enabled === false || enabled === 0 || enabled === '0' || enabled === 'false'
    ? 'off' : String(getClaySetting('CalendarSource')) === '0' ? 'native' : 'ics';
  var url = source === 'ics' ? getFeedUrl() : '';
  if (source !== activeCalendarSource || url !== activeFeedUrl) {
    resetCalendarSource();
    // Clear cached information when changing sources, including a different feed URL.
    // On initial native launch, let the existing calendar cache show until the first update.
    if (activeCalendarSource !== null || source !== 'native') sendEvent(null);
    activeCalendarSource = source;
    activeFeedUrl = url;
  }
  if (source === 'off') { sendEvent(null); return; }
  if (source === 'ics') { getFeedCalendar(url); return; }
  if (calendarSubscription) { sendFilteredEvent(); return; }
  if (calendarStarting) return;
  if (typeof Pebble.subscribeToSource !== 'function') {
    console.log('Native calendar API unavailable; update Rockpool');
    return;
  }
  var generation = ++calendarGeneration;
  calendarStarting = true;
  try {
    var subscription = Pebble.subscribeToSource({
      category: 'calendar', item: 'event', limit: 200,
      properties: ['name', 'location', 'starts_at', 'ends_at', 'all_day', 'calendar'],
      onData: function (data) {
        if (generation !== calendarGeneration) return;
        if (!data || !Array.isArray(data.instances)) return;
        latestCalendarInstances = data.instances;
        rememberCalendarNames(data.instances);
        sendFilteredEvent();
      },
      onError: function (error) {
        if (generation !== calendarGeneration) return;
        console.log('Native calendar unavailable: ' + (error && error.code || 'unknown'));
        // Retry on the next watch refresh; never log event details.
        ++calendarGeneration;
        if (calendarSubscription) calendarSubscription.unsubscribe();
        calendarSubscription = null;
        calendarStarting = false;
        latestCalendarInstances = null;
        if (error && error.code === 'PERMISSION_DENIED') sendEvent(null);
      }
    });
    if (generation === calendarGeneration) {
      calendarSubscription = subscription;
      calendarStarting = false;
    } else if (subscription) subscription.unsubscribe();
  } catch (e) {
    calendarStarting = false;
    console.log('Unable to subscribe to phone calendar');
  }
}

function refreshAll() {
  getWeather();
  getCalendar();
}

Pebble.addEventListener('ready', function (e) {
  console.log('PebbleKit JS ready');
  refreshAll();
});

Pebble.addEventListener('appmessage', function (e) {
  console.log('AppMessage received');
  refreshAll();
});

// The list is rebuilt on each settings page open. The stable mapping is the
// calendar name, not a checkbox position: names can appear/reorder at any time.
function safeCalendarLabel(name) {
  return name.replace(/[<>&$]/g, function(c) {
    return {'<':'＜','>':'＞','&':'＆','$':'＄'}[c];
  });
}

Pebble.addEventListener('showConfiguration', function () {
  displayedCalendarNames = nativeCalendar.discoverNames([], readCalendarList('known-calendars'));
  clay.config = JSON.parse(JSON.stringify(clayConfig));
  var section = clay.config[2].items;
  var groupIndex = section.findIndex(function(item){return item.messageKey === 'CalendarChoices';});
  if (displayedCalendarNames.length) {
    var choices = getCalendarChoices();
    var flags = displayedCalendarNames.map(function(name){
      return nativeCalendar.isIncluded(name, choices, includeNewCalendars());
    });
    section[groupIndex].options = displayedCalendarNames.map(safeCalendarLabel);
    section[groupIndex].defaultValue = flags;
    // Clay gives persisted settings precedence over defaults. Remap them now.
    clay.setSettings('CalendarChoices', flags);
  } else {
    section.splice(groupIndex, 1, {
      type: 'heading', defaultValue: 'No calendars discovered yet'
    });
  }
  Pebble.openURL(clay.generateUrl());
});

// Persist phone-only settings, then send ONLY display settings to the watch.
Pebble.addEventListener('webviewclosed', function (e) {
  if (!e || !e.response) return;
  try {
    var raw = clay.getSettings(e.response, false);
    var flags = raw.CalendarChoices && raw.CalendarChoices.value;
    if (Array.isArray(flags) && flags.length === displayedCalendarNames.length &&
        flags.every(function(v){return typeof v === 'boolean';})) {
      var choices = getCalendarChoices().filter(function(c){
        return displayedCalendarNames.indexOf(c.name) === -1;
      });
      displayedCalendarNames.forEach(function(name, i){
        choices.push({name: name, enabled: flags[i]});
      });
      localStorage.setItem('calendar-choice-by-name', JSON.stringify(choices));
    }
    var watchSettings = {};
    ['PrimaryColor','BackgroundColor','ForegroundColor','Language','TopLeft','SwapBlocks'].forEach(function(key){
      if (Object.prototype.hasOwnProperty.call(raw,key)) watchSettings[key] = raw[key];
    });
    if (Object.keys(watchSettings).length) {
      enqueueSend(Clay.prepareSettingsForAppMessage(watchSettings), 'settings');
    }
    refreshAll();
  } catch (err) {
    console.log('Unable to save watchface settings');
  }
});
