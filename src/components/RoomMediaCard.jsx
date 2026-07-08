import { defineComponent } from "vue";
import Icon from "./Icon.jsx";

/* Room-detail media row for rooms with a media_player in rooms.yaml: artwork
   (or the striped placeholder), title/source, and a play-pause button. The
   parent owns the live state and the optimistic toggle. */
export default defineComponent({
  name: "RoomMediaCard",
  props: {
    title: { type: String, default: "Nothing playing" },
    source: { type: String, default: "" },
    art: { type: String, default: "" },
    playing: { type: Boolean, default: false },
  },
  emits: ["toggle"],
  setup(props, { emit }) {
    return () => (
      <div class="media-card room-media">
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
            aria-label="Play or pause"
            onClick={() => emit("toggle")}
          >
            <Icon name={props.playing ? "pause" : "play_arrow"} fill />
          </button>
        </div>
      </div>
    );
  },
});
