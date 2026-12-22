import { defineComponent, onMounted, ref } from "vue";
import { resolveImageUrl } from "../services/homeAssistant.js";
import {
  MEDIA_FEATURES as F,
  browseMedia,
  filterSources,
  findAppleTvRemote,
  formatTime,
  nextRepeat,
  playbackPosition,
  sendRemoteKey,
  supportsFeature,
} from "../services/mediaPlayer.js";
import { cssUrl } from "../services/cssUrl.js";
import { resolveTheme, setTheme } from "../services/theme.js";
import Icon from "./Icon.jsx";

const REPEAT_ICONS = { off: "repeat", all: "repeat_on", one: "repeat_one_on" };

/* Full-screen layout of the media player dialog: big artwork, scrubber,
   transport with shuffle/repeat, volume, and an Actions / Library / Theme bar.
   Same contract as MediaDialog (the parent runs every command); `now` drives
   the live position. Controls the player doesn't support are disabled. On an
   Apple TV the Theme tab is replaced by Remote, which shows navigation keys
   in place of the artwork. */
export default defineComponent({
  name: "FullMediaPlayer",
  props: {
    entityId: { type: String, default: "" },
    headingId: { type: String, default: "player-name" },
    details: { type: Object, default: () => ({}) },
    state: { type: String, default: "" },
    title: { type: String, default: "" },
    art: { type: String, default: "" },
    source: { type: String, default: "" },
    now: { type: Number, default: 0 },
    sources: { type: Array, default: () => [] }, // Actions sheet sources; [] = all
  },
  emits: ["control", "toggle", "close"],
  setup(props, { emit }) {
    const control = (service, data) => emit("control", service, data);
    const panel = ref(null); // null | "actions" | "library"
    const dark = ref(resolveTheme() === "dark");

    /* --- library: a stack of browsed levels, newest last ---------------- */
    const library = ref([]);
    const libraryLoading = ref(false);
    const libraryError = ref("");
    let browseSeq = 0;
    const browse = async (item = null) => {
      const seq = ++browseSeq;
      libraryLoading.value = true;
      libraryError.value = "";
      try {
        const level = await browseMedia(props.entityId, item);
        if (seq === browseSeq) library.value = [...library.value, level];
      } catch (error) {
        if (seq === browseSeq) libraryError.value = error.message;
      } finally {
        if (seq === browseSeq) libraryLoading.value = false;
      }
    };
    const openLibrary = () => {
      panel.value = "library";
      if (!library.value.length) browse();
    };
    const libraryBack = () => {
      browseSeq++; // drop any in-flight drill-down
      libraryLoading.value = false;
      if (library.value.length > 1) library.value = library.value.slice(0, -1);
      else panel.value = null;
    };
    const playItem = (item) => {
      control("play_media", {
        media: {
          media_content_id: item.media_content_id,
          media_content_type: item.media_content_type,
        },
      });
      panel.value = null;
    };

    /* --- Apple TV: the Theme tab becomes Remote, which swaps the artwork
       for navigation keys sent through the device's remote entity ------- */
    const appleRemote = ref(null); // remote.* entity id once detected
    const remoteMode = ref(false);
    const remoteError = ref("");
    onMounted(async () => {
      if (props.entityId) appleRemote.value = await findAppleTvRemote(props.entityId);
    });
    const pressKey = async (label) => {
      remoteError.value = "";
      try {
        await sendRemoteKey(appleRemote.value, label);
      } catch (error) {
        remoteError.value = error?.message || `Apple TV ${label} failed.`;
      }
    };
    const key = (label, icon, cls) => (
      <button
        type="button"
        class={["fp-key", cls]}
        aria-label={label}
        onClick={() => pressKey(label)}
      >
        {icon ? <Icon name={icon} fill /> : <span>{label}</span>}
      </button>
    );
    const renderRemote = () => (
      <div class="fp-remote" role="group" aria-label="Apple TV remote">
        <div class="fp-dpad">
          {key("Up", "keyboard_arrow_up", "up")}
          {key("Left", "keyboard_arrow_left", "left")}
          {key("Select", null, "select")}
          {key("Right", "keyboard_arrow_right", "right")}
          {key("Down", "keyboard_arrow_down", "down")}
        </div>
        <div class="fp-remote-row">
          {key("Back", "arrow_back", "side")}
          {key("Home", "tv", "side")}
        </div>
      </div>
    );

    const toggleTheme = () => {
      const result = setTheme(dark.value ? "light" : "dark");
      dark.value = result.resolved === "dark";
    };

    const button = (icon, label, action, { disabled = false, cls = "", pressed } = {}) => (
      <button
        type="button"
        class={cls}
        aria-label={label}
        aria-pressed={pressed === undefined ? undefined : String(pressed)}
        disabled={disabled}
        onClick={action}
      >
        <Icon name={icon} fill />
      </button>
    );

    const renderActions = (a, can, sources) => (
      <div class="fp-sheet" role="group" aria-label="Actions">
        <header>
          <strong>Actions</strong>
          {button("close", "Close actions", () => (panel.value = null))}
        </header>
        {(can(F.TURN_ON) || can(F.TURN_OFF)) && (
          <button
            type="button"
            class="fp-row"
            disabled={props.state === "off" ? !can(F.TURN_ON) : !can(F.TURN_OFF)}
            onClick={() => control(props.state === "off" ? "turn_on" : "turn_off")}
          >
            <Icon name="power_settings_new" />
            <span>{props.state === "off" ? "Turn on" : "Turn off"}</span>
          </button>
        )}
        {can(F.SELECT_SOURCE) && sources.length > 0 && (
          <>
            <div class="fp-sheet-head">Source</div>
            <div class="fp-list">
              {sources.map((name) => (
                <button
                  key={name}
                  type="button"
                  class={["fp-row", { active: name === a.source }]}
                  aria-pressed={String(name === a.source)}
                  onClick={() => control("select_source", { source: name })}
                >
                  <span>{name}</span>
                  {name === a.source && <Icon name="check" />}
                </button>
              ))}
            </div>
          </>
        )}
      </div>
    );

    const renderLibrary = () => {
      const level = library.value.at(-1);
      return (
        <div class="fp-sheet" role="group" aria-label="Library">
          <header>
            {button("arrow_back", library.value.length > 1 ? "Back" : "Close library", libraryBack)}
            <strong>{level?.title || "Library"}</strong>
            {button("close", "Close library", () => (panel.value = null))}
          </header>
          {libraryLoading.value && <p class="fp-note">Loading…</p>}
          {libraryError.value && (
            <p class="fp-note" role="alert">
              {libraryError.value}
            </p>
          )}
          {!libraryLoading.value && level && (
            <div class="fp-list">
              {(level.children ?? []).length === 0 && <p class="fp-note">Nothing here.</p>}
              {(level.children ?? []).map((item) => (
                <button
                  key={`${item.media_content_type}:${item.media_content_id}`}
                  type="button"
                  class="fp-row"
                  disabled={!item.can_expand && !item.can_play}
                  onClick={() => (item.can_expand ? browse(item) : playItem(item))}
                >
                  <span class="fp-thumb">
                    {item.thumbnail ? (
                      <img src={resolveImageUrl(item.thumbnail)} alt="" loading="lazy" />
                    ) : (
                      <Icon name={item.can_expand ? "folder" : "music_note"} />
                    )}
                  </span>
                  <span>{item.title}</span>
                  <Icon name={item.can_expand ? "chevron_right" : "play_arrow"} />
                </button>
              ))}
            </div>
          )}
        </div>
      );
    };

    return () => {
      const a = props.details;
      const can = (flag) => supportsFeature(a, flag);
      const playing = props.state === "playing";
      const { duration, position } = playbackPosition(a, playing, props.now);
      const volume = Math.round((a.volume_level ?? 0) * 100);
      const name = a.friendly_name || "Media player";
      const repeat = a.repeat ?? "off";
      const renderArt = () =>
        props.art ? <img src={props.art} alt="" /> : <Icon name="music_note" />;

      return (
        <div class="fp">
          {props.art && <div class="fp-glow" style={{ backgroundImage: cssUrl(props.art) }} />}
          <header class="fp-top">{button("home", "Close player", () => emit("close"))}</header>

          <div class="fp-chip">
            <span class="fp-chip-art">{renderArt()}</span>
            <strong id={props.headingId}>{name}</strong>
          </div>

          {remoteMode.value ? (
            renderRemote()
          ) : (
            <div class="fp-art">
              {a.app_name && <span class="fp-badge">{a.app_name}</span>}
              {renderArt()}
            </div>
          )}
          {remoteMode.value && remoteError.value && (
            <p class="fp-note" role="alert">
              {remoteError.value}
            </p>
          )}

          <div class="fp-meta">
            <h2>{props.title || "Nothing playing"}</h2>
            <p>
              {[a.media_artist, a.media_album_name].filter(Boolean).join(" · ") || props.source}
            </p>
          </div>

          <div class="fp-range">
            <span>{formatTime(position)}</span>
            <input
              aria-label="Playback position"
              type="range"
              min="0"
              max={duration || 1}
              value={Math.floor(position)}
              disabled={!can(F.SEEK) || !duration}
              onChange={(e) => control("media_seek", { seek_position: Number(e.target.value) })}
            />
            <span>{formatTime(duration)}</span>
          </div>

          <div class="fp-transport">
            {button(
              a.shuffle ? "shuffle_on" : "shuffle",
              "Shuffle",
              () => control("shuffle_set", { shuffle: !a.shuffle }),
              {
                disabled: !can(F.SHUFFLE_SET),
                cls: ["fp-mode", { on: a.shuffle }],
                pressed: Boolean(a.shuffle),
              },
            )}
            {button("skip_previous", "Previous track", () => control("media_previous_track"), {
              disabled: !can(F.PREVIOUS_TRACK),
            })}
            {button(
              playing ? "pause" : "play_arrow",
              playing ? "Pause" : "Play",
              () => emit("toggle"),
              {
                disabled: !can(playing ? F.PAUSE : F.PLAY),
                cls: "fp-play",
              },
            )}
            {button("skip_next", "Next track", () => control("media_next_track"), {
              disabled: !can(F.NEXT_TRACK),
            })}
            {button(
              REPEAT_ICONS[repeat] ?? "repeat",
              `Repeat: ${repeat}`,
              () => control("repeat_set", { repeat: nextRepeat(repeat) }),
              {
                disabled: !can(F.REPEAT_SET),
                cls: ["fp-mode", { on: repeat !== "off" }],
              },
            )}
          </div>

          <div class="fp-range fp-volume">
            <span>{a.volume_level == null ? "–" : `${volume}%`}</span>
            <input
              aria-label="Volume"
              type="range"
              min="0"
              max="100"
              value={volume}
              disabled={!can(F.VOLUME_SET) || a.volume_level == null}
              onChange={(e) =>
                control("volume_set", { volume_level: Number(e.target.value) / 100 })
              }
            />
            {button(
              a.is_volume_muted ? "volume_off" : "volume_up",
              a.is_volume_muted ? "Unmute" : "Mute",
              () => control("volume_mute", { is_volume_muted: !a.is_volume_muted }),
              { disabled: !can(F.VOLUME_MUTE) },
            )}
          </div>

          <nav class="fp-tabs" aria-label="Player options">
            <button
              type="button"
              disabled={!can(F.SELECT_SOURCE) && !can(F.TURN_ON) && !can(F.TURN_OFF)}
              onClick={() => (panel.value = "actions")}
            >
              <Icon name="menu" />
              <span>Actions</span>
            </button>
            <button
              type="button"
              disabled={!can(F.BROWSE_MEDIA) || !props.entityId}
              onClick={openLibrary}
            >
              <Icon name="library_music" />
              <span>Library</span>
            </button>
            {appleRemote.value ? (
              <button
                type="button"
                aria-pressed={String(remoteMode.value)}
                class={{ on: remoteMode.value }}
                onClick={() => (remoteMode.value = !remoteMode.value)}
              >
                <Icon name="settings_remote" fill />
                <span>Remote</span>
              </button>
            ) : (
              <button type="button" aria-pressed={String(dark.value)} onClick={toggleTheme}>
                <Icon name={dark.value ? "dark_mode" : "light_mode"} fill />
                <span>Theme</span>
              </button>
            )}
          </nav>

          {panel.value === "actions" &&
            renderActions(a, can, filterSources(a.source_list, props.sources))}
          {panel.value === "library" && renderLibrary()}
        </div>
      );
    };
  },
});
