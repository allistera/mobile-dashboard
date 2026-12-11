import { defineComponent, ref, onBeforeUnmount } from "vue";
import { formatTime as time, playbackPosition } from "../services/mediaPlayer.js";
import FullMediaPlayer from "./FullMediaPlayer.jsx";
import Icon from "./Icon.jsx";

/* Full media player sheet for one media_player entity. The parent owns the
   live state and the commands: `details` is the entity's attributes, and
   `control(service, data)` / `toggle()` run media_player services on it. Used
   by Home's "Running now" row and the room detail media card. The top-right
   button expands it to the full-screen player (FullMediaPlayer); closing
   always returns it to the compact layout. */
export default defineComponent({
  name: "MediaDialog",
  props: {
    entityId: { type: String, default: "" }, // for library browsing
    sources: { type: Array, default: () => [] }, // full player's Actions sources
    details: { type: Object, default: () => ({}) },
    state: { type: String, default: "" },
    title: { type: String, default: "" },
    art: { type: String, default: "" },
    source: { type: String, default: "" },
  },
  emits: ["control", "toggle"],
  setup(props, { emit, expose }) {
    const control = (service, data) => emit("control", service, data);
    const dialog = ref(null);
    const full = ref(false);
    const now = ref(Date.now());
    let timer;
    const stop = () => clearInterval(timer);
    const onClose = () => {
      stop();
      full.value = false;
    };
    onBeforeUnmount(stop);
    expose({
      open() {
        dialog.value.showModal();
        now.value = Date.now();
        stop();
        timer = setInterval(() => (now.value = Date.now()), 1000);
      },
    });
    const button = (icon, label, action, disabled = false) => (
      <button type="button" aria-label={label} disabled={disabled} onClick={action}>
        <Icon name={icon} fill />
      </button>
    );
    return () => {
      const a = props.details;
      const supports = (flag) => Boolean(a.supported_features & flag);
      const playing = props.state === "playing";
      const { duration, position } = playbackPosition(a, playing, now.value);
      const volume = Math.round((a.volume_level ?? 0) * 100);
      return (
        <dialog
          ref={dialog}
          class={["media-dialog", { full: full.value }]}
          aria-labelledby="player-name"
          onClose={onClose}
          onClick={(e) => {
            if (e.target === dialog.value) dialog.value.close();
          }}
        >
          {full.value ? (
            <FullMediaPlayer
              entityId={props.entityId}
              sources={props.sources}
              details={a}
              state={props.state}
              title={props.title}
              art={props.art}
              source={props.source}
              now={now.value}
              onControl={control}
              onToggle={() => emit("toggle")}
              onClose={() => dialog.value.close()}
            />
          ) : (
            <div class="player-body">
              <header>
                <strong id="player-name">{a.friendly_name || "Media player"}</strong>
                {button("open_in_full", "Open full screen player", () => (full.value = true))}
              </header>
              <div class="player-track">
                <div class="player-art">
                  {props.art ? <img src={props.art} alt="" /> : <Icon name="music_note" />}
                </div>
                <div>
                  <h2>{props.title || "Nothing playing"}</h2>
                  <p>
                    {[a.media_artist, a.media_album_name].filter(Boolean).join(" · ") ||
                      props.source}
                  </p>
                </div>
              </div>
              <div class="player-transport">
                {button(
                  "skip_previous",
                  "Previous track",
                  () => control("media_previous_track"),
                  !supports(16),
                )}
                {button(
                  playing ? "pause" : "play_arrow",
                  playing ? "Pause" : "Play",
                  () => emit("toggle"),
                  !supports(playing ? 1 : 16384),
                )}
                {button(
                  "skip_next",
                  "Next track",
                  () => control("media_next_track"),
                  !supports(32),
                )}
              </div>
              {duration > 0 && a.media_position != null && (
                <div class="player-range">
                  <span>{time(position)}</span>
                  <input
                    aria-label="Playback position"
                    type="range"
                    min="0"
                    max={duration}
                    value={Math.floor(position)}
                    disabled={!supports(2)}
                    onChange={(e) =>
                      control("media_seek", { seek_position: Number(e.target.value) })
                    }
                  />
                  <span>{time(duration)}</span>
                </div>
              )}
              {a.volume_level != null && (
                <div class="player-range">
                  {button(
                    a.is_volume_muted ? "volume_off" : "volume_up",
                    a.is_volume_muted ? "Unmute" : "Mute",
                    () => control("volume_mute", { is_volume_muted: !a.is_volume_muted }),
                    !supports(8),
                  )}
                  <input
                    aria-label="Volume"
                    type="range"
                    min="0"
                    max="100"
                    value={volume}
                    disabled={!supports(4)}
                    onChange={(e) =>
                      control("volume_set", { volume_level: Number(e.target.value) / 100 })
                    }
                  />
                  <span>{volume}%</span>
                </div>
              )}
            </div>
          )}
        </dialog>
      );
    };
  },
});
