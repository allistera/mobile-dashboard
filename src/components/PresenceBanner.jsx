import { defineComponent } from "vue";

/* Room-detail occupancy banner: a status dot + label driven by the room's
   presence_sensor (rooms.yaml). Green glow while presence is detected. */
export default defineComponent({
  name: "PresenceBanner",
  props: {
    detected: { type: Boolean, default: false },
    sensorName: { type: String, default: "Presence" },
  },
  setup(props) {
    return () => (
      <div class={["presence-banner", { active: props.detected }]}>
        <div class="dot" />
        <span class="lbl">{props.detected ? "Presence detected" : "No presence detected"}</span>
        <span class="src">{props.sensorName}</span>
      </div>
    );
  },
});
