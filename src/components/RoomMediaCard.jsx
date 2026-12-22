import { defineComponent, ref } from "vue";
import Icon from "./Icon.jsx";
import MediaDialog from "./MediaDialog.jsx";

/* Room-detail media row for rooms with a media_player in rooms.yaml: artwork
   (or the striped placeholder), title/source, and a play-pause button.
   Tapping the row opens the same full player dialog as Home's "Running now"
   row. The parent owns the live state and the optimistic commands. */
export default defineComponent({
  name: "RoomMediaCard",
  props: {
    title: { type: String, default: "Nothing playing" },
    source: { type: String, default: "" },
    art: { type: String, default: "" },
    state: { type: String, default: "unknown" }, // the player's raw state
    entityId: { type: String, default: "" }, // the room's media_player
    sources: { type: Array, default: () => [] }, // rooms.yaml media_sources
    details: { type: Object, default: () => ({}) }, // the player's attributes
  },
  emits: ["toggle", "control"],
  setup(props, { emit }) {
    const player = ref(null);
    return () => (
      <div class="media-card room-media media-opener">
        <button
          class="media-hit"
          type="button"
          aria-label="Open media player"
          aria-haspopup="dialog"
          onClick={() => player.value.open()}
        />
        <MediaDialog
          ref={player}
          entityId={props.entityId}
          sources={props.sources}
          details={props.details}
          state={props.state}
          title={props.title}
          art={props.art}
          source={props.source}
          onToggle={() => emit("toggle")}
          onControl={(service, data) => emit("control", service, data)}
        />
        <div class={["thumb", { placeholder: !props.art }]}>
          {props.art ? <img src={props.art} alt="" /> : <span>art</span>}
        </div>
        <div class="meta">
          <div class="t">{props.title}</div>
          <div class="s">{props.source}</div>
        </div>
        <div class="media-ctrls">
          <button
            type="button"
            class="playbtn"
            aria-label={props.state === "playing" ? "Pause" : "Play"}
            onClick={() => emit("toggle")}
          >
            <Icon name={props.state === "playing" ? "pause" : "play_arrow"} fill />
          </button>
        </div>
      </div>
    );
  },
});
