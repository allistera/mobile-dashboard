import { defineComponent } from "vue";
import { formatRelativeTime } from "../services/automationText.js";
import Icon from "./Icon.jsx";

/* The sparkline behind a stat tile: the history series normalised into a
   100×30 viewBox (preserveAspectRatio=none stretches it to the tile), with a
   little headroom/footroom so the line never kisses the tile edges. Needs at
   least two points to draw a line. */
function sparkPoints(history) {
  if (!Array.isArray(history) || history.length < 2) return null;
  const min = Math.min(...history);
  const span = Math.max(...history) - min || 1;
  const stepX = 100 / (history.length - 1);
  return history
    .map((v, i) => `${(i * stepX).toFixed(2)},${(27 - ((v - min) / span) * 24).toFixed(2)}`)
    .join(" ");
}

/* Read-only stat tile. Sensor stats put the big value + unit and label in the
   top-right corner so the history line graph along the bottom stays clear of
   the text (the SVG is hidden from screen readers; the value is the data).
   Event and binary sensor stats have no graph, so they show when the last
   matching event fired (or the sensor was last on, "Now" while it still is)
   below the icon with room for the relative timestamp. */
export default defineComponent({
  name: "StatTile",
  props: {
    stat: { type: Object, required: true },
    now: { type: Date, default: null },
  },
  setup(props) {
    return () => {
      const { stat } = props;
      if (stat.domain !== "sensor") {
        const when = stat.value == null ? null : new Date(stat.value);
        const subtitle = stat.eventType ? `Last ${stat.eventType}` : "Last event";
        return (
          <div
            class="tile stat-tile stat-tile--event"
            title={when ? when.toLocaleString("en-GB") : undefined}
          >
            <div class="row-between">
              <div class={["ic", when ? "on" : "off"]}>
                <Icon name={stat.icon} fill={stat.fill} />
              </div>
              <span class="stat-sub">{subtitle}</span>
            </div>
            <div class="statmeta">
              <div class="val">
                {stat.active
                  ? "Now"
                  : when
                    ? formatRelativeTime(when, props.now ?? new Date())
                    : "—"}
              </div>
              <div class="name">{stat.name}</div>
            </div>
          </div>
        );
      }
      const points = sparkPoints(stat.history);
      return (
        <div class="tile stat-tile">
          {points && (
            <svg class="spark" viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true">
              <polygon class="area" points={`0,30 ${points} 100,30`} />
              <polyline class="line" points={points} vector-effect="non-scaling-stroke" />
            </svg>
          )}
          <div class="row-between">
            <div class="ic on">
              <Icon name={stat.icon} fill={stat.fill} />
            </div>
            <div class="statmeta">
              <div class="val">
                {stat.value == null ? "—" : Number(stat.value).toFixed(stat.decimals)}
                {stat.value != null && stat.unit && <span class="unit">{stat.unit}</span>}
              </div>
              <div class="name">{stat.name}</div>
            </div>
          </div>
        </div>
      );
    };
  },
});
