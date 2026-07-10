import { defineComponent, ref } from "vue";
import { useRouter } from "vue-router";
import { useEscape } from "../composables/useEscape.js";
import { securityZones } from "../data/securitySpec.js";
import {
  deleteAutomationConfig,
  fetchStatesMap,
  saveAutomationConfig,
} from "../services/homeAssistant.js";
import {
  discoverBackgroundNotificationAutomationIds,
  getBackgroundNotificationAutomationIds,
  getPrefs,
  planBackgroundNotificationSync,
  saveBackgroundNotificationAutomationIds,
  savePrefs,
  zoneMode,
  ZONE_MODES,
} from "../services/notificationPrefs.js";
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
    const syncBusy = ref(false);
    const syncNote = ref("");
    const syncError = ref("");
    const update = (patch) => {
      prefs.value = { ...prefs.value, ...patch };
      savePrefs(prefs.value);
    };
    const markBackgroundSyncStale = () => {
      syncNote.value = "Preferences changed — sync again to update background alerts.";
      syncError.value = "";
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
      markBackgroundSyncStale();
      if (enabled) requestPermission(); // a user gesture — the moment to ask
    };
    const toggleAlarm = () => {
      update({ alarm: !prefs.value.alarm });
      markBackgroundSyncStale();
    };
    const setZone = (zoneId, mode) => {
      update({ zones: { ...prefs.value.zones, [zoneId]: mode } });
      markBackgroundSyncStale();
    };

    const syncBackgroundAlerts = async () => {
      syncError.value = "";
      syncNote.value = "";
      let plan;
      try {
        const states = await fetchStatesMap();
        const installedIds = [
          ...new Set([
            ...getBackgroundNotificationAutomationIds(),
            ...discoverBackgroundNotificationAutomationIds(states),
          ]),
        ];
        plan = planBackgroundNotificationSync(prefs.value, installedIds);
      } catch (err) {
        syncError.value = err.message;
        return;
      }
      const removal = plan.staleIds.length ? ` and remove ${plan.staleIds.length} stale` : "";
      if (
        !window.confirm(
          `Install or update ${plan.automations.length}${removal} Home Assistant automations?`,
        )
      ) {
        return;
      }
      syncBusy.value = true;
      try {
        for (const automation of plan.automations) {
          await saveAutomationConfig(automation.id, automation.config);
        }
        for (const automationId of plan.staleIds) {
          await deleteAutomationConfig(automationId);
        }
        saveBackgroundNotificationAutomationIds(
          plan.automations.map((automation) => automation.id),
        );
        syncNote.value = `${plan.automations.length} background alert automations synced${plan.staleIds.length ? `; ${plan.staleIds.length} stale removed` : ""}.`;
      } catch (err) {
        syncError.value = err.message;
      } finally {
        syncBusy.value = false;
      }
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
          <div class="notif-head">Background delivery</div>
          <p class="subtle" style="margin:0 0 10px">
            Home Assistant automations can deliver these alerts even while this PWA is closed. Enter
            the notify service from Home Assistant, then sync whenever the criteria below change.
          </p>
          <label class="field">
            <span class="field-label">Home Assistant notify service</span>
            <input
              class="input"
              type="text"
              autocomplete="off"
              placeholder="notify.mobile_app_phone"
              value={prefs.value.notifyService}
              onInput={(event) => {
                update({ notifyService: event.target.value });
                markBackgroundSyncStale();
              }}
            />
          </label>
          <button
            type="button"
            class="btn-primary"
            disabled={syncBusy.value}
            onClick={syncBackgroundAlerts}
          >
            <Icon name={syncBusy.value ? "sync" : "cloud_sync"} class={{ spin: syncBusy.value }} />
            {syncBusy.value ? "Syncing…" : "Sync background alerts"}
          </button>
          {syncError.value && (
            <div class="form-error" role="alert">
              <Icon name="error" fill />
              {syncError.value}
            </div>
          )}
          {syncNote.value && <div class="save-note">{syncNote.value}</div>}
        </div>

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
            {renderSwitch(prefs.value.alarm, "Toggle alarm-triggered alerts", toggleAlarm)}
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
