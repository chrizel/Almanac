var assert = require('assert');
var next = require('../src/pkjs/native-calendar').nextEvent;
var now = new Date(2026, 11, 19, 10, 0);
function event(name, start, end, allDay) { return {properties:{
  name:{longText:{text:name}}, location:{longText:{text:'Church'}},
  starts_at:{timestamp:{value:start.getTime()/1000}},
  ends_at:{timestamp:{value:end.getTime()/1000}}, all_day:{boolean:{value:!!allDay}}
}}; }
var today = function(h) { return new Date(2026,11,19,h); };
var tomorrow = function(h) { return new Date(2026,11,20,h); };
var expired = event('Past',today(8),today(9));
var current = event('Current',today(9),today(11));
var future = event('Future',today(14),today(15));
var allDay = event('All day',today(0),tomorrow(0),true);
var nextDay = event('Tomorrow',tomorrow(9),tomorrow(10));
assert.equal(next([expired, future, current, allDay],now).title,'Current');
assert.equal(next([allDay, future],now).title,'Future');
assert.equal(next([allDay,nextDay],now).title,'Tomorrow');
assert.equal(next([allDay],now),null);
assert.equal(next([allDay,nextDay],now,[],true,true).allDay,true);
assert.equal(next([allDay,future],now,[],true,true).title,'Future');
assert.equal(next([expired,nextDay],now).day,1);
assert.equal(next([expired],now),null);
assert.equal(next([],now),null);
assert.equal(next([future],now).date,20261219);
assert.equal(next([future],now).location,'Church');
console.log('Native calendar selection tests passed');

function named(ev, name) { ev.properties.calendar = {shortText:{text:name}}; return ev; }
named(future,'Parish'); named(current,'Personal'); named(nextDay,'Deanery');
assert.deepEqual(require('../src/pkjs/native-calendar').discoverNames([future,current,nextDay], ['Family']),['Deanery','Family','Parish','Personal']);
assert.equal(next([future,current],now,[{name:'Personal',enabled:false}],true).title,'Future');
assert.equal(next([future,current],now,[{name:'Parish',enabled:true}],false).title,'Future');
assert.equal(next([future,current],now,[],false),null);
console.log('Calendar filtering tests passed');
