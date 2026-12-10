import { defineComponent } from "vue";
import { actionButtonState } from "../composables/useCameraViewer.js";
import Icon from "./Icon.jsx";

/* Fullscreen live-feed viewer for the Security screen (tap backdrop, ✕, or
   Esc to close; swipe / arrow keys step through the wired cameras). Renders
   nothing while closed. All state and commands come from the `camera`
   object returned by useCameraViewer. */
export default defineComponent({
  name: "CameraViewer",
  props: {
    camera: { type: Object, required: true },
  },
  setup(props) {
    return () => {
      const {
        viewer,
        videoEl,
        streamImg,
        autoplayBlocked,
        wiredCameras,
        activeActions,
        actionStates,
        actionPending,
        actionError,
        openCamera,
        closeViewer,
        toggleAction,
        onViewerPointerDown,
        onViewerPointerUp,
        onViewerPointerCancel,
        onBackdropClick,
      } = props.camera;
      if (!viewer.value) return null;
      return (
        <div
          class="camviewer"
          onClick={onBackdropClick}
          onPointerdown={onViewerPointerDown}
          onPointerup={onViewerPointerUp}
          onPointercancel={onViewerPointerCancel}
        >
          <div class="cv-head">
            <div>
              <div class="cv-title">{viewer.value.name}</div>
              <div class="cv-sub">
                <span class="ld"></span> live feed
              </div>
            </div>
            <button type="button" class="cv-close" aria-label="Close" onClick={closeViewer}>
              <Icon name="close" />
            </button>
          </div>
          {viewer.value.video ? (
            <video
              ref={videoEl}
              class="cv-feed"
              autoplay
              muted
              playsinline
              controls={autoplayBlocked.value}
              poster={viewer.value.src || undefined}
              onClick={(event) => event.stopPropagation()}
            />
          ) : (
            <img
              ref={streamImg}
              class="cv-feed"
              src={viewer.value.src}
              alt={`${viewer.value.name} live feed`}
              draggable={false}
              onClick={(event) => event.stopPropagation()}
              onError={(event) => {
                // stale still token / dropped stream — blank instead of a broken glyph
                if (event.target.getAttribute("src")) event.target.removeAttribute("src");
              }}
            />
          )}

          {/* dots and actions stack in one bottom bar so they can't overlap */}
          <div class="cv-bottom">
            {/* camera position dots — tap one to jump straight to it */}
            {wiredCameras.value.length > 1 && (
              <div class="cv-dots" onClick={(event) => event.stopPropagation()}>
                {wiredCameras.value.map((cam) => (
                  <button
                    key={cam.id}
                    type="button"
                    class={["cv-dot", { active: cam.id === viewer.value.id }]}
                    aria-label={`View ${cam.name}`}
                    onClick={() => cam.id !== viewer.value.id && openCamera(cam)}
                  />
                ))}
              </div>
            )}

            {/* Direct action overlays */}
            {activeActions.value.length > 0 && (
              <div class="cv-actions" onClick={(event) => event.stopPropagation()}>
                {actionError.value && (
                  <div class="cv-action-error" role="alert">
                    {actionError.value}
                  </div>
                )}
                {activeActions.value.map((action) => {
                  const { label, iconName, btnClass, disabled, fill } = actionButtonState(
                    action,
                    actionStates.value[action.entity],
                    actionPending.value[action.entity],
                  );
                  return (
                    <button
                      key={action.entity}
                      type="button"
                      class={["cv-action-btn", btnClass]}
                      disabled={disabled}
                      onClick={() => toggleAction(action)}
                    >
                      <Icon name={iconName} fill={fill} />
                      <span>
                        {action.name}: {label}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      );
    };
  },
});
