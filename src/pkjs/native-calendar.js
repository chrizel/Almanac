// Pebble plugin sources use UTC epoch seconds and shaped properties.
function dateCode(d) { return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate(); }
function text(p) { return p && ((p.longText && p.longText.text) || (p.shortText && p.shortText.text)) || ''; }
function calendarName(instance) {
  return text((instance.properties || {}).calendar);
}
function discoverNames(instances, known) {
  var names = Array.isArray(known) ? known.filter(function(n) {return typeof n === 'string' && n.length > 0;}) : [];
  instances.forEach(function(instance) {
    var name = calendarName(instance);
    if (typeof name === 'string' && name && names.indexOf(name) === -1) names.push(name);
  });
  return names.sort(function(a,b){return a.localeCompare(b);});
}
function isIncluded(name, choices, includeNew) {
  for (var i = 0; i < choices.length; i++) {
    if (choices[i].name === name) return choices[i].enabled === true;
  }
  return includeNew;
}
function nextEvent(instances, now, choices, includeNew, showAllDay) {
  choices = choices || [];
  includeNew = includeNew !== false;
  var today = dateCode(now);
  var tomorrow = new Date(now.getTime());
  tomorrow.setDate(tomorrow.getDate() + 1);
  var nextDay = dateCode(tomorrow);
  var candidates = [];
  instances.forEach(function (instance) {
    var p = instance.properties || {};
    if (!isIncluded(calendarName(instance), choices, includeNew)) return;
    var start = p.starts_at && p.starts_at.timestamp && p.starts_at.timestamp.value;
    var end = p.ends_at && p.ends_at.timestamp && p.ends_at.timestamp.value;
    if (typeof start !== 'number' || typeof end !== 'number' || !isFinite(start) || !isFinite(end) ||
        end <= now.getTime() / 1000 || end <= start) return;
    var startDate = new Date(start * 1000);
    var allDay = !!(p.all_day && p.all_day.boolean && p.all_day.boolean.value);
    if (allDay && showAllDay !== true) return;
    var date = Math.max(today, dateCode(startDate));
    if (date !== today && date !== nextDay) return;
    var title = text(p.name);
    if (!title) return;
    candidates.push({day: date === today ? 0 : 1, date: date,
      startMin: startDate.getHours() * 60 + startDate.getMinutes(), start: start,
      end: end, allDay: allDay, title: title, location: text(p.location)});
  });
  // Prefer timed events to all-day items on the same day.
  candidates.sort(function (a, b) {
    return a.day - b.day || Number(a.allDay) - Number(b.allDay) || a.start - b.start;
  });
  return candidates[0] || null;
}
module.exports = {nextEvent: nextEvent, discoverNames: discoverNames, isIncluded: isIncluded};
