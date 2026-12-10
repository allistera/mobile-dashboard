import { defineComponent, ref, onBeforeUnmount } from "vue";
import { useDashboardStore } from "../stores/dashboard.js";
import Icon from "./Icon.jsx";

const time = (seconds) =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

export default defineComponent({
  setup(_, { expose }) {
    const store = useDashboardStore();
    const dialog = ref(null);
    const now = ref(Date.now());
    let timer;
    const stop = () => clearInterval(timer);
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
      const a = store.mediaDetails;
      const supports = (flag) => Boolean(a.supported_features & flag);
      const playing = store.mediaState === "playing";
      const duration = a.media_duration || 0;
      const updated = Date.parse(a.media_position_updated_at);
      const elapsed =
        playing && Number.isFinite(updated) ? Math.max(0, (now.value - updated) / 1000) : 0;
      const position = Math.min(duration, Math.max(0, (a.media_position || 0) + elapsed));
      const volume = Math.round((a.volume_level ?? 0) * 100);
      return (
        <dialog
          ref={dialog}
          class="media-dialog"
          aria-labelledby="player-name"
          onClose={stop}
          onClick={(e) => {
            if (e.target === dialog.value) dialog.value.close();
          }}
        >
          <div class="player-body">
            <header>
              <strong id="player-name">{a.friendly_name || "Media player"}</strong>
              {button("expand_more", "Close media player", () => dialog.value.close())}
            </header>
            <div class="player-track">
              <div class="player-art">
                {store.mediaArt ? <img src={store.mediaArt} alt="" /> : <Icon name="music_note" />}
              </div>
              <div>
                <h2>{store.mediaTitle || "Nothing playing"}</h2>
                <p>
                  {[a.media_artist, a.media_album_name].filter(Boolean).join(" · ") ||
                    store.mediaSource}
                </p>
              </div>
            </div>
            <div class="player-transport">
              {button(
                "skip_previous",
                "Previous track",
                () => store.controlMedia("media_previous_track"),
                !supports(16),
              )}
              {button(
                playing ? "pause" : "play_arrow",
                playing ? "Pause" : "Play",
                () => store.toggleMediaPlayer(),
                !supports(playing ? 1 : 16384),
              )}
              {button(
                "skip_next",
                "Next track",
                () => store.controlMedia("media_next_track"),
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
                    store.controlMedia("media_seek", { seek_position: Number(e.target.value) })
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
                  () => store.controlMedia("volume_mute", { is_volume_muted: !a.is_volume_muted }),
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
                    store.controlMedia("volume_set", { volume_level: Number(e.target.value) / 100 })
                  }
                />
                <span>{volume}%</span>
              </div>
            )}
          </div>
        </dialog>
      );
    };
  },
});
