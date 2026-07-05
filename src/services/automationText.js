/* Convert a Home Assistant automation config into human-readable sentences.

   Each describe* function returns items of shape { text, children? } so the
   view can render nested steps (choose branches, repeat bodies, …). Unknown
   trigger/condition/action shapes fall back to their compact JSON rather
   than being dropped, so nothing in the automation is hidden. */

const asArray = (value) => (value == null ? [] : Array.isArray(value) ? value : [value]);

const toItem = (value) => (typeof value === "string" ? { text: value } : value);

/* "on"/"off" → On/Off; "armed_home" → Armed home; numbers/others pass through. */
function fmtState(state) {
  if (state == null) return "";
  const text = String(state).replaceAll("_", " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function truncate(text, max = 80) {
  const clean = String(text).replaceAll(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max)}…` : clean;
}

/* "00:05:00", {minutes: 5}, or 300 (seconds) → "5 min" style text. */
function duration(value) {
  if (value == null) return "";
  if (typeof value === "number") return `${value} s`;
  if (typeof value === "string") {
    const parts = value.split(":").map(Number);
    if (parts.length === 3 && parts.every(Number.isFinite)) {
      const [h, m, s] = parts;
      const bits = [];
      if (h) bits.push(`${h} hr`);
      if (m) bits.push(`${m} min`);
      if (s) bits.push(`${s} s`);
      return bits.join(" ") || "0 s";
    }
    return value;
  }
  const bits = [];
  if (value.days) bits.push(`${value.days} days`);
  if (value.hours) bits.push(`${value.hours} hr`);
  if (value.minutes) bits.push(`${value.minutes} min`);
  if (value.seconds) bits.push(`${value.seconds} s`);
  return bits.join(" ") || JSON.stringify(value);
}

/* Gather a service call's targets (top-level entity_id or target.*). */
function targetNames(step, nameOf) {
  const ids = [
    ...asArray(step.entity_id),
    ...asArray(step.target?.entity_id),
    ...asArray(step.target?.area_id).map((area) => `the ${area} area`),
    ...asArray(step.target?.device_id).map(() => "a device"),
  ];
  return ids.map((id) => (typeof id === "string" && id.includes(".") ? nameOf(id) : id)).join(", ");
}

/* Pull the human-interesting bits out of a service call's data. */
function dataSummary(data = {}) {
  const bits = [];
  if (data.brightness_pct != null) bits.push(`brightness ${data.brightness_pct}%`);
  if (data.brightness != null)
    bits.push(`brightness ${Math.round((data.brightness / 255) * 100)}%`);
  if (data.temperature != null) bits.push(`${data.temperature}°`);
  if (data.color_temp_kelvin != null) bits.push(`${data.color_temp_kelvin}K`);
  if (data.rgb_color) bits.push(`colour ${data.rgb_color.join(",")}`);
  if (data.position != null) bits.push(`position ${data.position}%`);
  if (data.message) bits.push(`“${truncate(data.message, 60)}”`);
  return bits.join(", ");
}

export function describeTrigger(t, nameOf) {
  const kind = t.trigger ?? t.platform;
  const ent = asArray(t.entity_id).map(nameOf).join(", ");
  switch (kind) {
    case "state": {
      let text;
      if (t.from != null && t.to != null)
        text = `${ent} goes from ${fmtState(t.from)} to ${fmtState(t.to)}`;
      else if (t.to != null) text = `${ent} becomes ${fmtState(t.to)}`;
      else if (t.from != null) text = `${ent} leaves ${fmtState(t.from)}`;
      else text = `${ent} changes`;
      if (t.for) text += ` for ${duration(t.for)}`;
      return { text };
    }
    case "numeric_state": {
      const bounds = [
        t.above != null ? `rises above ${t.above}` : "",
        t.below != null ? `drops below ${t.below}` : "",
      ]
        .filter(Boolean)
        .join(" or ");
      let text = `${ent} ${bounds || "changes"}`;
      if (t.for) text += ` for ${duration(t.for)}`;
      return { text };
    }
    case "time":
      return { text: `the time is ${asArray(t.at).join(" or ")}` };
    case "time_pattern": {
      const bits = [];
      if (t.hours != null) bits.push(`hours ${t.hours}`);
      if (t.minutes != null) bits.push(`minutes ${t.minutes}`);
      if (t.seconds != null) bits.push(`seconds ${t.seconds}`);
      return { text: `the clock matches ${bits.join(", ")}` };
    }
    case "sun":
      return {
        text: `the sun ${t.event === "sunset" ? "sets" : "rises"}${t.offset ? ` (offset ${t.offset})` : ""}`,
      };
    case "zone":
      return { text: `${ent} ${t.event === "leave" ? "leaves" : "enters"} ${nameOf(t.zone)}` };
    case "template":
      return { text: `template ${truncate(t.value_template)} becomes true` };
    case "event":
      return { text: `event “${asArray(t.event_type).join("”, “")}” fires` };
    case "homeassistant":
      return { text: `Home Assistant ${t.event === "shutdown" ? "shuts down" : "starts"}` };
    case "mqtt":
      return { text: `MQTT topic ${t.topic} receives a message` };
    case "webhook":
      return { text: `webhook “${t.webhook_id}” is called` };
    case "device":
      return {
        text: `device ${t.type ?? "trigger"}${t.subtype ? ` (${t.subtype})` : ""}${ent ? ` on ${ent}` : ""}`,
      };
    default:
      return { text: truncate(JSON.stringify(t), 100) };
  }
}

export function describeCondition(c, nameOf) {
  if (typeof c === "string") return { text: `template ${truncate(c)} is true` };
  const kind = c.condition;
  const ent = asArray(c.entity_id).map(nameOf).join(", ");
  switch (kind) {
    case "state": {
      let text = `${ent} is ${asArray(c.state).map(fmtState).join(" or ")}`;
      if (c.for) text += ` for ${duration(c.for)}`;
      return { text };
    }
    case "numeric_state": {
      const bounds = [
        c.above != null ? `above ${c.above}` : "",
        c.below != null ? `below ${c.below}` : "",
      ]
        .filter(Boolean)
        .join(" and ");
      return { text: `${ent} is ${bounds}` };
    }
    case "time": {
      const bits = [];
      if (c.after) bits.push(`after ${c.after}`);
      if (c.before) bits.push(`before ${c.before}`);
      if (c.weekday) bits.push(`on ${asArray(c.weekday).join("/")}`);
      return { text: `the time is ${bits.join(", ")}` };
    }
    case "sun": {
      const bits = [];
      if (c.after) bits.push(`after ${c.after}`);
      if (c.before) bits.push(`before ${c.before}`);
      return { text: `the sun is ${bits.join(" and ")}` };
    }
    case "zone":
      return { text: `${ent} is in ${nameOf(c.zone)}` };
    case "template":
      return { text: `template ${truncate(c.value_template)} is true` };
    case "trigger":
      return { text: `it was triggered by “${asArray(c.id).join("”, “")}”` };
    case "device":
      return { text: `device condition: ${c.type ?? ""}${ent ? ` on ${ent}` : ""}` };
    case "and":
    case "or":
    case "not": {
      const labels = { and: "all of:", or: "any of:", not: "none of:" };
      return {
        text: labels[kind],
        children: asArray(c.conditions).map((sub) => describeCondition(sub, nameOf)),
      };
    }
    default:
      return { text: truncate(JSON.stringify(c), 100) };
  }
}

export function describeAction(a, nameOf) {
  if (typeof a === "string") return { text: truncate(a, 100) };

  // service call (modern `action:` or legacy `service:` key)
  const service = a.action ?? a.service;
  if (typeof service === "string" && service.includes(".")) {
    const targets = targetNames(a, nameOf);
    const [domain, name] = service.split(".");
    let text;
    if (name === "turn_on") text = `Turn on ${targets || fmtState(domain)}`;
    else if (name === "turn_off") text = `Turn off ${targets || fmtState(domain)}`;
    else if (name === "toggle") text = `Toggle ${targets || fmtState(domain)}`;
    else if (domain === "scene") text = `Activate scene ${targets}`;
    else if (domain === "notify") text = `Send a notification via ${name}`;
    else if (service === "media_player.play_media") text = `Play media on ${targets}`;
    else if (service === "climate.set_temperature") text = `Set ${targets} temperature`;
    else text = `Run ${service}${targets ? ` on ${targets}` : ""}`;
    const extra = dataSummary(a.data);
    if (extra) text += ` (${extra})`;
    return { text };
  }

  if (a.delay != null) return { text: `Wait ${duration(a.delay)}` };
  if (a.wait_template) return { text: `Wait until template ${truncate(a.wait_template)} is true` };
  if (a.wait_for_trigger)
    return {
      text: `Wait for${a.timeout ? ` (up to ${duration(a.timeout)})` : ""}:`,
      children: asArray(a.wait_for_trigger).map((t) => describeTrigger(t, nameOf)),
    };
  if (a.condition) return { text: "Only continue if:", children: [describeCondition(a, nameOf)] };
  if (a.choose != null || a.default != null) {
    const children = asArray(a.choose).map((option) => ({
      text: `If ${asArray(option.conditions)
        .map((c) => describeCondition(c, nameOf).text)
        .join(" and ")}:`,
      children: asArray(option.sequence).map((step) => describeAction(step, nameOf)),
    }));
    if (a.default) {
      children.push({
        text: "Otherwise:",
        children: asArray(a.default).map((step) => describeAction(step, nameOf)),
      });
    }
    return { text: "Choose:", children };
  }
  if (a.if) {
    const item = {
      text: `If ${asArray(a.if)
        .map((c) => describeCondition(c, nameOf).text)
        .join(" and ")}:`,
      children: asArray(a.then).map((step) => describeAction(step, nameOf)),
    };
    if (a.else) {
      return {
        text: item.text,
        children: [
          ...item.children,
          {
            text: "Otherwise:",
            children: asArray(a.else).map((step) => describeAction(step, nameOf)),
          },
        ],
      };
    }
    return item;
  }
  if (a.repeat) {
    const r = a.repeat;
    const label = r.count
      ? `Repeat ${r.count} times:`
      : r.while
        ? "Repeat while:"
        : r.until
          ? "Repeat until:"
          : "Repeat:";
    return {
      text: label,
      children: asArray(r.sequence).map((step) => describeAction(step, nameOf)),
    };
  }
  if (a.parallel)
    return {
      text: "In parallel:",
      children: asArray(a.parallel).map((s) => describeAction(s, nameOf)),
    };
  if (a.sequence)
    return {
      text: "Sequence:",
      children: asArray(a.sequence).map((s) => describeAction(s, nameOf)),
    };
  if (a.event) return { text: `Fire event “${a.event}”` };
  if (a.device_id)
    return { text: `Device action: ${a.type ?? "action"}${a.subtype ? ` (${a.subtype})` : ""}` };
  if (a.stop != null) return { text: `Stop${a.stop ? ` (“${a.stop}”)` : ""}` };
  if (a.variables) return { text: `Set variables: ${Object.keys(a.variables).join(", ")}` };
  return { text: truncate(JSON.stringify(a), 100) };
}

/* The three sections of the readable view, from a raw automation config.
   A trigger watching several entities is fanned out to one bullet per
   device, so "Hallway A, Hallway B becomes On" reads as two points. */
export function describeAutomation(config, nameOf) {
  return {
    triggers: asArray(config.triggers ?? config.trigger).flatMap((t) => {
      const ids = asArray(t.entity_id);
      if (ids.length > 1) {
        return ids.map((id) => toItem(describeTrigger({ ...t, entity_id: id }, nameOf)));
      }
      return [toItem(describeTrigger(t, nameOf))];
    }),
    conditions: asArray(config.conditions ?? config.condition).map((c) =>
      toItem(describeCondition(c, nameOf)),
    ),
    actions: asArray(config.actions ?? config.action).map((a) => toItem(describeAction(a, nameOf))),
  };
}
