// Exercise the phone runtime with mocked PebbleKit, settings, and networking.
var assert = require('assert'), fs = require('fs'), vm = require('vm');
var code = fs.readFileSync(__dirname + '/../src/pkjs/index.js', 'utf8');
var settings = {CalendarSource:0}, store = {}, requests = [], messages = [], callbacks = {}, subscriptions = [], gps = 0, unsubscribed = 0;
function XHR() { requests.push(this); }
XHR.prototype.open = function(method,url) { this.url = url; };
XHR.prototype.send = function() {};
XHR.prototype.reply = function(data) { this.status = 200; this.responseText = JSON.stringify(data); this.onload(); };
function Clay(config) {
  this.config = JSON.parse(JSON.stringify(config));
  this.setSettings = function(key,value){ settings[key]=value; };
  this.generateUrl = function(){ return JSON.stringify(this.config); };
  this.getSettings = function(response) {
    var raw = JSON.parse(response);
    Object.keys(raw).forEach(function(key){settings[key]=raw[key].value;});
    return raw;
  };
}
Clay.prepareSettingsForAppMessage = function(raw) {
  var msg={}; Object.keys(raw).forEach(function(key){msg[key]=raw[key].value;}); return msg;
};
var openedConfig;

var ctx = {
  console: {log:function(){}}, XMLHttpRequest:XHR,
  localStorage:{getItem:function(k){return k==='clay-settings'?JSON.stringify(settings):store[k];},setItem:function(k,v){store[k]=v;}},
  navigator:{geolocation:{getCurrentPosition:function(success){gps++;success({coords:{latitude:54,longitude:-2}});}}},
  require:function(name){ if(name==='@rebble/clay')return Clay; if(name==='./native-calendar')return require('../src/pkjs/native-calendar');if(name==='./ics')return require('../src/pkjs/ics');if(name==='./config')return require('../src/pkjs/config');return {}; },
  Pebble:{openURL:function(url){openedConfig=JSON.parse(url);},addEventListener:function(n,fn){callbacks[n]=fn;},sendAppMessage:function(msg,ack){messages.push(msg);ack();},
    subscribeToSource:function(config){subscriptions.push(config);return {unsubscribe:function(){unsubscribed++;}};}}
};
vm.createContext(ctx);vm.runInContext(code,ctx);
callbacks.ready();
assert.equal(gps,1);
assert(requests[0].url.includes('latitude=54'));
assert.equal(subscriptions.length,1);
assert.equal(subscriptions[0].category,'calendar');
subscriptions[0].onData({instances:[]});
assert.equal(messages[messages.length-1].EVENT_DAY,-1);
settings.WeatherLocation='BD20 7AA';
callbacks.appmessage();
assert.equal(gps,1);
assert(requests[1].url.includes('api.postcodes.io/postcodes/BD207AA'));
requests[1].reply({result:{latitude:53.9,longitude:-1.9}});
assert(requests[2].url.includes('latitude=53.9'));
requests[2].reply({current:{temperature_2m:7,weather_code:3},daily:{temperature_2m_max:[9],temperature_2m_min:[2],sunrise:[1797667200],sunset:[1797696000]}});
assert.equal(messages[messages.length-1].TEMPERATURE,7);
callbacks.appmessage();
assert(requests[3].url.includes('latitude=53.9'));
settings.WeatherLocation='Skipton';
settings.CalendarEnabled=false;
callbacks.appmessage();
assert(requests[4].url.includes('name=Skipton'));
assert.equal(unsubscribed,1);
assert.equal(messages[messages.length-1].EVENT_DAY,-1);
requests[4].reply({results:[{latitude:53.96,longitude:-2.01}]});
assert(requests[5].url.includes('latitude=53.96'));
settings.WeatherLocation='54.1, -2.1';
callbacks.appmessage();
assert(requests[6].url.includes('latitude=54.1'));
// A delayed response from a superseded location must not overwrite new data.
var oldCount=messages.length;
requests[5].reply({current:{temperature_2m:22,weather_code:0},daily:{temperature_2m_max:[25],temperature_2m_min:[12],sunrise:[1797667200],sunset:[1797696000]}});
assert.equal(messages.length,oldCount);
console.log('Phone calendar and weather integration tests passed');

settings.CalendarEnabled=true;
settings.WeatherLocation='';
callbacks.appmessage();
assert.equal(subscriptions.length,2);
assert(subscriptions[1].properties.indexOf('calendar') !== -1);
var now = Date.now(), start = Math.floor(now/1000)-60, end=start+3600;
function evt(name,cal) {return {properties:{name:{longText:{text:name}},
  calendar:{shortText:{text:cal}}, starts_at:{timestamp:{value:start}},
  ends_at:{timestamp:{value:end}}, all_day:{boolean:{value:false}}}};}
