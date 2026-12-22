import { defineComponent } from "vue";
import Icon from "./Icon.jsx";

/* The room detail "Lights" group: one row per secondary light with a toggle,
   brightness bar and (for colour lights) a colour drawer. All state and
   commands come from the `lights` object returned by useRoomLights. */
export default defineComponent({
  name: "RoomLightsGroup",
  props: {
    lights: { type: Object, required: true },
  },
  setup(props) {
    return () => {
      const {
        secLights,
        toggleSecondary,
        onLightBar,
        onLightKey,
        activeColorPicker,
        toggleColorPicker,
        colorPresets,
        getColorWheelHandleStyle,
        onColorWheelPointer,
        setPresetColor,
      } = props.lights;
      return (
        <>
          {secLights.value.length > 0 && (
            <div class="group">
              <div class="ghead">
                <span class="gt">Lights</span>
                <span class="gc">
                  {secLights.value.length} fixture{secLights.value.length === 1 ? "" : "s"}
                </span>
              </div>
              {secLights.value.map((light) => (
                <div key={light.entity}>
                  <div class="devrow">
                    <button
                      type="button"
                      class={["ic", light.on ? "on" : "off"]}
                      aria-label={`Toggle ${light.name}`}
                      aria-pressed={light.on ? "true" : "false"}
                      onClick={() => toggleSecondary(light)}
                    >
                      <Icon name={light.icon} fill={light.on} />
                    </button>
                    <div class="body">
                      <div class="line">
                        <span class={["nm", { dim: !light.on }]}>{light.name}</span>
                        <div style="display: flex; align-items: center; gap: 8px;">
                          {light.supportsColor && light.on && (
                            <button
                              type="button"
                              class="color-badge"
                              aria-label={`Choose ${light.name} colour`}
                              aria-expanded={
                                activeColorPicker.value === light.entity ? "true" : "false"
                              }
                              style={{
                                background: light.hsColor
                                  ? `hsl(${light.hsColor[0]}, ${light.hsColor[1]}%, 60%)`
                                  : "var(--accent)",
                              }}
                              onClick={() => toggleColorPicker(light.entity)}
                            >
                              <Icon name="palette" />
                            </button>
                          )}
                          <span class={["vl", { dim: !light.on }]}>
                            {light.on ? `${light.pct}%` : "Off"}
                          </span>
                        </div>
                      </div>
                      <div
                        class="trackhit"
                        role="slider"
                        tabindex={0}
                        aria-label={`${light.name} brightness`}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={light.pct}
                        onPointerdown={onLightBar(light)}
                        onKeydown={onLightKey(light)}
                      >
                        <div
                          class="track"
                          style={!light.on ? "background:oklch(0.92 0.012 80)" : undefined}
                        >
                          {light.on && <div class="fill" style={`width:${light.pct}%`}></div>}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Color picker drawer */}
                  {activeColorPicker.value === light.entity && light.on && (
                    <div class="color-picker-drawer">
                      <div class="color-wheel" onPointerdown={(e) => onColorWheelPointer(light, e)}>
                        <div class="color-wheel-overlay"></div>
                        <div
                          class="color-wheel-handle"
                          style={getColorWheelHandleStyle(light)}
                        ></div>
                      </div>
                      <div class="color-presets">
                        {colorPresets.map((preset) => (
                          <button
                            key={preset.name}
                            type="button"
                            class="color-preset"
                            aria-label={preset.name}
                            style={{
                              background: `hsl(${preset.hs[0]}, ${preset.hs[1]}%, 60%)`,
                            }}
                            onClick={() => setPresetColor(light, preset.hs)}
                          />
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </>
      );
    };
  },
});
