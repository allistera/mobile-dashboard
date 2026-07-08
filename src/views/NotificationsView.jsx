import { defineComponent, ref } from "vue";
import { useRouter } from "vue-router";
import { useEscape } from "../composables/useEscape.js";
import { securityZones } from "../data/securitySpec.js";
import { getPrefs, savePrefs, zoneMode, ZONE_MODES } from "../services/notificationPrefs.js";
import Icon from "../components/Icon.jsx";

const NBSP = " "; // non-breaking space; reserves the eyebrow line height

const MODE_LABELS = { off: "Off", armed: "Armed", always: "Always" };

export default defineComponent({
  name: "NotificationsView",
  setup() {
    const router = useRouter();
    const close = () => router.push("/profile");
    useEscape(close);

    const prefs = ref(getPrefs());
    const update = (patch) => {
      prefs.value = { ...prefs.value, ...patch };
      savePrefs(prefs.value);
    };

    // Browser permission for showing notifications (vibration needs none).
    const permission = ref(
      typeof Notification === "undefined" ? "unsupported" : Notification.permission,
    );
    const requestPermission = () => {
      if (permission.value !== "default") return;
      Notification.requestPermission()
        .then((result) => (permission.value = result))
        .catch(() => {
          // dismissed — stays "default", the button remains available
        });
    };

    const toggleEnabled = () => {
      const enabled = !prefs.value.enabled;
      update({ enabled });
      if (enabled) requestPermission(); // a user gesture — the moment to ask
    };
    const setZone = (zoneId, mode) => {
      update({ zones: { ...prefs.value.zones, [zoneId]: mode } });
    };

    const renderSwitch = (on, label, onToggle) => (
      <button
        type="button"
        class={["switch", { on }]}
        role="switch"
        aria-checked={on ? "true" : "false"}
        aria-label={label}
        style="margin-left: auto;"
        onClick={onToggle}
      >
        <span class="knob"></span>
      </button>
    );

    return () => (
      <section class="subpage" id="screen-notifications">
        <div class="row-between" style="padding-top:4px">
          <div>
            {/* invisible eyebrow reserves a line so the title lands exactly where "Welcome home" sits */}
            <div class="eyebrow" aria-hidden="true">
              {NBSP}
            </div>
            <div class="h1" style="font-size:25px;margin-top:1px">
              Notifications
            </div>
          </div>
          <button type="button" class="iconbtn" aria-label="Back" onClick={close}>
            <Icon name="arrow_back" />
          </button>
        </div>

        <p class="subtle">
          Alerts fire on this device while the dashboard is open — vibration always, plus a
          notification when allowed below.
        </p>

        {/* browser permission state */}
        {permission.value === "default" && (
          <button type="button" class="btn-primary" onClick={requestPermission}>
            <Icon name="notifications_active" fill />
            Allow notifications on this device
          </button>
        )}
        {permission.value === "denied" && (
          <div class="form-error" role="alert">
            <Icon name="notifications_off" fill />
            Notifications are blocked for this site — enable them in the browser settings to see
            alerts (vibration still works).
          </div>
        )}
        {permission.value === "granted" && (
          <div class="save-note">
            <Icon name="check_circle" fill />
            Notifications allowed on this device
          </div>
        )}
        {permission.value === "unsupported" && (
          <div class="subtle">This browser doesn't support notifications — vibration only.</div>
        )}

        <div class="notif-group">
          <div class="prow">
            <div class="ic">
              <Icon name="notifications" fill={prefs.value.enabled} />
            </div>
            <div class="lbl">Enable alerts</div>
            {renderSwitch(prefs.value.enabled, "Toggle all alerts", toggleEnabled)}
          </div>

          <div class="prow" style={prefs.value.enabled ? undefined : "opacity:0.5"}>
            <div class="ic">
              <Icon name="e911_emergency" fill={prefs.value.alarm} />
            </div>
            <div class="lbl">Alarm triggered</div>
            {renderSwitch(prefs.value.alarm, "Toggle alarm-triggered alerts", () =>
              update({ alarm: !prefs.value.alarm }),
            )}
          </div>
        </div>

        {/* per-zone criteria: Off / only while Armed / Always */}
        <div class="notif-group" style={prefs.value.enabled ? undefined : "opacity:0.5"}>
          <div class="notif-head">Zone activity</div>
          <p class="subtle" style="margin:0 0 4px">
            When a zone opens: never alert, alert only while the system is armed, or alert every
            time.
          </p>
          {securityZones.map((zone) => (
            <div class="prow" key={zone.id}>
              <div class="ic">
                <Icon name={zone.icon} fill={zone.fill} />
              </div>
              <div class="lbl">{zone.name}</div>
              <div class="notif-modes" role="radiogroup" aria-label={`${zone.name} alerts`}>
                {ZONE_MODES.map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    role="radio"
                    aria-checked={zoneMode(prefs.value, zone.id) === mode ? "true" : "false"}
                    class={["opt", { active: zoneMode(prefs.value, zone.id) === mode }]}
                    onClick={() => setZone(zone.id, mode)}
                  >
                    {MODE_LABELS[mode]}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>
    );
  },
});