var data={instances:[evt('First','Personal'),evt('Second','Parish')]};
subscriptions[1].onData(data);
assert.equal(messages[messages.length-1].EVENT_TITLE,'First');
callbacks.showConfiguration();
var group=openedConfig[2].items.find(function(i){return i.messageKey==='CalendarChoices';});
assert.deepEqual(group.options,['Parish','Personal']);
assert.deepEqual(group.defaultValue,[true,true]);
// Save selected parish calendar only and turn off automatically adding new calendars.
callbacks.webviewclosed({response:JSON.stringify({CalendarChoices:{value:[true,false]},CalendarIncludeNew:{value:false},CalendarEnabled:{value:true},Language:{value:0}})});
assert.equal(messages[messages.length-1].EVENT_TITLE,'Second');
assert.deepEqual(JSON.parse(store['calendar-choice-by-name']),[{name:'Parish',enabled:true},{name:'Personal',enabled:false}]);
assert(messages.some(function(msg){return msg.Language===0&&!('CalendarChoices' in msg);}));
subscriptions[1].onData({instances:[evt('New','Deanery'),evt('First','Personal')]});
assert.equal(messages[messages.length-1].EVENT_DAY,-1);
callbacks.showConfiguration();
group=openedConfig[2].items.find(function(i){return i.messageKey==='CalendarChoices';});
assert.deepEqual(group.options,['Deanery','Parish','Personal']);
assert.deepEqual(group.defaultValue,[false,true,false]);
// The previously selected calendar remains selected even without a current event.
callbacks.webviewclosed({response:JSON.stringify({CalendarChoices:{value:[true,true,false]},CalendarIncludeNew:{value:false}})});
assert.equal(messages[messages.length-1].EVENT_TITLE,'New');
console.log('Calendar settings, persistence and live filtering tests passed');

var allDayEvent=evt('All day','Deanery');
allDayEvent.properties.all_day.boolean.value=true;
subscriptions[1].onData({instances:[allDayEvent]});
assert.equal(messages[messages.length-1].EVENT_DAY,-1);
callbacks.showConfiguration();
assert.equal(openedConfig[2].items.find(function(i){return i.messageKey==='ShowAllDay';}).defaultValue,false);
callbacks.webviewclosed({response:JSON.stringify({ShowAllDay:{value:true}})});
assert.equal(messages[messages.length-1].EVENT_TITLE,'All day');
assert.equal(messages[messages.length-1].EVENT_ALL_DAY,1);
callbacks.webviewclosed({response:JSON.stringify({ShowAllDay:{value:false}})});
assert.equal(messages[messages.length-1].EVENT_DAY,-1);
console.log('All-day event switch tests passed');

// Switch to a feed, verify source switch, URL privacy and late callback protection.
var oldSubscription = subscriptions[1];
settings.CalendarSource=1;
settings.IcsUrl='webcal://calendar.example.test/private.ics';
var requestCount=requests.length;
callbacks.appmessage();
assert.equal(unsubscribed,2);
assert.equal(requests.length,requestCount+2); // GPS weather + feed
var feedRequest=requests[requests.length-1];
assert.equal(feedRequest.url,'https://calendar.example.test/private.ics');
assert.equal(messages[messages.length-1].EVENT_DAY,-1);
var oldMessages=messages.length;
oldSubscription.onData({instances:[evt('Old phone event','Deanery')]});
assert.equal(messages.length,oldMessages);
function utcStamp(t) {return new Date(t*1000).toISOString().replace(/[-:]/g,'').replace(/\.\d{3}Z$/,'Z');}
var ical=['BEGIN:VCALENDAR','VERSION:2.0','BEGIN:VEVENT','DTSTART:'+utcStamp(start),'DTEND:'+utcStamp(end),'SUMMARY:ICS test event','END:VEVENT','END:VCALENDAR'].join('\r\n');
feedRequest.status=200; feedRequest.responseText=ical; feedRequest.onload();
assert.equal(messages[messages.length-1].EVENT_TITLE,'ICS test event');
assert.equal(messages[messages.length-1].EVENT_END,end);
assert(!JSON.stringify(messages).includes('private.ics'));
callbacks.appmessage();
var staleFeed=requests[requests.length-1];
settings.CalendarSource=0;
callbacks.appmessage();
assert.equal(subscriptions.length,3);
subscriptions[2].onData({instances:[evt('New phone event','Deanery')]});
assert.equal(messages[messages.length-1].EVENT_TITLE,'New phone event');
oldMessages=messages.length;
staleFeed.status=200; staleFeed.responseText=ical; staleFeed.onload();
assert.equal(messages.length,oldMessages);
settings.CalendarSource=1;settings.IcsUrl='http://calendar.example.test/private.ics';
requestCount=requests.length;
callbacks.appmessage();
assert.equal(requests.length,requestCount+1); // invalid feed, weather only
assert.equal(messages[messages.length-1].EVENT_DAY,-1);
console.log('iCal source switching and privacy tests passed');

// Upstream upgrades have no explicit CalendarSource; keep existing ICS feed users on ICS.
delete settings.CalendarSource;
settings.IcsUrl='https://calendar.example.test/existing.ics';
callbacks.appmessage();
assert.equal(requests[requests.length-1].url,'https://calendar.example.test/existing.ics');
console.log('Existing upstream ICS settings migration test passed');
